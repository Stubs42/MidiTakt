import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { from7, SIGNAL_MAX, type Signal } from "../../src/platform/signal.ts";
import { addIndexPair, removeIndexPair } from "../../src/modules/index/ops.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

function patch() {
  let chain = { ...addModule(emptyChain(), "delay", 0), published: ["Input", "Control", "Tempo", "Knob"] };
  chain = setConn(chain, "delay", { slot: "in 1" }, { bus: "Input" });
  return chain;
}

function player(chain: Chain) {
  let now = 0;
  const path = new LivePath(() => now);
  const route = liveRouteOf(chain)!;
  return (time: number, buses: Record<string, Signal>) => {
    now = time;
    path.buses = Stream.from(buses);
    path.tick(route, time);
    const out = path.liveContext().stream?.read(handleOf("delay.out 1"));
    path.endFrame();
    return out;
  };
}

test("Delay copies each voice on its own schedule and repeats the last control value", () => {
  const chain = setConn(patch(), "delay", { slot: "delays" }, { bus: "Control" });
  const tick = player(chain);
  const controls = [0, from7(127)];
  assert.deepEqual(tick(0, { Input: [5, 6, 7], Control: controls }), [5]);
  assert.deepEqual(tick(100, { Input: [0, 0], Control: controls }), [0]);
  assert.deepEqual(tick(999, { Input: [0, 0], Control: controls }), [0]);
  assert.deepEqual(tick(1000, { Input: [0, 0], Control: controls }), [0, 6, 7]);
  assert.deepEqual(tick(1100, { Input: [0, 0], Control: controls }), [0, 0]);
});

test("Delay uses the connected knob with an empty control list and scales to a sixteenth", () => {
  let chain = setConn(patch(), "delay", { slot: "bpm" }, { bus: "Tempo" });
  chain = setConn(chain, "delay", { slot: "delays" }, { bus: "Control" });
  chain = setConn(setKnob(chain, "delay", "delay", 1), "delay", { knob: "delay" }, { bus: "Knob" });
  const tick = player(chain);
  const tempo = SIGNAL_MAX; // 300 BPM is 50 ms per sixteenth
  assert.deepEqual(tick(0, { Input: [1, 2], Tempo: [tempo], Control: [], Knob: [from7(127), 0] }), []);
  assert.deepEqual(tick(49, { Input: [1, 2], Tempo: [tempo], Control: [] }), []);
  assert.deepEqual(tick(50, { Input: [1, 2], Tempo: [tempo], Control: [] }), [1, 2]);
});

test("an event input copies repeated tick values exactly once", () => {
  const chain = { ...setKnob(patch(), "delay", "delay", 127), publishedTypes: { Input: "event" as const } };
  const tick = player(chain);
  assert.deepEqual(tick(0, { Input: [SIGNAL_MAX] }), []);
  assert.deepEqual(tick(20, { Input: [SIGNAL_MAX] }), []);
  assert.deepEqual(tick(1000, { Input: [] }), [SIGNAL_MAX]);
  assert.deepEqual(tick(1001, { Input: [] }), []);
  assert.deepEqual(tick(1020, { Input: [] }), [SIGNAL_MAX]);
});

test("Delay keeps the first pair, caps the count at four, and loads saved pairs", () => {
  let chain = patch();
  for (let i = 0; i < 3; i++) chain = addIndexPair(chain, "delay");
  assert.equal(addIndexPair(chain, "delay"), chain);
  assert.equal(removeIndexPair(chain, "delay", 0), chain);
  const module = upgradeChain(removeIndexPair(chain, "delay", 1)).modules[0];
  assert.deepEqual(module.inputs.map((slot) => slot.name), ["in 1", "in 3", "in 4", "delays", "bpm"]);
  assert.deepEqual(module.outputs, ["out 1", "out 3", "out 4"]);
});

test("a shorter delay on a release preserves the gate-high and gate-low transitions", () => {
  const chain = setConn(patch(), "delay", { slot: "delays" }, { bus: "Control" });
  const tick = player(chain);
  assert.deepEqual(tick(0, { Input: [SIGNAL_MAX], Control: [from7(127)] }), []);
  assert.deepEqual(tick(20, { Input: [0], Control: [0] }), []);
  assert.deepEqual(tick(1000, { Input: [0], Control: [0] }), [SIGNAL_MAX]);
  assert.deepEqual(tick(1001, { Input: [0], Control: [0] }), [0]);
});

test("Delay keeps near-coincident steps separate when swing drops from 99% to zero", () => {
  let chain: Chain = { ...patch(), publishedTypes: { Input: "event" } };
  chain = setConn(chain, "delay", { slot: "bpm" }, { bus: "Tempo" });
  chain = setConn(chain, "delay", { slot: "delays" }, { bus: "Control" });
  const tick = player(chain);
  const tempo = [Math.round(120 * SIGNAL_MAX / 300)];
  const step = [SIGNAL_MAX];
  assert.deepEqual(tick(125, { Input: step, Tempo: tempo, Control: [from7(126)] }), []);
  assert.deepEqual(tick(249.5, { Input: [], Tempo: tempo }), step);
  assert.deepEqual(tick(250, { Input: step, Tempo: tempo, Control: [0] }), []);
  assert.deepEqual(tick(260, { Input: [], Tempo: tempo }), step);
  assert.deepEqual(tick(270, { Input: [], Tempo: tempo }), []);
});

test("Delay preserves clock events from distinct input passes when their deadlines coincide", () => {
  const chain = { ...setKnob(patch(), "delay", "delay", 127), publishedTypes: { Input: "event" as const } };
  const c = setConn(chain, "delay", { slot: "delays" }, { bus: "Control" });
  const tick = player(c);
  const step = [SIGNAL_MAX];
  assert.deepEqual(tick(0, { Input: step }), []);
  assert.deepEqual(tick(1000, { Input: step, Control: [0] }), step);
  assert.deepEqual(tick(1010, { Input: [] }), []);
  assert.deepEqual(tick(1020, { Input: [] }), step);
  assert.deepEqual(tick(1030, { Input: [] }), []);
});

test("Delay preserves multiple simultaneous voices from the same input pass", () => {
  const chain = { ...patch(), publishedTypes: { Input: "event" as const } };
  assert.deepEqual(player(chain)(0, { Input: [SIGNAL_MAX, SIGNAL_MAX] }), [SIGNAL_MAX, SIGNAL_MAX]);
});

test("a low event signal does not schedule a Delay wake-up", () => {
  const chain = { ...setKnob(patch(), "delay", "delay", 1), publishedTypes: { Input: "event" as const } };
  const route = liveRouteOf(chain)!;
  const live = new LivePath(() => 20);
  live.buses = Stream.from({ Input: [0] });
  live.tick(route, 20);
  assert.equal(live.nextDeadline(route), undefined);
});

test("a sparse event list retains its active voice position", () => {
  const chain = { ...patch(), publishedTypes: { Input: "event" as const } };
  assert.deepEqual(player(chain)(0, { Input: [0, SIGNAL_MAX] }), [0, SIGNAL_MAX]);
});
