import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { addConcatInput, concatInputs, removeConcatInput } from "../../src/modules/concat/ops.ts";
import { noteOf } from "../../src/platform/signal.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("concat: two inputs to begin with, up to twelve, never fewer than two; the output is `out`", () => {
  let c = addModule(emptyChain(), "concat", 0);
  const id = c.modules[0].id;
  assert.deepEqual(concatInputs(c, id).map((s) => s.name), ["in 1", "in 2"]);
  assert.deepEqual(c.modules[0].outputs, ["out"]);
  for (let i = 0; i < 12; i++) c = addConcatInput(c, id);
  assert.equal(concatInputs(c, id).length, 12, "twelve at most");
  c = removeConcatInput(c, id, "in 5");
  assert.equal(concatInputs(c, id).length, 11);
  c = addConcatInput(c, id);
  assert.deepEqual(concatInputs(c, id).map((s) => s.name).slice(0, 6), ["in 1", "in 2", "in 3", "in 4", "in 5", "in 6"], "the lowest free number is used again");
  let two = addModule(emptyChain(), "concat", 0);
  two = removeConcatInput(two, two.modules[0].id, "in 1");
  assert.equal(concatInputs(two, two.modules[0].id).length, 2, "the least is two");
});

test("concat: the lists of its inputs are joined in the order of the inputs; an input that is not connected adds nothing", () => {
  // three Math modules make one number each; the numbers are joined
  let c = addModule(addModule(addModule(addModule(emptyChain(), "math", 0), "math", 1), "math", 2), "concat", 3);
  const ids = c.modules.map((m) => m.id);
  const sources = ids.slice(0, 3);
  const joined = ids[3];
  sources.forEach((id, i) => { c = setKnob(setKnob(c, id, "a", 10 * (i + 1)), id, "b", 1); });
  c = addConcatInput(c, joined);
  sources.forEach((id, i) => { c = setConn(c, joined, { slot: `in ${i + 1}` }, { module: id, out: "r1" }); });
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${joined}.out`)), [10, 20, 30], "in 1, in 2, in 3 one after the other; in 4 is not connected and adds nothing");
});

test("concat: the pitches of two Scale modules (each keyboard in its own octave) go through as one list: the first module, then the second", () => {
  let c = addModule(addModule(addModule(emptyChain(), "scale", 0), "scale", 1), "concat", 2);
  const [s1, s2, joined] = c.modules.map((m) => m.id);
  c = setKnob(setKnob(c, s1, "octave", 1), s2, "octave", 2);
  c = setConn(setConn(c, joined, { slot: "in 1" }, { module: s1, out: "pitch" }), joined, { slot: "in 2" }, { module: s2, out: "pitch" });
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const v = live.liveContext().stream?.record() ?? {};
  const first = (v[`${s1}.pitch`] ?? []).map(noteOf);
  const second = (v[`${s2}.pitch`] ?? []).map(noteOf);
  assert.ok(first.length > 0 && second.length > 0);
  assert.ok(Math.max(...first) < Math.min(...second), "the second keyboard is an octave higher");
  assert.deepEqual((v[`${joined}.out`] ?? []).map(noteOf), [...first, ...second]);
});
