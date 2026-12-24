// transposer: the pure part: moving a pitch by semitones, by degrees of a scale, or by a control pitch. No web, no cables.

/** The methods of the choice `method`. */
export const METHODS = ["semitone", "in scale", "degrees", "C major", "matching"] as const;

/** The pitch classes of a scale (the pitches of the cable, any octave): sorted, each once. Without a scale all twelve (the scale is chromatic). */
export function classesOf(pitches: readonly number[]): number[] {
  const set = [...new Set(pitches.map((p) => ((Math.round(p) % 12) + 12) % 12))].sort((a, b) => a - b);
  return set.length === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : set;
}

/** The root of a scale: the pitch class of its lowest pitch (0, C, without a scale). */
export const rootOf = (pitches: readonly number[]): number => (pitches.length === 0 ? 0 : ((Math.min(...pitches) % 12) + 12) % 12);

/** The place of a note on the ladder of the scale: the octave times the number of notes, plus its index in the octave (the note must be in the scale). */
const ladderIndex = (pcs: readonly number[], note: number): number => Math.floor(note / 12) * pcs.length + pcs.indexOf(((note % 12) + 12) % 12);

/** The note at a place of the ladder (any integer, also below 0). */
const ladderNote = (pcs: readonly number[], k: number): number => 12 * Math.floor(k / pcs.length) + pcs[((k % pcs.length) + pcs.length) % pcs.length];

/** The note of the scale at or below a pitch (the scale has its notes in every octave, so there is one). */
export function snapDown(pcs: readonly number[], p: number): number {
  for (let q = p; q > p - 12; q--) if (pcs.includes(((q % 12) + 12) % 12)) return q;
  return p;
}

/** Fold a note back into 0..127 by whole octaves. */
export function fold(n: number): number {
  let q = n;
  while (q < 0) q += 12;
  while (q > 127) q -= 12;
  return q;
}

// the white key at or below a pitch class: C=0 D=1 E=2 F=3 G=4 A=5 B=6
const WHITE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];

/** The degrees a control pitch means in the method "pitch C major": C4 is 0, D4 1, ... the next C 7, below C4 negative; a black key counts as the white key below it. */
export const cMajorDegrees = (control: number): number => 7 * (Math.floor(control / 12) - 5) + WHITE[((control % 12) + 12) % 12];

/** The degrees a control pitch means in the method "pitch matching": its place in the scale counted from the root in the octave from C4 up (in A minor A4 is 0, C5 is +2, A5 is +7). */
export function matchingDegrees(pcs: readonly number[], root: number, control: number, zero: number = 60 + root): number {
  return ladderIndex(pcs, snapDown(pcs, control)) - ladderIndex(pcs, zero);
}

/** One pitch moved: `method` as in METHODS, `amount` semitones or degrees (for the pitch methods the amount is worked out from the control pitch before). */
export function transpose(method: number, pcs: readonly number[], p: number, amount: number): number {
  if (method === 0) return fold(p + amount);
  if (method === 1) return fold(snapDown(pcs, fold(p + amount)));
  const q = snapDown(pcs, p);
  return fold(ladderNote(pcs, ladderIndex(pcs, q) + amount));
}
