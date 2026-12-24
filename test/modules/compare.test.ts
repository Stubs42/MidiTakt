import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { compareAll } from "../../src/modules/compare/live.ts";
import { COMPARE_OUTPUTS } from "../../src/modules/compare/definition.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("compare: the five comparisons", () => {
  assert.deepEqual(compareAll(1, 2), [true, true, false, false, false]);
  assert.deepEqual(compareAll(2, 2), [false, true, true, true, false]);
  assert.deepEqual(compareAll(3, 2), [false, false, false, true, true]);
});

test("compare: no input slots, the knobs a and b, five gate outputs", () => {
  const m = addModule(emptyChain(), "compare", 0).modules[0];
  assert.deepEqual(m.inputs, []);
  assert.deepEqual(m.knobs.map((k) => k.id), ["a", "b"]);
  assert.deepEqual(m.outputs, [...COMPARE_OUTPUTS]);
  assert.ok(COMPARE_OUTPUTS.every((o) => m.outTypes?.[o] === "gate"));
});

const outs = (live: LivePath, id: string): number[] => COMPARE_OUTPUTS.map((o) => live.liveContext().stream?.read(handleOf(`${id}.${o}`))?.[0] ?? -1);

test("compare: the knobs, and a cable on a knob is the number on it", () => {
  let c = addModule(addModule(emptyChain(), "math", 0), "compare", 1);
  const [math, cmp] = c.modules.map((m) => m.id);
  c = setKnob(setKnob(c, cmp, "a", 100), cmp, "b", 200);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  assert.deepEqual(outs(live, cmp), [SIGNAL_MAX, SIGNAL_MAX, 0, 0, 0], "100 < 200");
  // Math makes 200 (a × b, its first operation); on the knob `a` it is 200 itself: equal
  c = setKnob(setKnob(c, math, "a", 200), math, "b", 1);
  c = setConn(c, cmp, { knob: "a" }, { module: math, out: "r1" });
  route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  assert.equal(live.liveContext().stream?.read(handleOf(`${math}.r1`))?.[0], 200);
  assert.deepEqual(outs(live, cmp), [0, SIGNAL_MAX, SIGNAL_MAX, SIGNAL_MAX, 0], "200 == 200");
});
