import assert from "node:assert/strict";
import { Stream } from "../../src/engine/stream.ts";
import { test } from "node:test";
import { LivePath } from "../../src/platform/live.ts";
import { from7, SIGNAL_MAX } from "../../src/platform/signal.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Signal } from "../../src/platform/signal.ts";

const buses = ["g", "p", "v", "d"];
function patch() {
  let chain = addModule({ ...emptyChain(), published: buses }, "humanizer", 0);
  for (const [index, slot] of ["gate", "pitch", "velocity", "delay"].entries())
    chain = setConn(chain, "humanizer", { slot }, { bus: buses[index] });
  return chain;
}

function runner(chain = patch()) {
  let now = 0;
  const path = new LivePath(() => now);
  const frame = (at: number, voices?: Record<string, Signal>, localOnly = false) => {
    now = at;
    if (voices) path.buses = Stream.from(voices);
    path.frame(liveRouteOf(chain), now, localOnly);
    const values = path.liveContext().stream?.record()!;
    return ["gate", "pitch", "velocity"].map((slot) => values[`humanizer.${slot}`]);
  };
  return { frame, deadline: () => path.nextDeadline(liveRouteOf(chain)),
    rewire: (next: typeof chain) => { chain = next; } };
}

test("Humanizer latches a separate groove delay and velocity per hit, preserving its duration", (t) => {
  const random = [0, 0, 0.999, 0.999];
  const draw = t.mock.method(Math, "random", () => random.shift() ?? 0.5);
  const run = runner(setKnob(setKnob(patch(), "humanizer", "timing", 5), "humanizer", "velocity", 5));
  run.frame(0, { g: [], p: [], v: [], d: [] });
  run.frame(10, { g: [SIGNAL_MAX, SIGNAL_MAX], p: [from7(36), from7(42)], v: [from7(40), from7(80)], d: [from7(12)] });
  assert.equal(run.deadline(), 17);
  assert.deepEqual(run.frame(17), [[SIGNAL_MAX], [from7(36)], [from7(35)]]);
  run.frame(19, { g: [0, 0], p: [from7(99)], v: [from7(100)], d: [0] });
  assert.deepEqual(run.frame(26)[0], []);
  assert.deepEqual(run.frame(27), [[0, SIGNAL_MAX], [0, from7(42)], [0, from7(85)]]);
  assert.deepEqual(run.frame(36)[0], []);
  assert.equal(draw.mock.callCount(), 4, "note-off never draws a second variation");
});

test("Humanizer can introduce delay without a groove, and a local edit cannot consume a pending hit", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const run = runner(setKnob(setKnob(patch(), "humanizer", "timing", 5), "humanizer", "velocity", 20));
  run.frame(0, { g: [SIGNAL_MAX], p: [from7(60)], v: [from7(120)] });
  assert.equal(run.deadline(), 5);
  assert.deepEqual(run.frame(5, undefined, true)[0], []);
  assert.deepEqual(run.frame(5), [[SIGNAL_MAX], [from7(60)], [from7(127)]]);
  run.frame(8, { g: [0], p: [], v: [] });
  assert.equal(run.deadline(), 13);
  assert.deepEqual(run.frame(13)[0], []);
});

test("Humanizer drops queued notes when their input is disconnected", () => {
  const chain = patch();
  const run = runner(chain);
  run.frame(0, { g: [SIGNAL_MAX], p: [from7(60)], v: [from7(64)], d: [from7(12)] });
  assert.equal(run.deadline(), 12);
  run.rewire(setConn(chain, "humanizer", { slot: "gate" }, "none"));
  assert.equal(run.deadline(), undefined);
  assert.deepEqual(run.frame(12)[0], []);
});

test("Humanizer sends both note edges at their millisecond deadlines through MIDI Out", async () => {
  const { Engine } = await import("../../src/engine/engine.ts");
  let now = 0;
  let wake: { at: number; run(): void } | undefined;
  const sent: { at: number; bytes: number[] }[] = [];
  const engine = new Engine({ sendTo: (_port, bytes) => { sent.push({ at: now, bytes: [...bytes] }); return true; } },
    { sent() {}, received() {}, learned() {}, clock() {}, error: (_track, error) => assert.fail(error) },
    () => now, (run, delay) => {
      const task = { at: now + delay, run };
      wake = task;
      return () => { if (wake === task) wake = undefined; };
    });
  let chain = emptyChain();
  for (const type of ["midi-in", "math", "humanizer", "midi-out"]) chain = addModule(chain, type, chain.modules.length);
  chain = { ...chain, modules: chain.modules.map((m) => m.type === "midi-in" ? { ...m, device: "In" }
    : m.type === "midi-out" ? { ...m, device: "Out" } : m) };
  chain = setKnob(setKnob(chain, "math", "a", from7(5)), "math", "b", 1);
  chain = setConn(chain, "humanizer", { slot: "delay" }, { module: "math", out: "r1" });
  engine.addTrack({ id: "Track", chain }, 0);
  engine.tick(0);
  now = 1;
  engine.midi([0x90, 60, 96], now, "In");
  assert.equal(wake?.at, 6);
  now = 3;
  engine.midi([0x80, 60, 0], now, "In");
  assert.deepEqual(sent, []);
  const fire = (at: number): void => {
    assert.equal(wake?.at, at);
    const task = wake!;
    wake = undefined;
    now = at;
    task.run();
  };
  fire(6);
  fire(8);
  assert.deepEqual(sent, [{ at: 6, bytes: [0x90, 60, 96] }, { at: 8, bytes: [0x80, 60, 0] }]);
});
