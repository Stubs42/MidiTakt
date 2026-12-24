// arp: the rows of the edit view of the user's order (pure). A step is a position (a note 1 … 8 in an octave -4 … +4); the view has a row for every position some step
// uses, evenly spaced, low to high.

import { NOTES_MAX, ORDER_MAX } from "./core.ts";
import { ORDER_RANGES } from "./ops.ts";

/** The view of the display: the line in the top slot and how many slots it has (evenly spaced, as the display draws them). */
export interface LineView {
  top: number;
  slots: number;
}

/** Where the height `fy` is (0: the top of the display, 1: its bottom) in lines (a line's centre is a whole number); above the top slot more than the top line, below the bottom one less. */
export function linePos(v: LineView, fy: number): number {
  return v.top + 1 - fy * (v.slots + 1);
}

// --- the packed rows of the edit view ------------------------------------------------------------------

/** A position of a step: its note (k: 0 … 7, 1 is the lowest of the chord) in an octave (o: -4 … +4). */
export interface Pos {
  k: number;
  o: number;
}

/** The positions there are: 8 notes in 9 octaves, ordered by octave, then note (above 8 comes 1+1; without a chord there are no pitches to order by). */
export const POS_COUNT = NOTES_MAX * (ORDER_RANGES.octave.max - ORDER_RANGES.octave.min + 1);

export const posIndex = (p: Pos): number => (p.o - ORDER_RANGES.octave.min) * NOTES_MAX + p.k;
export const posAt = (index: number): Pos => ({ k: index % NOTES_MAX, o: Math.floor(index / NOTES_MAX) + ORDER_RANGES.octave.min });
/** The name of a position: the note (1 is the lowest) and, in another octave, the octave (`3+1`, `2-1`). */
export const posName = (p: Pos): string => `${p.k + 1}${p.o > 0 ? `+${p.o}` : p.o < 0 ? `${p.o}` : ""}`;

/** The position of step `i` (null: a rest). */
export function stepPos(order: readonly number[], octave: readonly number[], i: number): Pos | null {
  if (!(order[i] > 0)) return null;
  return { k: (order[i] - 1) % NOTES_MAX, o: octave[i] ?? 0 };
}

/** The rows of the edit view: the positions some step uses, low to high (every step a rest: the row of note 1, so a click can put a step). */
export function packedRows(order: readonly number[], octave: readonly number[]): number[] {
  const used = new Set<number>();
  for (let i = 0; i < ORDER_MAX; i++) {
    const p = stepPos(order, octave, i);
    if (p) used.add(posIndex(p));
  }
  if (used.size === 0) used.add(posIndex({ k: 0, o: 0 }));
  return [...used].sort((a, z) => a - z);
}
