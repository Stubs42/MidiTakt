// turing: editing the tables of the module (pure functions on the strip).

import { setWidgetDefaults, widgetDefaults } from "../../ui/widget-defaults.ts";
import { parseNote } from "../../ui/edit.ts";
import { mapModule, outName, remapModuleConnections, removeSlotOutputs, setChoice, setKnob } from "../../ui/chain.ts";
import { duplicateOutputName, laneOutputIds } from "./output-names.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, Conn, GridSetting, Knob, Module } from "../types.ts";
import { mkKnob } from "../helpers.ts";
import { LANES_MAX, STEPS_MAX, VALUE_MAX, isStepless, keepsLoops, clipboardEditLength, shiftLoopMarkers } from "./core.ts";
import type { LaneClipboardEdit } from "./core.ts";
import { forgetViewGroup, forgetViewLane, swapViewVoices } from "./views.ts";
import { parseCondition } from "../sequencer/conditions.ts";

/** The longest name of a lane. */
export const NAME_LENGTH = 5;

/** A numeric table sentinel outside the allowed range of signed integer anchors. */
export const Y_GRID_NO_ANCHOR = Number.MIN_SAFE_INTEGER - 1;

/**
 * The tables of a lane module, one value for each lane (`width`: that many values for each lane, lane after lane). `only`: a table only the modules that have it in their template have
 * (not one of every new lane module's), so a lane file brings it only into such a module.
 */
const RANGES: Record<string, { min: number; max: number; def: number; width?: number; only?: boolean }> = {
  // 0 is `main`: the lane follows the length knob of the module
  length: { min: 0, max: STEPS_MAX, def: 0 },
  lengthMode: { min: 0, max: 1, def: 0 },
  selectionEdit: { min: 0, max: 2, def: 0 },
  rubberSpan: { min: 1, max: STEPS_MAX, def: 4 },
  rubberCurve: { min: -100, max: 100, def: 0 },
  rubberBoundary: { min: 0, max: 2, def: 0 },
  lock: { min: 0, max: 1, def: 0 },
  // 1: the lane is gated: a step with a high value pulls its output low for a moment (a millisecond) before the value, so every such step is a new gate
  gated: { min: 0, max: 1, def: 0 },
  edit: { min: 0, max: 1, def: 1 },
  hue: { min: -1, max: 359, def: -1 },
  low: { min: 0, max: VALUE_MAX, def: 0 },
  high: { min: 0, max: VALUE_MAX, def: VALUE_MAX },
  // -1 leaves double-click reset unset.
  // Equal endpoints leave the lane in its normal format.
  displayLow: { min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER, def: 0 },
  displayHigh: { min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER, def: 0 },
  // how the values of the lane are shown (the low and high fields): 0 = 14 bit, 1 = 7 bit, 2 = pitch (note names), 3 drum velocity, 4 condition, 5 drum hits
  fmt: { min: 0, max: 5, def: 0 },
  // where the thin bar of the drum velocity display stands in the bar of the raw value: 0 = as wide as the raw bar, 1 = centre, 2 = left, 3 = right (a view setting only)
  overlay: { min: 0, max: 3, def: 0 },
  // lanes that are not shown (1) unless the choice `showhidden` is on; a view setting only
  hidden: { min: 0, max: 1, def: 0 },
  // -1 inherits the module grid, 0 explicitly hides it, and positive values are step intervals.
  gridstep: { min: -1, max: STEPS_MAX, def: -1 },
  gridaccent: { min: 0, max: STEPS_MAX, def: 0 },
  yGridStep: { min: -1, max: Number.MAX_SAFE_INTEGER, def: -1 },
  yGridAccent: { min: 0, max: Number.MAX_SAFE_INTEGER, def: 0 },
  yGridAnchor: { min: Y_GRID_NO_ANCHOR, max: Number.MAX_SAFE_INTEGER, def: Y_GRID_NO_ANCHOR },
  columnlock: { min: 0, max: 1, def: 0 },
  // how the loop is drawn: 0 = bars, 1 = a stepped line (a horizontal line at the value of every step, joined to its neighbours by vertical lines on the gaps); a view setting only
  style: { min: 0, max: 1, def: 0 },
  // show values: 1 writes the value of each step on its bar (inside below its top, or above a short bar); a view setting only
  showvalues: { min: 0, max: 1, def: 0 },
  // Short lanes repeat on the shared grid by default. 1 stretches the real steps across the row.
  stepDisplay: { min: 0, max: 1, def: 0 },
  // The editor fits the lane range by default (0 or legacy on, 1). Use 2 for an explicit full-scale view.
  fit: { min: 0, max: 2, def: 0 },
  // how the bars of the loop are drawn (and edited): 0 = from the bottom (unipolar), 1 = from the middle (bipolar); a view setting only
  bipolar: { min: 0, max: 1, def: 0 },
  // the group of the lane: 0 = in none, it is in `all`; g = `group g`
  group: { min: 0, max: 8, def: 0 },
  // the voice of the lane: the place of its value in the list of its group; no two lanes of a group have the same (a new module: the number of the lane)
  voice: { min: 1, max: LANES_MAX, def: 1 },
  // the lane shows and puts out only whole values of its format (a switch to pitch turns it on)
  snap: { min: 0, max: 1, def: 0 },
  // step locks of a Sequence lane: 1 = the lane has a master (`master n`), an unlocked step plays it; `autolock` 1 = a change of a step locks it
  steplocks: { min: 0, max: 1, def: 0 },
  autolock: { min: 0, max: 1, def: 0 },
  // the lead and tail of a Sequencer lane: their lengths (0 = none), the take flags of the editor's sequence, and the cells (16 for each lane, -1 empty)
  leadlen: { min: 0, max: 16, def: 0, only: true },
  taillen: { min: 0, max: 16, def: 0, only: true },
  takelead: { min: 0, max: 1, def: 1, only: true },
  taketail: { min: 0, max: 1, def: 1, only: true },
  // the loop of a Sequencer lane: 0 = main (the step at the module's head), 1 = free (it runs over its own length and does not start again with the main loop)
  freeloop: { min: 0, max: 1, def: 0, only: true },
  // the steps of a lane loop: 1 based, 0 not set (from: the first step; to: the lane's end), read as the Head's `from` and `to`
  loopfrom: { min: 0, max: 128, def: 0, only: true },
  loopto: { min: 0, max: 128, def: 0, only: true },
  leadcells: { min: -1, max: VALUE_MAX, def: -1, width: 16, only: true },
  tailcells: { min: -1, max: VALUE_MAX, def: -1, width: 16, only: true },
  // the slot whose lead and tail the editor's cells of a lane hold as edits not stored (-1: none, the lane shows its slot's cells)
  edgeslot: { min: -1, max: 15, def: -1, only: true },
};

/** How many values a table holds for each lane (1 for most). */
const widthOf = (table: string): number => RANGES[table]?.width ?? 1;

/** A table with lane `lane` taken out: the lanes after it move up; the end is filled with the default (`size`: the length the list keeps, LANES_MAX lanes for the module's own tables). */
function withoutLane(table: string, list: readonly number[], lane: number, size: number): number[] {
  const w = widthOf(table);
  const def = RANGES[table]?.def ?? 0;
  return Array.from({ length: size }, (_x, k) => { const at = Math.floor(k / w) < lane ? k : k + w; return list[at] ?? def; });
}

/** A table with its lanes in a new order (`order[i]`: the old lane at place i, for the `count` lanes in use; the lanes past them stay). */
function reordered(table: string, list: readonly number[], order: readonly number[], size: number): number[] {
  const w = widthOf(table);
  const def = RANGES[table]?.def ?? 0;
  return Array.from({ length: size }, (_x, k) => { const lane = Math.floor(k / w); const at = lane < order.length ? order[lane] * w + (k % w) : k; return list[at] ?? def; });
}

/** The memory slots of a module (`Module.memory`, a Sequencer's lead and tail) with each slot's lane tables changed alike. */
const slotsMapped = (m: Module, f: (table: string, list: number[]) => number[]): Pick<Module, "memory"> =>
  (m.memory ? { memory: m.memory.map((slot) => (slot ? { ...slot, tables: Object.fromEntries(Object.entries(slot.tables).map(([t, list]) => [t, f(t, list)])) } : slot)) } : {});

/** The master of a Sequence lane: a knob of its own for each lane, not on the grid (the lane row draws it as a cell); what an unlocked step plays. */
export const masterKnob = (lane: number): Knob => mkKnob(`master ${lane + 1}`, "master", 0, VALUE_MAX, Math.round(VALUE_MAX / 2));

/** The middle of a lane's range (`low` .. `high`): where its master starts and what its double click goes back to. */
export const laneMiddle = (m: Pick<Module, "tables">, lane: number): number => Math.round(((m.tables?.low?.[lane] ?? 0) + (m.tables?.high?.[lane] ?? VALUE_MAX)) / 2);

/** The average of a lane's steps (rounded), null without steps: where its master starts when step locks go on (a lane of one value does not jump). */
export function stepsAverage(steps: readonly number[]): number | null {
  return steps.length === 0 ? null : Math.round(steps.reduce((a, v) => a + v, 0) / steps.length);
}

/** Switch the step locks of a Sequence lane on or off. On: the master goes to `start` (the average of the lane's steps, the page knows them), else the middle of
 * the lane's range. Off: auto lock goes off with it. */
export function setStepLocks(c: Chain, id: string, lane: number, on: boolean, start?: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !isStepless(m)) return c;
  if (!on) return setTuringTable(setTuringTable(c, id, "steplocks", lane, 0), id, "autolock", lane, 0);
  return setKnob(setTuringTable(c, id, "steplocks", lane, 1), id, `master ${numberedSlotIds(m, "in")[lane]}`, start ?? laneMiddle(m, lane));
}

export const fitsLaneRange = (fit: number | undefined): boolean => fit !== 2;

/** Whether a value lies past what lane `i` shows (drawn at the edge, red): outside its `low` .. `high` while the lane is scaled to that range, else outside the 14 bits. */
export function pastShown(m: Pick<Module, "tables">, i: number, v: number): boolean {
  // a condition lane has no range (its values are bits)
  if (m.tables?.fmt?.[i] === CONDITION_FORMAT) return false;
  const lo0 = m.tables?.low?.[i] ?? 0;
  const hi0 = m.tables?.high?.[i] ?? VALUE_MAX;
  const [lo, hi] = fitsLaneRange(m.tables?.fit?.[i]) && hi0 !== lo0 ? [Math.min(lo0, hi0), Math.max(lo0, hi0)] : [0, VALUE_MAX];
  return v < lo || v > hi;
}

/** The tables that hold the settings of a lane (what an exported lane takes along; not the groups, which belong to the module the lane is in). */
export const LANE_TABLES: readonly string[] = Object.keys(RANGES).filter((t) => t !== "group" && t !== "voice" && widthOf(t) === 1);

/** A table that only some lane modules have (it is not made for every new one; a lane file brings it only into a module that has it). */
export const tableOnlyWhereMade = (table: string): boolean => !!RANGES[table]?.only;

/** The tables of a new module: one value for each lane. */
export const defaultTables = (): Record<string, number[]> =>
  Object.fromEntries(Object.entries(RANGES).filter(([, r]) => !r.only).map(([id, r]) => [id, Array.from({ length: LANES_MAX }, (_x, i) => (id === "voice" ? i + 1 : r.def))]));

/** Set one value of a table (the length, lock, edit or colour of lane `i`), kept inside its range. */
export function setTuringTable(c: Chain, id: string, table: string, i: number, value: number): Chain {
  const r = RANGES[table];
  if (!r || !Number.isInteger(i) || i < 0 || i >= LANES_MAX || !Number.isFinite(value)) return c;
  const v = Math.max(r.min, Math.min(r.max, Math.round(value)));
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const list = Array.from({ length: LANES_MAX }, (_, k) => rows[table]?.[k] ?? r.def);
    list[i] = v;
    rows[table] = list;
    return { ...m, tables: rows };
  });
}

/** Whether lane `i` is a main lane (its length is `main`, not a number). */
export const isMainLane = (m: Pick<Module, "tables">, i: number): boolean => !((m.tables?.length?.[i] ?? 0) > 0);

/** Whether insert and delete keep the length of lane `i`: a main lane goes by the module's `length` toggle, a lane of its own length by its own length mode. */
export const laneFixed = (m: Pick<Module, "tables" | "choices">, i: number): boolean =>
  isMainLane(m, i) ? (m.choices?.find((x) => x.id === "lengthmode")?.value ?? 0) !== 1 : m.tables?.lengthMode?.[i] !== 1;

/** The strip after an edit of the steps of lanes (insert, delete, paste): a lane of its own length that grows or shrinks gets its new length; the main lanes, dynamic, move the `length`
 * knob and the loop markers `from` / `to` (where the module has them) with the steps. Null: the edit does not fit the lanes as the strip has them (their length or their mode). */
export function clipboardEditChain(c: Chain, id: string, lanes: readonly { lane: number; edit: LaneClipboardEdit }[], length: number, fixed: boolean): Chain | null {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || !lanes.length) return null;
  const knobOf = (k: string): number | undefined => m.knobs.find((x) => x.id === k)?.value;
  const mainLength = Math.round(knobOf("length") ?? 16);
  let next = c;
  let main: { length: number; edit: LaneClipboardEdit } | null = null;
  for (const { lane, edit } of lanes) {
    const isMain = isMainLane(m, lane);
    const own = isMain ? mainLength : m.tables!.length![lane];
    const resized = clipboardEditLength(own, laneFixed(m, lane), edit);
    if (own !== length || laneFixed(m, lane) !== fixed || resized === null) return null;
    if (resized === own) continue;
    if (isMain) main ??= { length: resized, edit };
    else next = setTuringTable(next, id, "length", lane, resized);
  }
  if (!main) return next;
  next = setKnob(next, id, "length", main.length);
  const from = knobOf("from");
  const to = knobOf("to");
  if (from === undefined || to === undefined) return next;
  const moved = shiftLoopMarkers(Math.round(from), Math.round(to), main.edit);
  return setKnob(setKnob(next, id, "from", Math.min(moved.from, STEPS_MAX)), id, "to", Math.min(moved.to, STEPS_MAX));
}

/** Empty disables the lane grid. A second number sets how often to accent a grid line. */
export function parseLaneGrid(text: string, max = STEPS_MAX): [step: number, accent: number] | null {
  const field = text.trim();
  if (!field) return [0, 0];
  if (!/^\d+(?:\s+\d+)?$/.test(field)) return null;
  const [step, accent] = field.split(/\s+/).map(Number);
  if (step < 1 || step > max || (accent !== undefined && (accent < 1 || accent > max))) return null;
  return [step, accent ?? 0];
}

/** The optional third value is an absolute displayed value for the accent grid. */
export function parseLaneYGrid(text: string): [step: number, accent: number, anchor: number] | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length > 3) return null;
  const grid = parseLaneGrid(parts.slice(0, 2).join(" "), Number.MAX_SAFE_INTEGER);
  if (!grid) return null;
  if (parts.length < 3) return [...grid, Y_GRID_NO_ANCHOR];
  const anchor = Number(parts[2]);
  return /^[+-]?\d+$/.test(parts[2]) && Number.isSafeInteger(anchor) ? [...grid, anchor] : null;
}

const GRID_TABLES = { x: ["gridstep", "gridaccent"], y: ["yGridStep", "yGridAccent"] } as const;

/** Read what was typed into an x-grid or y-grid field: in a lane `0` follows the module's grid, `beats` in the module's x-grid follows the beats; null: not a grid. */
export function parseGridSetting(axis: "x" | "y", text: string, lane: boolean): GridSetting | null {
  const input = text.trim();
  if (lane && input === "0") return [-1, 0];
  if (!lane && axis === "x" && /^beats$/i.test(input)) return [-1, 0];
  if (axis === "x") return parseLaneGrid(input);
  const parsed = parseLaneYGrid(input);
  if (!parsed) return null;
  const [step, accent, anchor] = parsed;
  return anchor === Y_GRID_NO_ANCHOR ? [step, accent] : [step, accent, anchor];
}

/** The grid of the module on an axis, or of one lane (`inherit`: a lane that follows the module gets the module's grid). */
export function gridSetting(m: Module, axis: "x" | "y", lane?: number, inherit = false): GridSetting {
  const shared: GridSetting = m.laneGrids?.[axis] ?? [0, 0];
  if (lane === undefined) return shared;
  const [stepTable, accentTable] = GRID_TABLES[axis];
  const step = m.tables?.[stepTable]?.[lane] ?? -1;
  if (step === -1 && inherit) return shared;
  const accent = m.tables?.[accentTable]?.[lane] ?? 0;
  const anchor = m.tables?.yGridAnchor?.[lane] ?? Y_GRID_NO_ANCHOR;
  return axis === "y" && anchor !== Y_GRID_NO_ANCHOR ? [step, accent, anchor] : [step, accent];
}

/** Set the grid of the module on an axis, or of one lane when `lane` is given. */
export function setGridSetting(c: Chain, id: string, axis: "x" | "y", grid: GridSetting, lane?: number): Chain {
  if (lane === undefined) return mapModule(c, id, (m) => ({ ...m, laneGrids: { x: gridSetting(m, "x"), y: gridSetting(m, "y"), [axis]: grid } }));
  const [stepTable, accentTable] = GRID_TABLES[axis];
  const next = setTuringTable(setTuringTable(c, id, stepTable, lane, grid[0]), id, accentTable, lane, grid[1]);
  return axis === "y" ? setTuringTable(next, id, "yGridAnchor", lane, grid[2] ?? Y_GRID_NO_ANCHOR) : next;
}

/** Keep the old div-dependent x-grid and any lanes that disabled it in the old per-lane mode. */
export function upgradeLaneGrids(m: Module): Module {
  if (!savedWithLoops(m.type) || m.laneGrids) return m;
  const mode = m.choices?.find((choice) => choice.id === "grid")?.value ?? 0;
  const { grid, ...tables } = m.tables ?? {};
  if (mode === 2 && grid) {
    tables.gridstep = Array.from({ length: LANES_MAX }, (_x, lane) => {
      const step = tables.gridstep?.[lane] ?? -1;
      return step < 0 && grid[lane] === 0 ? 0 : step;
    });
  }
  return { ...m, tables, choices: m.choices?.filter((choice) => choice.id !== "grid"), laneGrids: { x: [mode === 1 || mode === 2 ? -1 : 0, 0], y: [0, 0] } };
}

function clearOutputAliases(m: Module, outputs: readonly string[]): Module {
  if (!m.outAlias || !outputs.some((out) => m.outAlias?.[out] !== undefined)) return m;
  const outAlias = { ...m.outAlias };
  for (const out of outputs) delete outAlias[out];
  const { outAlias: _old, ...rest } = m;
  return Object.keys(outAlias).length ? { ...rest, outAlias } : rest;
}

function namedLane(m: Module, i: number, text: string): Module {
  const names = Array.from({ length: LANES_MAX }, (_, k) => m.names?.[k] ?? "");
  const name = text.trim().slice(0, NAME_LENGTH);
  if (names[i] === name) return m;
  names[i] = name;
  return { ...clearOutputAliases(m, laneOutputIds(m, i)), names };
}

function conflictMessage(m: Module, outputs: readonly string[], entered = ""): string | null {
  const name = entered.toLowerCase();
  const taken = name && m.outputs.some((out) => !outputs.includes(out) &&
    (out.toLowerCase() === name || outName(m, out).toLowerCase() === name));
  const duplicate = taken ? entered : duplicateOutputName(m, outputs);
  return duplicate === null ? null : `Output name “${duplicate}” is already used in this module.`;
}

/** What is wrong with the name for a lane (its outputs would take a name another output of the module has), or null when it can be given ( from 2.287). */
export function laneNameProblem(m: Module, lane: number, text: string): string | null {
  const next = namedLane(m, lane, text);
  return conflictMessage(next, laneOutputIds(m, lane), next.names?.[lane]);
}

/** The name of a lane: up to 5 characters; empty shows its number. */
export function setTuringName(c: Chain, id: string, i: number, text: string): Chain {
  if (!Number.isInteger(i) || i < 0 || i >= LANES_MAX) return c;
  const m = c.modules.find((item) => item.id === id);
  if (!m) return c;
  const next = namedLane(m, i, text);
  return next === m || conflictMessage(next, laneOutputIds(m, i), next.names?.[i]) ? c : mapModule(c, id, () => next);
}

const isLaneIn = (n: string): boolean => /^in \d+$/.test(n);

/** The most groups of a Turing module: the outputs `group 1` .. `group 8`, a bit each in the table `groups`. */
export const GROUPS_MAX = 8;

/** The longest name of a group (as a lane or a view). */
export const GROUP_NAME_MAX = 5;

/** The name and colour of group `g`: empty and -1 while none was given. */
export const groupLook = (m: Pick<Module, "groupLooks">, g: number): { name: string; hue: number } => m.groupLooks?.[g] ?? { name: "", hue: -1 };

/** What a group is called in the page: its name, else `group n`. */
export const groupName = (m: Pick<Module, "groupLooks">, g: number): string => groupLook(m, g).name || `group ${g}`;

function updatedGroupLook(m: Module, g: number, patch: { name?: string; hue?: number }): Module {
  const looks = Array.from({ length: groupCountOf(m) + 1 }, (_x, k) => groupLook(m, k));
  const name = (patch.name ?? looks[g].name).trim().slice(0, GROUP_NAME_MAX);
  const base = name === looks[g].name ? m : clearOutputAliases(m, [`group ${g}`]);
  looks[g] = { ...looks[g], ...patch, name };
  return { ...base, groupLooks: looks };
}

/** What is wrong with the name for a group (its output would take a name another output of the module has), or null when it can be given. */
export function groupNameProblem(m: Module, g: number, text: string): string | null {
  return conflictMessage(updatedGroupLook(m, g, { name: text }), [`group ${g}`]);
}

/** Group names change the output's name while cables retain its stable ID. */
export function setGroupLook(c: Chain, id: string, g: number, patch: { name?: string; hue?: number }): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || !Number.isInteger(g) || g < 0 || g > groupCountOf(m)) return c;
  const next = updatedGroupLook(m, g, patch);
  if (patch.name !== undefined && conflictMessage(next, [`group ${g}`])) return c;
  return mapModule(c, id, () => next);
}

/** The number of groups of a module: its `group n` outputs. */
export const groupCountOf = (m: { outputs: readonly string[] }): number => m.outputs.filter((o) => /^group [1-9]\d*$/.test(o)).length;

/** The outputs of a Turing module with `n` lanes and `g` groups: the step, `all`, the value of each lane, the tape of each lane, the groups. */
/** the lane slots of a Turing (the Sequence has its own, `all`, a `tape` for each lane, no `step` and no `cv`) */
const TURING_LANES = { output: "cv", fixedOutputs: ["step", "reset", "group 0", "mem"], extraOutputs: ["tape"] };
export const outputsFor = (ids: readonly number[], g = 0, ls: { output: string; fixedOutputs: string[]; extraOutputs?: string[]; twinOutputs?: string } = TURING_LANES): string[] => {
  const lanes = (prefix: string): string[] => ids.map((id) => `${prefix} ${id}`);
  return [...ls.fixedOutputs, ...(ls.output ? lanes(ls.output) : []), ...(ls.extraOutputs ?? []).flatMap(lanes), ...Array.from({ length: g }, (_x, i) => (ls.twinOutputs ? [`group ${i + 1}`, `${ls.twinOutputs} ${i + 1}`] : [`group ${i + 1}`])).flat()];
};

/** The number of lanes of a Turing module: its `in n` slots. */
export const laneCountOf = (m: { inputs: { name: string }[] }): number => m.inputs.filter((x) => isLaneIn(x.name)).length;

/** Add a lane: a new `in n` slot and a `cv n` output (nothing is connected to them). Not beyond LANES_MAX. */
export function addLane(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || laneCountOf(m) >= LANES_MAX) return c;
  const ids = numberedSlotIds(m, "in");
  const n = freeSlotId(ids);
  // it is in `all`, with the lowest voice that no lane has
  const used = new Set(usedVoices(m));
  let voice = 1;
  while (used.has(voice) && voice < LANES_MAX) voice++;
  const place = ids.length;
  const grown = mapModule(c, id, (x) => ({
    ...x,
    inputs: [...x.inputs, { name: `in ${n}`, type: "value" as const, conn: "auto" as const }],
    outputs: outputsFor([...ids, n], groupCountOf(x), x.laneSlots),
    // a Sequence lane has its master
    ...(isStepless(x) ? { knobs: [...x.knobs, masterKnob(n - 1)] } : {}),
  }));
  return setTuringTable(setTuringTable(grown, id, "group", place, 0), id, "voice", place, voice);
}

const laneDefaultKey = (slot: number): string => `lane ${slot}`;

/** The values a double click on a step of lane `lane` goes through (the lane's defaults, kept with the module's widget defaults). */
export function laneStepDefaults(module: Module, lane: number): number[] {
  return widgetDefaults(module, laneDefaultKey(numberedSlotIds(module, "in")[lane]));
}

/** Set the values a double click on a step of the lane goes through. */
export function setLaneStepDefaults(c: Chain, id: string, lane: number, values: readonly number[]): Chain {
  const module = c.modules.find((m) => m.id === id);
  const slot = module && numberedSlotIds(module, "in")[lane];
  if (!slot) return c;
  return setWidgetDefaults(c, id, laneDefaultKey(slot), values);
}

/** Remove a lane by display position. Only its own slot names and cables go away. */
export function removeLane(c: Chain, id: string, lane: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || laneCountOf(m) <= 1 || !Number.isInteger(lane) || lane < 0 || lane >= laneCountOf(m)) return c;
  const number = numberedSlotIds(m, "in")[lane];
  const shift = <T>(list: readonly T[] | undefined, def: T): T[] =>
    Array.from({ length: LANES_MAX }, (_, i) => (i < lane ? list?.[i] : list?.[i + 1]) ?? def);
  return mapModule(setWidgetDefaults(removeSlotOutputs(c, id, laneOutputIds(m, lane)), id, laneDefaultKey(number), []), id, (x) => ({
    ...forgetViewLane(x, number),
    inputs: x.inputs.filter((slot) => slot.name !== `in ${number}`),
    knobs: x.knobs.filter((knob) => knob.id !== `master ${number}`),
    tables: Object.fromEntries(Object.entries(x.tables ?? {}).map(([name, list]) => [name, withoutLane(name, list, lane, LANES_MAX * widthOf(name))])),
    // a slot keeps the rows of the lanes it was stored with: one row fewer
    ...slotsMapped(x, (t, list) => withoutLane(t, list, lane, Math.max(0, list.length - widthOf(t)))),
    names: shift(x.names, ""),
  }));
}

/** The order of the lanes after lane `from` moves to place `to` (0 based): the old lane at each new place. */
export function laneOrder(count: number, from: number, to: number): number[] {
  const order = Array.from({ length: count }, (_x, i) => i);
  const [lane] = order.splice(from, 1);
  order.splice(to, 0, lane);
  return order;
}

/**
 * Move lane `from` to place `to` (0 based): it takes everything with it — its slot `in n` with its cable, its settings (every table: length, lock, range, display, groups), its
 * name — and the lanes between move by one place. What other modules read of the module (`cv n`, `tape n`) follows its lane. The loops and the memory slots move in the engine (the command
 * `moveLane`), in the same moment.
 */
export function moveLane(c: Chain, id: string, from: number, to: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const count = m ? laneCountOf(m) : 0;
  if (!m || !keepsLoops(m) || !Number.isInteger(from) || !Number.isInteger(to) || from === to || from < 0 || to < 0 || from >= count || to >= count) return c;
  const order = laneOrder(count, from, to);
  const reorder = <T>(list: readonly T[] | undefined, def: T): T[] => Array.from({ length: LANES_MAX }, (_x, i) => (i < count ? list?.[order[i]] : list?.[i]) ?? def);
  return mapModule(c, id, (x) => {
    const lanes = x.inputs.filter((slot) => isLaneIn(slot.name));
    const inputs = [...x.inputs.filter((slot) => !isLaneIn(slot.name)), ...order.map((old) => lanes[old])];
    return {
      ...x, inputs,
      outputs: outputsFor(numberedSlotIds({ inputs }, "in"), groupCountOf(x), x.laneSlots),
      tables: Object.fromEntries(Object.entries(x.tables ?? {}).map(([t, list]) => [t, reordered(t, list, order, LANES_MAX * widthOf(t))])),
      ...slotsMapped(x, (t, list) => reordered(t, list, order, list.length)),
      names: reorder(x.names, ""),
    };
  });
}

/** How the values of a lane are written: 14 bit (as they are), 7 bit (0..127) or as a pitch (the note number a value makes: the high 7 bits of the value). */
export const FORMATS = ["14 bit", "7 bit", "pitch", "drum velocity", "condition", "drum hits"] as const;
/** A lane of step conditions: its values are conditions, never snapped, scaled or clamped to a range. */
export const CONDITION_FORMAT = 4;
/** The formats a lane of this module offers in `show as` (`drum hits`, 5, after drum velocity): `condition` only where its lanes say so (`laneSlots.conditions`: the Sequencer). */
export const formatsOf = (m: { laneSlots?: { conditions?: boolean } }): number[] => (m.laneSlots?.conditions ? [0, 1, 2, 3, 5, CONDITION_FORMAT] : [0, 1, 2, 3, 5]);
/** Where the thin bar of the drum velocity display stands (the table `overlay`). */
export const OVERLAYS = ["full width", "centre", "left", "right"] as const;

/** The step of the values a lane shows with `snap` on: 128 in 7 bit, pitch and drum velocity (one number of the display); 1 in 14 bit, where nothing is to snap. */
export const snapStep = (fmt: number, snap: number): number => (snap > 0 && fmt > 0 && fmt !== CONDITION_FORMAT ? 128 : 1);

/** A value of a lane as it is shown and put out with a step of `step`: rounded down, as the number of the display is. */
export const snapDown = (v: number, step: number): number => (step > 1 ? Math.floor(v / step) * step : v);
/** A step of a lane with step locks as it plays: a locked step its own value, an unlocked one the master; rounded down to the lane's snap. */
export const lockedStep = (v: number, locked: boolean, master: number, snap: number): number => snapDown(locked ? v : master, snap);

/** The value (0..16383) of a number in the display of a format (the note number of a pitch, a 7 bit number), and the other way. */
export const fromDisplay = (fmt: number, n: number): number => (fmt === 0 || fmt === CONDITION_FORMAT ? n : Math.max(0, Math.min(127, Math.round(n))) * 128);
export const toDisplay = (fmt: number, v: number): number => (fmt === 0 || fmt === CONDITION_FORMAT ? v : Math.max(0, Math.min(127, Math.floor(v) >> 7)));

/** Parse a value in the lane's native format. Note names are accepted in every format. */
export function parseLaneValue(fmt: number, text: string): number | null {
  const part = text.trim().replace(/−/g, "-");
  if (!part) return null;
  // a condition lane takes a condition's name (`1,5,6:8`, `!fill`)
  if (fmt === CONDITION_FORMAT) return parseCondition(part);
  const note = parseNote(part.replace(/^(-?\d)-([A-Ga-g][#b]?)$/, "$2$1"));
  if (note !== null) return fromDisplay(2, note);
  const n = Number(part);
  return Number.isInteger(n) && n >= 0 && n <= (fmt === 0 ? VALUE_MAX : 127) ? fromDisplay(fmt, n) : null;
}

/** Parse the underlying bounds in the lane's usual format. */
export function parseLaneRange(fmt: number, text: string): [number, number] | null {
  const parts = text.trim().split(/\s+to\s+|\s+|;/).filter(Boolean);
  if (parts.length !== 2) return null;
  const [low, high] = parts.map((part) => parseLaneValue(fmt, part));
  return low === null || high === null ? null : [low, high];
}

/** Convert between the lane's native values and its optional display range. */
export function laneDisplay(tables: Record<string, number[]>, lane: number) {
  const a = tables.displayLow?.[lane] ?? 0;
  const b = tables.displayHigh?.[lane] ?? 0;
  const fmt = tables.fmt[lane];
  const first = toDisplay(fmt, tables.low[lane]);
  const last = toDisplay(fmt, tables.high[lane]);
  const min = Math.min(first, last);
  const max = Math.max(first, last);
  if (a === b || min === max) return null;
  return {
    format: (value: number): string => String(+(a + (toDisplay(fmt, value) - min) / (max - min) * (b - a)).toFixed(2)),
    parse: (text: string, allowOutsideRange = false): number | null => {
      const value = Number(text.trim().replace(",", "."));
      if (!text.trim() || !Number.isFinite(value)) return null;
      if (!allowOutsideRange && (value < Math.min(a, b) || value > Math.max(a, b))) return null;
      const native = min + (value - a) / (b - a) * (max - min);
      if (native < 0 || native > (fmt === 0 ? VALUE_MAX : 127)) return null;
      return fromDisplay(fmt, Math.round(native));
    },
  };
}

interface LaneYGridLine {
  at: number;
  bar: boolean;
  value: number;
}

/** Grid positions in pixels from the bottom, paired with their exact displayed values. */
export function laneYGridLines(tables: Record<string, number[]>, lane: number, low: number, high: number, pixels: number, minSpacing = 3, grid?: GridSetting): LaneYGridLine[] {
  const fmt = tables.fmt[lane];
  const [interval, accent, anchor = Y_GRID_NO_ANCHOR] = grid ?? [tables.yGridStep[lane], tables.yGridAccent[lane], tables.yGridAnchor?.[lane]];
  if (fmt > 1 || interval <= 0 || high <= low || pixels <= 1) return [];

  const nativeLow = toDisplay(fmt, Math.min(tables.low[lane], tables.high[lane]));
  const nativeHigh = toDisplay(fmt, Math.max(tables.low[lane], tables.high[lane]));
  const displaySpan = Math.abs(tables.displayHigh[lane] - tables.displayLow[lane]);
  const relabeled = displaySpan > 0 && nativeHigh > nativeLow;
  const origin = fromDisplay(fmt, relabeled ? nativeLow : toDisplay(fmt, low));
  const rawUnit = fmt === 0 ? 1 : 128;
  const scale = pixels / (high - low);
  const start = (origin - low) * scale;
  const direction = relabeled && tables.displayHigh[lane] < tables.displayLow[lane] ? -1 : 1;
  const unit = rawUnit * (relabeled ? (nativeHigh - nativeLow) / displaySpan : 1) * scale;
  const spacing = interval * unit;
  const accentSpacing = spacing * accent;
  const displayStart = relabeled ? tables.displayLow[lane] : toDisplay(fmt, low);
  const accentValue = anchor === Y_GRID_NO_ANCHOR ? displayStart : anchor;
  const accentStart = start + (accentValue - displayStart) * direction * unit;
  // Keep every Nth line of a crowded grid, counting from its anchor.
  const minorSkip = Math.max(1, Math.ceil(minSpacing / spacing));
  const majorSkip = accentSpacing > 0 && accentSpacing < minSpacing ? Math.ceil(2 * minSpacing / accentSpacing) : 1;
  const lines: LaneYGridLine[] = [];
  for (let at = 1; at < pixels; at++) {
    const gridIndex = (stride: number, origin: number): number | null => {
      const index = Math.ceil((at + 0.5 - origin) / stride) - 1;
      const line = origin + index * stride;
      return line >= at - 0.5 && line >= start ? index : null;
    };
    const major = accent > 0 ? gridIndex(accentSpacing * majorSkip, accentStart) : null;
    if (major !== null) {
      lines.push({ at, bar: true, value: accentValue + major * direction * interval * accent * majorSkip });
      continue;
    }
    const minor = gridIndex(spacing * minorSkip, start);
    if (minor !== null) lines.push({ at, bar: false, value: displayStart + minor * direction * interval * minorSkip });
  }
  return lines;
}

/** Add a group: an output `group n` after the others, with no lane in it yet. Not beyond GROUPS_MAX. */
export function addGroup(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || groupCountOf(m) >= GROUPS_MAX) return c;
  return mapModule(c, id, (x) => ({ ...x, outputs: outputsFor(numberedSlotIds(x, "in"), groupCountOf(x) + 1, x.laneSlots) }));
}

/**
 * Remove group `g` (1 based): its output goes, the groups after it move down one number with their lanes, and a cable to a later group follows it (the cable to the removed one is
 * dropped).
 */
export function removeGroup(c: Chain, id: string, g: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const count = m ? groupCountOf(m) : 0;
  if (!m || !keepsLoops(m) || !Number.isInteger(g) || g < 1 || g > count) return c;
  const fix = (cn: Conn): Conn => {
    if (typeof cn === "string" || !("module" in cn) || cn.module !== id) return cn;
    // (a group's twin, a Sequencer's `next n`, follows it)
    const j = /^(group|next) (\d+)$/.exec(cn.out);
    if (!j || (j[1] === "next" && !m.laneSlots?.twinOutputs)) return cn;
    const n = Number(j[2]);
    return n === g ? "none" : n > g ? { ...cn, out: `${j[1]} ${n - 1}` } : cn;
  };
  // its lanes go back to `all`; one whose voice is taken there gets the lowest that no lane has
  const lanes = laneCountOf(m);
  const group = Array.from({ length: LANES_MAX }, (_x, i) => m.tables?.group?.[i] ?? 0);
  const voice = Array.from({ length: LANES_MAX }, (_x, i) => laneVoice(m, i));
  const inAll = new Set(voice.slice(0, lanes).filter((_v, i) => group[i] === 0));
  const used = new Set(voice.slice(0, lanes));
  for (let i = 0; i < lanes; i++) {
    if (group[i] !== g) continue;
    group[i] = 0;
    if (inAll.has(voice[i])) {
      let free = 1;
      while (used.has(free) && free < LANES_MAX) free++;
      voice[i] = free;
      used.add(free);
    }
    inAll.add(voice[i]);
  }
  for (let i = 0; i < LANES_MAX; i++) if (group[i] > g) group[i]--;
  const modules = c.modules.map((x) => {
    const base = remapModuleConnections(x, fix);
    if (x.id !== id) return base;
    return { ...forgetViewGroup(base, g), ...(base.groupLooks ? { groupLooks: base.groupLooks.filter((_x, k) => k !== g) } : {}), outputs: outputsFor(numberedSlotIds(x, "in"), count - 1, x.laneSlots), tables: { ...(x.tables ?? {}), group, voice } };
  });
  return { ...c, modules };
}

type LaneTables = { tables?: Record<string, number[]> };
type Lanes = LaneTables & { inputs: { name: string }[] };

/** The group of lane `lane` (0 based): 0 = in none of the added ones (`group 0`), g = `group g`. */
export const laneGroup = (m: LaneTables, lane: number): number => m.tables?.group?.[lane] ?? 0;

/** The voice of lane `lane` (0 based), 1 .. LANES_MAX: the place of its value in the list of its group. */
export const laneVoice = (m: LaneTables, lane: number): number => m.tables?.voice?.[lane] || lane + 1;

/** The voices the lanes have, each once, in order. */
export const usedVoices = (m: Lanes): number[] => [...new Set(Array.from({ length: laneCountOf(m) }, (_x, i) => laneVoice(m, i)))].sort((a, z) => a - z);

/** The lane other than `except` of group `group` that has the voice, or -1. */
export function voiceHolder(m: Lanes, group: number, voice: number, except: number): number {
  for (let i = 0; i < laneCountOf(m); i++) if (i !== except && laneGroup(m, i) === group && laneVoice(m, i) === voice) return i;
  return -1;
}

/** The module that holds lanes and has lane `lane`, or null. */
const laneAt = (c: Chain, id: string, lane: number): Module | null => {
  const m = c.modules.find((x) => x.id === id);
  return m && keepsLoops(m) && Number.isInteger(lane) && lane >= 0 && lane < laneCountOf(m) ? m : null;
};

/** Put lane `lane` into group `g`. Not while another lane of that group has its voice (the chain stays as it is). */
export function setLaneGroup(c: Chain, id: string, lane: number, g: number): Chain {
  const m = laneAt(c, id, lane);
  if (!m || !Number.isInteger(g) || g < 0 || g > groupCountOf(m) || laneGroup(m, lane) === g || voiceHolder(m, g, laneVoice(m, lane), lane) >= 0) return c;
  return setTuringTable(c, id, "group", lane, g);
}

/** Give lane `lane` the voice `v`. Not while another lane of its group has it (the chain stays as it is); lanes of other groups may have it. */
export function setLaneVoice(c: Chain, id: string, lane: number, v: number): Chain {
  const m = laneAt(c, id, lane);
  if (!m || !Number.isInteger(v) || v < 1 || v > LANES_MAX || laneVoice(m, lane) === v || voiceHolder(m, laneGroup(m, lane), v, lane) >= 0) return c;
  return setTuringTable(c, id, "voice", lane, v);
}

/** Swap two voices: every lane with the one gets the other, in all groups (so a drum moves with all its lines, and no group can get a voice twice). */
export function swapVoices(c: Chain, id: string, a: number, b: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m) || a === b || ![a, b].every((v) => Number.isInteger(v) && v >= 1 && v <= LANES_MAX)) return c;
  const lanes = laneCountOf(m);
  const voice = Array.from({ length: LANES_MAX }, (_x, i) => {
    const v = laneVoice(m, i);
    return i >= lanes ? v : v === a ? b : v === b ? a : v;
  });
  return mapModule(c, id, (x) => ({ ...swapViewVoices(x, a, b), tables: { ...(x.tables ?? {}), voice } }));
}

/**
 * Where the lanes stand in the outputs: `places` has for each `group g` (from 0), for each place (voice - 1), the lane there or -1; every list is as long as the highest
 * voice of any lane. `ordered` is the lanes of each in the order of their voices (what a Sequence puts one after the other).
 */
export function lanePlaces(m: Lanes & { outputs: readonly string[] }): { places: number[][]; ordered: number[][] } {
  const lanes = laneCountOf(m);
  const length = Math.max(0, ...usedVoices(m));
  const places = Array.from({ length: groupCountOf(m) + 1 }, () => new Array<number>(length).fill(-1));
  for (let i = 0; i < lanes; i++) {
    const list = places[laneGroup(m, i)] ?? places[0];
    if (list[laneVoice(m, i) - 1] < 0) list[laneVoice(m, i) - 1] = i;
  }
  return { places, ordered: places.map((list) => list.filter((i) => i >= 0)) };
}

/** The upgrades of saved modules (before the template is put over them, so their lane slots may be old): the types that had loops when these upgrades were written. */
const savedWithLoops = (type: string): boolean => type === "turing" || type === "sequence";

/**
 * A Turing or Sequence saved before the lanes had voices (a table `groups`, a bit for each group a lane is in): each lane gets its first group and, as its voice, its place in it (in `all`: its
 * number), so the lists of the groups are as they were.
 */
export function upgradeLaneVoices(saved: Module): Module {
  // the output of the lanes that are in no group was `all`
  const m = savedWithLoops(saved.type) && saved.outputs.includes("all") ? { ...saved, outputs: saved.outputs.map((o) => (o === "all" ? "group 0" : o)) } : saved;
  const old = m.tables?.groups;
  if (!savedWithLoops(m.type) || !Array.isArray(old) || m.tables?.voice) return m;
  const places: number[] = [];
  const group = new Array<number>(LANES_MAX).fill(0);
  const voice = Array.from({ length: LANES_MAX }, (_x, i) => i + 1);
  for (let i = 0; i < laneCountOf(m); i++) {
    const bits = old[i] ?? 0;
    if (!bits) continue;
    const g = Math.log2(bits & -bits) + 1;
    group[i] = g;
    voice[i] = places[g] = (places[g] ?? 0) + 1;
  }
  const { groups: _groups, ...tables } = m.tables!;
  void _groups;
  return { ...m, tables: { ...tables, group, voice } };
}
