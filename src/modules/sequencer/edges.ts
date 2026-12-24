// sequencer: the lead and tail of its lanes. They are the module's own data: the editor's in its tables, each slot's
// in the module's memory slot (`Module.memory`, as Progress and Mix keep theirs). Per lane: 16 lead cells and 16 tail cells (an empty cell is EMPTY and lets the loop through), the
// lengths (lane settings, 0..16, like `length`), and the take flags. A store copies the editor's into a slot, a load the slot's into the editor; a lane that moves or goes takes its rows along (the lane ops of
// turing/ops.ts: the cell tables have 16 values for each lane, and the memory slots move with their lanes). Nothing here is known to the framework.

import { mapModule } from "../../ui/chain.ts";
import { numberedSlotIds } from "../slots.ts";
import type { Chain, MemorySlot, Module } from "../types.ts";
import type { LaneEdges } from "./core.ts";
import type { LaneFile, SequenceEdges, SequenceFile } from "../turing/files.ts";

/** The cells of a lead or a tail, and the empty cell (the loop plays). */
export const EDGE_CELLS = 16;
export const EMPTY = -1;
export const SLOTS = 16;
export type Edge = "lead" | "tail";

const cellsId = (which: Edge): string => `${which}cells`;
const lenId = (which: Edge): string => `${which}len`;
const takeId = (which: Edge): string => `take${which}`;

const laneCount = (m: Module): number => numberedSlotIds(m, "in").length;

/** The cells of one lane in a flat table (lane-major, 16 to a lane). */
const laneCells = (table: readonly number[] | undefined, lane: number): number[] =>
  Array.from({ length: EDGE_CELLS }, (_x, k) => { const v = table?.[lane * EDGE_CELLS + k]; return typeof v === "number" && Number.isFinite(v) ? v : EMPTY; });

/** The lanes of the editor (slot null) or of a memory slot: a slot nobody stored into has empty cells and its flags on. The lengths are lane settings (the editor's tables). */
export function edgesOf(m: Module, slot: number | null): LaneEdges[] {
  const t = m.tables ?? {};
  const src = slot === null ? t : (m.memory?.[slot]?.tables ?? {});
  return Array.from({ length: laneCount(m) }, (_x, i) => ({
    lead: laneCells(src[cellsId("lead")], i),
    tail: laneCells(src[cellsId("tail")], i),
    leadLen: Math.max(0, Math.min(EDGE_CELLS, Math.round(t[lenId("lead")]?.[i] ?? 0))),
    tailLen: Math.max(0, Math.min(EDGE_CELLS, Math.round(t[lenId("tail")]?.[i] ?? 0))),
    takeLead: (src[takeId("lead")]?.[i] ?? 1) > 0,
    takeTail: (src[takeId("tail")]?.[i] ?? 1) > 0,
    low: EMPTY,
  }));
}

/** A table of the module with one value changed (the list as long as the template made it, or `size`). */
function setAt(c: Chain, id: string, table: string, at: number, value: number, size: number): Chain {
  return mapModule(c, id, (m) => {
    const list = Array.from({ length: Math.max(size, m.tables?.[table]?.length ?? 0) }, (_x, k) => m.tables?.[table]?.[k] ?? (table.startsWith("take") ? 1 : table.endsWith("len") ? 0 : EMPTY));
    list[at] = value;
    return { ...m, tables: { ...(m.tables ?? {}), [table]: list } };
  });
}

/** A table of a memory slot with one value changed (the slot is made when nobody stored into it; its lists as long as the lanes). */
function setSlotAt(c: Chain, id: string, slot: number, table: string, at: number, value: number, size: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return c;
  return mapModule(c, id, (m) => {
    const memory: (MemorySlot | null)[] = Array.from({ length: SLOTS }, (_x, s) => m.memory?.[s] ?? null);
    const t = memory[slot]?.tables ?? {};
    const n = Math.max(laneCount(m), 1);
    const len = Math.max(size, t[table]?.length ?? 0, table.startsWith("take") ? n : n * EDGE_CELLS);
    const list = Array.from({ length: len }, (_x, k) => t[table]?.[k] ?? (table.startsWith("take") ? 1 : EMPTY));
    list[at] = value;
    memory[slot] = { knobs: memory[slot]?.knobs ?? {}, choices: memory[slot]?.choices ?? {}, tables: { ...t, [table]: list } };
    return { ...m, memory };
  });
}

/**
 * Set a lead or tail cell (null: empty). Values are 14 bit. `slot`: the cell of that memory slot (a Sequencer's page edits the slot its editor shows: the cells live in the slots);
 * left out: the editor's tables (a file imported into the editor).
 */
export function setEdgeCell(c: Chain, id: string, lane: number, which: Edge, at: number, value: number | null, slot: number | null = null): Chain {
  if (!Number.isInteger(lane) || lane < 0 || !Number.isInteger(at) || at < 0 || at >= EDGE_CELLS) return c;
  const v = value === null || !Number.isFinite(value) ? EMPTY : Math.max(0, Math.min(16383, Math.round(value)));
  if (slot !== null) return setSlotAt(c, id, slot, cellsId(which), lane * EDGE_CELLS + at, v, (lane + 1) * EDGE_CELLS);
  return setAt(c, id, cellsId(which), lane * EDGE_CELLS + at, v, (lane + 1) * EDGE_CELLS);
}

/** Set the length of a lane's lead or tail (0..16; a lane setting: the cells past it stay and come back when it grows). */
export function setEdgeLength(c: Chain, id: string, lane: number, which: Edge, n: number): Chain {
  if (!Number.isInteger(lane) || lane < 0 || !Number.isFinite(n)) return c;
  return setAt(c, id, lenId(which), lane, Math.max(0, Math.min(EDGE_CELLS, Math.round(n))), lane + 1);
}

/** Switch `take lead` or `take tail` of a lane (`slot`: of that memory slot, as `setEdgeCell`; left out: the editor's). */
export function setTake(c: Chain, id: string, lane: number, which: Edge, on: boolean, slot: number | null = null): Chain {
  if (!Number.isInteger(lane) || lane < 0) return c;
  if (slot !== null) return setSlotAt(c, id, slot, takeId(which), lane, on ? 1 : 0, lane + 1);
  return setAt(c, id, takeId(which), lane, on ? 1 : 0, lane + 1);
}

/** The editor's cells and flags, cut to the lanes in use (what a slot keeps). */
function editorPart(m: Module): Record<string, number[]> {
  const n = laneCount(m);
  const t = m.tables ?? {};
  const out: Record<string, number[]> = {};
  for (const which of ["lead", "tail"] as const) {
    out[cellsId(which)] = Array.from({ length: n * EDGE_CELLS }, (_x, k) => t[cellsId(which)]?.[k] ?? EMPTY);
    out[takeId(which)] = Array.from({ length: n }, (_x, k) => t[takeId(which)]?.[k] ?? 1);
  }
  return out;
}

/** Store: the editor's lead, tail and flags go into the slot. */
export function storeEdges(c: Chain, id: string, slot: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return c;
  return mapModule(c, id, (m) => {
    const memory: (MemorySlot | null)[] = Array.from({ length: SLOTS }, (_x, s) => m.memory?.[s] ?? null);
    memory[slot] = { knobs: {}, choices: {}, tables: editorPart(m) };
    return { ...m, memory };
  });
}

/** Load: the slot's lead, tail and flags go into the editor (a slot nobody stored into gives empty cells and flags on). */
export function loadEdges(c: Chain, id: string, slot: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return c;
  return mapModule(c, id, (m) => {
    const src = m.memory?.[slot]?.tables ?? {};
    const t = { ...(m.tables ?? {}) };
    for (const which of ["lead", "tail"] as const) {
      const size = Math.max(t[cellsId(which)]?.length ?? 0, laneCount(m) * EDGE_CELLS);
      t[cellsId(which)] = Array.from({ length: size }, (_x, k) => src[cellsId(which)]?.[k] ?? EMPTY);
      const flags = Math.max(t[takeId(which)]?.length ?? 0, laneCount(m));
      t[takeId(which)] = Array.from({ length: flags }, (_x, k) => src[takeId(which)]?.[k] ?? 1);
    }
    return { ...m, tables: t };
  });
}

/** A slot whose lead or tail holds something (its button has a mark). */
export function edgesHold(m: Module, slot: number): boolean {
  const t = m.memory?.[slot]?.tables;
  return !!t && ["leadcells", "tailcells"].some((id) => (t[id] ?? []).some((v) => v !== EMPTY));
}

/** The module has a lead and a tail for its lanes (a Sequencer: its template made the cell tables). */
export const hasEdges = (m: Module): boolean => !!m.tables?.[cellsId("lead")];

/** The lead, tail and take flags of one lane's sequence (the editor's, or a slot's) for a sequence file: the cells as they play (as many as the lengths) and the flags where they are off. */
export function sequenceEdges(m: Module, lane: number, slot: number | null): Pick<SequenceFile, "lead" | "tail" | "takeLead" | "takeTail"> {
  if (!hasEdges(m)) return {};
  const l = edgesOf(m, slot)[lane];
  if (!l) return {};
  return { ...(l.leadLen > 0 ? { lead: l.lead.slice(0, l.leadLen) } : {}), ...(l.tailLen > 0 ? { tail: l.tail.slice(0, l.tailLen) } : {}), ...(l.takeLead ? {} : { takeLead: false }), ...(l.takeTail ? {} : { takeTail: false }) };
}

/** One lane's cells and flags written into the editor (slot null) or into a memory slot. */
function writeLane(c: Chain, id: string, lane: number, slot: number | null, e: SequenceEdges): Chain {
  return mapModule(c, id, (m) => {
    const n = Math.max(laneCount(m), lane + 1);
    const put = (t: Record<string, number[]>, size: (w: number) => number): Record<string, number[]> => {
      const out = { ...t };
      for (const which of ["lead", "tail"] as const) {
        const list = Array.from({ length: size(EDGE_CELLS) }, (_x, k) => out[cellsId(which)]?.[k] ?? EMPTY);
        for (let k = 0; k < EDGE_CELLS; k++) list[lane * EDGE_CELLS + k] = e[which][k] ?? EMPTY;
        out[cellsId(which)] = list;
        const flags = Array.from({ length: size(1) }, (_x, k) => out[takeId(which)]?.[k] ?? 1);
        flags[lane] = (which === "lead" ? e.takeLead : e.takeTail) ? 1 : 0;
        out[takeId(which)] = flags;
      }
      return out;
    };
    if (slot === null) return { ...m, tables: put(m.tables ?? {}, (w) => Math.max(m.tables?.[w === 1 ? "takelead" : "leadcells"]?.length ?? 0, n * w)) };
    const memory: (MemorySlot | null)[] = Array.from({ length: SLOTS }, (_x, s) => m.memory?.[s] ?? null);
    memory[slot] = { knobs: {}, choices: {}, tables: put(memory[slot]?.tables ?? {}, (w) => n * w) };
    return { ...m, memory };
  });
}

/** An imported sequence into a lane (design §8): its lead and tail lengths become the lane's (a file without them: 0), its cells and flags go into the editor or into the slot. */
export function applySequenceEdges(c: Chain, id: string, lane: number, slot: number | null, f: SequenceFile): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !hasEdges(m)) return c;
  let next = setEdgeLength(setEdgeLength(c, id, lane, "lead", f.lead?.length ?? 0), id, lane, "tail", f.tail?.length ?? 0);
  next = writeLane(next, id, lane, slot, { lead: f.lead ?? [], tail: f.tail ?? [], takeLead: f.takeLead !== false, takeTail: f.takeTail !== false });
  return next;
}

/** One lane's lead and tail for a lane file: the editor's and every slot's (null: nobody stored into it). The lengths travel with the lane's settings. */
export function laneEdges(m: Module, lane: number): Pick<LaneFile, "edges" | "memoryEdges"> {
  if (!hasEdges(m)) return {};
  const of = (slot: number | null): SequenceEdges | null => {
    const l = edgesOf(m, slot)[lane];
    return l ? { lead: l.lead.slice(), tail: l.tail.slice(), takeLead: l.takeLead, takeTail: l.takeTail } : null;
  };
  return { edges: of(null)!, memoryEdges: Array.from({ length: SLOTS }, (_x, s) => (m.memory?.[s] ? of(s) : null)) };
}

/** A lane file's lead and tail into a lane: the editor's and each slot's that the file has. */
export function applyLaneEdges(c: Chain, id: string, lane: number, l: LaneFile): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !hasEdges(m)) return c;
  let next = l.edges ? writeLane(c, id, lane, null, l.edges) : c;
  l.memoryEdges?.forEach((e, slot) => { if (e) next = writeLane(next, id, lane, slot, e); });
  return next;
}

// The edit buffer of the lead and tail (as the steps' edit buffer): the editor's cells and flags of a lane are its edits
// of the slot its `edgeslot` names; any other lane shows its slot's cells. An edit takes the slot's cells into the editor first. Store writes what the editor shows into a slot; a
// show or load of a slot (revert, a click, follow) drops the edits. With follow and write through on an edit goes into the slot too.

const bufferOf = (m: Module, lane: number): number => { const v = m.tables?.edgeslot?.[lane]; return typeof v === "number" && v >= 0 ? v : -1; };

/** The lead and tail the editor shows for slot `active`: a lane with edits of that slot its edits, the others the slot's. */
export function editorEdges(m: Module, active: number): LaneEdges[] {
  const slot = edgesOf(m, active);
  if (!m.tables?.edgeslot?.some((v) => v === active)) return slot;
  const editor = edgesOf(m, null);
  return slot.map((l, i) => (bufferOf(m, i) === active ? editor[i] : l));
}

const sameLane = (a: LaneEdges, b: LaneEdges): boolean =>
  a.takeLead === b.takeLead && a.takeTail === b.takeTail && a.lead.every((v, k) => v === b.lead[k]) && a.tail.every((v, k) => v === b.tail[k]);

/** The editor holds lead or tail edits of slot `active` that are not as the slot keeps them (store and revert are offered). */
export function edgesChanged(m: Module, active: number): boolean {
  if (!m.tables?.edgeslot?.some((v) => v === active)) return false;
  const slot = edgesOf(m, active);
  const editor = edgesOf(m, null);
  return slot.some((l, i) => bufferOf(m, i) === active && !sameLane(editor[i], l));
}

/** Cell `k` of a lane's lead or tail is not as slot `active` keeps it (drawn red). */
export function edgeCellChanged(m: Module, active: number, lane: number, which: Edge, k: number): boolean {
  if (bufferOf(m, lane) !== active) return false;
  return edgesOf(m, null)[lane]?.[which][k] !== edgesOf(m, active)[lane]?.[which][k];
}

/** The editor holds lane `lane`'s cells of slot `active` (the slot's taken into it first, when it held none or another slot's). */
function holdLane(c: Chain, id: string, lane: number, active: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || bufferOf(m, lane) === active) return c;
  const l = edgesOf(m, active)[lane];
  if (!l) return c;
  return setAt(writeLane(c, id, lane, null, { lead: l.lead.slice(), tail: l.tail.slice(), takeLead: l.takeLead, takeTail: l.takeTail }), id, "edgeslot", lane, active, lane + 1);
}

/** An edit of a cell of slot `active` (null: empty): into the editor; `through` (follow and write through on): into the slot too. */
export function editEdgeCell(c: Chain, id: string, lane: number, which: Edge, at: number, value: number | null, active: number, through = false): Chain {
  const next = setEdgeCell(holdLane(c, id, lane, active), id, lane, which, at, value);
  return through ? setEdgeCell(next, id, lane, which, at, value, active) : next;
}

/** `take lead` or `take tail` of slot `active` switched, as a cell. */
export function editTake(c: Chain, id: string, lane: number, which: Edge, on: boolean, active: number, through = false): Chain {
  const next = setTake(holdLane(c, id, lane, active), id, lane, which, on);
  return through ? setTake(next, id, lane, which, on, active) : next;
}

/** Store: what the editor shows for slot `active` (its edits, the slot's cells elsewhere) goes into slot `slot`, lane by lane. */
export function storeEdgeBuffer(c: Chain, id: string, slot: number, active: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !hasEdges(m) || !Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return c;
  let next = c;
  editorEdges(m, active).forEach((l, i) => { next = writeLane(next, id, i, slot, { lead: l.lead.slice(), tail: l.tail.slice(), takeLead: l.takeLead, takeTail: l.takeTail }); });
  return next;
}

/** The edits are dropped: every lane shows its slot's cells again. */
export function discardEdgeBuffer(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m?.tables?.edgeslot?.some((v) => v >= 0)) return c;
  return mapModule(c, id, (x) => ({ ...x, tables: { ...(x.tables ?? {}), edgeslot: (x.tables?.edgeslot ?? []).map(() => -1) } }));
}
