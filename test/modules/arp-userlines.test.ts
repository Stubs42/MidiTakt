import { test } from "node:test";
import assert from "node:assert/strict";
import { POS_COUNT, linePos, packedRows, posAt, posIndex, posName, stepPos } from "../../src/modules/arp/userlines.ts";

const order = (steps: number[]): number[] => [...steps, ...new Array(16 - steps.length).fill(0)];
const zeros = new Array(16).fill(0);

test("the packed rows: one row for every position some step uses, low to high", () => {
  assert.deepEqual(packedRows(order([1, 1, 1, 1]), zeros), [posIndex({ k: 0, o: 0 })]);
  const two = packedRows(order([1, 3, 1]), zeros);
  assert.deepEqual(two.map((r) => posName(posAt(r))), ["1", "3"]);
  // an octave up is above every note of octave 0
  assert.deepEqual(packedRows(order([8, 1]), order([0, 1])).map((r) => posName(posAt(r))), ["8", "1+1"]);
});

test("every step a rest: the one row of note 1, so a click can put a step", () => {
  assert.deepEqual(packedRows(zeros, zeros), [posIndex({ k: 0, o: 0 })]);
});

test("the positions: by octave, then note; above 8 comes 1+1; 72 of them", () => {
  assert.equal(POS_COUNT, 72);
  assert.equal(posIndex({ k: 7, o: 0 }) + 1, posIndex({ k: 0, o: 1 }));
  for (let i = 0; i < POS_COUNT; i++) assert.equal(posIndex(posAt(i)), i);
  assert.deepEqual(posAt(0), { k: 0, o: -4 });
  assert.equal(posName({ k: 0, o: 1 }), "1+1");
  assert.equal(posName({ k: 1, o: -1 }), "2-1");
});

test("the position of a step: its note within 8 and its octave; a rest has none", () => {
  assert.deepEqual(stepPos(order([3]), order([1]), 0), { k: 2, o: 1 });
  assert.deepEqual(stepPos(order([10]), zeros, 0), { k: 1, o: 0 });
  assert.equal(stepPos(zeros, zeros, 0), null);
});

test("where a height is in rows: row 0 at the bottom, the rows evenly spaced", () => {
  const v = { top: 2, slots: 3 };
  assert.equal(linePos(v, 3 / 4), 0);
  assert.equal(linePos(v, 1 / 4), 2);
});
