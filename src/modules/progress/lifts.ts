// progress: what the methods lift at a step of the plan (pure). Each method with a strength above 0 adds a
// part to the score of the chords it proposes at the step being planned: substitute and borrow for the chord that is there; lead into, cadence and turnaround as patterns, whose first chord is
// lifted where the pattern can start and each later chord more, but only when the steps before it in this plan already are the pattern (no half patterns from lifts that do not know each other).

import { borrowOffers, cadencePatterns, leadPatterns, substituteOffers, turnaroundPatterns } from "./methods.ts";
import type { Pattern } from "./methods.ts";
import type { RankPart } from "./rank.ts";
import { CHORD_TYPES, degreeOf } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";

/** The strengths (0 … 127) of the methods that are not read on a target step. */
export interface MethodStrengths {
  substitute: number;
  borrow: number;
  cadence: number;
  turnaround: number;
}

/** The lifts at 100 %, in units of the score (6: a factor e in the draw): a single chord or the start of a pattern; a later chord of a pattern under way; a borrowed chord on another root. */
export const LIFT_START = 6;
export const LIFT_MORE = 15;
export const LIFT_OTHER = 3;

const same = (a: Chord | null, b: Chord | null): boolean => !!a && !!b && a.root === b.root && a.type === b.type;
const keyOf = (c: Chord): number => c.root * CHORD_TYPES.length + c.type;
const mod = (v: number, n: number): number => ((v % n) + n) % n;

/**
 * The lifts at `step` of the plan: by the key of a chord (root × types + type), one part per method that lifts it (its knob id). `cur`: the plan so far (the chords chosen before the step, the written
 * ones after it; null: held); `there`: the chord the step holds or holds on; `leadAt(t)`: the strength of lead into for the target step t (its lock, else the knob); `fixed(s)`: a step the plan may
 * not change that holds a chord.
 */
export function methodLifts(cur: readonly (Chord | null)[], step: number, home: Home, there: Chord | null, k: MethodStrengths, leadAt: (target: number) => number, fixed: (s: number) => boolean): Map<number, RankPart[]> {
  const n = cur.length;
  const out = new Map<number, RankPart[]>();
  // within a method a chord takes its largest lift; the methods add up
  const add = (id: string, c: Chord, value: number): void => {
    if (value <= 0) return;
    const key = keyOf(c);
    const parts = out.get(key) ?? [];
    const p = parts.find((x) => x.id === id);
    if (p) p.value = Math.max(p.value, value);
    else parts.push({ id, value });
    out.set(key, parts);
  };
  const scale = (v: number): number => Math.max(0, Math.min(127, v)) / 127;
  /** the chord on a step: its own, or the one held on from before it, round the loop */
  const at = (s: number): Chord | null => {
    for (let j = 0; j < n; j++) {
      const c = cur[mod(s - j, n)];
      if (c) return c;
    }
    return null;
  };
  /** the patterns ending on the step before `t`: the step's chord in each, lifted as a start or as a continuation */
  const patterns = (id: string, list: Pattern[], t: number, strength: number): void => {
    if (strength <= 0) return;
    for (const p of list) {
      const len = p.chords.length;
      if (len > n - 1) continue;
      const first = mod(t - len, n);
      const j = mod(step - first, n);
      if (j >= len) continue;
      if (j === 0) {
        // not started when a later step of the pattern is fixed and holds another chord, or was planned already in this round (round the loop, before the step) with another chord
        const blocked = p.chords.some((c, i) => {
          const x = mod(first + i, n);
          return i > 0 && ((fixed(x) && cur[x] !== null && !same(cur[x], c)) || (x < step && !same(at(x), c)));
        });
        if (!blocked) add(id, p.chords[0], strength * LIFT_START);
      } else if (p.chords.slice(0, j).every((c, i) => same(at(mod(first + i, n)), c))) add(id, p.chords[j], strength * LIFT_MORE);
    }
  };
  if (there && k.substitute > 0) for (const c of substituteOffers(there, home)) add("substitute", c, scale(k.substitute) * LIFT_START);
  if (k.borrow > 0) for (const b of borrowOffers(there, home)) add("borrow", b.chord, scale(k.borrow) * (there && b.chord.root === there.root ? LIFT_START : LIFT_OTHER));
  // the target of the step: the next step after it, round the loop, whose chord differs from the one sounding on the step (as the menu's lead into)
  const now = at(step);
  let target = -1;
  for (let j = 1; j < n && target < 0; j++) {
    const c = cur[mod(step + j, n)];
    if (c && !same(c, now)) target = mod(step + j, n);
  }
  if (target >= 0) {
    patterns("lead", leadPatterns(cur[target]!), target, scale(leadAt(target)));
    if (degreeOf(cur[target]!, home) === 0) patterns("cadence", cadencePatterns(home), target, scale(k.cadence));
  }
  // the turnaround: on the last steps of the loop, back into the chord of step 1 (never on step 1 itself)
  const ref = at(0);
  if (ref && step !== 0) patterns("turnaround", turnaroundPatterns(ref), 0, scale(k.turnaround));
  return out;
}
