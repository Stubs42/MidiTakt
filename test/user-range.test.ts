import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveKnob, setChoice, setConn, setKnob, setUserRange, upgradeChain, withUserRange } from "../src/ui/strip.ts";
import type { Chain, Knob } from "../src/ui/strip.ts";
import { Stream } from "../src/engine/stream.ts";

// A knob with a range of its own: what the user gives, cut to the limits of the module; the drag, a cable, a scene all stay inside it.

const knobOf = (c: Chain, mod: string, id: string): Knob => c.modules.find((m) => m.id === mod)!.knobs.find((k) => k.id === id)!;

test("a range of its own is cut to the limits of the module; the value and the default are kept inside it; none gives the module's range again", () => {
  // the length of a Gate: 1 .. 16383 ms by the module (a long throw: the user wants 20 .. 400)
  let c = addModule(emptyChain(), "gate", 0);
  const hard = knobOf(c, "gate", "length");
  const limits: [number, number] = [hard.min, hard.max];
  c = setKnob(c, "gate", "length", 2000);
  c = setUserRange(c, "gate", "length", [400, 20], limits);
  let k = knobOf(c, "gate", "length");
  assert.deepEqual([k.min, k.max, k.userRange], [20, 400, [20, 400]], "the two numbers in either order");
  assert.equal(k.value, 400, "the value is kept inside");
  c = setUserRange(c, "gate", "length", [-50, 100000], limits);
  k = knobOf(c, "gate", "length");
  assert.deepEqual([k.min, k.max], limits, "what is outside the module's limits is cut off");
  c = setUserRange(c, "gate", "length", [100, 200], limits);
  c = setUserRange(c, "gate", "length", null, limits);
  k = knobOf(c, "gate", "length");
  assert.deepEqual([k.min, k.max, k.userRange], [hard.min, hard.max, undefined], "full range");
  assert.strictEqual(setUserRange(c, "gate", "length", [5, 5], limits), c, "an empty range changes nothing");
  // a range that lies wholly outside the limits leaves nothing: the module's range
  const off = withUserRange({ ...hard, userRange: [-10, -5] }, hard.min, hard.max);
  assert.deepEqual([off.min, off.max], limits);
});

test("a cable that sweeps a knob sweeps the range of its own; a load keeps the range", () => {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "gate", 1);
  c = setConn(c, "gate", { knob: "length" }, { module: "knobs", out: "knob 1" });
  const hard = knobOf(c, "gate", "length");
  c = setUserRange(c, "gate", "length", [20, 400], [hard.min, hard.max]);
  // (the cable adds to the knob, offset: the knob at the bottom of its range, the cable sweeps all of it)
  c = setKnob(c, "gate", "length", 20);
  const at = (v: number): number => liveKnob(c, 1, "length", { stream: Stream.from({ "knobs.knob 1": [v] }) });
  assert.equal(at(16383), 400, "the full cable is the top of the range");
  assert.equal(at(0), 20, "and nothing its bottom");
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c)));
  const k = knobOf(loaded, "gate", "length");
  assert.deepEqual([k.min, k.max, k.userRange], [20, 400, [20, 400]], "saved and loaded");
});

test("a knob whose range a choice says (the time of the Echo in 1/16 or 1/32) keeps the range of its own inside the limits of the choice", () => {
  let c = addModule(emptyChain(), "echo", 0);
  c = setUserRange(c, "echo", "time", [2, 100], [1, 64]);
  assert.deepEqual([knobOf(c, "echo", "time").min, knobOf(c, "echo", "time").max], [2, 64], "1/16: up to 64");
  c = setChoice(c, "echo", "stepunit", 1);
  assert.deepEqual([knobOf(c, "echo", "time").min, knobOf(c, "echo", "time").max], [2, 100], "1/32 goes up to 128: the range of its own fits now");
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual([knobOf(loaded, "echo", "time").min, knobOf(loaded, "echo", "time").max], [2, 100]);
});

test("a cable is clamped at the module's limits, not at the user range; the hand stays inside the user range; a load keeps it so", () => {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "gate", 1);
  c = setConn(c, "gate", { knob: "length" }, { module: "knobs", out: "knob 1" });
  const hard = knobOf(c, "gate", "length");
  c = setUserRange(c, "gate", "length", [20, 400], [hard.min, hard.max]);
  c = setKnob(c, "gate", "length", 300);
  const at = (cc: Chain, v: number): number => liveKnob(cc, 1, "length", { stream: Stream.from({ "knobs.knob 1": [v] }) });
  assert.equal(at(c, 16383), 680, "the knob at 300 and the full cable over the range of its own (380): past the top of the range");
  assert.equal(at(c, 0), 300);
  assert.equal(at(upgradeChain(JSON.parse(JSON.stringify(c))), 16383), 680, "saved and loaded");
  // the hand: inside the range of its own
  assert.equal(knobOf(setKnob(c, "gate", "length", 5000), "gate", "length").value, 400);
  // past the module's limits: clamped there
  let d = setUserRange(c, "gate", "length", null, [hard.min, hard.max]);
  d = setUserRange(d, "gate", "length", [hard.max - 1000, hard.max], [hard.min, hard.max]);
  d = setKnob(d, "gate", "length", hard.max);
  assert.equal(at(d, 16383), hard.max, "the module's top");
  // the range of its own taken away: no limits of its own left
  assert.equal(knobOf(setUserRange(c, "gate", "length", null, [hard.min, hard.max]), "gate", "length").limits, undefined);
});
