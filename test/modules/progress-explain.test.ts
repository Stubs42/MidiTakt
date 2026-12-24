import { test } from "node:test";
import assert from "node:assert/strict";
import { explain } from "../../src/modules/progress/explain.ts";
import { closeness } from "../../src/modules/progress/rank.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";

const C = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string) => parseChord(t, C)!;

test("progress explain: a chord in its place", () => {
  assert.equal(explain(ch("Dm"), ch("G"), C)[0], "diatonic, subdominant");
  assert.equal(explain(ch("D7"), ch("G"), C)[0], "dominant of G");
  assert.equal(explain(ch("D"), ch("C"), C)[0], "borrowed from Lydian");
  assert.equal(explain(ch("Bb"), ch("C"), C)[0], "borrowed from minor");
  assert.equal(explain(ch("Db7"), ch("C"), C)[0], "tritone substitute, to C");
  assert.equal(explain(ch("C#dim"), ch("Dm"), C)[0], "leading-tone diminished to Dm");
  assert.equal(explain(ch("E"), ch("C"), C)[0], "chromatic", "E major in C: a chromatic mediant");
  assert.ok(explain(ch("G7"), ch("C"), C).includes("dominant of C"), "a diatonic dominant is both");
  assert.equal(explain(ch("F#"), ch("C"), C)[0], "chromatic");
});

test("progress closeness: the same chord most, a chord with shared notes and function more than a far one", () => {
  assert.ok(closeness(ch("Dm"), ch("Dm"), C) > closeness(ch("F"), ch("Dm"), C));
  assert.ok(closeness(ch("F"), ch("Dm"), C) > closeness(ch("E"), ch("Dm"), C));
  assert.ok(closeness(ch("Dm7"), ch("Dm"), C) > closeness(ch("Am"), ch("Dm"), C));
});

test("progress mode character: the signature of a mode against the plain scale of its table", async () => {
  const { signatureOf, modeCharacter } = await import("../../src/modules/progress/rank.ts");
  const E = { root: 4, mode: modeIndex("Phrygian") };
  assert.deepEqual(signatureOf(E), { has: [1], lacks: [2] }, "Phrygian: ♭2 in, the 2 out");
  assert.deepEqual(signatureOf({ root: 2, mode: modeIndex("Dorian") }), { has: [9], lacks: [8] });
  assert.deepEqual(signatureOf({ root: 0, mode: modeIndex("Lydian") }), { has: [6], lacks: [5] });
  assert.deepEqual(signatureOf({ root: 0, mode: modeIndex("Mixolydian") }), { has: [10], lacks: [11] });
  assert.deepEqual(signatureOf(C), { has: [], lacks: [] }, "plain major: none");
  assert.equal(modeCharacter(parseChord("F", E)!, E), 1.5, "F in E Phrygian: the ♭II, its root the signature note");
  assert.equal(modeCharacter(parseChord("Bm", E)!, E), -1, "Bm has F#, which E Phrygian lacks");
});

test("progress explainReplacement: how a chord relates to the one it replaces", async () => {
  const { explainReplacement } = await import("../../src/modules/progress/explain.ts");
  const first = (rep: string, orig: string, next: string | null = null) => explainReplacement(ch(rep), ch(orig), next ? ch(next) : null, C)[0];
  assert.match(first("Am", "C"), /a third below C \(its relative\)/);
  assert.match(first("Em", "C"), /a third above C/);
  assert.equal(first("Cmaj7", "C"), "C coloured (richer)");
  assert.equal(first("Fm", "F"), "the parallel of F, borrowed from minor");
  assert.equal(first("Db7", "G7"), "tritone substitute of G7");
  assert.equal(first("D7", "Dm", "G"), "turned into the dominant of G");
  assert.ok(explainReplacement(ch("D7"), ch("Dm"), null, C)[0].startsWith("the parallel of Dm"), "without a next chord: the parallel (D7 is in C Lydian)");
  assert.ok(explainReplacement(ch("Bdim"), ch("G"), null, C).some((x) => x.startsWith("the same function as G")));
  assert.match(first("F#", "C"), /^free/);
});
