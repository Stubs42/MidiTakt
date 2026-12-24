// progress: what a chord is in its place (pure): the ways it can be explained, the likeliest first. In the editor it says why a chord is offered; for the user it is instructive.
// The same chord can be reached in several ways (B♭ in C: borrowed from minor or from Mixolydian), and the chord after it decides between some (D7 before G: the dominant of G).

import { CHORD_TYPES, MODES, chordName, chordPcs, degreeOf, modeIndex } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";
import { functionOf } from "./rank.ts";

const mod12 = (v: number): number => ((v % 12) + 12) % 12;
const has = (c: Chord, ...iv: number[]): boolean => iv.every((i) => CHORD_TYPES[c.type].iv.includes(i));
/** a major triad or a dominant seventh chord (and its extensions): a chord that can be a dominant */
const isDominantLike = (c: Chord): boolean => has(c, 4, 7) && !CHORD_TYPES[c.type].iv.includes(11);
const isDiminished = (c: Chord): boolean => has(c, 3, 6) && !CHORD_TYPES[c.type].iv.includes(7);
const FUNCTION_NAME = { T: "tonic", S: "subdominant", D: "dominant" } as const;

/** The modes a chord can be borrowed from, the most common first: the parallel modes on the root of the home. */
const PARALLEL = ["Aeolian", "Mixolydian", "Dorian", "Phrygian", "Lydian", "Harmonic minor", "Melodic minor", "Ionian"].map(modeIndex).filter((i) => i >= 0);
const MODE_LABEL: Record<string, string> = { Aeolian: "minor", Ionian: "major" };

/** The ways a chord can be explained in its place (`next`: the chord after it, if any), the likeliest first. */
export function explain(c: Chord, next: Chord | null, home: Home): string[] {
  const out: string[] = [];
  if (degreeOf(c, home) >= 0) {
    const f = functionOf(c, home);
    out.push(f ? `diatonic, ${FUNCTION_NAME[f]}` : "diatonic");
  }
  if (next) {
    const to = mod12(next.root - c.root);
    if (isDominantLike(c) && to === 5) out.push(`dominant of ${chordName(next, home)}`);
    if (has(c, 4, 10) && to === 11) out.push(`tritone substitute, to ${chordName(next, home)}`);
    if (isDiminished(c) && to === 1) out.push(`leading-tone diminished to ${chordName(next, home)}`);
  }
  if (degreeOf(c, home) < 0) {
    const pcs = chordPcs(c, home);
    for (const md of PARALLEL) {
      if (md === home.mode) continue;
      const steps = new Set(MODES[md].steps.map((s) => mod12(home.root + s)));
      if (pcs.every((p) => steps.has(p))) {
        const name = MODES[md].name;
        out.push(`borrowed from ${MODE_LABEL[name] ?? name}`);
        break;
      }
    }
  }
  if (out.length === 0) out.push("chromatic");
  return out;
}

/**
 * How a chord relates to the chord it replaces (`next`: the chord after the place, if any), the likeliest first: a tritone substitute; turned into the dominant of the next chord;
 * coloured (the same chord, richer) or simpler; the same root in another quality (parallel, borrowed when the parallel mode has it); a third away with notes in common (the relative); the same function;
 * else free, with the notes it has in common.
 */
export function explainReplacement(rep: Chord, orig: Chord, next: Chord | null, home: Home): string[] {
  const out: string[] = [];
  const name = chordName(orig, home);
  const ri = CHORD_TYPES[rep.type].iv;
  const oi = CHORD_TYPES[orig.type].iv;
  const r = mod12(rep.root - orig.root);
  const a = new Set(chordPcs(rep, home));
  const shared = chordPcs(orig, home).filter((p) => a.has(p)).length;
  if (r === 0 && rep.type === orig.type) return ["the same"];
  if (r === 6 && has(rep, 4, 10) && isDominantLike(orig)) out.push(`tritone substitute of ${name}`);
  if (next && isDominantLike(rep) && mod12(next.root - rep.root) === 5 && !(isDominantLike(orig) && mod12(next.root - orig.root) === 5)) out.push(`turned into the dominant of ${chordName(next, home)}`);
  if (r === 0 && oi.every((x) => ri.includes(x))) out.push(`${name} coloured (richer)`);
  else if (r === 0 && ri.every((x) => oi.includes(x))) out.push(`${name} simpler`);
  else if (r === 0) {
    const borrowed = explain(rep, next, home).find((x) => x.startsWith("borrowed"));
    out.push(borrowed ? `the parallel of ${name}, ${borrowed}` : `${name} in another quality`);
  }
  if ((r === 3 || r === 4 || r === 8 || r === 9) && shared >= 2) out.push(`a third ${r === 3 || r === 4 ? "above" : "below"} ${name}${(r === 9 && oi.includes(4) && ri.includes(3)) || (r === 3 && oi.includes(3) && ri.includes(4)) ? " (its relative)" : ""}, ${shared} notes in common`);
  const fo = functionOf(orig, home);
  if (fo && degreeOf(orig, home) >= 0 && degreeOf(rep, home) >= 0 && functionOf(rep, home) === fo && r !== 0) out.push(`the same function as ${name} (${FUNCTION_NAME[fo]})`);
  if (out.length === 0) out.push(`free, ${shared} ${shared === 1 ? "note" : "notes"} in common with ${name}`);
  return out;
}
