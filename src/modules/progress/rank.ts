// progress: the ranking of the chords for a step in its progression (pure). The core of Progress: given the whole progression and a step, every chord
// (12 roots × the types of the standard model) with a score made of parts, best first. The editor shows it as the palette of a step; the plan will draw from it (to come).
//
// The parts, each a small function of a candidate in its context (the chord that sounds before the step, the chord that comes after it, the home); the score is their weighted sum. Built so far:
//   foreign  the notes of the mode the candidate is drawn from that are not in the home (as in harmonicDistance)
//   motion   how far the notes move from the chord before and to the chord after
//   root     the motion of the root from the chord before and to the chord after: a fifth down is strong (stronger still from a chord with a dominant's tritone), a tritone weak
//   flow     the functions in the home (tonic, subdominant, dominant by the degree of the root): T → S → D → T flows, D → S goes against it
//   tension  how dissonant a chord is (its intervals by class, Huron's consonance values): a little against tension in itself, and for tension that is released (a tenser chord before a
//            calmer one)
//   snippets how many songs have the candidate in its context: the longest run of chords around the step (up to the table's maxLength) that enough songs have, its share among all the
//            candidates in the same place; a shorter run counts less (back-off)
//   methods  (in the plan) substitute, borrow, lead, cadence, turnaround: the lifts of the methods at the step (lifts.ts)
//   anchor   (when a step holds a chord and its replacements are ranked) how close a candidate is to that chord: the notes they share, the same root, the same function
//   mode     the character of the home's mode, which the table cannot know (it counts major and minor keys only: a Phrygian song is a minor one): a chord with a signature note of the mode
//            (a note the mode has and the plain scale of its table has not: ♭2 in Phrygian, the major 6th in Dorian, ♯4 in Lydian, ♭7 in Mixolydian) gains, more when it is its root; a chord with a
//            note the mode lacks and the plain scale has (F♯ in E Phrygian) loses

import { CHORD_TYPES, MODES, chordPcs, drawnFrom, foreignNotes, noteMotion, stackedChord } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";

/** A part of a score: its name and its value (higher is better), already weighted. */
export interface RankPart {
  id: string;
  value: number;
  /** what decided it (the part `snippets`: the length of the run, the share and the songs of its context) */
  why?: { length: number; share: number; songs: number };
}

/** A chord with its score and the parts the score is made of. */
export interface Ranked {
  chord: Chord;
  score: number;
  parts: RankPart[];
}

/** The weights of the parts (a style, later). */
export interface RankWeights {
  foreign: number;
  motion: number;
  root: number;
  flow: number;
  /** against tension in itself (0: no preference) */
  tension: number;
  /** for tension that is released */
  release: number;
  snippets: number;
  anchor: number;
  mode: number;
  /** the log of the factor by which a run of the snippets counts for each chord it is shorter than the longest (the knob surprise; log 0.4 by default) */
  backoff: number;
}

/** A table counted from a corpus (scripts/corpus): in how many songs each chord (`root.type` in the key) and each snippet was seen, for major and for minor keys (songs, not plays). */
export interface CorpusTable {
  maxLength?: number;
  major: TablePart;
  minor: TablePart;
  /** the genres the snippets and contexts are counted for besides all songs */
  genres?: string[];
}

/** The counts of one kind of key (major or minor): `chords` the songs, `uni` the songs of each chord; `uniG`: the songs of each chord by genre ([...genres]). */
export interface TablePart {
  chords: number;
  uni: Record<string, number>;
  snippets?: Record<string, Count>;
  contexts?: Record<string, Count>;
  uniG?: Record<string, number[]>;
}

/** A count of songs: a number (all songs; no genre has it), or [all, ...genres] (the zeros at the end left out). */
export type Count = number | number[];
const countOf = (v: Count | undefined, g: number): number => (v === undefined ? 0 : typeof v === "number" ? (g < 0 ? v : 0) : (v[g + 1] ?? 0));

/** How many songs' worth the share of a chord in a style leans on its share among all songs. */
const STYLE_SMOOTH = 2;
/** How strongly a style at 100 % counts: the lift of the style to this power. */
const STYLE_GAIN = 3;

/** A chord as a character of a key of the snippets and contexts (scripts/corpus/build.ts): code 0x100 + root × the number of types + type. */
const charOf = (c: Chord): string => String.fromCharCode(0x100 + c.root * CHORD_TYPES.length + c.type);

/**
 * A style: the genres chosen and how much they count (0 … 1). 0: all songs alike; 1: only the songs of the genres (a snippet they do not have drops out, a shorter one is tried);
 * between: weight × the share among the songs of the genres + (1 − weight) × the share among all songs. A song with no style known does not count (neutral, neither for nor against);
 * where no song of the style has the context, or the table has no genres for it (fewer songs than `genreMin`), a chord keeps its share among all songs.
 */
export interface Style {
  genres: string[];
  weight: number;
}

/** The log of the factor for each chord a run is shorter than the longest, for the knob `surprise` (0 … 127): 0 log 0.05 (the long runs rule: the phrases as songs play
 * them), 64 log 0.4 (as before), 127 +3 (the short runs rule: each chord fits its neighbours, the phrase is free). Gradual. */
export function surpriseBackoff(knob: number): number {
  const s = Math.max(0, Math.min(127, knob)) / 127;
  const atZero = Math.log(0.05);
  const atHalf = Math.log(0.4);
  const atFull = 3;
  return s <= 0.5 ? atZero + (s / 0.5) * (atHalf - atZero) : atHalf + ((s - 0.5) / 0.5) * (atFull - atHalf);
}

/**
 * The chords around a step as the corpus holds them: each change once (a chord held over empty steps, or written again, is one), round the loop; `before` nearest first, `after` nearest first;
 * at most `max` each.
 */
export function runAround(written: readonly (Chord | null)[], step: number, max: number): { before: Chord[]; after: Chord[] } {
  const n = written.length;
  const collect = (dir: 1 | -1): Chord[] => {
    const out: Chord[] = [];
    for (let k = 1; k < n && out.length < max; k++) {
      const c = written[(((step + dir * k) % n) + n) % n];
      if (c && !same(c, out[out.length - 1] ?? null)) out.push(c);
    }
    return out;
  };
  return { before: collect(-1), after: collect(1) };
}

/** The counts of every candidate chord in a context (`left` _ `right`), by its place in the list of candidates; remembered per context (the same contexts come again and again while it plays). */
const conts = new Map<string, (Count | undefined)[]>();
let contsOwner: Record<string, Count> | null = null;
function continuations(snips: Record<string, Count>, left: string, right: string, chars: string[]): (Count | undefined)[] {
  if (snips !== contsOwner) {
    conts.clear();
    contsOwner = snips;
  }
  const key = `${left}_${right}|${chars.length}`;
  let v = conts.get(key);
  if (!v) {
    v = chars.map((ch) => snips[left + ch + right]);
    conts.set(key, v);
    if (conts.size > 50000) conts.clear();
  }
  return v;
}

/** For every candidate, the log of its share of the songs in the longest run around the step that has any, less the back-off for each chord shorter than the longest possible. */
function snippetScores(snips: Record<string, Count>, contexts: Record<string, Count> | undefined, maxLength: number, before: Chord[], after: Chord[], candidates: readonly Chord[], style: { genres: number[]; none: number; weight: number } | null, backoff: number, uni: Record<string, number>): { score: number; why: { length: number; share: number; songs: number } | null }[] {
  const why: ({ length: number; share: number; songs: number } | null)[] = new Array(candidates.length).fill(null);
  const key = charOf;
  // the songs of the style: of its genres (the songs with no style known do not count, neither for it nor against it)
  const inStyle = (v: Count | undefined): number | null => (v === undefined ? 0 : typeof v === "number" ? null : style!.genres.reduce((s, g) => s + (v[g + 1] ?? 0), 0));
  const best = new Array<number>(candidates.length).fill(-Infinity);
  const chars = candidates.map(key);
  for (let len = maxLength; len >= 2; len--) {
    for (let k = Math.min(len - 1, before.length); k >= 0; k--) {
      const m = len - 1 - k;
      if (m > after.length) continue;
      const left = before.slice(0, k).reverse().map(key).join("");
      const right = after.slice(0, m).map(key).join("");
      // a context the table does not have: no snippet has it either (the build keeps every context a kept snippet needs), so no chord has to be looked up
      const ctx = contexts?.[left + "_" + right];
      if (contexts && ctx === undefined) continue;
      // (the chords seen in this context, looked up once per context and table)
      const raw = continuations(snips, left, right, chars);
      const counts = raw.map((v) => countOf(v, -1));
      const kept = counts.reduce((a, b) => a + b, 0);
      if (kept === 0) continue;
      // the reference: the songs with this context and any chord in the place (exact, from the table); the sum of the kept snippets where the table has no context
      const total = ctx !== undefined ? countOf(ctx, -1) : kept;
      const discount = (maxLength - len) * backoff;
      const styleTotal = style ? inStyle(ctx) : null;
      counts.forEach((n, i) => {
        if (n <= 0) return;
        const all = n / total;
        let share = all;
        if (style && style.weight > 0) {
          const own = inStyle(raw[i]);
          // (no genres in the table for this snippet or its context, or no song of the style has the context: no evidence, as in all songs)
          // the share in the style, a little towards the share among all songs (STYLE_SMOOTH songs: a chord the style never plays here is rare, not impossible, so the knob stays gradual)
          const styled = own === null || styleTotal === null || styleTotal === 0 ? all : (own + STYLE_SMOOTH * all) / (styleTotal + STYLE_SMOOTH);
          // mixed in the log: all × (style / all) ^ weight — the lift of the style, to the weight: what is characteristic of it counts
          share = Math.exp((1 - style.weight) * Math.log(all) + style.weight * Math.log(styled));
        }
        if (share > 0 && Math.log(share) + discount > best[i]) {
          best[i] = Math.log(share) + discount;
          why[i] = { length: len, share, songs: total };
        }
      });
    }
  }
  // (a candidate no run has: below everything that some run has, graded by the songs that play it: from 2 below the lowest run (the most songs) to 4 below (none))
  const floor = Math.min(0, ...best.filter((x) => x > -Infinity)) - 2;
  const songs = candidates.map((c) => uni[`${c.root}.${c.type}`] ?? 0);
  const most = Math.log(1 + Math.max(1, ...songs));
  return best.map((x, i) => ({ score: x > -Infinity ? x : floor - 2 * (1 - Math.log(1 + songs[i]) / most), why: why[i] }));
}

/** The modes that take the minor table (a minor third over their tonic: Aeolian, Dorian, Phrygian, the minor ones of the other scales). */
const isMinorHome = (home: Home): boolean => MODES[home.mode].steps.includes(3) && !MODES[home.mode].steps.includes(4);

/** How many notes a chord has (its complexity). */
export const notesOf = (c: Chord): number => CHORD_TYPES[c.type].iv.length;

/** The weight of the part `tension` for the knob `tension` (0 … 127): 64 the default weight (a little against tension), 0 strongly against it, 127 strongly for it. */
export const tensionWeight = (knob: number): number => DEFAULT_WEIGHTS.tension + ((64 - Math.max(0, Math.min(127, knob))) / 64) * TENSION_RANGE;
/** How far the knob `tension` moves the weight of the part to each side. */
const TENSION_RANGE = 50;

/** How steeply the score turns into the weight of a chord in the draw (score units for a factor e), for the knob `temperature` (0 … 127): 64 is 6, as it was; each 16 doubles it or
 * halves it (0: about 0.4, the best ranked chord nearly always; 127: about 90, the ranking hardly counts, only span and rise). */
export const temperatureOf = (knob: number): number => 6 * Math.pow(2, (Math.max(0, Math.min(127, knob)) - 64) / 16);

/** The weight of the part `mode` for the knob `signature` (0 … 127; 64: the default weight). */
export const signatureWeight = (knob: number): number => (Math.max(0, knob) / 64) * DEFAULT_WEIGHTS.mode;

/** The plain scales of the two tables (as steps from the root): minor (Aeolian) and major (Ionian). */
const PLAIN = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11] };

/** The signature of the home's mode against the plain scale of its table: the notes it has and that one has not, and the notes it lacks and that one has (steps from the root). */
export function signatureOf(home: Home): { has: number[]; lacks: number[] } {
  const steps = MODES[home.mode].steps;
  const plain = isMinorHome(home) ? PLAIN.minor : PLAIN.major;
  return { has: steps.filter((x) => !plain.includes(x)), lacks: plain.filter((x) => !steps.includes(x)) };
}

/** The part `mode` of a chord: +1 for a signature note in it (+0.5 more when it is its root), -1 for a note the mode lacks; the tonic chord of a mode with a signature (its triad on the root, all
 * its notes in the mode) +1.5 as well: the tonic is its most characteristic chord too. */
export function modeCharacter(c: Chord, home: Home): number {
  const sig = signatureOf(home);
  const tonic = stackedChord(home, 0, 3);
  if (sig.has.length > 0 && tonic && c.root === tonic.root && c.type === tonic.type) return 1.5;
  const iv = CHORD_TYPES[c.type].iv.map((i) => ((c.root + i) % 12 + 12) % 12);
  let v = 0;
  if (iv.some((x) => sig.has.includes(x))) v += sig.has.includes(c.root) ? 1.5 : 1;
  if (iv.some((x) => sig.lacks.includes(x))) v -= 1;
  return v;
}

export const DEFAULT_WEIGHTS: RankWeights = { foreign: 1, motion: 1, root: 1, flow: 1, tension: 1, release: 1, snippets: 6, anchor: 6, mode: 20, backoff: Math.log(0.4) };

const mod12 = (v: number): number => ((v % 12) + 12) % 12;

/** The score of a motion of the root by an interval (semitones up, 0..11): up a fourth (= a fifth down) the strongest, the tritone the weakest. */
const ROOT_MOTION = [0, -0.5, 0.5, 0.5, 0.5, 2, -2, 1, 0.5, 0.5, 0.5, 0];

/** Whether a chord has the major third and the minor seventh of a dominant (their tritone wants to resolve a fifth down). */
const isDominant = (c: Chord): boolean => CHORD_TYPES[c.type].iv.includes(4) && CHORD_TYPES[c.type].iv.includes(10);

/** The motion of the root from one chord to another. */
export function rootMotion(from: Chord, to: Chord): number {
  const iv = mod12(to.root - from.root);
  return ROOT_MOTION[iv] + (iv === 5 && isDominant(from) ? 1 : 0);
}

/** The function of a chord in the home by the degree of its root: T (I, iii, vi), S (ii, IV), D (V, vii); null when the root is not a note of the home. */
export function functionOf(c: Chord, home: Home): "T" | "S" | "D" | null {
  const steps = MODES[home.mode].steps;
  if (steps.length !== 7) return null;
  const degree = steps.indexOf(mod12(c.root));
  return degree < 0 ? null : (["T", "S", "T", "S", "D", "T", "D"] as const)[degree];
}

/** The score of a step from one function to the next: T → S → D → T flows. */
const FLOW: Record<string, number> = { TS: 1, SD: 1, DT: 2, TD: 0.5, ST: 0.5, DS: -1, TT: 0, SS: 0.3, DD: 0 };

export function functionFlow(from: Chord, to: Chord, home: Home): number {
  const a = functionOf(from, home);
  const b = functionOf(to, home);
  return a && b ? FLOW[a + b] : 0;
}


/** The consonance of the six interval classes (minor second … tritone), after Huron (1994): the fifth/fourth the most consonant, the minor second and the tritone the least. */
const IC_CONSONANCE = [-1.428, -0.582, 0.594, 0.386, 1.24, -0.453];

/** The tension of a chord: minus the mean consonance of all its intervals (by class). A major triad is about -0.7, a dominant seventh about 0, a 7b9 higher. */
export function tensionOf(c: Chord): number {
  const iv = CHORD_TYPES[c.type].iv;
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < iv.length; i++) {
    for (let j = i + 1; j < iv.length; j++) {
      const d = mod12(iv[j] - iv[i]);
      sum += IC_CONSONANCE[Math.min(d, 12 - d) - 1];
      pairs++;
    }
  }
  return pairs > 0 ? -sum / pairs : 0;
}

/** Every chord of the standard model in a home (12 roots × the types). */
export const ALL_CHORDS: readonly Chord[] = Array.from({ length: 12 }, (_r, root) => CHORD_TYPES.map((_t, type) => ({ root, type }))).flat();

const same = (a: Chord | null, b: Chord | null): boolean => !!a && !!b && a.root === b.root && a.type === b.type;

/** The context of a step: the chord that sounds before it and the next chord written after it (round the loop; null: none). The step itself does not count. */
export function contextOf(written: readonly (Chord | null)[], step: number): { before: Chord | null; after: Chord | null } {
  const n = written.length;
  let before: Chord | null = null;
  let after: Chord | null = null;
  for (let k = 1; k < n && !before; k++) before = written[(((step - k) % n) + n) % n];
  for (let k = 1; k < n && !after; k++) after = written[(step + k) % n];
  return { before, after };
}

/**
 * The chords for a step, best first. `written` is the progression as written (null: an empty step); the step itself is judged as if open. Every chord is ranked, also the chord before it.
 */
/** How close a candidate is to the chord a step holds: the notes they share (of all the notes of both), the same root, the same function in the home; 0 … 3. */
export function closeness(c: Chord, to: Chord, home: Home): number {
  const a = new Set(chordPcs(c, home));
  const b = new Set(chordPcs(to, home));
  const shared = [...a].filter((x) => b.has(x)).length;
  const all = new Set([...a, ...b]).size;
  const fa = functionOf(c, home);
  return (2 * shared) / all + (c.root === to.root ? 0.5 : 0) + (fa !== null && fa === functionOf(to, home) ? 0.5 : 0);
}

/** What of a chord does not depend on its context, by home and chord (computed once; the mode a chord is drawn from searches all the modes): its notes outside the home, its notes,
 * its tension. */
const fixedParts = new Map<string, { foreign: number; pcs: number[]; tension: number; mode: number }>();
function fixedOf(c: Chord, home: Home): { foreign: number; pcs: number[]; tension: number; mode: number } {
  const key = `${home.root}.${home.mode}.${c.root}.${c.type}`;
  let v = fixedParts.get(key);
  if (!v) {
    const drawn = drawnFrom(c, home);
    v = { foreign: drawn ? foreignNotes(drawn.mode, drawn.root, home) : 7, pcs: chordPcs(c, home), tension: tensionOf(c), mode: modeCharacter(c, home) };
    fixedParts.set(key, v);
  }
  return v;
}

/** What depends only on a pair of chords in a home: the motion of the notes, of the root, the step of the functions. */
const pairs = new Map<string, { motion: number; root: number; flow: number }>();
function pairOf(a: Chord, b: Chord, home: Home): { motion: number; root: number; flow: number } {
  const key = `${home.root}.${home.mode}|${a.root}.${a.type}|${b.root}.${b.type}`;
  let v = pairs.get(key);
  if (!v) {
    v = { motion: noteMotion(fixedOf(a, home).pcs, fixedOf(b, home).pcs), root: rootMotion(a, b), flow: functionFlow(a, b, home) };
    pairs.set(key, v);
    // (a bound: a few homes' worth)
    if (pairs.size > 600000) pairs.clear();
  }
  return v;
}

/** The harmonic distance of a chord from another (as `harmonicDistance`: the motion of the notes, and the notes outside the home of the mode the chord is drawn from), from what is worked
 * out once per chord (the plan weighs every chord on its pile by it). */
export function distanceOf(from: Chord, to: Chord, home: Home): number {
  const a = fixedOf(from, home);
  const b = fixedOf(to, home);
  return noteMotion(a.pcs, b.pcs) + b.foreign;
}

/** The rankings made last: a ranking depends only on the chords around the step, the home, the weights, the table, the style and the anchor; a plan made again while a knob of it is
 * dragged asks the same ones. A few hundred kept; the oldest go first. */
const rankCache = new Map<string, Ranked[]>();
const RANK_CACHE = 400;

export function rank(written: readonly (Chord | null)[], step: number, home: Home, weights: RankWeights = DEFAULT_WEIGHTS, corpus: CorpusTable | null = null, style: Style | null = null, anchor: Chord | null = null, lifts: Map<number, RankPart[]> | null = null): Ranked[] {
  const reach = Math.max(1, (corpus?.maxLength ?? 2) - 1);
  const around = runAround(written, step, reach);
  const ctx = contextOf(written, step);
  const key = JSON.stringify([around, ctx, home, weights, style, anchor, corpus ? 1 : 0, lifts ? [...lifts.entries()] : null]);
  const known = corpus ? (cacheOwner === corpus ? rankCache.get(key) : undefined) : undefined;
  if (known) return known;
  const out = rankFresh(written, step, home, weights, corpus, style, anchor, lifts);
  if (corpus) {
    if (cacheOwner !== corpus) {
      rankCache.clear();
      cacheOwner = corpus;
    }
    rankCache.set(key, out);
    if (rankCache.size > RANK_CACHE) rankCache.delete(rankCache.keys().next().value!);
  }
  return out;
}
/** the table the cached rankings were made with (a new table: the cache is emptied) */
let cacheOwner: CorpusTable | null = null;

function rankFresh(written: readonly (Chord | null)[], step: number, home: Home, weights: RankWeights, corpus: CorpusTable | null, style: Style | null, anchor: Chord | null, lifts: Map<number, RankPart[]> | null): Ranked[] {
  const genres = style && corpus?.genres ? style.genres.map((g) => corpus.genres!.indexOf(g)).filter((g) => g >= 0) : [];
  const styleOf = style && genres.length > 0 && style.weight > 0 ? { genres, none: corpus?.genres?.indexOf("none") ?? -1, weight: Math.max(0, Math.min(1, style.weight)) * STYLE_GAIN } : null;
  const table = corpus ? (isMinorHome(home) ? corpus.minor : corpus.major) : null;
  const { before, after } = contextOf(written, step);
  // (every chord, also the one before the step: writing it again is not the same as a held step, which follows what the step before becomes in the plan)
  const candidates = ALL_CHORDS;
  const maxLength = corpus?.maxLength ?? 0;
  const around = table?.snippets && maxLength >= 2 ? runAround(written, step, maxLength - 1) : null;
  const snip = table?.snippets && around ? snippetScores(table.snippets, table.contexts, maxLength, around.before, around.after, candidates, styleOf, weights.backoff ?? DEFAULT_WEIGHTS.backoff, table.uni) : null;
  const out: Ranked[] = [];
  for (const [ci, chord] of candidates.entries()) {
    const fixed = fixedOf(chord, home);
    const foreign = -fixed.foreign * weights.foreign;
    // (what depends only on a pair of chords: worked out once per pair and home)
    const pb = before ? pairOf(before, chord, home) : null;
    const pa = after ? pairOf(chord, after, home) : null;
    const motion = -((pb?.motion ?? 0) + (pa?.motion ?? 0)) * weights.motion;
    const root = ((pb?.root ?? 0) + (pa?.root ?? 0)) * weights.root;
    const flow = ((pb?.flow ?? 0) + (pa?.flow ?? 0)) * weights.flow;
    const t = fixed.tension;
    const tension = -t * weights.tension;
    // released: the chord before was tenser than this one, or this one is tenser than the chord after it
    const release = ((before ? Math.max(0, fixedOf(before, home).tension - t) : 0) + (after ? Math.max(0, t - fixedOf(after, home).tension) : 0)) * weights.release;
    const parts: RankPart[] = [{ id: "foreign", value: foreign }, { id: "motion", value: motion }, { id: "root", value: root }, { id: "flow", value: flow }, { id: "tension", value: tension }, { id: "release", value: release }];
    if (snip) parts.push({ id: "snippets", value: snip[ci].score * weights.snippets, ...(snip[ci].why ? { why: snip[ci].why } : {}) });
    if (anchor) parts.push({ id: "anchor", value: closeness(chord, anchor, home) * weights.anchor });
    // the methods in the plan: what each lifts here
    for (const p of lifts?.get(chord.root * CHORD_TYPES.length + chord.type) ?? []) parts.push({ ...p });
    if (weights.mode) {
      const mc = fixed.mode;
      if (mc !== 0) parts.push({ id: "mode", value: mc * weights.mode });
    }
    out.push({ chord, score: parts.reduce((s, p) => s + p.value, 0), parts });
  }
  // (the same score: the plainer chord first, the root nearer the home root)
  return out.sort((a, b) => b.score - a.score || a.chord.type - b.chord.type || a.chord.root - b.chord.root);
}
