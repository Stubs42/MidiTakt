// progress: what the methods offer at a step of the chord row, for the menu of the step (pure). Since the
// plan draws from the ranking; the methods are ways the user changes the progression by hand: substitute, colour and borrow replace the chord of the step; lead into, cadence and turnaround
// write one or several steps (they never write over a step that holds a chord and is fixed, unless it is the step itself).

import { colour, substitute } from "./plan.ts";
import { CHORD_TYPES, MODES, degreeOf, modeIndex, stackedChord } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";

const mod12 = (v: number): number => ((v % 12) + 12) % 12;
const same = (a: Chord, b: Chord): boolean => a.root === b.root && a.type === b.type;

/** substitute (rules 1 and 2): the chords of the home with the same function, and the relatives a third above and below (a chord of the home only). */
export const substituteOffers = (c: Chord, home: Home): Chord[] => substitute.candidates(c, home);

/** colour (rule 6): the same root and triad, another type (richer or simpler), and the suspended chords on the same root (sus2, sus4 and their sevenths: the third replaced). */
export function colourOffers(c: Chord): Chord[] {
  const out = colour.candidates(c, { root: 0, mode: 0 });
  CHORD_TYPES.forEach((t, type) => {
    const sus = !t.iv.includes(3) && !t.iv.includes(4) && (t.iv.includes(2) || t.iv.includes(5)) && t.iv.includes(7);
    if (sus && type !== c.type && !out.some((x) => x.type === type)) out.push({ root: c.root, type });
  });
  return out;
}

/** The parallel modes a home borrows from, the most common first: a home with a major third borrows from minor first, one with a minor third from major first. */
function parallels(home: Home): number[] {
  const minorHome = MODES[home.mode].steps.includes(3) && !MODES[home.mode].steps.includes(4);
  const order = minorHome
    ? ["Ionian", "Mixolydian", "Dorian", "Lydian", "Harmonic minor", "Melodic minor", "Phrygian", "Aeolian"]
    : ["Aeolian", "Mixolydian", "Dorian", "Phrygian", "Lydian", "Harmonic minor", "Melodic minor", "Ionian"];
  return order.map(modeIndex).filter((i) => i >= 0 && i !== home.mode && MODES[i].steps.length === 7);
}

/** What a mode is called where a chord is borrowed from it: minor and major for Aeolian and Ionian, else its name. */
const fromName = (mode: number): string => ({ Aeolian: "minor", Ionian: "major" } as Record<string, string>)[MODES[mode].name] ?? MODES[mode].name;

/**
 * borrow (rule 4): the chords of the parallel modes on the root of the home that are not chords of the home: first the chord on the root of `c` in each parallel mode (F in C: Fm from minor), as a
 * triad or a seventh chord as `c` is, then the other triads and seventh chords of the parallel modes, mode by mode. Each with the mode it is borrowed from; no chord twice.
 */
export function borrowOffers(c: Chord | null, home: Home): { chord: Chord; from: string }[] {
  const out: { chord: Chord; from: string }[] = [];
  const add = (chord: Chord | null, mode: number): void => {
    if (!chord || degreeOf(chord, home) >= 0 || out.some((o) => same(o.chord, chord))) return;
    out.push({ chord, from: fromName(mode) });
  };
  const modes = parallels(home);
  if (c) {
    const size: 3 | 4 = CHORD_TYPES[c.type].iv.length >= 4 ? 4 : 3;
    for (const md of modes) {
      const degree = MODES[md].steps.indexOf(mod12(c.root));
      if (degree >= 0) add(stackedChord({ root: home.root, mode: md }, degree, size), md);
    }
  }
  for (const md of modes) for (const size of [3, 4] as const) for (let d = 0; d < 7; d++) add(stackedChord({ root: home.root, mode: md }, d, size), md);
  return out;
}

// --- the methods that write several steps -----------------------------------------------------------------------------------------------------------------------------------------

/** An entry of lead into, cadence or turnaround: its chords, what it is, the steps it writes, and the first step it would write over that holds a chord and is fixed (null: none; then it can be chosen). */
export interface Offer {
  name: string;
  why: string;
  writes: { step: number; chord: Chord }[];
  blocked: number | null;
}

const T = (iv: number[]): number => CHORD_TYPES.findIndex((t) => t.iv.join(",") === iv.join(","));
const MAJ = T([0, 4, 7]);
const MIN = T([0, 3, 7]);
const DOM7 = T([0, 4, 7, 10]);
const MIN7 = T([0, 3, 7, 10]);
const DIM7 = T([0, 3, 6, 9]);
const at = (root: number, type: number): Chord => ({ root: mod12(root), type });

/** The chord that sounds on a step: the one written there, or the last one written before it, round the loop. */
function soundingAt(written: readonly (Chord | null)[], step: number): Chord | null {
  const n = written.length;
  for (let k = 0; k < n; k++) {
    const c = written[(((step - k) % n) + n) % n];
    if (c) return c;
  }
  return null;
}

/** An offer from its chords on their steps, blocked by the first step it writes (other than `step`) that holds a chord and is fixed. */
function offer(written: readonly (Chord | null)[], step: number, fixed: (s: number) => boolean, why: string, chords: Chord[], steps: number[], name: (c: Chord) => string): Offer {
  const writes = chords.map((chord, k) => ({ step: steps[k], chord }));
  const blocked = writes.find((w) => w.step !== step && written[w.step] !== null && fixed(w.step))?.step ?? null;
  return { name: chords.map(name).join("–"), why, writes, blocked };
}

const nameOf = (c: Chord): string => `${c.root}.${c.type}`;

/** A pattern of a method: its chords in order (one chord a step) and what it is. */
export interface Pattern {
  why: string;
  chords: Chord[];
}

/** The chords that lead into `target` (rules 9–13): its dominant (V7), the tritone substitute (♭II7), the leading-tone diminished (vii°7), the backdoor dominant (♭VII7), and ii7–V7. */
export function leadPatterns(target: Chord): Pattern[] {
  const r = target.root;
  return [
    { why: "dominant", chords: [at(r + 7, DOM7)] },
    { why: "tritone substitute", chords: [at(r + 1, DOM7)] },
    { why: "leading-tone diminished", chords: [at(r - 1, DIM7)] },
    { why: "backdoor dominant", chords: [at(r + 10, DOM7)] },
    { why: "ii–V", chords: [at(r + 2, MIN7), at(r + 7, DOM7)] },
  ];
}

/** The cadences into the tonic of the home (rule 16), without the deceptive one (it writes over the tonic): authentic (V7), plagal (IV; iv in a minor home), ii–V, Aeolian (♭VI–♭VII). */
export function cadencePatterns(home: Home): Pattern[] {
  const minorHome = MODES[home.mode].steps.includes(3) && !MODES[home.mode].steps.includes(4);
  return [
    { why: "authentic", chords: [at(7, DOM7)] },
    { why: "plagal", chords: [at(5, minorHome ? MIN : MAJ)] },
    { why: "ii–V", chords: [at(2, MIN7), at(7, DOM7)] },
    { why: "Aeolian", chords: [at(8, MAJ), at(10, MAJ)] },
  ];
}

/** The turnarounds back into `ref` (rule 17), seen from its root as I. */
export const turnaroundPatterns = (ref: Chord): Pattern[] => TURNAROUNDS.map((t) => ({ why: t.why, chords: t.chords.map((x) => (x ? at(ref.root + x[0], x[1]) : ref)) }));

/**
 * lead into (rules 9, 10, 11, 12, 13): chords that lead into the next chord after the step (the next step, round the loop, whose written chord differs from the one sounding on the step), written
 * from the step on: its dominant (V7), the tritone substitute of that (♭II7), the leading-tone diminished (vii°7), the backdoor dominant (♭VII7), each on the step; ii7–V7 on the step and the step
 * after (when that is inside the loop and not the target). No target: nothing.
 */
export function leadIntoOffers(written: readonly (Chord | null)[], step: number, home: Home, fixed: (s: number) => boolean, name: (c: Chord) => string = nameOf): { target: { step: number; chord: Chord } | null; offers: Offer[] } {
  const n = written.length;
  const now = soundingAt(written, step);
  let target: { step: number; chord: Chord } | null = null;
  for (let k = 1; k < n && !target; k++) {
    const s = (step + k) % n;
    const c = written[s];
    if (c && (!now || !same(c, now))) target = { step: s, chord: c };
  }
  if (!target) return { target: null, offers: [] };
  const offers: Offer[] = [];
  const second = (step + 1) % n;
  for (const p of leadPatterns(target.chord)) {
    if (p.chords.length === 1) offers.push(offer(written, step, fixed, p.why, p.chords, [step], name));
    else if (n > 2 && second !== target.step && second !== step) offers.push(offer(written, step, fixed, p.why, p.chords, [step, second], name));
  }
  return { target, offers };
}

/**
 * cadence (rule 16): the cadences into the tonic of the home when it is the next chord after the step (as lead into finds it, round the loop), written from the step on: authentic (V7),
 * plagal (IV; iv in a minor home), ii–V (two steps), Aeolian (♭VI–♭VII, two steps), deceptive (V on the step, vi written over the tonic step). No tonic after the step: nothing.
 */
export function cadenceOffers(written: readonly (Chord | null)[], step: number, home: Home, fixed: (s: number) => boolean, name: (c: Chord) => string = nameOf): { tonic: number | null; offers: Offer[] } {
  const n = written.length;
  // the next chord after the step (as lead into finds it): a cadence leads into it, so it is offered only when that chord is the tonic
  const next = leadIntoOffers(written, step, home, fixed, name).target;
  const tonic = next && degreeOf(next.chord, home) === 0 ? next.step : null;
  if (tonic === null) return { tonic: null, offers: [] };
  const minorHome = MODES[home.mode].steps.includes(3) && !MODES[home.mode].steps.includes(4);
  const offers: Offer[] = [];
  const second = (step + 1) % n;
  for (const p of cadencePatterns(home)) {
    if (p.chords.length === 1) offers.push(offer(written, step, fixed, p.why, p.chords, [step], name));
    else if (n > 2 && second !== tonic && second !== step) offers.push(offer(written, step, fixed, p.why, p.chords, [step, second], name));
  }
  if (tonic !== step) offers.push(offer(written, step, fixed, "deceptive", [at(7, MAJ), at(minorHome ? 8 : 9, minorHome ? MAJ : MIN)], [step, tonic], name));
  return { tonic, offers };
}

/** The turnarounds (rule 17), as chords from the root of the chord they lead back into: I–vi–ii–V, I–VI7–ii7–V7, iii–vi–ii–V, ii–V, V. `null`: the chord of step 1 itself. */
const TURNAROUNDS: { why: string; chords: ([number, number] | null)[] }[] = [
  { why: "I–vi–ii–V", chords: [null, [9, MIN], [2, MIN], [7, MAJ]] },
  { why: "I–VI7–ii7–V7", chords: [null, [9, DOM7], [2, MIN7], [7, DOM7]] },
  { why: "iii–vi–ii–V", chords: [[4, MIN], [9, MIN], [2, MIN], [7, MAJ]] },
  { why: "ii–V", chords: [[2, MIN7], [7, DOM7]] },
  { why: "V", chords: [[7, DOM7]] },
];

/** turnaround (rule 17): the common turnarounds back into the chord of step 1 (the chord sounding there, its root taken as I), written on the last steps of the loop, one chord a step; never over step 1. */
export function turnaroundOffers(written: readonly (Chord | null)[], step: number, home: Home, fixed: (s: number) => boolean, name: (c: Chord) => string = nameOf): Offer[] {
  const n = written.length;
  const ref = soundingAt(written, 0);
  if (!ref) return [];
  return turnaroundPatterns(ref).filter((t) => t.chords.length <= n - 1).map((t) => {
    const k = t.chords.length;
    return offer(written, step, fixed, t.why, t.chords, Array.from({ length: k }, (_x, j) => n - k + j), name);
  });
}
