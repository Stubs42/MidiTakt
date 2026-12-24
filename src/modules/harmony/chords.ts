// harmony: the dictionary of common chords. A chord type is a name and a voicing: the semitones above the tonic, going up (a note more than 11 semitones up is an extension: 14 is the ninth).
// The name of a chord is found from the notes that come out (the pitch classes, whatever the voicing); a chord of the dictionary is loaded into a chord slot as places in the scale, if the scale
// seen from the tonic has all its notes. Pure.

import { PC_NAMES } from "./core.ts";

export interface ChordType {
  /** the quality as it is written after the root in the usual lead-sheet style: C (major), Cm, Cmaj7, Cm7, C7, C9, Cm7b5, C7#9; empty for a major triad */
  name: string;
  /** the semitones above the tonic, the voicing a load makes (the first is 0; more than 11 is an extension: 14 is the ninth) */
  voicing: number[];
}

/**
 * The chords of the dictionary, named as in popular music and on lead sheets (the most common symbols: m, maj7, 7, m7, sus4, dim, aug, add9, 9, 11, 13 and the alterations b5, #5, b9, #9, #11, b13).
 * An odd extension has the lower ones with it (a 9 has the seventh, an 11 the ninth and the seventh, a 13 the ninth and the seventh; the eleventh of a 13 is left out as usual), "add" is a note
 * added to a triad without a seventh.
 */
export const CHORD_TYPES: ChordType[] = [
  // triads and the like
  { name: "", voicing: [0, 4, 7] },
  { name: "m", voicing: [0, 3, 7] },
  { name: "dim", voicing: [0, 3, 6] },
  { name: "aug", voicing: [0, 4, 8] },
  { name: "sus2", voicing: [0, 2, 7] },
  { name: "sus4", voicing: [0, 5, 7] },
  { name: "5", voicing: [0, 7] },
  // sixths
  { name: "6", voicing: [0, 4, 7, 9] },
  { name: "m6", voicing: [0, 3, 7, 9] },
  { name: "6/9", voicing: [0, 4, 7, 9, 14] },
  { name: "m6/9", voicing: [0, 3, 7, 9, 14] },
  // sevenths
  { name: "7", voicing: [0, 4, 7, 10] },
  { name: "maj7", voicing: [0, 4, 7, 11] },
  { name: "m7", voicing: [0, 3, 7, 10] },
  { name: "mMaj7", voicing: [0, 3, 7, 11] },
  { name: "dim7", voicing: [0, 3, 6, 9] },
  { name: "m7b5", voicing: [0, 3, 6, 10] },
  { name: "7sus4", voicing: [0, 5, 7, 10] },
  { name: "7sus2", voicing: [0, 2, 7, 10] },
  { name: "7b5", voicing: [0, 4, 6, 10] },
  { name: "7#5", voicing: [0, 4, 8, 10] },
  { name: "maj7#5", voicing: [0, 4, 8, 11] },
  { name: "maj7b5", voicing: [0, 4, 6, 11] },
  // added notes (no seventh)
  { name: "add9", voicing: [0, 4, 7, 14] },
  { name: "m(add9)", voicing: [0, 3, 7, 14] },
  { name: "add11", voicing: [0, 4, 7, 17] },
  { name: "m(add11)", voicing: [0, 3, 7, 17] },
  // ninths
  { name: "9", voicing: [0, 4, 7, 10, 14] },
  { name: "maj9", voicing: [0, 4, 7, 11, 14] },
  { name: "m9", voicing: [0, 3, 7, 10, 14] },
  { name: "mMaj9", voicing: [0, 3, 7, 11, 14] },
  { name: "7b9", voicing: [0, 4, 7, 10, 13] },
  { name: "7#9", voicing: [0, 4, 7, 10, 15] },
  { name: "9sus4", voicing: [0, 5, 7, 10, 14] },
  { name: "9b5", voicing: [0, 4, 6, 10, 14] },
  { name: "9#5", voicing: [0, 4, 8, 10, 14] },
  { name: "m9b5", voicing: [0, 3, 6, 10, 14] },
  // elevenths
  { name: "11", voicing: [0, 4, 7, 10, 14, 17] },
  { name: "m11", voicing: [0, 3, 7, 10, 14, 17] },
  { name: "m7add11", voicing: [0, 3, 7, 10, 17] },
  { name: "7#11", voicing: [0, 4, 7, 10, 18] },
  { name: "maj7#11", voicing: [0, 4, 7, 11, 18] },
  { name: "9#11", voicing: [0, 4, 7, 10, 14, 18] },
  { name: "maj9#11", voicing: [0, 4, 7, 11, 14, 18] },
  // thirteenths
  { name: "13", voicing: [0, 4, 7, 10, 14, 21] },
  { name: "maj13", voicing: [0, 4, 7, 11, 14, 21] },
  { name: "m13", voicing: [0, 3, 7, 10, 14, 21] },
  { name: "7b13", voicing: [0, 4, 7, 10, 20] },
  { name: "13b9", voicing: [0, 4, 7, 10, 13, 21] },
  { name: "13#11", voicing: [0, 4, 7, 10, 14, 18, 21] },
  { name: "maj13#11", voicing: [0, 4, 7, 11, 14, 18, 21] },
];

/** The pitch classes above a root as a key: sorted, without doubles, joined. */
const keyOf = (pcs: readonly number[]): string => [...new Set(pcs)].sort((a, b) => a - b).join(",");

const NAME_OF = new Map<string, string>();
for (const t of CHORD_TYPES) {
  const key = keyOf(t.voicing.map((i) => i % 12));
  if (!NAME_OF.has(key)) NAME_OF.set(key, t.name);
}

/**
 * The name of a chord from the pitches that come out (any voicing, any octaves), like Cmaj7 or Emin7/11, or null when it is not in the dictionary. The tonic is tried as the root first, then the
 * lowest note, then the other notes.
 */
export function chordName(pitches: readonly number[], tonicPc: number): string | null {
  if (pitches.length === 0) return null;
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  const lowest = Math.min(...pitches) % 12;
  const roots = [tonicPc, lowest, ...pcs].filter((r, i, all) => pcs.includes(r) && all.indexOf(r) === i);
  for (const r of roots) {
    const name = NAME_OF.get(keyOf(pcs.map((p) => (p - r + 12) % 12)));
    if (name !== undefined) return `${PC_NAMES[r]}${name}`;
  }
  return null;
}

/**
 * The places in the scale (0-based) that make a chord of the dictionary: `steps` are the semitone distances of the scale notes from the tonic, ascending. Null if the scale lacks one of its notes. An extension is a place
 * beyond the last note of the scale (the ninth is the place 8 in a scale of seven notes, not the second with an octave on top), so the chord knows it is a ninth; the octave of every note is 0.
 */
export function realize(type: ChordType, steps: readonly number[]): { pos: number; oct: number }[] | null {
  const out: { pos: number; oct: number }[] = [];
  for (const i of type.voicing) {
    const k = steps.indexOf(i % 12);
    if (k < 0) return null;
    out.push({ pos: k + steps.length * Math.floor(i / 12), oct: 0 });
  }
  return out.length <= 8 ? out : null;
}
