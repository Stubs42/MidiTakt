import { test } from "node:test";
import assert from "node:assert/strict";
import { borrowOffers, cadenceOffers, colourOffers, leadIntoOffers, substituteOffers, turnaroundOffers } from "../../src/modules/progress/methods.ts";
import type { Offer } from "../../src/modules/progress/methods.ts";
import { chordName, degreeOf, modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Chord, Home } from "../../src/modules/progress/standard.ts";

const C: Home = { root: 0, mode: modeIndex("Ionian") };
const Am: Home = { root: 9, mode: modeIndex("Aeolian") };
const ch = (t: string, home: Home = C): Chord => parseChord(t, home)!;
const names = (cs: Chord[], home: Home = C): string[] => cs.map((c) => chordName(c, home));

test("progress methods: substitute offers F → Dm and Am in C (not F)", () => {
  const n = names(substituteOffers(ch("F"), C));
  assert.ok(n.includes("Dm") && n.includes("Am"), n.join(" "));
  assert.ok(!n.includes("F"));
});

test("progress methods: colour offers C → Cmaj7, C6, Cadd9, Csus2 … and Cmaj7 → C", () => {
  const n = names(colourOffers(ch("C")));
  for (const want of ["Cmaj7", "C6", "Cadd9"]) assert.ok(n.includes(want), `${want} in ${n.join(" ")}`);
  assert.ok(n.some((x) => x.startsWith("Csus")), n.join(" "));
  assert.ok(names(colourOffers(ch("Cmaj7"))).includes("C"));
});

test("progress methods: borrow offers F in C → Fm first, from minor; A♭ and B♭ among them; no chord of C major", () => {
  const offers = borrowOffers(ch("F"), C);
  assert.equal(chordName(offers[0].chord, C), "Fm");
  assert.equal(offers[0].from, "minor");
  const n = offers.map((o) => chordName(o.chord, C));
  assert.ok(n.includes("A♭") || n.includes("Ab"), n.join(" "));
  assert.ok(n.includes("B♭") || n.includes("Bb"), n.join(" "));
  assert.ok(offers.every((o) => degreeOf(o.chord, C) < 0), "none of the home");
  assert.equal(new Set(n).size, n.length, "no chord twice");
});

test("progress methods: borrow in A minor offers A major (from major) and D major", () => {
  const offers = borrowOffers(ch("Am", Am), Am);
  assert.equal(chordName(offers[0].chord, Am), "A");
  assert.equal(offers[0].from, "major");
  assert.ok(offers.some((o) => chordName(o.chord, Am) === "D"));
});

// a loop of 16 steps in C: C on 1, G on 5, C on 9 (steps counted from 0 in the code)
const loop = (more: Record<number, string> = {}, n = 16): (Chord | null)[] => {
  const w: (Chord | null)[] = new Array(n).fill(null);
  for (const [s, t] of Object.entries({ 0: "C", 4: "G", 8: "C", ...more })) if (Number(s) < n) w[Number(s)] = ch(t);
  return w;
};
const writes = (o: Offer): string => o.writes.map((x) => `${chordName(x.chord, C)}@${x.step}`).join(" ");
const none = (): boolean => false;

test("progress methods: lead into from step 2: target G at 4; D7, A♭7, F♯°7, F7 on 2; Am7–D7 on 2 and 3; with step 3 holding C again (not the target) and fixed, ii–V is blocked by 3, D7 is not", () => {
  const r = leadIntoOffers(loop(), 2, C, none);
  assert.deepEqual(r.target && [r.target.step, chordName(r.target.chord, C)], [4, "G"]);
  const w = r.offers.map(writes);
  for (const want of ["D7@2", "Ab7@2", "F#dim7@2", "F7@2", "Am7@2 D7@3"]) assert.ok(w.some((x) => x.replace("♭", "b").replace("°7", "dim7").replace("♯", "#") === want), `${want} in ${w.join(" | ")}`);
  assert.ok(r.offers.every((o) => o.blocked === null));
  const fixed = leadIntoOffers(loop({ 3: "C" }), 2, C, (s) => s === 3);
  assert.equal(fixed.offers.find((o) => o.writes.length === 2)?.blocked, 3);
  assert.equal(fixed.offers.find((o) => writes(o) === "D7@2")?.blocked, null);
});

test("progress methods: cadence from step 5: tonic at 8; G7 authentic, F plagal, Dm7–G7, A♭–B♭ Aeolian, G + Am over 8 deceptive; the deceptive one blocked when 8 is fixed", () => {
  const r = cadenceOffers(loop(), 5, C, none);
  assert.equal(r.tonic, 8);
  const w = r.offers.map((o) => writes(o).replace(/♭/g, "b"));
  for (const want of ["G7@5", "F@5", "Dm7@5 G7@6", "Ab@5 Bb@6", "G@5 Am@8"]) assert.ok(w.includes(want), `${want} in ${w.join(" | ")}`);
  const fixed = cadenceOffers(loop(), 5, C, (s) => s === 8);
  assert.equal(fixed.offers.find((o) => writes(o) === "G@5 Am@8")?.blocked, 8);
  assert.equal(fixed.offers.find((o) => writes(o) === "G7@5")?.blocked, null, "the tonic itself is not written by the others");
});

test("progress methods: turnaround I–vi–ii–V writes C, Am, Dm, G on 12–15; a loop that starts on Am gets it seen from Am", () => {
  const first = turnaroundOffers(loop(), 2, C, none)[0];
  assert.equal(writes(first), "C@12 Am@13 Dm@14 G@15");
  const fromAm = turnaroundOffers(loop({ 0: "Am" }), 2, C, none)[0];
  assert.equal(writes(fromAm).replace(/♯/g, "#"), "Am@12 F#m@13 Bm@14 E@15");
});

test("progress methods: no next chord, no lead into; a loop of 2 steps has no two-step entry and no turnaround over step 1", () => {
  const alone = loop({ 4: "C", 8: "C" });
  const r = leadIntoOffers(alone, 2, C, none);
  assert.equal(r.target, null);
  assert.equal(r.offers.length, 0);
  const two = loop({ 1: "G" }, 2);
  assert.ok(leadIntoOffers(two, 0, C, none).offers.every((o) => o.writes.length === 1));
  assert.ok(turnaroundOffers(two, 0, C, none).every((o) => o.writes.every((x) => x.step !== 0)));
  assert.ok(cadenceOffers(two, 1, C, none).offers.every((o) => o.writes.every((x) => x.step < 2)));
});

test("progress methods: cadence only when the next chord after the step is the tonic (a cadence leads into the chord after it)", () => {
  const w = loop({ 4: "Am", 8: "F", 12: "G" });
  assert.equal(cadenceOffers(w, 2, C, none).tonic, null, "after step 2 comes Am, not the tonic");
  assert.equal(cadenceOffers(w, 13, C, none).tonic, 0, "after step 13 (G sounding) comes C on step 0, round the loop");
});
