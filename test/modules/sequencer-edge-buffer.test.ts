// The lead and tail in the edit buffer: an edit is not in the slot until it is stored (red, store and revert offered); a show of a slot drops it; with follow and
// write through on it goes into the slot too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addLane, moveLane, removeLane } from "../../src/modules/turing/ops.ts";
import { EMPTY, discardEdgeBuffer, edgeCellChanged, edgesChanged, edgesOf, editEdgeCell, editTake, editorEdges, setEdgeCell, storeEdgeBuffer } from "../../src/modules/sequencer/edges.ts";

const sq = (c: Chain) => c.modules.find((m) => m.id === "sequencer")!;
const fresh = (): Chain => {
  let c = addModule(emptyChain(), "sequencer", 0);
  // slot 0 keeps a tail cell on lane 0
  c = setEdgeCell(c, "sequencer", 0, "tail", 0, 5000, 0);
  return c;
};

test("an edit of a tail cell stays out of the slot; the editor shows it, the cell is red, store and revert are offered", () => {
  const c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0);
  assert.deepEqual(edgesOf(sq(c), 0)[0].tail.slice(0, 2), [5000, EMPTY]);
  assert.deepEqual(editorEdges(sq(c), 0)[0].tail.slice(0, 2), [5000, 7000]);
  assert.equal(edgesChanged(sq(c), 0), true);
  assert.equal(edgeCellChanged(sq(c), 0, 0, "tail", 1), true);
  assert.equal(edgeCellChanged(sq(c), 0, 0, "tail", 0), false);
});

test("store writes the edits into the slot: nothing differs then", () => {
  let c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0);
  c = storeEdgeBuffer(c, "sequencer", 0, 0);
  assert.deepEqual(edgesOf(sq(c), 0)[0].tail.slice(0, 2), [5000, 7000]);
  assert.equal(edgesChanged(sq(c), 0), false);
});

test("store here: the buffer of slot 0 (its edits, the slot's cells elsewhere) into slot 3", () => {
  let c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0);
  c = storeEdgeBuffer(c, "sequencer", 3, 0);
  assert.deepEqual(edgesOf(sq(c), 3)[0].tail.slice(0, 2), [5000, 7000]);
  assert.deepEqual(edgesOf(sq(c), 0)[0].tail.slice(0, 2), [5000, EMPTY]);
});

test("discard (a show of a slot, revert): the editor shows the slot's cells again", () => {
  let c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0);
  c = discardEdgeBuffer(c, "sequencer");
  assert.deepEqual(editorEdges(sq(c), 0)[0].tail.slice(0, 2), [5000, EMPTY]);
  assert.equal(edgesChanged(sq(c), 0), false);
});

test("edits of slot 0 are not shown for slot 2, nor changed there", () => {
  const c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0);
  assert.equal(edgesChanged(sq(c), 2), false);
  assert.deepEqual(editorEdges(sq(c), 2)[0].tail.slice(0, 2), [EMPTY, EMPTY]);
});

test("follow and write through on: an edit goes into the slot too, nothing is red", () => {
  const c = editEdgeCell(fresh(), "sequencer", 0, "tail", 1, 7000, 0, true);
  assert.deepEqual(edgesOf(sq(c), 0)[0].tail.slice(0, 2), [5000, 7000]);
  assert.equal(edgesChanged(sq(c), 0), false);
});

test("take tail off is an edit as a cell", () => {
  let c = editTake(fresh(), "sequencer", 0, "tail", false, 0);
  assert.equal(edgesOf(sq(c), 0)[0].takeTail, true);
  assert.equal(editorEdges(sq(c), 0)[0].takeTail, false);
  assert.equal(edgesChanged(sq(c), 0), true);
  c = storeEdgeBuffer(c, "sequencer", 0, 0);
  assert.equal(edgesOf(sq(c), 0)[0].takeTail, false);
});

test("the edits move with their lane", () => {
  let c = addLane(fresh(), "sequencer");
  c = editEdgeCell(c, "sequencer", 1, "lead", 0, 3000, 0);
  c = moveLane(c, "sequencer", 1, 0);
  assert.equal(editorEdges(sq(c), 0)[0].lead[0], 3000);
  assert.equal(edgeCellChanged(sq(c), 0, 0, "lead", 0), true);
  c = removeLane(c, "sequencer", 0);
  assert.equal(edgesChanged(sq(c), 0), false);
});
