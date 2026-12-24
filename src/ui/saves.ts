// Module saves in files: what a module keeps over a reload is stored on its own entry as `saved`. One conversion for every kind of file
// (project, Track, selection, preset, clipboard), and for the old files that kept Faders, loops, banks and CC values on the Track.

import { checkCcs, checkMixes, checkTurings } from "./project.ts";
import { keepsLoops } from "../modules/turing/core.ts";
import type { MixSaved, TuringSaved } from "./project.ts";
import type { Module } from "../modules/types.ts";

type Entry = { id?: unknown; type?: unknown; laneSlots?: { loops?: boolean }; saved?: unknown };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A Fader's place as a file has it, or undefined. */
function checkFader(v: unknown): { level: number; target: number } | undefined {
  if (!isObject(v) || typeof v.level !== "number" || !Number.isFinite(v.level) || typeof v.target !== "number") return undefined;
  return { level: Math.max(0, Math.min(1, v.level)), target: v.target >= 1 ? 1 : 0 };
}

/**
 * The data of one module, as far as it is valid for its kind. The kinds whose data the live path keeps itself (Fader, Mix, the loops of a Turing, Sequence or Sequencer, the CC values of
 * MIDI in) are checked here, as the files always were; any other module checks its data in its own `load`.
 */
function checked(m: Entry | (Pick<Module, "id" | "type"> & { laneSlots?: { loops?: boolean } }), v: unknown): unknown {
  if (v === undefined || v === null) return undefined;
  const id = String(m.id);
  if (m.type === "fader") return checkFader(v);
  if (m.type === "mix") return checkMixes({ [id]: v })[id];
  if (m.type === "midi-in") {
    const ccs = checkCcs(isObject(v) ? v.ccs : undefined);
    return Object.keys(ccs).length > 0 ? { ccs } : undefined;
  }
  if (keepsLoops(m)) return checkTurings({ [id]: v })[id];
  return v;
}

/**
 * What the modules of a strip keep, by module id: the `saved` of each module entry, and the fields old files kept on the Track (`faders`, `turings`, `mixes` by module id; `ccs`
 * for the first MIDI in). A module's own data wins over an old field.
 */
export function stripSaves(raw: { chain: { modules: readonly unknown[] }; faders?: unknown; turings?: unknown; mixes?: unknown; ccs?: unknown }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const entries = raw.chain.modules.filter(isObject) as Entry[];
  const old = (field: unknown, id: string): unknown => (isObject(field) ? field[id] : undefined);
  const firstIn = entries.find((m) => m.type === "midi-in");
  for (const m of entries) {
    if (typeof m.id !== "string") continue;
    const legacy = m.type === "fader" ? old(raw.faders, m.id) : m.type === "mix" ? old(raw.mixes, m.id) : m === firstIn ? (raw.ccs === undefined ? undefined : { ccs: raw.ccs }) : keepsLoops(m) ? old(raw.turings, m.id) : undefined;
    const data = checked(m, m.saved) ?? checked(m, legacy);
    if (data !== undefined) out[m.id] = data;
  }
  return out;
}

/** The page's copy of what the engine keeps, grouped as the state the engine sends has it (until the page asks the engine instead,  part 4). */
export interface GroupedSaves {
  faders: Record<string, { level: number; target: number }>;
  turings: Record<string, TuringSaved>;
  mixes: Record<string, MixSaved>;
  ccs: Record<string, number>;
}

/** Module data by id, grouped by the kind of each module of `chain` (the inverse of `stripSaves` for the four kinds); data of other modules is left out. */
export function groupSaves(chain: { modules: readonly Module[] } | undefined, saves: Record<string, unknown>): GroupedSaves {
  const out: GroupedSaves = { faders: {}, turings: {}, mixes: {}, ccs: {} };
  const firstIn = chain?.modules.find((m) => m.type === "midi-in");
  for (const m of chain?.modules ?? []) {
    const v = saves[m.id];
    if (v === undefined) continue;
    if (m.type === "fader") out.faders[m.id] = v as { level: number; target: number };
    else if (m.type === "mix") out.mixes[m.id] = v as MixSaved;
    else if (m === firstIn) Object.assign(out.ccs, (v as { ccs?: Record<string, number> }).ccs ?? {});
    else if (keepsLoops(m)) out.turings[m.id] = v as TuringSaved;
  }
  return out;
}

/** The data of one module as a file holds it, checked for its kind (a preset's own data); undefined if there is none or it is not valid. */
export function checkedSave(m: Pick<Module, "id" | "type"> & { laneSlots?: { loops?: boolean } }, v: unknown): unknown {
  return checked(m, v);
}

/** The module entries for a file: each with its data as `saved` (a module without data gets no `saved`). */
export function withSaves<M extends Module>(modules: readonly M[], saves: Record<string, unknown> | undefined): (M & { saved?: unknown })[] {
  return modules.map((m) => (saves?.[m.id] !== undefined ? { ...m, saved: saves[m.id] } : m));
}

/** The modules for the live chain: without the data of a file (it goes to the engine, never into the chain the page edits). */
export function dropSaves<M extends Module>(modules: readonly M[]): M[] {
  return modules.map((m) => {
    if (!("saved" in m)) return m;
    const { saved: _saved, ...rest } = m as M & { saved?: unknown };
    void _saved;
    return rest as M;
  });
}
