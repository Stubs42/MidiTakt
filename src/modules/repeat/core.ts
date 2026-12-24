// repeat: the tape of a pair and the loop of a press; pure. A tape holds the changes of what a pair carried, each with the moment it changed at: a time in ms
// (without a trigger) or the number of a step (with one). It is sparse (nothing for a moment in which nothing changed) and keeps the newest entry before its window, so a pair
// that did not change inside the window starts a round as it was then.

import type { Signal } from "../../platform/signal.ts";

/** One change of a pair: its values from the moment `at` on. */
export interface Entry {
  at: number;
  v: Signal;
  /** the number of the evaluation that wrote it: two of them may have the same time, and a loop in ms plays them one after the other */
  n?: number;
}

/** Whether two lists of values differ: another number of values, or another value in any place (an empty list is a value as any other). */
export function differs(a: Signal, b: Signal): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}

/** Write what a pair carries at `at`, if it is not what its last entry says. Returns whether an entry was written. */
export function record(tape: Entry[], at: number, v: Signal, n?: number): boolean {
  const last = tape[tape.length - 1];
  if (last && !differs(last.v, v)) return false;
  tape.push({ at, v: v.slice(), ...(n !== undefined ? { n } : {}) });
  return true;
}

/** Drop what is older than the window that begins at `from`, but keep the newest entry at or before it: it is what the pair is at the start of the window. The newest entry is never dropped. */
export function trim(tape: Entry[], from: number): void {
  let drop = 0;
  while (drop < tape.length - 1 && tape[drop + 1].at <= from) drop++;
  if (drop > 0) tape.splice(0, drop);
}

/** What a tape says at `at`: its last entry at or before it; before its first entry (a module that has just started) its first entry. null: the tape is empty. */
export function valueAt(tape: readonly Entry[], at: number): Signal | null {
  if (tape.length === 0) return null;
  let found: Entry = tape[0];
  for (const e of tape) {
    if (e.at > at) break;
    found = e;
  }
  return found.v;
}

/**
 * The loop of a press: a copy of the tapes, the window it repeats (`start` .. `start + length`) and where the rounds are counted from (`origin`: the moment of the press, or the
 * step the press belongs to). A round is the window again, and at its end the next one begins.
 */
export interface Loop {
  tapes: (Entry[] | null)[];
  start: number;
  length: number;
  origin: number;
}

/** The loop of a press at `origin`: the last `length` before it, from copies of the tapes (the tapes go on recording behind it). */
export function loopOf(tapes: readonly (Entry[] | null)[], origin: number, length: number): Loop {
  return { tapes: tapes.map((t) => (t ? t.slice() : null)), start: origin - length, length, origin };
}

/** The place in the window that plays at `now` (a time or a step). */
export function placeOf(loop: Loop, now: number): number {
  const d = now - loop.origin;
  const into = ((d % loop.length) + loop.length) % loop.length;
  return loop.start + into;
}

/** A change of a loop in ms: `o` ms after the beginning of a round the pairs say `values` (null: no tape, the pair is not played from the loop). */
export interface Frame {
  o: number;
  values: (Signal | null)[];
}

/**
 * The changes of a loop in ms, in their order: what holds at the beginning of the window (offset 0), then one for every evaluation that wrote something inside it. Each is played, none is looked
 * up by the time: a change that lasted one evaluation (a note that goes low to be played again) is in every round.
 */
export function framesOf(loop: Loop): Frame[] {
  const key = (e: Entry): string => `${e.at} ${e.n ?? 0}`;
  const changes = new Map<string, Entry>();
  for (const t of loop.tapes) for (const e of t ?? []) if (e.at > loop.start && e.at < loop.start + loop.length) changes.set(key(e), e);
  const order = [...changes.values()].sort((a, z) => a.at - z.at || (a.n ?? 0) - (z.n ?? 0));
  /** what a tape says once the evaluation of `c` is over */
  const after = (t: readonly Entry[], c: Entry): Signal => {
    let found = t[0];
    for (const e of t) {
      if (e.at > c.at || (e.at === c.at && (e.n ?? 0) > (c.n ?? 0))) break;
      found = e;
    }
    return found.v;
  };
  return [
    { o: 0, values: loop.tapes.map((t) => (t ? valueAt(t, loop.start) : null)) },
    ...order.map((c) => ({ o: c.at - loop.start, values: loop.tapes.map((t) => (t && t.length > 0 ? after(t, c) : null)) })),
  ];
}

/** Does a press up to half a step after the last trigger belong to that trigger (true), or does it wait for the next one (false)? Without a length of a step (fewer than two triggers) it waits. */
export function pressBelongs(now: number, lastTrigger: number | null, stepMs: number | null): boolean {
  if (lastTrigger === null || stepMs === null || stepMs <= 0) return false;
  return now - lastTrigger <= stepMs / 2;
}

/** The length of the window in ms without a trigger: `time` in 1/16 (or 1/32) notes of the tempo while `bpm` is connected, else `ms`. */
export function windowMs(bpmConnected: boolean, bpm: number, time: number, unit32: boolean, ms: number): number {
  if (!bpmConnected) return Math.max(1, ms);
  const beat = 60000 / Math.max(1, bpm);
  return Math.max(1, (time * beat) / (unit32 ? 8 : 4));
}
