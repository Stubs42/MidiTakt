import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/engine.ts";
import type { OscViewState } from "../../src/modules/osc/live.ts";
import type { ProgressViewState } from "../../src/modules/progress/live.ts";
import { addModule, addPublishRow, emptyChain, renamePublishRow, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

/** (`osc`: an Osc on the step in the reader Track; it moves every step, so it wakes the engine every 10 ms of its own: PASSES step 5, stage 3) */
function rig(osc = false) {
  let now = 0;
  let timer: { at: number; run(): void } | undefined;
  let ticks = 0;
  const engine = new Engine({ sendTo: () => false }, {
    sent() {}, received() {}, learned() {}, error: (_name, text) => assert.fail(text), clock() {},
    evaluated: (name) => { if (name === "Reader") ticks++; },
  }, () => now, (run, afterMs) => {
    assert.equal(timer, undefined, "only one wake-up may be armed");
    const task = { at: now + afterMs, run };
    timer = task;
    return () => { if (timer === task) timer = undefined; };
  });
  let clock = { ...emptyChain(), track: "Swing" };
  for (const type of ["clock", "div", "delay", "publish"]) clock = addModule(clock, type, clock.modules.length);
  clock = { ...clock, modules: clock.modules.map((m) => m.type === "clock" ? { ...m, device: "DEV" } : m) };
  clock = setKnob(setConn(clock, "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", "div", 1);
  clock = setKnob(setConn(clock, "delay", { slot: "in 1" }, { module: "div", out: "clk" }), "delay", "delay", 1);
  clock = setConn(clock, "delay", { slot: "bpm" }, "none");
  clock = renamePublishRow(addPublishRow(clock, "publish", { module: "delay", out: "out 1" }), "publish", "s1", "Swing step");
  let reader: Chain = { ...emptyChain(), track: "Reader", published: ["Swing step"], publishedTypes: { "Swing step": "event" as const } };
  for (const type of osc ? ["progress", "osc"] : ["progress"]) reader = addModule(reader, type, reader.modules.length);
  reader = setConn(reader, "progress", { slot: "step" }, { bus: "Swing step" });
  if (osc) reader = setConn(reader, "osc", { slot: "in 1" }, { bus: "Swing step" });
  reader = setKnob(reader, "progress", "div", 1);
  engine.setTracks([{ id: "Swing", chain: clock }, { id: "Reader", chain: reader }]);
  engine.midi([0xfa], 0, "DEV");
  const periodic = (time: number): void => { now = time; engine.tick(now); };
  const step = (time: number): void => { now = time; engine.midi([0xf8], now, "DEV"); };
  const wake = (time: number): void => {
    now = time;
    const task = timer;
    assert.ok(task, "a wake-up is armed");
    timer = undefined;
    task.run();
  };
  return {
    engine, clock, periodic, step, wake, at: (time: number) => { now = time; },
    // (the Delay's wake-up: the Progress also wakes 120 ms after its plan changed and the Clock 600 ms after its last tick, PASSES step 5, stage 3: those later moments are not
    // what these tests look at)
    deadline: () => (timer && timer.at < 100 ? timer.at : undefined), armed: () => timer?.at, timerTicks: () => ticks,
    progress: () => (engine.stageView("Reader", "progress") as ProgressViewState).step,
    scope: () => engine.stageView("Reader", "osc") as OscViewState,
  };
}

const deadline = 20 + 1000 / 127;

test("a swung step wakes the engine off grid", () => {
  const test = rig();
  test.periodic(20);
  test.step(20);
  assert.equal(test.deadline(), deadline);
  assert.equal(test.progress(), -1);
  test.wake(25);
  assert.equal(test.progress(), -1, "an early callback does not deliver");
  assert.equal(test.deadline(), deadline);
  test.wake(deadline);
  assert.equal(test.progress(), 0, "the downstream track sees the off-grid event");
  assert.equal((test.engine.stageView("Swing", "clock") as { ticks: number }).ticks, 1);
  assert.equal(test.deadline(), undefined);
  test.periodic(30);
  assert.equal(test.progress(), 0, "the regular timer does not repeat the event");
});

test("an Osc wakes every 10 ms of its own and marks a swung event on its next sample (PASSES step 5, stage 3)", () => {
  const test = rig(true);
  test.periodic(20);
  test.step(20);
  // (the Osc's samples, each 10 ms after the last timed pass, until the Delay's event)
  for (let k = 0; k < 10 && (test.armed() ?? Infinity) <= deadline; k++) test.wake(test.armed()!);
  assert.equal(test.progress(), 0, "the event is delivered");
  assert.equal(test.armed(), deadline + 10, "the Osc's next sample: 10 ms after the last timed pass");
  test.wake(deadline + 10);
  assert.deepEqual(test.scope().frames.at(-1)?.marks.map((point) => point.value), [16383]);
  assert.equal(test.scope().frames.at(-1)?.at, deadline + 10);
});

test("an ordinary evaluation can deliver first and disconnecting cancels a pending wake-up", () => {
  const test = rig();
  test.step(20);
  assert.equal(test.deadline(), deadline);
  test.periodic(30);
  assert.equal(test.progress(), 0);
  assert.equal(test.deadline(), undefined);
  test.step(40);
  assert.ok(test.deadline());
  test.engine.setChain("Swing", setConn(test.clock, "delay", { slot: "in 1" }, "none"));
  assert.equal(test.deadline(), undefined);
  test.engine.setChain("Swing", test.clock);
  test.periodic(60);
  assert.equal(test.progress(), 0, "reconnecting does not revive the discarded pulse");
});

test("coincident Delay deadlines yield a low pass and then deliver the remaining step", () => {
  const test = rig();
  test.step(20);
  test.engine.setChain("Swing", setKnob(test.clock, "delay", "delay", 0));
  test.step(deadline);
  assert.equal(test.progress(), 0);
  assert.equal(test.deadline(), deadline);
  test.wake(deadline);
  assert.equal(test.progress(), 0, "the first follow-up is low");
  assert.equal(test.deadline(), deadline);
  test.wake(deadline);
  assert.equal(test.progress(), 1, "the second event has a distinct evaluation");
  assert.equal(test.deadline(), undefined);
});

test("a late callback delivers once, and stopping the engine cancels future wake-ups", () => {
  const test = rig();
  test.step(20);
  test.wake(29);
  assert.equal(test.progress(), 0);
  test.step(40);
  assert.ok(test.deadline());
  test.engine.stopDeadlineWakeups();
  assert.equal(test.deadline(), undefined);
});

test("the engine arms the earliest deadline across tracks and then the next one", () => {
  const test = rig();
  const other = setKnob(test.clock, "delay", "delay", 2);
  test.engine.addTrack({ id: "Other", chain: { ...other, track: "Other", modules: other.modules.filter((m) => m.type !== "publish") } }, 1);
  test.engine.midi([0xfa], 0, "DEV");
  test.step(20);
  assert.equal(test.deadline(), deadline);
  test.wake(deadline);
  const otherDeadline = 20 + 2000 / 127;
  assert.equal(test.deadline(), otherDeadline);
  test.wake(otherDeadline);
  assert.equal(test.deadline(), undefined);
  assert.equal(test.progress(), 0);
});

test("changing the MIDI route cancels an old Delay wake-up with the same wiring", () => {
  const test = rig();
  test.step(20);
  assert.equal(test.deadline(), deadline);
  // (another output is another route; a MIDI in added is not, it only lets go of its own keys)
  const withOutput = addModule(test.clock, "midi-out", test.clock.modules.length);
  const replacement = { ...withOutput, modules: withOutput.modules.map((m) => m.type === "midi-out" ? { ...m, device: "SYNTH" } : m) };
  test.engine.setChain("Swing", replacement);
  assert.equal(test.deadline(), undefined);
  test.engine.setChain("Swing", test.clock);
  test.periodic(40);
  assert.equal(test.progress(), -1, "restoring the route does not restore its old pulses");
});

test("stopping the engine host cancels periodic evaluations and detaches MIDI callbacks", async () => {
  const { startEngineHost } = await import("../../src/engine/hostcore.ts");
  const io: import("../../src/engine/hostcore.ts").HostIO = {
    connected: true, error: "", inputs: () => [], outputs: () => [],
    connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true,
  };
  let stopCount = 0;
  const host = startEngineHost({
    io, post() {}, now: () => 0, timeOrigin: 0,
    every: () => () => { stopCount++; },
  });
  assert.equal(typeof io.onMessage, "function");
  host.stop();
  assert.equal(stopCount, 1);
  assert.equal(io.onMessage, null);
  assert.equal(io.onPorts, null);
});

test("a Track that keeps failing does not make the wake-up timer spin: a wake-up that changed nothing is armed again no sooner than the next tick (10 ms)", () => {
  let now = 0;
  let timer: { at: number; run(): void } | undefined;
  const engine = new Engine({ sendTo: () => false }, { sent() {}, received() {}, learned() {}, error() {}, clock() {} } as never, () => now,
    (run, ms) => { timer = { at: now + ms, run }; return () => { timer = undefined; }; });
  let c = { ...emptyChain(), track: "T" };
  for (const type of ["clock", "div", "delay"]) c = addModule(c, type, c.modules.length);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setKnob(setConn(c, "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", "div", 1);
  c = setKnob(setConn(c, "delay", { slot: "in 1" }, { module: "div", out: "clk" }), "delay", "delay", 1);
  c = setConn(c, "delay", { slot: "bpm" }, "none");
  engine.setTracks([{ id: "T", chain: c }]);
  engine.midi([0xfa], 0, "DEV");
  now = 20;
  engine.tick(20);
  engine.midi([0xf8], 20, "DEV");
  assert.ok(timer, "a delayed event arms a wake-up");
  const t = (engine as unknown as { tracks: { path: { frame(): never; tick(): never } }[] }).tracks[0];
  t.path.frame = () => { throw new Error("boom"); };
  t.path.tick = () => { throw new Error("boom"); };
  now = 40;
  let wakes = 0;
  // in 100 ms of the clock the timer wakes a few times at once (what events due at the same moment need), then once a tick: about 15, not without end
  while (timer && now <= 140 && wakes < 1000) {
    const task = timer;
    timer = undefined;
    now = Math.max(now, task.at);
    task.run();
    wakes++;
  }
  assert.ok(wakes <= 20, `wake-ups in 100 ms: ${wakes}`);
});
