// A lane's own loop: the field `loop steps` (empty: the whole lane; one number: from that step to the end; two: start and end, steps counted
// from 1) and the step a lane loop reads after a count of the head's steps. Beside the Head's `loopRange`, which reads the same settings (the Head takes it later).

import { test } from "node:test";
import assert from "node:assert/strict";
import { laneLoopStep, laneLoopText, parseLaneLoop } from "../../src/modules/head/core.ts";

test("the field: empty, one number, two numbers", () => {
  assert.deepEqual(parseLaneLoop(""), [0, 0]);
  assert.deepEqual(parseLaneLoop("  "), [0, 0]);
  assert.deepEqual(parseLaneLoop("5"), [5, 0]);
  assert.deepEqual(parseLaneLoop("3 12"), [3, 12]);
  assert.deepEqual(parseLaneLoop(" 3,  12 "), [3, 12]);
  assert.deepEqual(parseLaneLoop("4 4"), [4, 4]);
});

test("the field refuses what is no loop", () => {
  for (const text of ["0", "a", "1 2 3", "12 3", "2.5", "129", "1 129"]) assert.equal(typeof parseLaneLoop(text), "string", text);
});

test("the field shows what is set", () => {
  assert.equal(laneLoopText(0, 0), "");
  assert.equal(laneLoopText(5, 0), "5");
  assert.equal(laneLoopText(3, 12), "3 12");
});

test("a lane loop reads its steps round from its start", () => {
  // a lane of 8 steps, loop steps 3 to 5
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => laneLoopStep(8, 3, 5, k)), [2, 3, 4, 2, 3, 4]);
  // from step 6 to the end
  assert.deepEqual([0, 1, 2, 3].map((k) => laneLoopStep(8, 6, 0, k)), [5, 6, 7, 5]);
  // the whole lane
  assert.deepEqual([0, 7, 8, -1].map((k) => laneLoopStep(8, 0, 0, k)), [0, 7, 0, 7]);
  // past the lane's length: its last step
  assert.deepEqual([0, 1, 2].map((k) => laneLoopStep(4, 3, 9, k)), [2, 3, 2]);
  assert.deepEqual([0, 1].map((k) => laneLoopStep(4, 7, 0, k)), [3, 3]);
});
