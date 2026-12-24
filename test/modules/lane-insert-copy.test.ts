// Main lanes keep one length: insert and record are one operation. The new step is a copy of the clicked
// step (record: the lane's input where one is connected); on a fixed length the steps after it move on and the last one drops out (nothing comes round). A dynamic edit of the
// main lanes moves the loop markers `from` / `to` with the steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clipboardEditLength, editLaneClipboard, shiftLoopMarkers } from "../../src/modules/turing/core.ts";

const full = (v: number[]) => [...v, ...new Array(128 - v.length).fill(0)];

test("insert before copies the clicked step, not the one before it", () => {
  const tape = { steps: full([10, 20, 30, 40]), locks: full([0, 1, 0, 0]) };
  assert.equal(editLaneClipboard(tape, 4, false, { kind: "insert", at: 1, from: 1 }, 0), 5);
  assert.deepEqual(tape.steps.slice(0, 5), [10, 20, 20, 30, 40]);
  assert.deepEqual(tape.locks.slice(0, 5), [0, 1, 1, 0, 0]);
});

test("insert after copies the clicked step", () => {
  const tape = { steps: full([10, 20, 30, 40]) };
  assert.equal(editLaneClipboard(tape, 4, false, { kind: "insert", at: 2, from: 1 }, 0), 5);
  assert.deepEqual(tape.steps.slice(0, 5), [10, 20, 20, 30, 40]);
});

test("a fixed insert keeps the length: the steps after move on, the last drops out", () => {
  const tape = { steps: full([10, 20, 30, 40, 99]) };
  assert.equal(editLaneClipboard(tape, 4, true, { kind: "insert", at: 1, from: 1 }, 0), 4);
  assert.deepEqual(tape.steps.slice(0, 5), [10, 20, 20, 30, 99], "40 is gone, the hidden tail is kept");
  const last = { steps: full([10, 20, 30, 40]) };
  assert.equal(editLaneClipboard(last, 4, true, { kind: "insert", at: 3, from: 2 }, 0), 4, "after the step before the last: the last is replaced");
  assert.deepEqual(last.steps.slice(0, 4), [10, 20, 30, 30]);
  assert.equal(clipboardEditLength(4, true, { kind: "insert", at: 4, from: 3 }), null, "a fixed lane: no room after its last step");
  assert.equal(clipboardEditLength(4, true, { kind: "insert", at: 1, from: 4 }), null, "the copied step lies in the lane");
});

test("the loop markers move with a dynamic insert", () => {
  // from / to: 1-based, to 0 = the end
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 0, from: 0 }), { from: 4, to: 7 }, "before the loop: both move on");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 2, from: 2 }), { from: 3, to: 7 }, "at its first step: the loop grows");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 5, from: 5 }), { from: 3, to: 7 }, "at its last step: the loop grows");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 6, from: 5 }), { from: 3, to: 7 }, "insert after its last step: the new step goes with the clicked one, into the loop");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 7, from: 6 }), { from: 3, to: 6 }, "after a step behind it: nothing");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "insert", at: 2, from: 1 }), { from: 4, to: 7 }, "insert after the step before it: outside, both move on");
  assert.deepEqual(shiftLoopMarkers(3, 0, { kind: "insert", at: 0, from: 0 }), { from: 4, to: 0 }, "to at the end stays the end");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "paste", at: 0, cells: [[0, 1, 0], [2, 1, 0]], insert: true }), { from: 6, to: 9 }, "a paste insert: by its span");
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "paste", at: 0, cells: [[0, 1, 0]] }), { from: 3, to: 6 }, "a plain paste: nothing");
});

test("the loop markers move with a dynamic delete; the loop keeps a step", () => {
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "delete", steps: [0] }), { from: 2, to: 5 });
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "delete", steps: [3, 4] }), { from: 3, to: 4 });
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "delete", steps: [7] }), { from: 3, to: 6 });
  assert.deepEqual(shiftLoopMarkers(3, 6, { kind: "delete", steps: [2, 3, 4, 5] }), { from: 3, to: 3 }, "the whole loop: one step stays");
  assert.deepEqual(shiftLoopMarkers(1, 1, { kind: "delete", steps: [0] }), { from: 1, to: 1 });
  assert.deepEqual(shiftLoopMarkers(3, 0, { kind: "delete", steps: [0] }), { from: 2, to: 0 });
});
