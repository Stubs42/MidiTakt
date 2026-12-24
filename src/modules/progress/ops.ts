// progress: the written progression (pure). Each step holds a chord (its root as the interval from the root of the home, and its type) or nothing: an empty step means that the chord
// before it goes on. The tables `croot` (-1: empty) and `ctype` hold them.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, MemorySlot, Module } from "../types.ts";
import { MODES } from "./standard.ts";
import { STYLES } from "./styles.ts";
import type { Chord, Home } from "./standard.ts";
import { hashKey } from "../../core/hash.ts";

/** The most steps of a progression (a define). */
export const PROGRESS_STEPS_MAX = 64;
/** The fewest steps the chord row shows: the knobs under it need the room; past the length they are dimmed. */
export const PROGRESS_MIN_STEPS = 8;
/** The knobs that can be locked to a step: the knobs of the plan, the master span and rise and the strength of each method. */
export const LOCKABLE = ["span", "rise", "style", "signature", "complexity", "colour", "tension", "surprise", "substitute", "borrow", "lead", "temperature"];

/** The tables of a new Progress: no chord written (it starts empty); no locks (a load keeps only the tables the template has); no style. */
export function defaultProgressTables(): Record<string, number[]> {
  const croot = new Array<number>(PROGRESS_STEPS_MAX).fill(-1);
  const ctype = new Array<number>(PROGRESS_STEPS_MAX).fill(0);
  const locks = Object.fromEntries(LOCKABLE.map((k) => [`lock ${k}`, new Array<number>(PROGRESS_STEPS_MAX).fill(-1)]));
  // the styles chosen: their places in STYLES, in the order they were added; -1: none
  const styles = new Array<number>(STYLES.length).fill(-1);
  // which steps the plan may change: 1 free, 0 as written (a written chord stays, a held step goes on with the chord before); new: all but the first
  const free = new Array<number>(PROGRESS_STEPS_MAX).fill(1);
  free[0] = 0;
  // the plan held: the chords the plan played when the module was stored, kept with the slot and the project; -1 none. A load plays it as it was, until something
  // it is made from changes
  // (`planarea`: a fingerprint of the settings it was drawn with — the knobs, choices, steps and locks: it plays only with those settings)
  const planroot = new Array<number>(PROGRESS_STEPS_MAX).fill(-1);
  const plantype = new Array<number>(PROGRESS_STEPS_MAX).fill(0);
  // (`planload`: counts the loads, so a load of the settings that play now plays its plan too)
  const planarea = [-1];
  const planload = [0];
  return { croot, ctype, ...locks, styles, free, planroot, plantype, planarea, planload };
}

/** The tables of the plan held: not part of the settings it is drawn from. */
const PLAN_TABLES = new Set(["planroot", "plantype", "planarea", "planload"]);
/** The settings a plan is drawn from, as a key: the editing area without the plan held. */
export const settingsKeyOf = (m: Module): string => JSON.stringify([m.knobs.filter((k) => !NOT_STORED.has(k.id)).map((k) => k.value), (m.choices ?? []).filter((x) => !NOT_STORED.has(x.id)).map((x) => x.value), Object.entries(m.tables ?? {}).filter(([k]) => !PLAN_TABLES.has(k))]);

/** The plan the module holds (stored with it): a chord or null for each of its `n` steps; null when it holds none, or the settings are no longer those it was drawn
 * with. `key`: `settingsKeyOf(m)` when it is known. */
export function heldPlanOf(m: Module, n: number, key = settingsKeyOf(m)): (Chord | null)[] | null {
  const roots = m.tables?.planroot;
  const types = m.tables?.plantype;
  if (!roots || !types || !roots.slice(0, n).some((r) => r >= 0) || m.tables?.planarea?.[0] !== hashKey(key)) return null;
  return Array.from({ length: n }, (_x, s) => ((roots[s] ?? -1) >= 0 ? { root: roots[s], type: types[s] ?? 0 } : null));
}

/** The chord written on a step, or null (empty: the chord before goes on). */
export function writtenAt(m: Module, step: number): Chord | null {
  const root = m.tables?.croot?.[step] ?? -1;
  if (root < 0) return null;
  return { root: Math.round(root) % 12, type: Math.max(0, Math.round(m.tables?.ctype?.[step] ?? 0)) };
}

/** The length of the progression (the knob `length`). */
export const lengthOf = (m: Module): number => Math.max(1, Math.min(PROGRESS_STEPS_MAX, Math.round(m.knobs.find((k) => k.id === "length")?.value ?? 8)));

/** The steps the chord row shows: all of the progression, no pages; at least `PROGRESS_MIN_STEPS`. */
export const shownSteps = (m: Module): number => Math.max(PROGRESS_MIN_STEPS, lengthOf(m));

/**
 * The chord that sounds on a step: the one written there, else the last one written before it (going back round the loop, so the empty steps at the start continue the last chord of the
 * loop). Null when nothing is written.
 */
export function chordAt(m: Module, step: number): Chord | null {
  const n = lengthOf(m);
  for (let k = 0; k < n; k++) {
    const c = writtenAt(m, (((step - k) % n) + n) % n);
    if (c) return c;
  }
  return null;
}

/** The step where the chord that sounds on a step was written (for the plan: a run of empty steps is one chord with its first step). -1 when nothing is written. */
export function chordStart(m: Module, step: number): number {
  const n = lengthOf(m);
  for (let k = 0; k < n; k++) {
    const at = (((step - k) % n) + n) % n;
    if (writtenAt(m, at)) return at;
  }
  return -1;
}

/** The home: the knob `root` and the choice `mode`. */
export function homeOf(m: Module): Home {
  const root = Math.round(m.knobs.find((k) => k.id === "root")?.value ?? 0);
  const mode = Math.round(m.choices?.find((x) => x.id === "mode")?.value ?? 0);
  return { root: ((root % 12) + 12) % 12, mode: Math.max(0, Math.min(MODES.length - 1, mode)) };
}

/** Write a chord on a step (null: empty it). */
export function setStepChord(c: Chain, id: string, step: number, chord: Chord | null): Chain {
  if (step < 0 || step >= PROGRESS_STEPS_MAX) return c;
  return mapModule(c, id, (m) => {
    const base = defaultProgressTables();
    const croot = (m.tables?.croot ?? base.croot).slice();
    const ctype = (m.tables?.ctype ?? base.ctype).slice();
    croot[step] = chord ? chord.root : -1;
    ctype[step] = chord ? chord.type : 0;
    return { ...m, tables: { ...m.tables, croot, ctype } };
  });
}

// --- locks -------------------------------------------------------------------------

const lockTable = (knob: string): string => `lock ${knob}`;

/** The value a knob is locked to on a step, or null. */
export function lockAt(m: Module, knob: string, step: number): number | null {
  const v = m.tables?.[lockTable(knob)]?.[step];
  return v === undefined || v < 0 ? null : v;
}

/** The steps where a knob is locked. */
export function lockedSteps(m: Module, knob: string): number[] {
  const t = m.tables?.[lockTable(knob)] ?? [];
  return t.flatMap((v, i) => (v >= 0 ? [i] : []));
}

/** Lock a knob to a value on a step (null: unlock it there). */
export function setLock(c: Chain, id: string, knob: string, step: number, value: number | null): Chain {
  if (!LOCKABLE.includes(knob) || step < 0 || step >= PROGRESS_STEPS_MAX) return c;
  return mapModule(c, id, (m) => {
    const t = (m.tables?.[lockTable(knob)] ?? new Array<number>(PROGRESS_STEPS_MAX).fill(-1)).slice();
    t[step] = value === null ? -1 : Math.max(0, value);
    return { ...m, tables: { ...m.tables, [lockTable(knob)]: t } };
  });
}

/** Take every lock of a knob away. */
export function clearLocks(c: Chain, id: string, knob: string): Chain {
  return mapModule(c, id, (m) => (m.tables?.[lockTable(knob)] ? { ...m, tables: { ...m.tables, [lockTable(knob)]: new Array<number>(PROGRESS_STEPS_MAX).fill(-1) } } : m));
}

/** Whether a step has a lock of any knob, and whether it is a fixed point (its span locked to 0). */
export const hasLocks = (m: Module, step: number): boolean => LOCKABLE.some((k) => lockAt(m, k, step) !== null);
export const isFixed = (m: Module, step: number): boolean => lockAt(m, "span", step) === 0;

// --- the memory ----------------------------------------------------------------------

/** The slots of the memory. */
export const PROGRESS_SLOTS = 16;
/** What a slot does not hold: the step that is heard while it is pressed (set by the page), and the view setting of the Roman numerals. */
// (the salt belongs to the module, not to a slot)
// (follow, freeze and how a slot change lands are how it plays, not what a slot holds)
const NOT_STORED = new Set(["listen", "numerals", "id", "dice", "follow", "freeze", "slotchange", "cueat", "cuesteps"]);

/** Whether a slot holds something. */
export const slotFilled = (m: Module, slot: number): boolean => !!m.memory?.[slot];

/** Store the editing area into a slot: the values of the knobs and choices, the steps and their locks; with `plan`, the chords the plan plays now (held by the module and the slot:
 * a load plays them as they were). */
export function storeSlot(c: Chain, id: string, slot: number, plan?: readonly (Chord | null)[] | null): Chain {
  if (slot < 0 || slot >= PROGRESS_SLOTS) return c;
  return mapModule(c, id, (m0) => {
    const m = plan ? { ...m0, tables: { ...m0.tables, planroot: Array.from({ length: PROGRESS_STEPS_MAX }, (_x, s) => plan[s]?.root ?? -1), plantype: Array.from({ length: PROGRESS_STEPS_MAX }, (_x, s) => plan[s]?.type ?? 0), planarea: [hashKey(settingsKeyOf(m0))] } } : m0;
    const snap: MemorySlot = {
      knobs: Object.fromEntries(m.knobs.filter((k) => !NOT_STORED.has(k.id)).map((k) => [k.id, k.value])),
      choices: Object.fromEntries((m.choices ?? []).filter((x) => !NOT_STORED.has(x.id)).map((x) => [x.id, x.value])),
      tables: Object.fromEntries(Object.entries(m.tables ?? {}).map(([k, v]) => [k, v.slice()])),
    };
    const memory = Array.from({ length: PROGRESS_SLOTS }, (_x, s) => (s === slot ? snap : (m.memory?.[s] ?? null)));
    return { ...m, memory };
  });
}

/** A module with a slot in its editing area (a knob, choice or table the slot does not know keeps its value). */
export function withSlot(m: Module, snap: MemorySlot): Module {
  return {
    ...m,
    knobs: m.knobs.map((k) => (snap.knobs[k.id] === undefined ? k : { ...k, value: Math.max(k.min, Math.min(k.max, snap.knobs[k.id])) })),
    ...(m.choices ? { choices: m.choices.map((x) => (snap.choices[x.id] === undefined ? x : { ...x, value: Math.max(0, Math.min(x.options.length - 1, snap.choices[x.id])) })) } : {}),
    tables: { ...m.tables, ...Object.fromEntries(Object.entries(snap.tables).filter(([k]) => m.tables?.[k] !== undefined).map(([k, v]) => [k, v.slice()])) },
  };
}

/** Select a slot without loading it. Re-selecting a slot is also a manual choice. */
export function selectSlot(c: Chain, id: string, slot: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= PROGRESS_SLOTS) return c;
  return mapModule(c, id, (m) => m.type === "progress" ? ({
    ...m,
    memorySelection: { slot, revision: (m.memorySelection?.revision ?? 0) + 1 },
  }) : m);
}

/** Load a slot into the editing area (an empty slot changes nothing). */
export function loadSlot(c: Chain, id: string, slot: number): Chain {
  const snap = c.modules.find((x) => x.id === id)?.memory?.[slot];
  return snap ? mapModule(c, id, (m) => { const n = withSlot(m, snap); return { ...n, tables: { ...n.tables, planload: [(m.tables?.planload?.[0] ?? 0) + 1] } }; }) : c;
}

/** What the editing area changed against a slot (the page marks it red): the knobs and choices of another value, whether the styles differ, and the steps whose chord,
 * free flag or a lock differ. Not what a slot does not keep (the dice, follow, …) nor the plan held. */
export function differsFrom(m: Module, snap: MemorySlot): { knobs: Set<string>; choices: Set<string>; styles: boolean; steps: Set<number> } {
  const knobs = new Set(m.knobs.filter((k) => !NOT_STORED.has(k.id) && k.id in snap.knobs && snap.knobs[k.id] !== k.value).map((k) => k.id));
  const choices = new Set((m.choices ?? []).filter((x) => !NOT_STORED.has(x.id) && x.id in snap.choices && snap.choices[x.id] !== x.value).map((x) => x.id));
  const now = m.tables ?? {};
  const styles = JSON.stringify(now.styles ?? []) !== JSON.stringify(snap.tables.styles ?? []);
  const steps = new Set<number>();
  for (const t of new Set([...Object.keys(now), ...Object.keys(snap.tables)])) {
    if (t !== "croot" && t !== "ctype" && t !== "free" && !t.startsWith("lock ")) continue;
    const a = now[t] ?? [];
    const b = snap.tables[t] ?? [];
    for (let s = 0; s < Math.max(a.length, b.length); s++) if ((a[s] ?? null) !== (b[s] ?? null)) steps.add(s);
  }
  return { knobs, choices, styles, steps };
}

/** What the editing area holds, as a key (a change of it is an edit, or a load). */
export const areaKey = (m: Module): string => JSON.stringify([m.knobs.filter((k) => !NOT_STORED.has(k.id)).map((k) => k.value), (m.choices ?? []).filter((x) => !NOT_STORED.has(x.id)).map((x) => x.value), m.tables ?? {}]);

// --- the edit actions ----------------------------------------------------------------

/** The tables that belong to the steps: the chords and the locks. */
const stepTables = (m: Module): string[] => Object.keys(m.tables ?? {}).filter((k) => k === "croot" || k === "ctype" || k.startsWith("lock "));
const emptyOf = (table: string): number => (table === "ctype" ? 0 : -1);

/** Clear the progression: every step empty, no locks. */
export function clearSteps(c: Chain, id: string): Chain {
  return mapModule(c, id, (m) => ({ ...m, tables: { ...m.tables, ...Object.fromEntries(stepTables(m).map((k) => [k, new Array<number>(PROGRESS_STEPS_MAX).fill(emptyOf(k))])) } }));
}

/** Shift the steps of the progression (inside its length) by one, round the loop: the chords with their locks. */
export function shiftSteps(c: Chain, id: string, direction: 1 | -1): Chain {
  return mapModule(c, id, (m) => {
    const n = lengthOf(m);
    const turn = (t: number[]): number[] => t.map((v, i) => (i < n ? t[(((i - direction) % n) + n) % n] : v));
    return { ...m, tables: { ...m.tables, ...Object.fromEntries(stepTables(m).map((k) => [k, turn(m.tables![k])])) } };
  });
}

/** Reverse the progression (inside its length): the chords as they sound (a chord held over three steps stays three steps long), the locks with their steps. */
export function reverseSteps(c: Chain, id: string): Chain {
  return mapModule(c, id, (m) => {
    const n = lengthOf(m);
    const turn = (t: number[]): number[] => t.map((v, i) => (i < n ? t[n - 1 - i] : v));
    const sounding = Array.from({ length: n }, (_x, i) => chordAt(m, n - 1 - i));
    const croot = (m.tables?.croot ?? []).slice();
    const ctype = (m.tables?.ctype ?? []).slice();
    sounding.forEach((ch, i) => {
      const same = i > 0 && !!ch && !!sounding[i - 1] && ch.root === sounding[i - 1]!.root && ch.type === sounding[i - 1]!.type;
      croot[i] = ch && !same ? ch.root : -1;
      ctype[i] = ch && !same ? ch.type : 0;
    });
    const locks = Object.fromEntries(stepTables(m).filter((k) => k.startsWith("lock ")).map((k) => [k, turn(m.tables![k])]));
    return { ...m, tables: { ...m.tables, croot, ctype, ...locks } };
  });
}

// --- the styles ----------------------------------------------------------------------

/** The styles chosen, by name, in the order they were added. */
export const stylesOf = (m: Module): string[] => (m.tables?.styles ?? []).filter((i) => i >= 0 && i < STYLES.length).map((i) => STYLES[Math.round(i)]);

/** Add a style, or take one away (the others keep their order). */
export function setStyle(c: Chain, id: string, style: string, on: boolean): Chain {
  const k = STYLES.indexOf(style);
  if (k < 0) return c;
  return mapModule(c, id, (m) => {
    const now = (m.tables?.styles ?? []).filter((i) => i >= 0 && i !== k);
    if (on) now.push(k);
    const styles = new Array<number>(STYLES.length).fill(-1);
    now.forEach((v, i) => (styles[i] = v));
    return { ...m, tables: { ...m.tables, styles } };
  });
}

// --- the steps the plan may change ----------------------------------------------------

/** Whether the plan may change a step (its switch, the number of the step). */
export const isFree = (m: Module, step: number): boolean => (m.tables?.free?.[step] ?? 0) > 0;

/** Switch a step free or back to as written. */
export function setFree(c: Chain, id: string, step: number, on: boolean): Chain {
  if (step < 0 || step >= PROGRESS_STEPS_MAX) return c;
  return mapModule(c, id, (m) => {
    const free = (m.tables?.free ?? new Array<number>(PROGRESS_STEPS_MAX).fill(0)).slice();
    free[step] = on ? 1 : 0;
    return { ...m, tables: { ...m.tables, free } };
  });
}
