// turing: the files of one lane (pure). A **sequence** is the loop of one lane: its STEPS_MAX values (from the tape, or from one lane of a memory slot). A **lane** is everything of one
// lane: its settings (the tables of the module for it, and its name; no cables), its tape and its loop in each of the memory slots (null: the slot was empty)..

import { numberedSlotIds } from "../slots.ts";
import type { Chain, Module } from "../types.ts";
import { LANES_MAX, SLOTS, STEPS_MAX, VALUE_MAX } from "./core.ts";
import { LANE_TABLES, laneStepDefaults, setLaneStepDefaults, setTuringName, setTuringTable, tableOnlyWhereMade } from "./ops.ts";
import { laneNumber } from "./output-names.ts";
import { fileFormat, isFormat } from "../../brand.ts";

export const SEQUENCE_FORMAT = fileFormat("turing-sequence");
export const LANE_FORMAT = fileFormat("turing-lane");
const VERSION = 1;

export interface SequenceFile {
  /** what the file was made from (the name of the lane, or its number), for the status line */
  name: string;
  steps: number[];
  /** a Sequencer lane: its lead and tail as they play (as many cells as their lengths, -1 empty), and its take flags where they are off */
  lead?: number[];
  tail?: number[];
  takeLead?: boolean;
  takeTail?: boolean;
}

/** The lead and tail of one sequence of a Sequencer lane in a lane file: all 16 cells of each, and the take flags. */
export interface SequenceEdges {
  lead: number[];
  tail: number[];
  takeLead: boolean;
  takeTail: boolean;
}

export interface LaneFile {
  name: string;
  /** the settings of the lane: table → value (the tables of `LANE_TABLES`) */
  settings: Record<string, number>;
  stepDefaults?: number[];
  tape: number[];
  /** the loop of the lane in each memory slot; null: nobody stored into that slot */
  memory: (number[] | null)[];
  /** the step locks of the lane (1 locked; a Sequence lane), its master's own value, and both in each memory slot (null: none); missing in an older file */
  locks?: number[];
  master?: number;
  memoryLocks?: (number[] | null)[];
  memoryMasters?: (number | null)[];
  /** a Sequencer lane: the lead and tail of the editor's sequence and of each memory slot (null: nobody stored into it) */
  edges?: SequenceEdges;
  memoryEdges?: (SequenceEdges | null)[];
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** A loop as it is read from a file: numbers 0..VALUE_MAX (rounded), at most STEPS_MAX of them; null if it is not a list of numbers. */
function steps(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
  return v.slice(0, STEPS_MAX).map((x) => Math.max(0, Math.min(VALUE_MAX, Math.round(x as number))));
}

function parse(text: string, kind: string, what: string): Record<string, unknown> | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return `that is not a ${what} file`;
  }
  if (!isObject(data) || !isFormat(data.format, kind)) return `that is not a ${what} file`;
  if (typeof data.version !== "number" || data.version > VERSION) return `the ${what} file is from a newer version`;
  return data;
}

export function serializeSequence(s: SequenceFile): string {
  return JSON.stringify({ format: SEQUENCE_FORMAT, version: VERSION, name: s.name, steps: s.steps, ...(s.lead ? { lead: s.lead } : {}), ...(s.tail ? { tail: s.tail } : {}),
    ...(s.takeLead === false ? { takeLead: false } : {}), ...(s.takeTail === false ? { takeTail: false } : {}) });
}

/** Cells of a lead or tail as read from a file: numbers -1 (empty) .. VALUE_MAX, at most `max`; null if it is not a list of numbers. */
function cells(v: unknown, max: number): number[] | null {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
  return v.slice(0, max).map((x) => ((x as number) < 0 ? -1 : Math.min(VALUE_MAX, Math.round(x as number))));
}

/** The lead and tail of a sequence in a lane file, as far as they are valid. */
function sequenceEdges(v: unknown): SequenceEdges | null {
  if (!isObject(v)) return null;
  return { lead: cells(v.lead, 16) ?? [], tail: cells(v.tail, 16) ?? [], takeLead: v.takeLead !== false, takeTail: v.takeTail !== false };
}

export function parseSequence(text: string): SequenceFile | string {
  const d = parse(text, "turing-sequence", "sequence");
  if (typeof d === "string") return d;
  const st = steps(d.steps);
  if (!st) return "the sequence file has no steps";
  const lead = cells(d.lead, 16);
  const tail = cells(d.tail, 16);
  return { name: typeof d.name === "string" ? d.name : "", steps: st, ...(lead ? { lead } : {}), ...(tail ? { tail } : {}), ...(d.takeLead === false ? { takeLead: false } : {}), ...(d.takeTail === false ? { takeTail: false } : {}) };
}

export function serializeLane(l: LaneFile): string {
  const extra = { ...(l.locks ? { locks: l.locks } : {}), ...(l.master !== undefined ? { master: l.master } : {}), ...(l.memoryLocks ? { memoryLocks: l.memoryLocks } : {}), ...(l.memoryMasters ? { memoryMasters: l.memoryMasters } : {}),
    ...(l.edges ? { edges: l.edges } : {}), ...(l.memoryEdges ? { memoryEdges: l.memoryEdges } : {}) };
  return JSON.stringify({ format: LANE_FORMAT, version: VERSION, name: l.name, settings: l.settings, ...(l.stepDefaults ? { stepDefaults: l.stepDefaults } : {}), tape: l.tape, memory: l.memory, ...extra }, null, 1);
}

export function parseLane(text: string): LaneFile | string {
  const d = parse(text, "turing-lane", "lane");
  if (typeof d === "string") return d;
  const tape = steps(d.tape);
  if (!tape) return "the lane file has no tape";
  const settings: Record<string, number> = {};
  if (isObject(d.settings)) for (const id of LANE_TABLES) if (typeof d.settings[id] === "number" && Number.isFinite(d.settings[id])) settings[id] = d.settings[id] as number;
  const mem = Array.isArray(d.memory) ? d.memory : [];
  const memory = Array.from({ length: SLOTS }, (_x, k) => steps(mem[k]));
  // the step locks and the masters, as far as they are valid
  const flags = (v: unknown): number[] | null => (Array.isArray(v) && v.every((x) => typeof x === "number") ? v.slice(0, STEPS_MAX).map((x) => ((x as number) > 0 ? 1 : 0)) : null);
  const value = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(VALUE_MAX, Math.round(v))) : null);
  const stepDefaults = Array.isArray(d.stepDefaults) && d.stepDefaults.every((v) => value(v) !== null) ? d.stepDefaults.map((v) => value(v)!) : undefined;
  const locks = flags(d.locks);
  const master = value(d.master);
  const memoryLocks = Array.isArray(d.memoryLocks) ? Array.from({ length: SLOTS }, (_x, k) => flags((d.memoryLocks as unknown[])[k])) : undefined;
  const memoryMasters = Array.isArray(d.memoryMasters) ? Array.from({ length: SLOTS }, (_x, k) => value((d.memoryMasters as unknown[])[k])) : undefined;
  const edges = sequenceEdges(d.edges);
  const memoryEdges = Array.isArray(d.memoryEdges) ? Array.from({ length: SLOTS }, (_x, k) => sequenceEdges((d.memoryEdges as unknown[])[k])) : undefined;
  return { name: typeof d.name === "string" ? d.name : "", settings, tape, memory, ...(stepDefaults ? { stepDefaults } : {}), ...(locks ? { locks } : {}), ...(master !== null ? { master } : {}), ...(memoryLocks ? { memoryLocks } : {}), ...(memoryMasters ? { memoryMasters } : {}),
    ...(edges ? { edges } : {}), ...(memoryEdges ? { memoryEdges } : {}) };
}

/** The settings of lane `i` of a Turing module: a value for each table, and its name. */
export function laneSettings(m: Module, i: number): Pick<LaneFile, "settings" | "name" | "stepDefaults"> {
  const settings: Record<string, number> = {};
  for (const id of LANE_TABLES) {
    const v = m.tables?.[id]?.[i];
    if (typeof v === "number") settings[id] = v;
  }
  const stepDefaults = laneStepDefaults(m, i);
  return { settings, name: m.names?.[i] ?? "", ...(stepDefaults.length ? { stepDefaults } : {}) };
}

/** Give lane `i` of the module `id` the settings of a lane file (the tables it has; the others stay) and its name. */
export function applyLaneSettings(c: Chain, id: string, i: number, l: Pick<LaneFile, "settings" | "name" | "stepDefaults">): Chain {
  if (!Number.isInteger(i) || i < 0 || i >= LANES_MAX || !c.modules.some((m) => m.id === id)) return c;
  let next = c;
  const m = c.modules.find((x) => x.id === id);
  // a table only some lane modules have (a Sequencer's lead and tail lengths) goes only into a module that has it
  for (const [table, v] of Object.entries(l.settings)) if (!tableOnlyWhereMade(table) || m?.tables?.[table]) next = setTuringTable(next, id, table, i, v);
  next = setLaneStepDefaults(next, id, i, l.stepDefaults ?? []);
  return setTuringName(next, id, i, l.name);
}

/** How many steps the loop of lane `i` has: its own length, or the length knob of the module when the lane follows it (its length is 0, `main`). */
export function laneLength(m: Module, i: number): number {
  const own = m.tables?.length?.[i] ?? 0;
  const main = m.knobs.find((k) => k.id === "length")?.value ?? 16;
  return Math.max(1, Math.min(STEPS_MAX, Math.round(own > 0 ? own : main)));
}

/** A sequence over the whole tape (STEPS_MAX steps): it is repeated from its start as often as it fits, so a loop of any length plays it repeated (it is longer) or cut (it is shorter). */
export function repeatSteps(steps: readonly number[]): number[] {
  if (steps.length === 0) return [];
  return Array.from({ length: STEPS_MAX }, (_x, k) => steps[k % steps.length]);
}

/** The name of a lane for the status line and the file name: its own name, or `lane n`. */
export const laneLabel = (m: Module, i: number): string => (m.names?.[i] ? m.names[i] : `lane ${laneNumber(m, i)}`);
