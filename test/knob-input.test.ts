import { test } from "node:test";
import assert from "node:assert/strict";
import { combine, inputScaleOf, knobOut, modeOf, readOf } from "../src/ui/chain.ts";

// one rule for every knob and number field: read (fraction | number) × scale × mode
const std = { min: 0, max: 100 };
const num = (mode: number) => ({ min: 0, max: 16383, input: { read: "number" as const, mode } });

test("a standard knob: the cable is a fraction of its range, added by the scale; a negative scale swings it around its middle (as always)", () => {
  assert.equal(readOf(std), "fraction");
  assert.equal(modeOf(std), 1, "offset");
  assert.equal(knobOut(std, 40, 1, 0.5), 90);
  assert.equal(knobOut(std, 40, 0, 0.5), 40);
  assert.equal(knobOut(std, 40, 1, -0.2), 60);
  assert.equal(knobOut(std, 40, 0, -0.2), 20);
  assert.equal(knobOut(std, 40, 0.5, -1), 40, "the middle of the cable changes nothing");
  assert.equal(knobOut(std, 40, 1, 0), 40, "a scale of 0: the cable is off");
  assert.equal(knobOut(std, 40, null, 1), 40, "nothing on the cable: the knob");
  // a 0..127 knob reads the high 7 bits: a controller of 100 is 100
  assert.equal(knobOut({ min: 0, max: 127 }, 0, (100 << 7) / 16383, 1), 100);
});

test("a knob whose cable alone is the value (a seed: number, ignore) is the number on the cable, whatever its own value", () => {
  const seed = num(0);
  assert.equal(knobOut(seed, 9000, 1234 / 16383, inputScaleOf(seed, false)), 1234);
  assert.equal(inputScaleOf(seed, false), 1, "a number is read in full");
});

test("a knob whose cable is a number with offset: the number and what the knob is above its lowest value", () => {
  const cyc = { min: 1, max: 16383, input: { read: "number" as const, mode: 1 } };
  assert.equal(knobOut(cyc, 1, 32 / 16383, 1), 32);
  assert.equal(knobOut(cyc, 5, 32 / 16383, 1), 36);
  assert.equal(knobOut(cyc, 1, 32 / 16383, 0.5), 16);
});

test("the modes work the same for a fraction and for a number", () => {
  // attenuate: the knob is a share of what comes in
  assert.equal(knobOut({ ...std, input: { read: "fraction", mode: 2 } }, 50, 1, 1), 50);
  assert.equal(knobOut(num(2), 8192, 1000 / 16383, 1), Math.round(1000 * 8192 / 16383));
  // relative: the knob in the middle of its range changes nothing
  assert.equal(knobOut({ ...std, input: { read: "fraction", mode: 3 } }, 50, 0.3, 1), 30);
  // center: the cable is a swing around the knob, its middle changes nothing
  assert.equal(knobOut({ ...std, input: { read: "fraction", mode: 4 } }, 40, 0.5, 1), 40);
  assert.equal(combine(std, 0, 70, 10, "fraction"), 70, "ignore: what comes in alone");
});
