// funcgen: editing the points of the curve; pure. The tables are `time` (the place of the point in permille of the length of the curve: the first at 0, the last at 1000, both fixed),
// `level` (permille), `shape` (of the segment to the next point), `mark` (1: the sustain point) and `count[0]`. A change makes a new chain.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";
import { LEVEL_MAX, MARK_STEP, MARK_SUSTAIN, POINTS_MAX, POSITION_MAX } from "./core.ts";

/** The points of a module as lists as long as the curve is. */
export interface Points {
  /** the place of each point, 0 to 1000 */
  time: number[];
  level: number[];
  shape: number[];
  mark: number[];
}

export function pointsOf(m: Pick<Module, "tables">): Points {
  const t = m.tables ?? {};
  const n = Math.max(0, Math.min(POINTS_MAX, Math.round(t.count?.[0] ?? 0)));
  const list = (name: string, fill: number): number[] => Array.from({ length: n }, (_x, i) => t[name]?.[i] ?? fill);
  const time = list("time", 0);
  // the first point is at the start, the last at the end, whatever the table says
  if (n > 0) time[0] = 0;
  if (n > 1) time[n - 1] = POSITION_MAX;
  return { time, level: list("level", 0), shape: list("shape", 1), mark: list("mark", 0) };
}

/** A module with these points in its tables (the lists are kept as long as the tables of the module are). */
function withPoints(m: Module, p: Points): Module {
  const pad = (list: number[], fill: number): number[] => Array.from({ length: POINTS_MAX }, (_x, i) => list[i] ?? fill);
  return { ...m, tables: { ...(m.tables ?? {}), time: pad(p.time, 0), level: pad(p.level, 0), shape: pad(p.shape, 1), mark: pad(p.mark, 0), count: [p.time.length, ...new Array<number>(POINTS_MAX - 1).fill(0)] } };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Move point `i` to the level `level` and the place `at` (both permille): it stays between its neighbours; the first and the last point only move in level. */
export function movePoint(c: Chain, id: string, i: number, level: number, at: number): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    const n = p.level.length;
    if (i < 0 || i >= n) return m;
    const next = { ...p, time: p.time.slice(), level: p.level.slice() };
    next.level[i] = Math.round(clamp(level, 0, LEVEL_MAX));
    if (i > 0 && i < n - 1) next.time[i] = Math.round(clamp(at, p.time[i - 1], p.time[i + 1]));
    return withPoints(m, next);
  });
}

/**
 * Is there room for another point? At most sixteen, and every point between the first and the last needs a whole unit of its own in the length (a length of 4 units has the places 1, 2 and 3), so the
 * number of points is never more than the length.
 */
export function roomForPoint(m: Pick<Module, "tables" | "knobs">): boolean {
  const n = pointsOf(m).level.length;
  const length = Math.floor(m.knobs.find((k) => k.id === "length")?.value ?? POINTS_MAX);
  return n < POINTS_MAX && n <= length;
}

/** Add a point at the place `at` (permille) and the level `level`: between the points it is between; it takes the shape of the segment it splits. Nothing happens with sixteen points. */
export function addPoint(c: Chain, id: string, at: number, level: number): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    const n = p.level.length;
    if (!roomForPoint(m) || n < 2) return m;
    const place = Math.round(clamp(at, 0, POSITION_MAX));
    let i = 0;
    while (i < n - 2 && place >= p.time[i + 1]) i++;
    const ins = (list: number[], v: number): number[] => [...list.slice(0, i + 1), v, ...list.slice(i + 1)];
    return withPoints(m, { time: ins(p.time, place), level: ins(p.level, Math.round(clamp(level, 0, LEVEL_MAX))), shape: ins(p.shape, p.shape[i]), mark: ins(p.mark, 0) });
  });
}

/** Take a point away (not the first or the last, and never below two points). */
export function removePoint(c: Chain, id: string, i: number): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    const n = p.level.length;
    if (n <= 2 || i <= 0 || i >= n - 1) return m;
    const cut = (list: number[]): number[] => list.filter((_x, k) => k !== i);
    return withPoints(m, { time: cut(p.time), level: cut(p.level), shape: cut(p.shape), mark: cut(p.mark) });
  });
}

/** The shape of the segment from point `i` to the next one. */
export function setShape(c: Chain, id: string, i: number, shape: number): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    if (i < 0 || i >= p.level.length - 1) return m;
    const next = { ...p, shape: p.shape.slice() };
    next.shape[i] = clamp(Math.round(shape), 0, 3);
    return withPoints(m, next);
  });
}

/** Point `i` is the sustain point (only one is, and not the first or the last), or there is none (`clear`). */
export function setSustain(c: Chain, id: string, i: number, what: "set" | "clear"): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    const n = p.level.length;
    if (what === "set" && (i <= 0 || i >= n - 1)) return m;
    return withPoints(m, { ...p, mark: p.mark.map((x, k) => (x & ~MARK_SUSTAIN) | (what === "set" && k === i ? MARK_SUSTAIN : 0)) });
  });
}

/** Scale all levels so that the highest point is at 100 % (the shape of the curve stays). Nothing happens when every level is 0 or the highest is at 100 % already. */
export function normalizeLevels(c: Chain, id: string): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    const top = Math.max(0, ...p.level);
    if (top <= 0 || top >= LEVEL_MAX) return m;
    return withPoints(m, { ...p, level: p.level.map((l) => Math.min(LEVEL_MAX, Math.round((l * LEVEL_MAX) / top))) });
  });
}

/**
 * The distance of the grid lines of the display, in the unit of the module. Synced (1/128 notes): a sixteenth, an eighth, a quarter, a half or a whole note; in ms: 100, 250, 500 or 1000 ms. It is the smallest of
 * them that makes no more than 16 lines over the length, so there are 8 to 16 lines (fewer only where even the smallest is too wide for 8).
 */
export function gridStep(length: number, unit: number | boolean): number {
  // the unit of the module (the choice `unit`): 0 1/128 notes, 1 ms, 2 quarter notes (slow synced), 3 seconds (slow); a boolean is the old way to say ms or not
  const u = typeof unit === "boolean" ? (unit ? 1 : 0) : unit;
  const steps = [[8, 16, 32, 64, 128], [100, 250, 500, 1000], [1, 2, 4, 8, 16, 32, 64], [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]][u] ?? [8, 16, 32, 64, 128];
  return steps.find((s) => length / s <= 16) ?? steps[steps.length - 1];
}

/**
 * How far a point snaps in time while it is dragged, in the unit of the module: a sixteenth note (1/128 notes), 10 ms, a sixteenth note in beats (slow synced: a quarter of a beat), a tenth of a second (slow).
 * The grid lines are only an orientation, a point can stand anywhere: `fine` (Alt) does not snap at all (0). `length` is not needed any more, the steps do not depend on it.
 */
export function snapStep(_length: number, unit: number, fine: boolean): number {
  if (fine) return unit === 0 ? 1 : 0;
  return unit === 1 ? 10 : unit === 2 ? 0.25 : unit === 3 ? 0.1 : 8;
}

/** The index of the sustain point, or -1. */
export const sustainOf = (p: Points): number => p.mark.findIndex((x, i) => i > 0 && i < p.mark.length - 1 && (x & MARK_SUSTAIN) !== 0);

/**
 * Set the length of the curve (the knob `length`, in the unit of the module) with the points staying where they are in time: their places in permille are worked out again, the last point stays at the
 * end. The length cannot get shorter than the place of the point before the last one (it would be pushed past the end). This is what dragging the last point to the side does.
 */
export function setLength(c: Chain, id: string, length: number): Chain {
  return mapModule(c, id, (m) => {
    const k = m.knobs.find((x) => x.id === "length");
    if (!k) return m;
    const p = pointsOf(m);
    const n = p.level.length;
    const old = k.value;
    const min = n > 2 ? Math.max(k.min, Math.ceil((old * p.time[n - 2]) / POSITION_MAX)) : k.min;
    const next = Math.round(clamp(length, min, k.max));
    if (next === old) return m;
    const time = p.time.map((t, i) => (i === 0 ? 0 : i === n - 1 ? POSITION_MAX : Math.min(POSITION_MAX, Math.round((t * old) / next))));
    const moved = withPoints(m, { ...p, time });
    return { ...moved, knobs: moved.knobs.map((x) => (x.id === "length" ? { ...x, value: next } : x)) };
  });
}

/** Point `i` is a step point (any number of points can be, not the first or the last), or is not (`clear`). */
export function setStepPoint(c: Chain, id: string, i: number, what: "set" | "clear"): Chain {
  return mapModule(c, id, (m) => {
    const p = pointsOf(m);
    if (i <= 0 || i >= p.mark.length - 1) return m;
    return withPoints(m, { ...p, mark: p.mark.map((x, k) => (k === i ? (what === "set" ? x | MARK_STEP : x & ~MARK_STEP) : x)) });
  });
}

/** Is point `i` a step point. */
export const isStepPoint = (p: Points, i: number): boolean => i > 0 && i < p.mark.length - 1 && (p.mark[i] & MARK_STEP) !== 0;
