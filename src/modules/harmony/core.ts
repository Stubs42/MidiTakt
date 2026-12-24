// harmony: the pure part, on the lines of OrangeLine MOTHER. The tables of the module (12 scales, the weights of each scale for each child, 12 chord types) and what follows from them:
// the child (the mode) of a scale, the scales and chords of the mother (seen from the root) and of the child (seen from its tonic), what the control voice says. No clock, no browser.
//
// A scale is a pattern of the 12 semitone positions relative to the root: position 0 (the root) is always on. The child is an on position that is the tonic of the mode: the same pitches,
// seen from another note. The tables are flat lists of numbers (they are saved with the project):
//   notes   [scale * 12 + position]                 1 = the position is in the scale (position 0 counts as on whatever the table says)
//   weights [(scale * 12 + child) * 12 + position]  0..127, the weight of the note at `position` (relative to the root) while the child is the on position `child`
//   cpos    [chord * 8 + n]                         the place of the note in the scale counted from the tonic (0 is the tonic, 2 the third), -1: no note
//   coct    [chord * 8 + n]                         the octave of the note (-4..+4)

export const SCALES = 12;
export const CHORDS = 12;
export const CHORD_NOTES = 8;
/** The highest place of a chord note in the scale: two octaves of a scale of twelve notes (0..23); in a scale of seven an extension is a place beyond its seventh note (the ninth is 8) */
export const POSITION_MAX = 23;
export const OCTAVE_MAX = 4;
export const WEIGHT_DEFAULT = 64;
/** The child is a value from 0 to this (one octave: it has no octave and no direction: down to the A or up to the A is the same note). */
export const CHILD_MAX = 11;
/** The pitch center (G4 = 67): every scale and chord that comes out is placed so that its octave, beginning at the tonic, contains this pitch. A constant for now, a field of the module sets it. */
export const PITCH_CENTER = 67;

export const PC_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/** How the value of the child is read: the four methods of the scale-aware Transposer. */
export const CHILD_MODES = ["semitones", "degrees", "pitch C", "pitch match"];

/** The ranges of the four tables (for the changes the editor makes). */
export const TABLE_RANGES: Record<string, { min: number; max: number; length: number }> = {
  notes: { min: 0, max: 1, length: SCALES * 12 },
  weights: { min: 0, max: 127, length: SCALES * 12 * 12 },
  cpos: { min: -1, max: POSITION_MAX, length: CHORDS * CHORD_NOTES },
  coct: { min: -OCTAVE_MAX, max: OCTAVE_MAX, length: CHORDS * CHORD_NOTES },
};

/** The chords a new module starts with: the place of each note in the scale from the tonic (0 is the tonic) and its octave. */
const START_CHORDS: { name: string; pos: number[]; oct?: number[] }[] = [
  { name: "triad", pos: [0, 2, 4] },
  { name: "sus2", pos: [0, 1, 4] },
  { name: "sus4", pos: [0, 3, 4] },
  { name: "seventh", pos: [0, 2, 4, 6] },
  { name: "sixth", pos: [0, 2, 4, 5] },
  { name: "ninth", pos: [0, 2, 4, 6, 8] },
  { name: "fifth", pos: [0, 4] },
  { name: "add9", pos: [0, 2, 4, 8] },
  { name: "seventh sus4", pos: [0, 3, 4, 6] },
  { name: "open triad", pos: [0, 4, 2], oct: [0, 0, 1] },
  { name: "octave", pos: [0, 0], oct: [0, 1] },
  { name: "root", pos: [0] },
];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** The tables of a new module: the major scale in the first scale (a root only in the others), flat weights, the chords above. */
export function defaultTables(): Record<string, number[]> {
  const notes = new Array<number>(SCALES * 12).fill(0);
  for (let s = 0; s < SCALES; s++) notes[s * 12] = 1;
  for (const p of MAJOR) notes[p] = 1;
  const cpos = new Array<number>(CHORDS * CHORD_NOTES).fill(-1);
  const coct = new Array<number>(CHORDS * CHORD_NOTES).fill(0);
  START_CHORDS.forEach((c, k) => c.pos.forEach((p, n) => {
    cpos[k * CHORD_NOTES + n] = p;
    coct[k * CHORD_NOTES + n] = c.oct?.[n] ?? 0;
  }));
  return { notes, weights: new Array<number>(SCALES * 12 * 12).fill(WEIGHT_DEFAULT), cpos, coct };
}

export type HarmonyTables = Record<string, number[] | undefined>;

const at = (t: HarmonyTables, id: string, i: number, def: number): number => {
  const v = t[id]?.[i];
  return typeof v === "number" && Number.isFinite(v) ? v : def;
};

/** The on positions of a scale (0..11 relative to the root), lowest first; the root is always one of them. */
export function scalePositions(t: HarmonyTables, scale: number): number[] {
  const out: number[] = [0];
  for (let p = 1; p < 12; p++) if (at(t, "notes", scale * 12 + p, scale === 0 && MAJOR.includes(p) ? 1 : 0) === 1) out.push(p);
  return out;
}

/** The weight of the note at `position` (relative to the root) while the child is the on position `child`. */
export function scaleWeight(t: HarmonyTables, scale: number, child: number, position: number): number {
  return Math.max(0, Math.min(127, Math.round(at(t, "weights", (scale * 12 + child) * 12 + position, WEIGHT_DEFAULT))));
}

/**
 * The weight of a note in the mode of a child, with DNA: a weight of exactly 64 (50 %, the start value) in a child other than 0 is not a weight of its own, it is taken from the mother
 * scale (child 0) at the same place counted from the tonic: the number of on notes between the tonic and the note is the number of on notes between the root and the note it takes the weight
 * from. The tonic of a child so gets the weight of the root of the mother. A mother weight that is 64 itself stays 64.
 */
export function childWeight(t: HarmonyTables, scale: number, positions: readonly number[], child: number, position: number, dna = true): number {
  const w = scaleWeight(t, scale, child, position);
  if (!dna || child === 0 || w !== WEIGHT_DEFAULT) return w;
  const n = positions.length;
  const d = (((positions.indexOf(position) - positions.indexOf(child)) % n) + n) % n;
  return scaleWeight(t, scale, 0, positions[d]);
}

/** A pitch moved back into 0..127 by whole octaves. */
export function inRange(pitch: number): number {
  let p = pitch;
  while (p > 127) p -= 12;
  while (p < 0) p += 12;
  return p;
}

/**
 * The pitch of a tonic with the pitch class `pc`, placed round the pitch center: the one whose octave (from the tonic up to eleven semitones above) contains the center, that is the pitch
 * between the center minus 11 and the center. With the center G4 (67) the root A is A3 (57), B is B3 (59), G is G4 (67), G# is G#3 (56).
 */
export const placeInCenter = (pc: number, center: number): number => inRange(center - ((((center - pc) % 12) + 12) % 12));

/** The tonic of the mode: its on position (0..11, relative to the root). */
export interface Child {
  pos: number;
}

const WHITE = [0, 2, 4, 5, 7, 9, 11];

/** The last on position at or below `d` semitones above the root (d is taken within one octave). */
function semitonesDown(positions: readonly number[], d: number): Child {
  let q = ((d % 12) + 12) % 12;
  while (!positions.includes(q)) q--;
  return { pos: q };
}

/** The on position `v` degrees above the root (a degree beyond the last note goes round). */
function degrees(positions: readonly number[], v: number): Child {
  const n = positions.length;
  return { pos: positions[((v % n) + n) % n] };
}

/**
 * The child for a value (0..11, no octave), read by the mode (the four methods of the scale-aware Transposer): `semitones` (above the root, quantized down into the scale), `degrees` (the place in
 * the scale), `pitch C` (the value is a pitch class above C: its degree in C major, C is 0, D 1, E 2, ..., black keys round down, is the place in the scale), `pitch match` (the value is a pitch
 * class: its distance from the root, quantized down into the scale).
 */
export function resolveChild(positions: readonly number[], mode: number, v: number, rootPc: number): Child {
  if (mode === 1) return degrees(positions, v);
  if (mode === 2) {
    const pc = ((v % 12) + 12) % 12;
    return degrees(positions, WHITE.filter((w) => w <= pc).length - 1);
  }
  if (mode === 3) return semitonesDown(positions, v - rootPc);
  return semitonesDown(positions, v);
}

/** The notes of a chord on a tonic: the place of each note counted in `steps` (the semitone distances of the scale from its tonic, ascending; a place beyond the last goes into the next octave), plus its octave. */
export function chordOn(t: HarmonyTables, steps: readonly number[], tonic: number, chord: number): number[] {
  if (steps.length === 0) return [];
  const out: number[] = [];
  for (let n = 0; n < CHORD_NOTES; n++) {
    const pos = Math.round(at(t, "cpos", chord * CHORD_NOTES + n, START_CHORDS[chord]?.pos[n] ?? -1));
    if (pos < 0) continue;
    const oct = Math.round(at(t, "coct", chord * CHORD_NOTES + n, START_CHORDS[chord]?.oct?.[n] ?? 0));
    out.push(inRange(tonic + steps[pos % steps.length] + 12 * Math.floor(pos / steps.length) + 12 * oct));
  }
  return out;
}

/** The places in the scale of the notes of a chord, counted from 1: each place once, ascending. The octaves are left out (a place beyond the last note of the scale is its own place: the ninth is 9 in a scale of seven notes). */
export function chordPlaces(t: HarmonyTables, chord: number): number[] {
  const out = new Set<number>();
  for (let n = 0; n < CHORD_NOTES; n++) {
    const pos = Math.round(at(t, "cpos", chord * CHORD_NOTES + n, START_CHORDS[chord]?.pos[n] ?? -1));
    if (pos >= 0) out.add(pos + 1);
  }
  return [...out].sort((a, b) => a - b);
}

/** A key of a scale that is played. */
export interface PlayedKey {
  pitch: number;
  velocity: number;
}

/** A scale that is played: the on positions relative to the lowest key (the root), the weight of each (paired by index) and the pitch class of the root. */
export interface Played {
  positions: number[];
  weights: number[];
  rootPc: number;
}

/** The scale the held keys make: their pitch classes relative to the lowest key, each with the velocity of its key as the weight (the same pitch class twice: the later key); the lowest key is the root. Null: no key. */
export function playedScale(keys: readonly PlayedKey[]): Played | null {
  if (keys.length === 0) return null;
  const root = Math.min(...keys.map((k) => k.pitch));
  const weight = new Map<number, number>();
  for (const k of keys) weight.set((((k.pitch - root) % 12) + 12) % 12, Math.max(0, Math.min(127, Math.round(k.velocity))));
  const positions = [...weight.keys()].sort((a, b) => a - b);
  return { positions, weights: positions.map((p) => weight.get(p) as number), rootPc: root % 12 };
}

/** What the harmony is now: the parts, the pitch center, and the scale that is played (it replaces the stored scale; the child is ignored). */
export interface HarmonyInput {
  scale: number;
  /** the pitch class of the root */
  rootPc: number;
  /** the pitch center: the octave of every scale and chord that comes out contains it */
  center: number;
  /** the value of the child (0..11) and how it is read */
  child: number;
  mode: number;
  chord: number;
  played: Played | null;
  /** the DNA: a weight of 64 in a child other than 0 is taken from the mother scale (default: on; off: every child has weights of its own) */
  dna?: boolean;
}

/** Everything that comes out. Scale lists begin at the tonic (the first value is the root, the tonic of the child), placed round the pitch center. */
export interface HarmonyResult {
  /** the on positions of the scale, relative to the root */
  positions: number[];
  rootPc: number;
  /** the pitch of the root, placed round the center */
  rootPitch: number;
  child: Child;
  /** the pitch of the tonic of the child, placed round the center */
  tonic: number;
  motherScale: number[];
  motherWeights: number[];
  childScale: number[];
  childWeights: number[];
  motherChord: number[];
  childChord: number[];
}

/** The scales, weights and chords of the mother and of the child. */
export function harmonyOf(t: HarmonyTables, inp: HarmonyInput): HarmonyResult {
  const played = inp.played;
  const positions = played ? played.positions : scalePositions(t, inp.scale);
  const rootPc = played ? played.rootPc : inp.rootPc;
  const rootPitch = placeInCenter(rootPc, inp.center);
  const child = played ? { pos: 0 } : resolveChild(positions, inp.mode, inp.child, rootPc);
  const tonic = placeInCenter(rootPc + child.pos, inp.center);
  const weightOf = (c: number, p: number): number => (played ? played.weights[played.positions.indexOf(p)] ?? WEIGHT_DEFAULT : childWeight(t, inp.scale, positions, c, p, inp.dna !== false));
  // seen from the root
  const motherScale = positions.map((p) => inRange(rootPitch + p));
  const motherWeights = positions.map((p) => weightOf(0, p));
  // seen from the tonic of the child: the same notes, beginning at the tonic and going up one octave
  const n = positions.length;
  const start = positions.indexOf(child.pos);
  const order = Array.from({ length: n }, (_x, k) => positions[(start + k) % n]);
  const steps = order.map((p) => (p - child.pos + 12) % 12);
  return {
    positions,
    rootPc,
    rootPitch,
    child,
    tonic,
    motherScale,
    motherWeights,
    childScale: steps.map((st) => inRange(tonic + st)),
    childWeights: order.map((p) => weightOf(child.pos, p)),
    motherChord: chordOn(t, positions, rootPitch, inp.chord),
    childChord: chordOn(t, steps, tonic, inp.chord),
  };
}

/** What the pitches that are new on the control cable say: a pitch class for each part, or null (of several in one octave the lowest counts). */
export interface Decoded {
  scale: number | null;
  root: number | null;
  child: number | null;
  chord: number | null;
}

/**
 * The octave of a pitch says what it means, from the octave `base` upward: the scale, the root, the child, the chord (C4 = 60 is the octave 4). The pitch class is the value (there is no
 * octave information in it). A pitch in any other octave says nothing.
 */
export function decode(pitches: readonly number[], base: number): Decoded {
  const lowest: (number | null)[] = [null, null, null, null];
  for (const p of pitches) {
    const part = Math.floor(p / 12) - 1 - base;
    if (part < 0 || part > 3) continue;
    if (lowest[part] === null || p < (lowest[part] as number)) lowest[part] = p;
  }
  const pc = (p: number | null): number | null => (p === null ? null : p % 12);
  return { scale: pc(lowest[0]), root: pc(lowest[1]), child: pc(lowest[2]), chord: pc(lowest[3]) };
}
