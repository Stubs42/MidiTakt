import { test } from "node:test";
import assert from "node:assert/strict";
import { PITCH_CENTER, decode, defaultTables, harmonyOf, placeInCenter, playedScale, resolveChild, scalePositions, scaleWeight, type HarmonyInput } from "../../src/modules/harmony/core.ts";
import { setHarmonyTable } from "../../src/modules/harmony/ops.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const input = (over: Partial<HarmonyInput> = {}): HarmonyInput => ({ scale: 0, rootPc: 0, center: PITCH_CENTER, child: 0, mode: 0, chord: 0, played: null, ...over });

test("a new module has the major scale in the first scale (relative to the root), a root only in the others, flat weights and the starting chords", () => {
  const t = defaultTables();
  assert.deepEqual(scalePositions(t, 0), MAJOR);
  assert.deepEqual(scalePositions(t, 1), [0]);
  assert.equal(scaleWeight(t, 0, 0, 0), 64);
  assert.equal(t.notes.length, 144);
  assert.equal(t.weights.length, 1728);
  assert.equal(t.cpos.length, 96);
});

test("the pitch center G4: a tonic is placed so that its octave contains the center (the pitch between the center minus 11 and the center)", () => {
  assert.equal(PITCH_CENTER, 67);
  const at = (pc: number): number => placeInCenter(pc, 67);
  assert.deepEqual([0, 2, 4, 7].map(at), [60, 62, 64, 67]);
  assert.equal(at(9), 57, "A is A3: the octave above A4 would not contain G4");
  assert.equal(at(11), 59, "B is B3");
  assert.equal(at(8), 56, "G# is G#3, the lowest tonic");
  for (let pc = 0; pc < 12; pc++) assert.ok(at(pc) <= 67 && at(pc) + 11 >= 67 && at(pc) % 12 === pc, `pitch class ${pc}`);
  // another center moves them all
  assert.equal(placeInCenter(0, 55), 48);
});

test("the root of a scale is always on, a scale is made by switching positions on", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  c = setHarmonyTable(c, "harmony", "notes", 12, 0);
  for (const p of [3, 7]) c = setHarmonyTable(c, "harmony", "notes", 12 + p, 1);
  assert.deepEqual(scalePositions(c.modules[0].tables!, 1), [0, 3, 7], "position 0 counts as on whatever the table says");
});

test("the mother and the child of C major: the same notes, the child begins at its tonic; the chord 1 3 5 is major or minor by the mode", () => {
  const t = defaultTables();
  const mother = harmonyOf(t, input());
  assert.deepEqual(mother.motherScale, [60, 62, 64, 65, 67, 69, 71]);
  assert.deepEqual(mother.childScale, mother.motherScale, "child 0 is the mother");
  assert.deepEqual(mother.motherChord, [60, 64, 67]);
  // the child D (two semitones from the root): D dorian
  const d = harmonyOf(t, input({ child: 2 }));
  assert.equal(d.child.pos, 2);
  assert.equal(d.tonic, 62);
  assert.deepEqual(d.childScale, [62, 64, 65, 67, 69, 71, 72]);
  assert.deepEqual(d.childChord, [62, 65, 69], "D F A");
  assert.deepEqual(d.motherChord, [60, 64, 67], "the mother's chord stays");
  assert.deepEqual(d.motherScale, [60, 62, 64, 65, 67, 69, 71]);
  // the other chords: seventh, sus2 on the child
  assert.deepEqual(harmonyOf(t, input({ child: 2, chord: 3 })).childChord, [62, 65, 69, 72]);
  assert.deepEqual(harmonyOf(t, input({ child: 2, chord: 1 })).childChord, [62, 64, 69]);
});

test("the root moves everything: root D with the major pattern is D major, the child two semitones above is E dorian", () => {
  const t = defaultTables();
  const r = harmonyOf(t, input({ rootPc: 2, child: 2 }));
  assert.deepEqual(r.motherScale, [62, 64, 66, 67, 69, 71, 73]);
  assert.deepEqual(r.childScale, [64, 66, 67, 69, 71, 73, 74]);
  assert.deepEqual(r.childChord, [64, 67, 71]);
  // another pitch center moves the register of everything
  assert.deepEqual(harmonyOf(t, input({ center: 55 })).motherChord, [48, 52, 55]);
});

test("the registers are balanced: the root A and the child A# of the root B stay near the center, not two octaves above C", () => {
  const t = defaultTables();
  const a = harmonyOf(t, input({ rootPc: 9 }));
  assert.deepEqual(a.motherScale, [57, 59, 61, 62, 64, 66, 68], "A major from A3");
  // the root B, the child 11 semitones above it (A#): the tonic is A#3 (58), the mother begins at B3 (59)
  const b = harmonyOf(t, input({ rootPc: 11, child: 11 }));
  assert.equal(b.rootPitch, 59);
  assert.equal(b.tonic, 58);
  assert.deepEqual(b.childScale.slice(0, 3), [58, 59, 61], "A# B C#: the notes of B major seen from its seventh note");
  assert.ok(Math.max(...b.childScale, ...b.motherScale, ...b.childChord) <= 80, "nothing goes far above the center");
});

test("the child by semitones: quantized down into the scale, one octave, no direction", () => {
  const p = MAJOR;
  assert.equal(resolveChild(p, 0, 2, 0).pos, 2);
  assert.equal(resolveChild(p, 0, 1, 0).pos, 0, "C# is not in the scale: down to C");
  assert.equal(resolveChild(p, 0, 3, 0).pos, 2);
  assert.equal(resolveChild(p, 0, 11, 0).pos, 11);
  assert.equal(resolveChild(p, 0, 0, 0).pos, 0);
});

test("the child by degrees: the place in the scale, round the octave", () => {
  const p = MAJOR;
  assert.equal(resolveChild(p, 1, 1, 0).pos, 2);
  assert.equal(resolveChild(p, 1, 4, 0).pos, 7);
  assert.equal(resolveChild(p, 1, 7, 0).pos, 0, "the eighth degree is the root again");
});

test("the child by a pitch class: C-major based (C is 0, D 1, ...), or matching (the distance from the root)", () => {
  const p = MAJOR;
  assert.equal(resolveChild(p, 2, 2, 0).pos, 2, "D is the degree 1: the second note");
  assert.equal(resolveChild(p, 2, 1, 0).pos, 0, "C# rounds down to C");
  assert.equal(resolveChild(p, 2, 11, 0).pos, 11, "B is the degree 6");
  // matching with the root D (2): the pitch class C is 10 semitones above D: not in the scale, down to 9; D itself is the root
  assert.equal(resolveChild(p, 3, 0, 2).pos, 9);
  assert.equal(resolveChild(p, 3, 2, 2).pos, 0);
});

test("the weights belong to the scale and the child: the mode D has its own weights for D, F and A", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  // scale 1, child D (position 2): push D, F, A (positions 2, 5, 9)
  for (const p of [2, 5, 9]) c = setHarmonyTable(c, "harmony", "weights", (0 * 12 + 2) * 12 + p, 127);
  const t = c.modules[0].tables!;
  const d = harmonyOf(t, input({ child: 2 }));
  // the child scale begins at D: D E F G A B C: D, F and A are the first, third and fifth
  assert.deepEqual(d.childWeights, [127, 64, 127, 64, 127, 64, 64]);
  assert.deepEqual(d.motherWeights, [64, 64, 64, 64, 64, 64, 64], "the mother has her own");
  // a value stays in its range
  c = setHarmonyTable(c, "harmony", "weights", 5, 999);
  assert.equal(c.modules[0].tables!.weights[5], 127);
  c = setHarmonyTable(c, "harmony", "cpos", 0, -7);
  assert.equal(c.modules[0].tables!.cpos[0], -1);
});

test("a scale of its own: the notes relative to the root", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  // scale 2: root, minor third, fifth, major seventh
  for (const p of [3, 7, 11]) c = setHarmonyTable(c, "harmony", "notes", 12 + p, 1);
  const r = harmonyOf(c.modules[0].tables!, input({ scale: 1, chord: 3 }));
  assert.deepEqual(r.motherScale, [60, 63, 67, 71]);
  assert.deepEqual(r.motherChord, [60, 67, 72, 79], "the places 0 2 4 6 of a scale of four notes go round the octave");
});

test("the octave of a pitch says what it means: scale, root, child, chord from the base octave up", () => {
  // base 1: C1 = 24..35 scale, 36..47 root, 48..59 child, 60..71 chord (C4 = 60 is the octave 4)
  assert.deepEqual(decode([26, 40, 52, 64], 1), { scale: 2, root: 4, child: 4, chord: 4 });
  // a part that is not played says nothing; a pitch in another octave says nothing; of two pitches in one octave the lowest counts
  assert.deepEqual(decode([40], 1), { scale: null, root: 4, child: null, chord: null });
  assert.deepEqual(decode([80, 12], 1), { scale: null, root: null, child: null, chord: null });
  assert.equal(decode([43, 38], 1).root, 2);
  // the base moves all four
  assert.deepEqual(decode([26, 40, 52, 64], 2), { scale: 4, root: 4, child: 4, chord: null }, "26 is below the base now and says nothing");
});

test("a scale that is played: the positions relative to the lowest key, the velocities are the weights; the child is ignored; the root is placed round the center", () => {
  assert.equal(playedScale([]), null);
  const p = playedScale([{ pitch: 64, velocity: 80 }, { pitch: 60, velocity: 100 }, { pitch: 62, velocity: 50 }]);
  assert.deepEqual(p, { positions: [0, 2, 4], weights: [100, 50, 80], rootPc: 0 });
  const r = harmonyOf(defaultTables(), input({ played: p, child: 2, chord: 0 }));
  assert.deepEqual(r.motherScale, [60, 62, 64]);
  assert.deepEqual(r.childScale, [60, 62, 64], "the child is ignored");
  assert.deepEqual(r.motherWeights, [100, 50, 80]);
  // the triad in a scale of three notes: the places 0 2 4 are C, E and the D of the next octave
  assert.deepEqual(r.motherChord, [60, 64, 74]);
  // the same pitch class twice counts once (the later key), the root is the lowest key whatever its octave
  assert.deepEqual(playedScale([{ pitch: 74, velocity: 10 }, { pitch: 62, velocity: 20 }, { pitch: 65, velocity: 30 }]), { positions: [0, 3], weights: [20, 30], rootPc: 2 });
  // a lowest key that is high is placed round the center like any root: the keys A5 and C6 make the scale from A3
  const high = playedScale([{ pitch: 81, velocity: 64 }, { pitch: 84, velocity: 64 }])!;
  assert.deepEqual(harmonyOf(defaultTables(), input({ played: high })).motherScale, [57, 60]);
});

test("the DNA: a weight of 64 in a child is the weight of the mother scale; with the DNA off every child has its own weights, nothing is inherited", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  // the mother (child 0): the root has weight 120
  c = setHarmonyTable(c, "harmony", "weights", 0, 120);
  const t = c.modules[0].tables as never;
  const withDna = harmonyOf(t, input({ child: 2 }));
  assert.equal(withDna.childWeights[0], 120, "the tonic of the child (D) takes the weight of the root of the mother");
  const without = harmonyOf(t, input({ child: 2, dna: false }));
  assert.equal(without.childWeights[0], 64, "DNA off: the child has its own weight, 64 is 64");
  assert.deepEqual(harmonyOf(t, input({ child: 2, dna: true })).childWeights, withDna.childWeights);
});
