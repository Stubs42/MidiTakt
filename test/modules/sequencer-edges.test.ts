// The Sequencer's lead and tail data: the editor's cells and flags in the module's tables, each slot's in its memory slot.
// Store and load copy them; a lane that moves or goes takes its rows along in the editor and in every slot (the generic lane ops: a table may have a width per lane); they survive a save.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { parseProject, serializeProject } from "../../src/ui/project.ts";
import { addLane, moveLane, removeLane } from "../../src/modules/turing/ops.ts";
import { EMPTY, edgesHold, edgesOf, loadEdges, setEdgeCell, setEdgeLength, setTake, storeEdges } from "../../src/modules/sequencer/edges.ts";

const S = "sequencer";
const fresh = (): Chain => addLane(addModule({ ...emptyChain(), track: "T" }, S, 0), S);
const mod = (c: Chain) => c.modules.find((m) => m.id === S)!;

test("store then load gives the slot's cells and flags back to the editor", () => {
  let c = setTake(setEdgeCell(setEdgeLength(fresh(), S, 1, "tail", 2), S, 1, "tail", 1, 900), S, 1, "lead", false);
  c = storeEdges(c, S, 4);
  c = setTake(setEdgeCell(c, S, 1, "tail", 1, null), S, 1, "lead", true);
  assert.equal(edgesOf(mod(c), null)[1].tail[1], EMPTY);
  c = loadEdges(c, S, 4);
  const lane = edgesOf(mod(c), null)[1];
  assert.equal(lane.tail[1], 900);
  assert.equal(lane.takeLead, false);
  assert.equal(edgesOf(mod(c), 4)[1].tail[1], 900, "the slot keeps it");
  assert.equal(edgesOf(mod(c), 5)[1].takeTail, true, "a slot nobody stored into: flags on, cells empty");
});

test("a lane moved takes its cells, flags and lengths along, in the editor and in every slot", () => {
  let c = setEdgeLength(setEdgeCell(fresh(), S, 0, "lead", 0, 111), S, 0, "lead", 3);
  c = storeEdges(setTake(c, S, 0, "tail", false), S, 2);
  c = moveLane(c, S, 0, 2);
  const now = edgesOf(mod(c), null);
  assert.equal(now[2].lead[0], 111);
  assert.equal(now[2].leadLen, 3);
  assert.equal(now[2].takeTail, false);
  assert.equal(now[0].lead[0], EMPTY);
  assert.equal(edgesOf(mod(c), 2)[2].lead[0], 111, "the slot's row moved too");
  assert.equal(edgesOf(mod(c), 2)[0].takeTail, true);
});

test("a lane removed drops its rows; the lanes after it move up; a new lane has empty cells and flags on", () => {
  let c = setEdgeCell(setEdgeCell(fresh(), S, 0, "tail", 0, 1), S, 2, "tail", 0, 3);
  c = storeEdges(c, S, 0);
  c = removeLane(c, S, 0);
  assert.equal(edgesOf(mod(c), null)[1].tail[0], 3);
  assert.equal(edgesOf(mod(c), 0)[1].tail[0], 3);
  c = addLane(c, S);
  const added = edgesOf(mod(c), null)[2];
  assert.equal(added.tail[0], EMPTY);
  assert.equal(added.takeLead && added.takeTail, true);
});

test("a length turned down and up keeps the cells", () => {
  let c = setEdgeLength(setEdgeCell(fresh(), S, 0, "tail", 3, 700), S, 0, "tail", 4);
  c = setEdgeLength(setEdgeLength(c, S, 0, "tail", 1), S, 0, "tail", 4);
  assert.equal(edgesOf(mod(c), null)[0].tail[3], 700);
});

test("lead, tail and their slots survive a save and a load of the project", () => {
  let c = setEdgeLength(setEdgeCell(fresh(), S, 1, "lead", 2, 4321), S, 1, "lead", 3);
  c = storeEdges(c, S, 7);
  const back = parseProject(serializeProject({ name: "P", strips: [{ id: "T", name: "T", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  const m = back.strips[0].chain.modules.find((x) => x.id === S)!;
  assert.equal(edgesOf(m, null)[1].lead[2], 4321);
  assert.equal(edgesOf(m, null)[1].leadLen, 3);
  assert.equal(edgesOf(m, 7)[1].lead[2], 4321);
});

// since an earlier version a Sequencer's cells and take flags are edited in the slot the editor shows (they live in the slots: the engine's follow cannot load them into the chain)
test("a cell edit with a slot lands in that slot's tables, not the editor's", () => {
  let c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  c = setEdgeCell(c, "sequencer", 0, "tail", 2, 4321, 5);
  const m = c.modules[0];
  assert.equal(edgesOf(m, 5)[0].tail[2], 4321);
  assert.equal(edgesOf(m, null)[0].tail[2], EMPTY);
  assert.equal(edgesHold(m, 5), true);
});

test("a take flag with a slot lands in that slot's tables", () => {
  let c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  c = setTake(c, "sequencer", 0, "lead", false, 2);
  assert.equal(edgesOf(c.modules[0], 2)[0].takeLead, false);
  assert.equal(edgesOf(c.modules[0], null)[0].takeLead, true);
});
