// Step conditions: the 14-bit condition value of a Sequencer condition lane,
// its truth on a pass, its name and the two stacked characters the page draws.

import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeCondition, decodeCondition, conditionTrue, conditionName, conditionChars, togglePass, type ConditionInputs } from "../../src/modules/sequencer/conditions.ts";

test("decode and encode: the bits of a condition", () => {
  const v = encodeCondition({ kind: 1, length: 8, passes: 0b110001 });
  assert.equal(v, (1 << 11) | (7 << 8) | 0b110001);
  assert.deepEqual(decodeCondition(v), { kind: 1, length: 8, passes: 0b110001 });
  assert.equal(encodeCondition({ kind: 2, length: 5, passes: 3 }), 2 << 11);
  assert.deepEqual(decodeCondition(0), { kind: 0, length: 1, passes: 0 });
});
test("step select: pass (pass−1) mod length; bits past the length are ignored; no bits never plays", () => {
  const v = encodeCondition({ kind: 1, length: 8, passes: 0b110001 }); // 1,5,6:8
  assert.deepEqual([1, 2, 5, 6, 8, 9, 13].map((pass) => conditionTrue(v, { pass, fill: false, pre: null })), [true, false, true, true, false, true, true]);
  const short = encodeCondition({ kind: 1, length: 2, passes: 0b100 }); // only a bit past the length
  assert.equal(conditionTrue(short, { pass: 3, fill: false, pre: null }), false);
});
test("fill, pre, first and their negations; pre unknown makes both true", () => {
  const at = (kind: number, i: Partial<ConditionInputs>) => conditionTrue(encodeCondition({ kind, length: 1, passes: 0 }), { pass: 1, fill: false, pre: null, ...i });
  assert.deepEqual([at(2, { fill: true }), at(2, {}), at(3, {}), at(3, { fill: true })], [true, false, true, false]);
  assert.deepEqual([at(4, { pre: true }), at(4, { pre: false }), at(5, { pre: false }), at(4, {}), at(5, {})], [true, false, true, true, true]);
  assert.deepEqual([at(6, { pass: 1 }), at(6, { pass: 2 }), at(7, { pass: 1 }), at(7, { pass: 3 })], [true, false, false, true]);
  assert.equal(conditionTrue(0, { pass: 7, fill: false, pre: false }), true);
});
test("names and stacked characters", () => {
  assert.equal(conditionName(encodeCondition({ kind: 1, length: 8, passes: 0b110001 })), "1,5,6:8");
  assert.equal(conditionName(0), "");
  assert.deepEqual(conditionChars(encodeCondition({ kind: 7, length: 1, passes: 0 })), ["!", "1"]);
  assert.deepEqual(conditionChars(encodeCondition({ kind: 4, length: 1, passes: 0 })), [" ", "p"]);
  assert.deepEqual(conditionChars(encodeCondition({ kind: 3, length: 1, passes: 0 })), ["!", "f"]);
});
test("togglePass flips one pass of a step select", () => {
  const v = encodeCondition({ kind: 1, length: 4, passes: 0b0001 });
  assert.equal(decodeCondition(togglePass(v, 3)).passes, 0b0101);
  assert.equal(togglePass(encodeCondition({ kind: 2, length: 1, passes: 0 }), 1), 2 << 11);
});
