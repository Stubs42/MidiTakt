import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { addGroup, addLane, groupCountOf, groupLook, laneCountOf, laneGroup, laneVoice, setGroupLook, setTuringName, setTuringTable } from "../../src/modules/turing/ops.ts";
import { copyLanes, pasteLanes } from "../../src/modules/turing/transfer.ts";
import { laneLength } from "../../src/modules/turing/files.ts";
import type { TuringSaved } from "../../src/ui/project.ts";

const tape = (seed: number, n = 16): number[] => Array.from({ length: n }, (_x, k) => (seed * 97 + k * 13) % 128);

// copy lanes / paste lanes: all lanes of a Turing into a Sequencer in one go, each as a lane file would carry it
test("copy lanes of a Turing and paste them into a Sequencer: the lane count, the settings, the names, the tapes and the memory", () => {
  let src = addModule(emptyChain(), "turing", 0);
  const sid = src.modules[0].id;
  src = addLane(src, sid);
  src = setTuringName(src, sid, 0, "kick");
  src = setTuringName(src, sid, 2, "hat");
  src = setTuringTable(src, sid, "lengthMode", 1, 1);
  src = setTuringTable(src, sid, "length", 2, 12);
  const saved: TuringSaved = { lanes: [tape(1), tape(2), tape(3)], memory: Array.from({ length: 16 }, (_x, s) => (s === 4 ? [tape(4), tape(5), tape(6)] : null)), active: 0 };
  const copied = copyLanes(src.modules[0], saved);
  assert.equal(copied.lanes.length, 3);

  let dst = addModule(emptyChain(), "sequencer", 0);
  const did = dst.modules[0].id;
  assert.equal(laneCountOf(dst.modules[0]), 2);
  const { chain, removed, tapes } = pasteLanes(dst, did, copied);
  dst = chain;
  const m = dst.modules[0];
  assert.equal(laneCountOf(m), 3);
  assert.deepEqual(removed, []);
  assert.deepEqual(m.names?.slice(0, 3), ["kick", "", "hat"]);
  assert.equal(m.tables?.lengthMode?.[1], 1);
  assert.equal(laneLength(m, 2), 12);
  assert.equal(tapes.length, 3);
  assert.deepEqual(tapes[2].tape, tape(3).slice(0, 12));
  assert.deepEqual(tapes[0].memory[4], tape(4));
  assert.equal(tapes[0].memory[0], null);
});

test("paste lanes into a module with more lanes: the lanes after the copied ones are removed (from the last)", () => {
  let dst = addModule(emptyChain(), "turing", 0);
  const did = dst.modules[0].id;
  dst = addLane(addLane(dst, did), did);
  let src = addModule(emptyChain(), "sequencer", 0);
  const copied = copyLanes(src.modules[0], { lanes: [tape(1), tape(2)], memory: Array(16).fill(null), active: 0 });
  const { chain, removed } = pasteLanes(dst, did, copied);
  assert.equal(laneCountOf(chain.modules[0]), 2);
  assert.deepEqual(removed, [3, 2]);
});

test("a lane that follows the length of its module keeps its length in a module of another length", () => {
  let src = addModule(emptyChain(), "turing", 0);
  const sid = src.modules[0].id;
  src = { ...src, modules: src.modules.map((m) => ({ ...m, knobs: m.knobs.map((k) => (k.id === "length" ? { ...k, value: 7 } : k)) })) };
  const copied = copyLanes(src.modules[0], { lanes: [tape(1), tape(2)], memory: Array(16).fill(null), active: 0 });
  const dst = addModule(emptyChain(), "sequencer", 0);
  const { chain } = pasteLanes(dst, dst.modules[0].id, copied);
  assert.equal(laneLength(chain.modules[0], 0), 7);
  void sid;
});

// the groups go along: how many, their names and colours, and the group and voice of each lane
test("paste lanes gives the module the groups of the copied lanes: their number, names, colours, and each lane's group and voice", () => {
  let src = addModule(emptyChain(), "turing", 0);
  const sid = src.modules[0].id;
  src = addLane(addGroup(addGroup(src, sid), sid), sid);
  src = setGroupLook(src, sid, 2, { name: "hats", hue: 120 });
  src = setTuringTable(setTuringTable(src, sid, "group", 1, 2), sid, "voice", 1, 1);
  src = setTuringTable(src, sid, "group", 2, 2);
  src = setTuringTable(src, sid, "voice", 2, 2);
  const copied = copyLanes(src.modules[0], { lanes: [tape(1), tape(2), tape(3)], memory: Array(16).fill(null), active: 0 });
  // a target with more groups than were copied: it ends with the copied number
  let dst = addModule(emptyChain(), "sequencer", 0);
  const did = dst.modules[0].id;
  dst = addGroup(addGroup(addGroup(dst, did), did), did);
  const m = pasteLanes(dst, did, copied).chain.modules[0];
  assert.equal(groupCountOf(m), 2);
  assert.deepEqual(groupLook(m, 2), { name: "hats", hue: 120 });
  assert.deepEqual([0, 1, 2].map((i) => laneGroup(m, i)), [0, 2, 2]);
  assert.deepEqual([0, 1, 2].map((i) => laneVoice(m, i)), [1, 1, 2]);
});

// copy slot / paste slot: a slot as a whole, its lanes, locks, masters, lead and tail
test("copySlot then pasteSlot copies the steps, locks, masters and cells of a slot", async () => {
  const { copySlot, pasteSlot } = await import("../../src/modules/turing/transfer.ts");
  const { setEdgeCell, edgesOf } = await import("../../src/modules/sequencer/edges.ts");
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = setEdgeCell(c, id, 1, "lead", 3, 777, 2);
  const lock = new Array<number>(128).fill(0);
  lock[5] = 1;
  const saved: TuringSaved = { lanes: [tape(1, 128), tape(2, 128)], active: 0, memory: Array.from({ length: 16 }, (_x, s) => (s === 2 ? [tape(7, 128), tape(8, 128)] : null)),
    memoryLocks: Array.from({ length: 16 }, (_x, s) => (s === 2 ? [lock, new Array<number>(128).fill(0)] : null)), memoryMasters: Array.from({ length: 16 }, (_x, s) => (s === 2 ? [900, 0] : null)) };
  const copied = copySlot(c.modules[0], saved, 2);
  const { chain, tapes } = pasteSlot(c, id, 9, copied);
  assert.equal(edgesOf(chain.modules[0], 9)[1].lead[3], 777, "the cells");
  // (and the slot's loop settings, none here)
  assert.deepEqual(tapes.map((t) => t.op), ["slotLane", "slotLane", "slotSettings"]);
  const first = tapes[0] as { slot: number; lane: number; steps: number[] | null; locks?: number[] | null; master?: number | null };
  assert.equal(first.slot, 9);
  assert.deepEqual(first.steps, tape(7, 128));
  assert.equal(first.locks?.[5], 1);
  assert.equal(first.master, 900);
});

test("pasteSlot into a module with more lanes pastes the missing ones empty; an empty slot copies as empty", async () => {
  const { copySlot, pasteSlot } = await import("../../src/modules/turing/transfer.ts");
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = addLane(c, id);
  const saved: TuringSaved = { lanes: [tape(1, 128), tape(2, 128), tape(3, 128)], active: 0, memory: new Array(16).fill(null) };
  const { tapes, chain } = pasteSlot(c, id, 4, copySlot(c.modules[0], saved, 3));
  const lanes = tapes.filter((t) => t.op === "slotLane");
  assert.equal(lanes.length, 3);
  assert.ok(lanes.every((t) => (t as { steps: unknown }).steps === null), "empty");
  assert.deepEqual(tapes.find((t) => t.op === "slotSettings"), { op: "slotSettings", slot: 4, settings: null }, "no settings");
  assert.equal(chain.modules[0].memory?.[4] ?? null, null, "no cells");
});
