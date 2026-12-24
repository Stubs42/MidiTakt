import assert from "node:assert/strict";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { test } from "node:test";
import { addModule, emptyChain, setConn, setModuleWidth, upgradeChain } from "../../src/ui/strip.ts";
import { onBuses } from "../buses.ts";

test("Osc is registered with one unconnected input and a resizable plot", () => {
  const chain = addModule(emptyChain(), "osc", 0);
  const mod = chain.modules[0];
  assert.equal(mod?.title, "Osc");
  assert.deepEqual(mod.inputs.map(({ name, conn }) => [name, conn]), [["in 1", "none"]]);
  assert.deepEqual(mod.outputs, []);
  assert.equal(mod.layout?.find((item) => item.grow)?.span?.[0], 3, "it comes up 3 columns wide");
  assert.equal(setModuleWidth(chain, mod.id, 0).modules[0].width, 1);
  assert.equal(setModuleWidth(chain, mod.id, 12).modules[0].width, 12);
  assert.equal(mod.tables?.scroll?.[0], 1);
  assert.deepEqual(upgradeChain(JSON.parse(JSON.stringify(chain))).modules[0].tables, mod.tables);
});

test("Osc capture retains only changed voices and latches between-tick pulses", async () => {
  const { OscCapture } = await import("../../src/modules/osc/live.ts");
  const capture = new OscCapture();
  const signal = (voices: number[], step: number[] = []) => [
    { slot: "in 1", source: "value", signal: voices, event: false },
    { slot: "in 2", source: "event", signal: step, event: true },
  ];
  capture.observe(0, signal([0, 50]), true);
  capture.observe(3, signal([0, 50], [16383]), false);
  capture.observe(4, signal([0, 50]), false);
  capture.observe(10, signal([0, 50]), true);
  capture.observe(13, signal([0, 60], [16383]), false);
  capture.observe(20, signal([0, 60]), true);
  capture.observe(30, signal([0, 60]), true);
  const view = capture.view();
  assert.deepEqual(view.frames.flatMap((f) => f.marks.map((mark) => [f.at, mark.value])), [[10, 16383], [20, 16383]]);
  assert.deepEqual(view.frames.flatMap((f) => f.changes.map((change) => [change.voice, change.value])), [[0, 0], [1, 50], [1, 60]]);
  for (let time = 40; time <= 1040; time += 10) capture.observe(time, signal([0, 60]), true);
  const steady = capture.view();
  // (the frames are a ring: the newest is the one with the highest number)
  assert.equal([...steady.frames].sort((a, b) => a.seq - b.seq).at(-1)?.at, 1040);
  assert.ok(steady.frames.length <= 12);
  assert.ok(steady.frames.every((frame) => !frame.changes.length && !frame.marks.length));
  assert.deepEqual(steady.baseline.map((change) => change.value), [0, 60]);
  assert.deepEqual(capture.view(), steady);
});

test("Osc history keeps held values through time eviction and breaks across missing transport", async () => {
  const { OscHistory, traceHue, visibleMs, traceHeight } = await import("../../src/modules/osc/history.ts");
  const history = new OscHistory();
  const point = { slot: "in 1", source: "0:test", voice: 0, value: 80 };
  const frame = (at: number, changes = [point]) => ({ at, seq: at / 10, changes, marks: [] });
  history.accept({ epoch: "test", baseline: [], frames: [frame(10)] });
  for (let at = 20; at <= 48020; at += 10) history.accept({ epoch: "test", baseline: [point], frames: [frame(at, [])] });
  const segments: number[][] = [];
  history.scan(48000, (_point, _value, a, b) => segments.push([a, b]), () => {});
  assert.deepEqual(segments, [[48000, 48020]]);
  assert.equal(history.size, 0);
  history.accept({ epoch: "test", baseline: [point], frames: [frame(48500, []), frame(48510, [])] });
  const afterGap: number[][] = [];
  history.scan(48000, (_point, _value, a, b) => afterGap.push([a, b]), () => {});
  assert.deepEqual(afterGap, [[48000, 48030], [48500, 48510]]);
  assert.equal(traceHue(350, 1, 1), 127.5);
  assert.equal(traceHue(350, 1, 2), 350);
  assert.equal(visibleMs(1, 200), 2000);
  assert.equal(visibleMs(1, 400), 4000);
  assert.equal(traceHeight(0, 0, 100), 0);
  // offset first, then zoom around the middle: the offset moves the signal, the scale zooms into the middle of the display
  assert.equal(traceHeight(16383, 50, 200), 2.5);
  assert.equal(traceHeight(16383 / 4, 25, 200), 0.5, "an offset of 25 % brings a quarter of the range to the middle, and the zoom keeps it there");
  assert.equal(traceHeight(16383 / 2, 10, 300), 0.8);
});

test("Osc input settings persist and a reused slot gets a fresh trace identity", async () => {
  const { addOscInput, removeOscInput, oscTrace, setOscTrace, setOscScrollStep } = await import("../../src/modules/osc/ops.ts");
  let chain = addModule(addModule(emptyChain(), "knobs", 0), "osc", 1);
  chain = addOscInput(addOscInput(chain, "osc"), "osc");
  chain = setOscTrace(chain, "osc", "in 2", { hue: 30, offset: 20, scale: 50 });
  chain = setOscTrace(chain, "osc", "in 3", { hue: 60, offset: -20, scale: 200 });
  chain = setConn(chain, "osc", { slot: "in 3" }, { module: "knobs", out: "knob 1" });
  const old = chain.modules[1].tables?.token?.[1];
  chain = addOscInput(removeOscInput(chain, "osc", "in 2"), "osc");
  chain = upgradeChain(JSON.parse(JSON.stringify(setOscScrollStep(chain, "osc", 0.25))));
  const m = chain.modules[1];
  assert.deepEqual(m.inputs.map((slot) => slot.name), ["in 1", "in 3", "in 2"]);
  assert.deepEqual(m.inputs[1].conn, { module: "knobs", out: "knob 1" });
  assert.deepEqual(oscTrace(m, "in 3"), { hue: 60, offset: -20, scale: 200 });
  assert.equal(oscTrace(m, "in 2").offset, 0);
  assert.equal(oscTrace(m, "in 2").scale, 100);
  assert.notEqual(m.tables?.token?.[1], old);
  assert.equal(m.tables?.scroll?.[0], 0.25);
  for (let i = 0; i < 10; i++) chain = addOscInput(chain, "osc");
  assert.equal(chain.modules[1].inputs.length, 8);
  for (const input of chain.modules[1].inputs) chain = removeOscInput(chain, "osc", input.name);
  assert.equal(chain.modules[1].inputs.length, 1);
});

test("the live Osc node records a value list and an event carried on a bus", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { liveRouteOf } = await import("../../src/ui/strip.ts");
  const { addOscInput } = await import("../../src/modules/osc/ops.ts");
  const shape = addOscInput(addModule(emptyChain(), "osc", 0), "osc");
  const chain = { ...shape, publishedTypes: { Value: "value" as const, Pulse: "event" as const }, published: ["Value", "Pulse"] };
  const routed = setConn(setConn(chain, "osc", { slot: "in 1" }, { bus: "Value" }), "osc", { slot: "in 2" }, { bus: "Pulse" });
  const route = liveRouteOf(routed)!;
  let now = 0;
  const live = new LivePath(() => now);
  const buses = { Value: [0, 123], Pulse: [] as number[] };
  live.buses = Stream.from(buses);
  live.restart(route);
  live.tick(route, now);
  now = 3;
  onBuses(live).publish(handleOf("Pulse"), [16383]);
  live.frame(route);
  now = 4;
  onBuses(live).publish(handleOf("Pulse"), []);
  live.frame(route);
  now = 10;
  live.tick(route, now);
  const view = live.stageView("osc") as import("../../src/modules/osc/live.ts").OscViewState;
  assert.deepEqual(view.frames[0].changes.map((point) => point.value), [0, 123]);
  assert.deepEqual(view.frames[1].marks.map((point) => point.value), [16383]);
});

test("Osc keeps every periodic capture when a healthy timer jitters around 10 ms boundaries", async () => {
  const { OscCapture } = await import("../../src/modules/osc/live.ts");
  const capture = new OscCapture();
  for (const at of [0, 9, 20, 29, 40]) {
    capture.observe(at, [{ slot: "in 1", source: "value", signal: [100], event: false }], true);
  }
  const view = capture.view();
  assert.deepEqual(view.frames.map((frame) => frame.at), [0, 9, 20, 29, 40]);
  assert.equal(view.frames.flatMap((frame) => frame.changes).length, 1);
  capture.observe(100, [{ slot: "in 1", source: "value", signal: [100], event: false }], true);
  assert.equal(capture.view().frames.at(-1)?.gap, true);
});

test("removing and re-adding the entire Osc module starts a fresh capture", async () => {
  const { Engine } = await import("../../src/engine/engine.ts");
  const shape = addModule(emptyChain(), "osc", 0);
  let now = 0;
  const engine = new Engine({ sendTo: () => false }, {
    sent() {}, received() {}, learned() {}, error() {}, clock() {},
  }, () => now);
  engine.setTracks([{ id: "Overview", chain: shape }]);
  engine.tick(now);
  const before = engine.stageView("Overview", "osc") as import("../../src/modules/osc/live.ts").OscViewState;
  engine.setChain("Overview", { ...shape, modules: [] });
  engine.setChain("Overview", shape);
  now = 10;
  engine.tick(now);
  const after = engine.stageView("Overview", "osc") as import("../../src/modules/osc/live.ts").OscViewState;
  assert.notEqual(before.epoch, after.epoch);
});

test("Osc reads through a thru slot and draws the upstream gate as a held value", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { liveRouteOf } = await import("../../src/ui/strip.ts");
  let chain = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1), "osc", 2);
  chain = setConn(chain, "funcgen", { slot: "step" }, { module: "midi-in", out: "gate" });
  chain = setConn(chain, "osc", { slot: "in 1" }, { module: "funcgen", out: "step" });
  const route = liveRouteOf(chain)!;
  let now = 0;
  const live = new LivePath(() => now);
  live.restart(route);
  live.handle(route, [0x90, 60, 100]);
  live.endFrame();
  now = 10;
  live.tick(route, now);
  const state = live.stageView("osc") as import("../../src/modules/osc/live.ts").OscViewState;
  assert.deepEqual(state.frames[0].changes.map((point) => point.value), [16383]);
  assert.deepEqual(state.frames[0].marks, []);
});

test("Osc can inspect signals after MIDI out without disabling the track", async () => {
  const { liveRouteProblem } = await import("../../src/ui/strip.ts");
  const chain = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "osc", 2);
  assert.equal(liveRouteProblem(chain), null);
});

test("Osc keeps 48 seconds when all voices on eight 16-voice inputs keep changing", async () => {
  const { OscHistory } = await import("../../src/modules/osc/history.ts");
  const history = new OscHistory();
  const changes = Array.from({ length: 128 }, (_, i) => ({
    slot: `in ${Math.floor(i / 16) + 1}`, voice: i % 16, source: "input", value: 10,
  }));
  for (let seq = 1; seq <= 4801; seq++) {
    history.accept({ epoch: "dense", baseline: [], frames: [{ at: seq * 10, seq, changes, marks: [] }] });
  }
  assert.equal(history.size, 4801);
});

test("an Osc scan of the visible window starts near it (a checkpoint), not at the start of the 48 s history, and draws the same", async () => {
  const { OscHistory } = await import("../../src/modules/osc/history.ts");
  const h = new OscHistory();
  let v = 0;
  for (let seq = 1; seq <= 4800; seq++) {
    const changes = Array.from({ length: 16 }, (_x, i) => ({ slot: `in ${Math.floor(i / 2) + 1}`, voice: i % 2, source: "1:x", value: (v += 37) % 16000 }));
    h.accept({ epoch: "e", baseline: [], frames: [{ at: seq * 10, seq, changes, marks: seq % 50 === 0 ? [{ slot: "in 1", voice: 0, source: "1:x", value: 100 }] : [] }] });
  }
  const from = 48000 - 640;
  const seen = (all: boolean) => {
    const out: string[] = [];
    h.scan(from, (p, next, a, b) => out.push(`${p.slot}|${p.voice}|${p.value}|${next}|${a}|${b}`), (p, at) => out.push(`m${p.slot}|${at}`), all);
    return out;
  };
  const near = seen(false);
  const visited = h.visited;
  assert.deepEqual(near, seen(true), "the same segments as a scan from the start");
  assert.ok(visited <= 64 + 110, `entries visited: ${visited}`);
});

test("an Osc input without a colour of its own takes its source's colour (the output's, else the module's); one picked stays", async () => {
  const { oscTrace, setOscTrace } = await import("../../src/modules/osc/ops.ts");
  let c = addModule(emptyChain(), "osc", 0);
  const m = () => c.modules[0];
  const other = (m().hue + 120) % 360;
  assert.equal(oscTrace(m(), "in 1", other).hue, other, "the source's hue");
  assert.equal(oscTrace(m(), "in 1", null).hue, oscTrace(m(), "in 1").hue, "no source: as before");
  c = setOscTrace(c, m().id, "in 1", { hue: 30 });
  assert.equal(oscTrace(m(), "in 1", other).hue, 30, "a colour picked by hand stays");
});
