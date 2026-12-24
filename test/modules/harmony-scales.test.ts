import { test } from "node:test";
import assert from "node:assert/strict";
import { SCALE_KEYS, SCALE_NAMES, gapsFrom, gapsText, presetPositions, scaleName } from "../../src/modules/harmony/scales.ts";
import { scalePositions } from "../../src/modules/harmony/core.ts";
import { setHarmonyScale } from "../../src/modules/harmony/ops.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

test("the repository: 42 scales, every pattern adds up to an octave and gives its notes back", () => {
  assert.equal(SCALE_KEYS.length, 42);
  assert.equal(SCALE_NAMES.length, 42);
  SCALE_KEYS.forEach((key, i) => {
    assert.equal([...key].reduce((s, d) => s + Number(d), 0), 12, `${SCALE_NAMES[i]} adds up to 12`);
    const positions = presetPositions(i);
    assert.equal(positions[0], 0);
    assert.equal(gapsFrom(positions, 0).join(""), key, SCALE_NAMES[i]);
  });
});

test("a pattern of notes is named, seen from its tonic: the mode of the child has its own name", () => {
  assert.equal(scaleName(MAJOR, 0).text, "Major");
  assert.equal(scaleName(MAJOR, 2).text, "Dorian", "the child D of C major");
  assert.equal(scaleName(MAJOR, 9).text, "Aeolian - natural Minor");
  assert.equal(scaleName(MAJOR, 11).text, "Locrian");
  assert.deepEqual(presetPositions(0), MAJOR);
  assert.deepEqual(presetPositions(27), [0, 2, 4, 7, 9], "pentatonic major");
});

test("a pattern that is not in the repository shows its semitone gaps, as MOTHER does", () => {
  const odd = [0, 1, 2, 4, 5, 7, 9, 11];
  const r = scaleName(odd, 0);
  assert.equal(r.name, null);
  assert.equal(r.text, "11212221");
  // a scale of one note: one gap of 12, written with a hyphen only when a gap has two digits
  assert.equal(scaleName([0], 0).text, "12");
  assert.equal(gapsText([2, 10]), "2-10");
});

test("a scale from the repository sets the notes of a scale slot (the root stays on)", () => {
  let c = addModule(emptyChain(), "harmony", 0);
  c = setHarmonyScale(c, "harmony", 3, presetPositions(12));
  assert.deepEqual(scalePositions(c.modules[0].tables!, 3), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], "chromatic");
  c = setHarmonyScale(c, "harmony", 3, presetPositions(27));
  assert.deepEqual(scalePositions(c.modules[0].tables!, 3), [0, 2, 4, 7, 9]);
  assert.deepEqual(scalePositions(c.modules[0].tables!, 0), MAJOR, "the other scales are as they were");
});
