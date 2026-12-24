import { test } from "node:test";
import assert from "node:assert/strict";
import { cMajorDegrees, classesOf, matchingDegrees, rootOf, transpose } from "../../src/modules/transposer/core.ts";

const major = classesOf([60, 62, 64, 65, 67, 69, 71]);
const aMinor = classesOf([57, 59, 60, 62, 64, 65, 67]);

test("transposer: plain semitones fold back into 0..127 by octaves", () => {
  assert.equal(transpose(0, major, 60, 5), 65);
  assert.equal(transpose(0, major, 120, 12), 120);
  assert.equal(transpose(0, major, 3, -5), 10);
});

test("transposer: in scale shifts by semitones, then goes down into the scale", () => {
  assert.equal(transpose(1, major, 60, 1), 60); // C#4 is not in C major: down to C4
  assert.equal(transpose(1, major, 60, 3), 62); // D#4 -> D4
  assert.equal(transpose(1, major, 60, -1), 59);
});

test("transposer: degrees move along the scale over octaves", () => {
  assert.equal(transpose(2, major, 60, 1), 62);
  assert.equal(transpose(2, major, 60, 7), 72);
  assert.equal(transpose(2, major, 60, -1), 59);
  assert.equal(transpose(2, major, 60, -14), 36);
  assert.equal(transpose(2, major, 61, 1), 62); // C#4 snaps down to C4, then one degree up
  assert.equal(transpose(2, classesOf([]), 60, 3), 63); // no scale: semitones
});

test("transposer: pitch C major - C4 is 0, black keys round down, below C4 negative", () => {
  assert.deepEqual([60, 62, 64, 65, 67, 69, 71, 72, 61, 59, 48].map(cMajorDegrees), [0, 1, 2, 3, 4, 5, 6, 7, 0, -1, -7]);
});

test("transposer: pitch matching with zero at the root note (its own octave)", () => {
  const minor = classesOf([57, 59, 60, 62, 64, 65, 67]);
  assert.equal(matchingDegrees(minor, 9, 57, 57), 0); // A3 is zero when the root note is A3
  assert.equal(matchingDegrees(minor, 9, 69, 57), 7);
  assert.equal(matchingDegrees(minor, 9, 69), 0); // as before: A4
});

test("transposer: pitch matching counts from the root in the octave from C4 up", () => {
  assert.equal(rootOf([57, 59, 60]), 9);
  assert.equal(matchingDegrees(aMinor, 9, 69), 0); // A4
  assert.equal(matchingDegrees(aMinor, 9, 72), 2); // C5
  assert.equal(matchingDegrees(aMinor, 9, 81), 7); // A5
  assert.equal(matchingDegrees(aMinor, 9, 57), -7); // A3
  assert.equal(matchingDegrees(major, 0, 62), 1); // C major, D4
  assert.equal(matchingDegrees(major, 0, 61), 0); // C#4 quantized down
});
