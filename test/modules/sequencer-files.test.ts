// Sequence and lane files of a Sequencer lane: a sequence carries its lead, tail and take flags as they play; an import
// gives the lane the file's lengths and cells. A lane file carries every slot's. A Sequence (no lead, no tail) ignores them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { parseLane, parseSequence, serializeLane, serializeSequence } from "../../src/modules/turing/files.ts";
import { EMPTY, applyLaneEdges, applySequenceEdges, edgesOf, laneEdges, sequenceEdges, setEdgeCell, setEdgeLength, setTake, storeEdges } from "../../src/modules/sequencer/edges.ts";

const S = "sequencer";
const withEdges = (): Chain => {
  let c = addModule({ ...emptyChain(), track: "T" }, S, 0);
  c = setEdgeLength(setEdgeLength(c, S, 0, "lead", 2), S, 0, "tail", 3);
  c = setEdgeCell(setEdgeCell(setEdgeCell(c, S, 0, "lead", 1, 222), S, 0, "tail", 0, 1000), S, 0, "tail", 2, 3000);
  return setTake(c, S, 0, "tail", false);
};
const mod = (c: Chain, id = S) => c.modules.find((m) => m.id === id)!;

test("a sequence file round-trips its lead, tail and take flags as they play", () => {
  const c = withEdges();
  const text = serializeSequence({ name: "x", steps: [1, 2, 3, 4], ...sequenceEdges(mod(c), 0, null) });
  const f = parseSequence(text);
  assert.ok(typeof f !== "string");
  if (typeof f === "string") return;
  assert.deepEqual(f.lead, [EMPTY, 222]);
  assert.deepEqual(f.tail, [1000, EMPTY, 3000]);
  assert.equal(f.takeTail, false);
  assert.equal(f.takeLead, undefined, "a flag that is on is not written");
  let fresh = addModule({ ...emptyChain(), track: "T" }, S, 0);
  fresh = applySequenceEdges(fresh, S, 0, null, f);
  const lane = edgesOf(mod(fresh), null)[0];
  assert.equal(lane.leadLen, 2);
  assert.equal(lane.tailLen, 3);
  assert.equal(lane.tail[2], 3000);
  assert.equal(lane.takeTail, false);
});

test("a sequence file without lead and tail gives lengths 0 and flags on; into a slot it goes into that slot", () => {
  let c = withEdges();
  c = applySequenceEdges(c, S, 0, null, { name: "", steps: [1] });
  const lane = edgesOf(mod(c), null)[0];
  assert.equal(lane.leadLen, 0);
  assert.equal(lane.tailLen, 0);
  assert.equal(lane.takeTail, true);
  c = applySequenceEdges(c, S, 0, 5, { name: "", steps: [1], tail: [77], takeLead: false });
  assert.equal(edgesOf(mod(c), 5)[0].tail[0], 77);
  assert.equal(edgesOf(mod(c), 5)[0].takeLead, false);
  assert.equal(edgesOf(mod(c), null)[0].tail[0], EMPTY, "the editor is left alone");
});

test("a Sequence ignores lead and tail: it exports none and an import leaves it as it was", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "sequence", 0);
  assert.deepEqual(sequenceEdges(mod(c, "sequence"), 0, null), {});
  const after = applySequenceEdges(c, "sequence", 0, null, { name: "", steps: [1], tail: [5] });
  assert.equal(after, c);
});

test("a lane file round-trips every slot's lead and tail", () => {
  const c = storeEdges(withEdges(), S, 3);
  const text = serializeLane({ name: "", settings: {}, tape: [1], memory: new Array(16).fill(null), ...laneEdges(mod(c), 0) });
  const l = parseLane(text);
  assert.ok(typeof l !== "string");
  if (typeof l === "string") return;
  let fresh = addModule({ ...emptyChain(), track: "T" }, S, 0);
  fresh = applyLaneEdges(fresh, S, 0, l);
  assert.equal(edgesOf(mod(fresh), null)[0].tail[2], 3000);
  assert.equal(edgesOf(mod(fresh), 3)[0].tail[0], 1000);
  assert.equal(edgesOf(mod(fresh), 3)[0].takeTail, false);
  assert.equal(edgesOf(mod(fresh), 4)[0].tail[0], EMPTY);
});
