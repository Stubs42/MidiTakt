// progress: what comes out for a chord (pure). The same signals as Harmony puts out, so Progress can take its place in a patch: the scale the chord is drawn from (from its tonic,
// placed round the pitch center), its weights, the home scale and its weights, the chord as pitches, and the places of the chord in its scale for Voice (1 is the tonic, the ninth is 9).

import { inRange, placeInCenter } from "../harmony/core.ts";
import { signatureOf } from "./rank.ts";
import { CHORD_TYPES, MODES, drawnFrom } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";

/** The weights (7 bit) of the child scale, for chord tones and other scale notes. */
export const WEIGHT_CHORD = 100;
export const WEIGHT_SCALE = 40;
/** The weights of the home scale, for its tonic and signature notes, and other scale notes. */
export const WEIGHT_HOME_TONIC = 100;
export const WEIGHT_HOME = 64;

/** What comes out for a chord (notes as note numbers 0..127, weights 0..127). */
export interface ProgressOut {
  childScale: number[];
  childWeights: number[];
  motherScale: number[];
  motherWeights: number[];
  childChord: number[];
  chordPositions: number[];
}

/**
 * Whether an interval of a chord type is an extension above the octave (a ninth, an eleventh, a thirteenth): the 2nd (and ♭2) of a chord with a third, the ♯9 (a minor third beside the major one),
 * the 4th of a chord with a third, the ♯11 and ♭13 of a chord with its 5th, the 6th of a chord with a seventh. A sus2, a sus4 and a 6 chord keep theirs in the octave.
 */
export function isExtension(i: number, iv: readonly number[]): boolean {
  const third = iv.includes(3) || iv.includes(4);
  const seventh = iv.includes(10) || iv.includes(11);
  if (i === 1 || i === 2) return third;
  if (i === 3) return iv.includes(4);
  if (i === 5) return third;
  if (i === 6 || i === 8) return iv.includes(7);
  if (i === 9) return seventh;
  return false;
}

/** The outputs for a chord in a home, round the pitch center (a note number). */
export function progressOutputs(chord: Chord, home: Home, center: number): ProgressOut {
  const drawn = drawnFrom(chord, home);
  const iv = CHORD_TYPES[chord.type].iv;
  const rootPc = (home.root + chord.root) % 12;
  const rootPitch = placeInCenter(rootPc, center);
  const childChord = iv.map((i) => inRange(rootPitch + i + (isExtension(i, iv) ? 12 : 0)));
  const homeSteps = MODES[home.mode].steps;
  const homeTonic = placeInCenter(home.root, center);
  const motherScale = homeSteps.map((s) => inRange(homeTonic + s));
  // The reference modes have melodic accents even though their chord-ranking comparisons are empty.
  const mode = MODES[home.mode].name;
  const signature = mode === "Ionian" ? [11] : mode === "Aeolian" ? [8] : signatureOf(home).has;
  const motherWeights = homeSteps.map((step) => (step === 0 || signature.includes(step) ? WEIGHT_HOME_TONIC : WEIGHT_HOME));
  if (!drawn) return { childScale: [], childWeights: [], motherScale, motherWeights, childChord, chordPositions: [] };
  const steps = MODES[drawn.mode].steps;
  const tonic = placeInCenter(drawn.root, center);
  const chordPcs = new Set(iv.map((i) => (rootPc + i) % 12));
  const childScale = steps.map((s) => inRange(tonic + s));
  const childWeights = steps.map((s) => (chordPcs.has((drawn.root + s) % 12) ? WEIGHT_CHORD : WEIGHT_SCALE));
  // the places from 1, the extensions an octave up (the ninth 9, not 2), each once
  const places = new Set<number>();
  iv.forEach((i, k) => {
    const place = drawn.places[k] + 1;
    places.add(isExtension(i, iv) && place <= 7 ? place + 7 : place);
  });
  return { childScale, childWeights, motherScale, motherWeights, childChord, chordPositions: [...places].sort((a, b) => a - b) };
}
