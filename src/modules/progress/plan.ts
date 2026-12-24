// progress: the plan (pure). At each start of the loop the free steps are drawn from the ranking, from the first step to the last; the methods substitute
// and colour (their candidates) are used by the menu of a step (methods.ts).

import { bell } from "../quantizer/curve.ts";
import { CHORD_TYPES, MODES, degreeOf, stackedChord } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";
import { DEFAULT_WEIGHTS, distanceOf, notesOf, rank } from "./rank.ts";
import type { CorpusTable, Style } from "./rank.ts";
import { methodLifts } from "./lifts.ts";
import type { MethodStrengths } from "./lifts.ts";

/** A method: its id (the knob of its strength) and what it offers for a written chord. */
export interface Method {
  id: string;
  candidates(written: Chord, home: Home): Chord[];
}

/** The functions of the degrees of a seven-note home: tonic (I, iii, vi), subdominant (ii, IV), dominant (V, vii). */
const FUNCTION_OF = [0, 1, 0, 1, 2, 0, 2];

/**
 * substitute: a chord of the home is replaced by another chord of the home with the same function (I ↔ iii ↔ vi, ii ↔ IV, V ↔ vii°), or by its relative a third
 * below or above (C ↔ Am, F ↔ Dm, G ↔ Em); as a triad or a seventh chord as it was written. A chord that is not a chord of the home is not replaced by it.
 */
export const substitute: Method = {
  id: "substitute",
  candidates(written, home) {
    const degree = degreeOf(written, home);
    if (degree < 0) return [];
    const size: 3 | 4 = CHORD_TYPES[written.type].iv.length >= 4 ? 4 : 3;
    const degrees = new Set<number>();
    for (let d = 0; d < 7; d++) if (d !== degree && FUNCTION_OF[d] === FUNCTION_OF[degree]) degrees.add(d);
    degrees.add((degree + 2) % 7);
    degrees.add((degree + 5) % 7);
    const out: Chord[] = [];
    for (const d of degrees) {
      const c = stackedChord(home, d, size);
      if (c && !(c.root === written.root && c.type === written.type)) out.push(c);
    }
    return out;
  },
};

/** The triad a chord stands on: its root, its third (or the 2nd or 4th of a sus chord) and its fifth (♭5, 5 or ♯5), as intervals. */
function core(iv: readonly number[]): number[] {
  // (a chord with both a minor and a major third, 7#9: the major one is its third, the other the ♯9)
  const third = iv.includes(4) ? 4 : iv.includes(3) ? 3 : iv.find((i) => i === 2 || i === 5);
  const fifth = iv.find((i) => i === 7) ?? iv.find((i) => i === 6 || i === 8);
  return [0, ...(third !== undefined ? [third] : []), ...(fifth !== undefined ? [fifth] : [])];
}

/**
 * colour: the same root, another type on the same triad: a triad gains its 6, 7, maj7, 9, 11, 13 or an altered tension, a chord with tensions may lose them (down to the
 * triad). Which ones are near is said by the harmonic distance: a note of the home is near (Cmaj7 in C), one from outside farther (C7 brings B♭).
 */
export const colour: Method = {
  id: "colour",
  candidates(written) {
    const base = core(CHORD_TYPES[written.type].iv);
    const out: Chord[] = [];
    CHORD_TYPES.forEach((t, type) => {
      if (type === written.type) return;
      const tc = core(t.iv);
      if (tc.length === base.length && tc.every((x, k) => x === base[k])) out.push({ root: written.root, type });
    });
    return out;
  },
};

// --- the plan from the ranking ----------------------------------------------------------------------------------------------------------------------------------------

/** The settings of the plan at a step: span and rise (how far from what is there), the style. */
export interface RankedSettings {
  span: number;
  rise: number;
  style: Style | null;
  /** the weight of the character of the mode (the default when not given) */
  signature?: number;
  /** the most notes a chord may have (all when not given) */
  complexity?: number;
  /** the weight of the tension of a chord (the default when not given) */
  tension?: number;
  /** the back-off of the snippets (the knob surprise; the default when not given) */
  backoff?: number;
  /** the chance (0 … 127) that a chord the plan chose is coloured with a richer one on the same root (none when not given) */
  colour?: number;
  /** how steeply the score turns into weight (`TEMP` when not given) */
  temperature?: number;
  /** the strengths of the methods (0 … 127): `lead` is read on the target step (its lock); none when not given */
  methods?: MethodStrengths & { lead: number };
}

/**
 * The richer chords on the root of a chord: the types that hold all its notes and more, whose added notes are notes of the home, with at most `most` notes; each with how common it is in
 * the table (its count in the key of the home). Cmaj7 for C in C major (not C7: its B♭ is not in the home), Cadd9, C6/9 …
 */
export function richerChords(c: Chord, home: Home, most: number, uni: Record<string, number>): { chord: Chord; count: number }[] {
  const iv = CHORD_TYPES[c.type].iv;
  const steps = MODES[home.mode].steps;
  return CHORD_TYPES.flatMap((t, type) => {
    if (type === c.type || t.iv.length <= iv.length || t.iv.length > most) return [];
    if (!iv.every((x) => t.iv.includes(x))) return [];
    if (!t.iv.filter((x) => !iv.includes(x)).every((x) => steps.includes((((c.root + x) % 12) + 12) % 12))) return [];
    return [{ chord: { root: c.root, type }, count: uni[`${c.root}.${type}`] ?? 0 }];
  });
}

/** The keys of the random numbers of the colour of a step (beyond those of the chords: 1 + 12 × the types). */
const COLOUR_CHANCE = 1 + 12 * 64;
const COLOUR_PICK = COLOUR_CHANCE + 1;
/** How much of how common a colour is counts (1: as it is; 0.5: its square root). */
const COLOUR_FLATTEN = 0.5;

/** How steeply the score of the ranking turns into weight (one unit of TEMP: a factor e). */
const TEMP = 6;
/** A chord whose weight is below this is not on the pile (it would never be drawn anyway). */
const MIN_WEIGHT = 1e-4;

/**
 * The plan of a round from the ranking. Only the steps that are free change; the others are as written (a written chord stays, a held step goes on with the chord
 * before). From the first step to the last, a free step keeps what is there (the written chord, or the chord held on: weight 1) or takes one of the best ranked chords for its place (the chords
 * planned before it and the written ones after it as the context; no anchor), each weighted by its score (against the score of what is there, or the best) and the bell of span and rise over its
 * distance from what is there (span 0: it stays). `random(s, k)` is the random number of the chord k at step s (0: what is there; 1 + root × types + type: a chord).
 */
export function makeRankedPlan(written: (Chord | null)[], home: Home, settings: (step: number) => RankedSettings, random: (step: number, chord: number) => number, table: CorpusTable, free: (step: number) => boolean): (Chord | null)[] {
  const job = rankedPlanSteps(written, home, settings, random, table, free);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/** The plan made one step at a time: each `next` plans one step; the last returns the plan. The engine works on it a few milliseconds in each evaluation without a step. */
export function* rankedPlanSteps(written: (Chord | null)[], home: Home, settings: (step: number) => RankedSettings, random: (step: number, chord: number) => number, table: CorpusTable, free: (step: number) => boolean): Generator<void, (Chord | null)[], void> {
  const n = written.length;
  const cur = written.slice();
  const same = (a: Chord, b: Chord): boolean => a.root === b.root && a.type === b.type;
  const sounding = (s: number): Chord | null => {
    for (let k = 1; k <= n; k++) {
      const c = cur[(((s - k) % n) + n) % n];
      if (c) return c;
    }
    return null;
  };
  // the strength of lead into on each step (read on the step led into), read once per plan when first needed
  let leadsOf: number[] | null = null;
  const leads = (): number[] => (leadsOf ??= Array.from({ length: n }, (_x, t) => settings(t).methods?.lead ?? 0));
  for (let s = 0; s < n; s++) {
    if (!free(s)) continue;
    yield;
    const k = settings(s);
    const there = written[s] ?? sounding(s);
    if (!there) continue;
    const most = k.complexity ?? 7;
    let pickd: Chord | null = written[s];
    // the choice of the chord (span 0: it stays; the colour below acts all the same)
    if (k.span > 0) {
      const weights = { ...DEFAULT_WEIGHTS, ...(k.signature === undefined ? {} : { mode: k.signature }), ...(k.tension === undefined ? {} : { tension: k.tension }), ...(k.backoff === undefined ? {} : { backoff: k.backoff }) };
      // the methods: their lifts at this step, from the plan so far; a fixed step holding a chord is not lifted onto
      const md = k.methods;
      const lifts = md && (md.substitute > 0 || md.borrow > 0 || md.cadence > 0 || md.turnaround > 0 || leads().some((v) => v > 0))
        ? methodLifts(cur, s, home, there, md, (t) => leads()[t] ?? 0, (x) => !free(x) && written[x] !== null)
        : null;
      const all = rank(cur, s, home, weights, table, k.style, null, lifts && lifts.size > 0 ? lifts : null).filter((r) => notesOf(r.chord) <= most || same(r.chord, there));
      const ref = all.find((r) => same(r.chord, there))?.score ?? all[0]?.score;
      if (ref !== undefined) {
        // the pile: what is there (weight 1), and every chord whose weight is not negligible (not the first so many: a chord that moves one place in the ranking does not fall off)
        const pile = [
          { chord: written[s], key: -1, w: 1 },
          ...all.filter((r) => !same(r.chord, there)).map((r) => ({ chord: r.chord as Chord | null, key: r.chord.root * CHORD_TYPES.length + r.chord.type, w: Math.exp((r.score - ref) / (k.temperature ?? TEMP)) * bell(k.rise, distanceOf(there, r.chord, home), k.span, true) })).filter((x) => x.w > MIN_WEIGHT && Number.isFinite(x.w)),
        ];
        // the draw: each chord its own random number at this step (Gumbel-max: the most of log(weight) − log(−log(u)) wins; the same chances as one draw over the pile), so a small
        // change of a weight changes the choice only where two chords are nearly even — the plan follows a knob smoothly, it does not jump
        let best = -Infinity;
        for (const p of pile) {
          const u = Math.max(1e-12, Math.min(1 - 1e-12, random(s, p.key + 1)));
          const g = Math.log(p.w) - Math.log(-Math.log(u));
          if (g > best) {
            best = g;
            pickd = p.chord;
          }
        }
      }
    }
    // the colour: with its chance the chord is coloured with a richer one on its root; which one by how common it is (each its own random number, as above)
    if (pickd && (k.colour ?? 0) > 0 && random(s, COLOUR_CHANCE) < (k.colour ?? 0) / 127) {
      const tableOf = MODES[home.mode].steps.includes(3) && !MODES[home.mode].steps.includes(4) ? table.minor : table.major;
      const richer = richerChords(pickd, home, most, tableOf.uni).filter((r) => r.count > 0);
      let bestG = -Infinity;
      for (const r of richer) {
        const u = Math.max(1e-12, Math.min(1 - 1e-12, random(s, COLOUR_PICK + r.chord.type)));
        // (the square root of how common it is: the colours are not only the commonest, a ninth or a thirteenth has its chance too)
        const g = COLOUR_FLATTEN * Math.log(r.count) - Math.log(-Math.log(u));
        if (g > bestG) {
          bestG = g;
          pickd = r.chord;
        }
      }
    }
    cur[s] = pickd;
  }
  return Array.from({ length: n }, (_x, s) => cur[s] ?? sounding(s));
}
