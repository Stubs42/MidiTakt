import { test } from "node:test";
import assert from "node:assert/strict";
import { CHORD_TYPES, chordName, realize } from "../../src/modules/harmony/chords.ts";
import { PITCH_CENTER, chordOn, defaultTables, harmonyOf } from "../../src/modules/harmony/core.ts";
import { setHarmonyChord } from "../../src/modules/harmony/ops.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

const type = (name: string) => CHORD_TYPES.find((t) => t.name === name)!;
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];

test("the name of a chord is found from the notes, whatever the voicing or the octaves", () => {
  assert.equal(chordName([60, 64, 67], 0), "C");
  assert.equal(chordName([60, 63, 67, 70], 0), "Cm7");
  // the open voicing of a triad is still a triad; a ninth an octave up is the same chord
  assert.equal(chordName([60, 67, 76], 0), "C");
  assert.equal(chordName([60, 64, 67, 71, 74], 0), "Cmaj9");
  assert.equal(chordName([60, 64, 67, 71, 62], 0), "Cmaj9", "the ninth below the rest");
  // the tonic is the root first: C E G A is C6, not A minor seventh
  assert.equal(chordName([60, 64, 67, 69], 0), "C6");
  // without the tonic the notes are named for what they are
  assert.equal(chordName([64, 67, 71], 0), "Em");
  // a pattern that is not in the dictionary has no name
  assert.equal(chordName([60, 61, 62], 0), null);
  assert.equal(chordName([60], 0), null);
  assert.equal(chordName([], 0), null);
});

test("the minor seventh with the eleventh is written Em7add11, the ninth chords have the seventh", () => {
  // E G B D A: the intervals 0 3 7 10 5 from E
  assert.equal(chordName([64, 67, 71, 74, 69], 4), "Em7add11", "E G B D A: the seventh with the eleventh above the fifth");
});

test("a chord of the dictionary becomes places in the scale, if the scale has all its notes", () => {
  // the major seventh in C major: the places 1 3 5 7
  assert.deepEqual(realize(type("maj7"), MAJOR_STEPS), [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }, { pos: 6, oct: 0 }]);
  // the ninth is a place beyond the scale
  assert.deepEqual(realize(type("maj9"), MAJOR_STEPS)!.at(-1), { pos: 8, oct: 0 }, "the ninth is the place 9 (counted from 1), not the second with an octave");
  // C minor needs the E flat: not in C major
  assert.equal(realize(type("m"), MAJOR_STEPS), null);
  // in D dorian (seen from D: 0 2 3 5 7 9 10) the minor seventh is there
  assert.deepEqual(realize(type("m7"), [0, 2, 3, 5, 7, 9, 10]), [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }, { pos: 6, oct: 0 }]);
});

test("a loaded chord comes out with its own name: every chord of the dictionary that a scale has, in C major, in D dorian and in the chromatic scale", () => {
  for (const steps of [MAJOR_STEPS, [0, 2, 3, 5, 7, 9, 10], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]) {
    for (const t of CHORD_TYPES) {
      const notes = realize(t, steps);
      if (!notes) continue;
      let c = addModule(emptyChain(), "harmony", 0);
      c = setHarmonyChord(c, "harmony", 0, notes);
      const tables = c.modules[0].tables!;
      const pitches = chordOn(tables, steps, 60, 0);
      const name = chordName(pitches, 0);
      assert.ok(name !== null && name.startsWith("C"), `${t.name} in ${steps.join(",")}: ${name}`);
      // the same pitch classes: the name may be another spelling of the same notes only when the tonic is not the root of a type of the dictionary first
      assert.equal(name, `C${t.name}`, `${t.name} in ${steps.join(",")}`);
    }
  }
});

test("setting a chord writes the rows of that chord only and switches the other notes off", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  c = setHarmonyChord(c, "harmony", 2, [{ pos: 0, oct: 0 }, { pos: 4, oct: -1 }]);
  const t = c.modules[0].tables!;
  assert.deepEqual(t.cpos.slice(16, 24), [0, 4, -1, -1, -1, -1, -1, -1]);
  assert.deepEqual(t.coct.slice(16, 24), [0, -1, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(t.cpos.slice(0, 3), [0, 2, 4], "the first chord is as it was");
  // C major: the chord 3 (index 2) with the places 1 5 an octave down gives the fifth chord
  const r = harmonyOf(t, { scale: 0, rootPc: 0, center: PITCH_CENTER, child: 0, mode: 0, chord: 2, played: null });
  assert.deepEqual(r.motherChord, [60, 55]);
});

test("every chord of the dictionary has a name of its own and notes of its own (no two chords are the same notes)", () => {
  const names = CHORD_TYPES.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  const keys = CHORD_TYPES.map((t) => [...new Set(t.voicing.map((i) => i % 12))].sort((a, b) => a - b).join(","));
  keys.forEach((k, i) => assert.equal(keys.indexOf(k), i, `${CHORD_TYPES[i].name} has the notes of ${CHORD_TYPES[keys.indexOf(k)].name}`));
  // at most 8 notes (the chord slots), the first is the tonic
  for (const t of CHORD_TYPES) assert.ok(t.voicing.length <= 8 && t.voicing[0] === 0, t.name);
  assert.ok(CHORD_TYPES.length >= 50);
});

test("a chord that is loaded from the dictionary gives its places as chord positions: the ninth is 9, not 2", async () => {
  const { chordPlaces } = await import("../../src/modules/harmony/core.ts");
  let c = addModule(emptyChain(), "harmony", 0);
  c = setHarmonyChord(c, "harmony", 0, realize(type("maj9"), MAJOR_STEPS)!);
  assert.deepEqual(chordPlaces(c.modules[0].tables!, 0), [1, 3, 5, 7, 9]);
  c = setHarmonyChord(c, "harmony", 0, realize(type("sus2"), MAJOR_STEPS)!);
  assert.deepEqual(chordPlaces(c.modules[0].tables!, 0), [1, 2, 5]);
  // in the chromatic scale the thirteenth still fits (the place 22 counted from 1)
  const CHROMATIC = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  c = setHarmonyChord(c, "harmony", 0, realize(type("13"), CHROMATIC)!);
  assert.ok(chordPlaces(c.modules[0].tables!, 0).includes(22));
});
