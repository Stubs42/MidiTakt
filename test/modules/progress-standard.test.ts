import { test } from "node:test";
import assert from "node:assert/strict";
import { CHORD_TYPES, MODES, chordName, chordNumeral, chordPcs, drawnFrom, foreignNotes, harmonicDistance, homeUsesFlats, modeIndex, noteMotion, parseChord } from "../../src/modules/progress/standard.ts";
import type { Home } from "../../src/modules/progress/standard.ts";

const C_MAJOR: Home = { root: 0, mode: modeIndex("Ionian") };
const E_PHRYGIAN: Home = { root: 4, mode: modeIndex("Phrygian") };
const chord = (text: string, home: Home = C_MAJOR) => {
  const c = parseChord(text, home);
  assert.ok(c, `reads ${text}`);
  return c!;
};

test("progress standard model: six scales, 31 modes with their names", () => {
  assert.equal(MODES.length, 31);
  assert.deepEqual(MODES[modeIndex("Dorian")].steps, [0, 2, 3, 5, 7, 9, 10]);
  assert.deepEqual(MODES[modeIndex("Phrygian dominant")].steps, [0, 1, 4, 5, 7, 8, 10]);
  assert.deepEqual(MODES[modeIndex("altered")].steps, [0, 1, 3, 4, 6, 8, 10]);
  assert.deepEqual(MODES[modeIndex("half-whole")].steps, [0, 1, 3, 4, 6, 7, 9, 10]);
  assert.deepEqual(MODES[modeIndex("whole tone")].steps, [0, 2, 4, 6, 8, 10]);
  assert.ok(MODES.every((m) => m.steps[0] === 0 && new Set(m.steps).size === m.steps.length));
});

test("progress standard model: every chord type fits a mode of the set (so it can be said with its scale)", () => {
  CHORD_TYPES.forEach((_t, type) => {
    for (let root = 0; root < 12; root++) assert.ok(drawnFrom({ root, type }, C_MAJOR), `type ${CHORD_TYPES[type].names[0]} on ${root}`);
  });
});

test("progress standard model: chord names are read with their usual spellings, as the interval from the root of the home", () => {
  assert.deepEqual(chordPcs(chord("Dm7"), C_MAJOR), [2, 5, 9, 0]);
  assert.equal(chord("Dm7").root, 2);
  for (const [a, b] of [["Dm7", "D-7"], ["Dm7", "Dmin7"], ["CΔ7", "Cmaj7"], ["Bø", "Bm7b5"], ["B°7", "Bdim7"], ["Bb", "B♭"], ["F#m", "f#m"], ["G7sus4", "G7 sus4"]]) assert.deepEqual(chord(a), chord(b), `${a} = ${b}`);
  assert.deepEqual(chordPcs(chord("C7#9"), C_MAJOR), [0, 3, 4, 7, 10]);
  assert.equal(parseChord("H7", C_MAJOR), null);
  assert.equal(parseChord("Cxyz", C_MAJOR), null);
  // in E Phrygian F is a semitone above the root of the home
  assert.equal(chord("F", E_PHRYGIAN).root, 1);
});

test("progress standard model: a chord is stored relative to the home root, so a new root transposes it", () => {
  const c = chord("Dm7");
  assert.equal(chordName(c, C_MAJOR), "Dm7");
  assert.equal(chordName(c, { root: 9, mode: C_MAJOR.mode }), "Bm7");
});

test("progress standard model: the spelling follows the home (flats in F, sharps in E)", () => {
  assert.equal(homeUsesFlats({ root: 5, mode: modeIndex("Ionian") }), true);
  assert.equal(homeUsesFlats({ root: 4, mode: modeIndex("Ionian") }), false);
  assert.equal(chordName({ root: 5, type: 0 }, { root: 5, mode: modeIndex("Ionian") }), "Bb");
  assert.equal(chordName({ root: 11, type: 0 }, { root: 4, mode: modeIndex("Ionian") }), "D#");
  // C Phrygian lives in A♭ major: flats
  assert.equal(homeUsesFlats({ root: 0, mode: modeIndex("Phrygian") }), true);
});

test("progress standard model: Roman numerals for the pros", () => {
  assert.equal(chordNumeral(chord("Dm7")), "ii7");
  assert.equal(chordNumeral(chord("G7")), "V7");
  assert.equal(chordNumeral(chord("Bb")), "♭VII");
  assert.equal(chordNumeral(chord("Bø")), "viiø7");
  assert.equal(chordNumeral(chord("Bdim")), "vii°");
  assert.equal(chordNumeral(chord("Fmaj7")), "IVmaj7");
  assert.equal(chordNumeral(chord("Am")), "vi");
});

test("progress standard model: the mode a chord is drawn from is the nearest to the home, its tonic the root of the chord", () => {
  const name = (text: string, home: Home = C_MAJOR): string => {
    const d = drawnFrom(chord(text, home), home)!;
    return `${["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][d.root]} ${MODES[d.mode].name}`;
  };
  assert.equal(name("C"), "C Ionian");
  assert.equal(name("Dm7"), "D Dorian");
  assert.equal(name("G7"), "G Mixolydian");
  assert.equal(name("D7"), "D Mixolydian", "the dominant of the dominant: G major, one note from home");
  assert.equal(name("Bø"), "B Locrian");
  // a borrowed iv: one note from home (A♭), from C harmonic major
  assert.equal(foreignNotes(drawnFrom(chord("Fm"), C_MAJOR)!.mode, drawnFrom(chord("Fm"), C_MAJOR)!.root, C_MAJOR), 1);
  // E Phrygian: F is at home
  assert.equal(name("F", E_PHRYGIAN), "F Lydian");
  // the places of the chord in its mode (for Voice): Dm7 in D Dorian is 1-3-5-7
  assert.deepEqual(drawnFrom(chord("Dm7"), C_MAJOR)!.places, [0, 2, 4, 6]);
  // C7#9 fits with its 5th (C Phrygian ♭4 of harmonic major: C D♭ E♭ E G A♭ B♭)
  const alt = drawnFrom(chord("C7#9"), C_MAJOR)!;
  assert.equal(alt.no5, undefined);
  assert.deepEqual(alt.places.length, 5);
});

test("progress standard model: the harmonic distance (notes that move, and notes away from home)", () => {
  assert.equal(noteMotion([5, 9, 0], [2, 5, 9]), 2, "F → Dm: C goes to D, a whole tone");
  assert.equal(noteMotion([5, 9, 0], [9, 0, 4]), 1, "F → Am: F goes to E, a semitone");
  assert.equal(harmonicDistance(chord("F"), chord("F"), C_MAJOR), 0);
  assert.equal(harmonicDistance(chord("F"), chord("Am"), C_MAJOR), 1);
  assert.equal(harmonicDistance(chord("F"), chord("Dm"), C_MAJOR), 2);
  assert.equal(harmonicDistance(chord("F"), chord("Fm"), C_MAJOR), 2, "A to A♭ (1), and A♭ is not at home (1)");
  assert.ok(harmonicDistance(chord("F"), chord("G"), C_MAJOR) > harmonicDistance(chord("F"), chord("Dm"), C_MAJOR));
  assert.ok(harmonicDistance(chord("C"), chord("F#"), C_MAJOR) > harmonicDistance(chord("C"), chord("G"), C_MAJOR), "the tritone is far");
});

test("progress standard: a root outside the home is spelled as its numeral says (♭VII in C is Bb, ♯IV is F#; ♭II in A minor is Bb)", async () => {
  const { chordName, modeIndex } = await import("../../src/modules/progress/standard.ts");
  const C = { root: 0, mode: modeIndex("Ionian") };
  assert.equal(chordName({ root: 10, type: 0 }, C), "Bb");
  assert.equal(chordName({ root: 6, type: 0 }, C), "F#");
  assert.equal(chordName({ root: 8, type: 0 }, C), "Ab");
  assert.equal(chordName({ root: 1, type: 0 }, { root: 9, mode: modeIndex("Aeolian") }), "Bb");
  assert.equal(chordName({ root: 9, type: 1 }, C), "Am");
});
