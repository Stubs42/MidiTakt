import { test } from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_LENGTH_MAX, SIGNAL_MAX, fraction, from7, noteOf, one, pitchOf, to7 } from "../src/platform/signal.ts";

test("a signal is a list of 14 bit values; a 7 bit number is a whole step of 128 (the high 7 bits), and comes back as the same 7 bit number", () => {
  assert.equal(SIGNAL_MAX, 16383);
  assert.equal(SIGNAL_LENGTH_MAX, 16);
  assert.deepEqual(one(5), [5]);
  assert.equal(from7(127), 16256);
  assert.equal(from7(0), 0);
  assert.equal(from7(64), 8192);
  for (let v = 0; v <= 127; v++) assert.equal(to7(from7(v)), v, `7 bit ${v}`);
  // out of range is clamped
  assert.equal(from7(300), 16256);
  assert.equal(to7(99999), 127);
});

test("a pitch is the note number on the 14 bit scale: all 128 notes come back, a value in between is the note of its high 7 bits", () => {
  for (let n = 0; n <= 127; n++) assert.equal(noteOf(pitchOf(n)), n, `note ${n}`);
  assert.equal(noteOf(0), 0);
  assert.equal(noteOf(16383), 127);
  // a note is 128 values wide: the low 7 bits do not change it
  assert.equal(noteOf(pitchOf(60) + 127), 60);
  assert.equal(noteOf(pitchOf(60) + 128), 61);
});

test("the fraction of a value is its place in the range, null for nothing", () => {
  assert.equal(fraction([0]), 0);
  assert.equal(fraction([16383]), 1);
  assert.ok(Math.abs((fraction([8192]) as number) - 0.5) < 0.001);
  assert.equal(fraction([1, 16383], 1), 1, "the second value of a list");
  assert.equal(fraction([]), null);
  assert.equal(fraction(null), null);
  assert.equal(fraction([5], 3), null, "a place that is not there");
});
