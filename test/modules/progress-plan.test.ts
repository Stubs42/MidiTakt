import { test } from "node:test";
import assert from "node:assert/strict";
import { colour, substitute } from "../../src/modules/progress/plan.ts";
import { chordName, modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Chord, Home } from "../../src/modules/progress/standard.ts";

const C: Home = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string): Chord => parseChord(t, C)!;
const names = (cs: (Chord | null)[]): string => cs.map((c) => (c ? chordName(c, C) : "·")).join(" ");

test("progress plan: substitute offers the chords of the same function and the relatives, as triads or sevenths", () => {
  assert.deepEqual(substitute.candidates(ch("C"), C).map((c) => chordName(c, C)).sort(), ["Am", "Em"]);
  assert.deepEqual(substitute.candidates(ch("F"), C).map((c) => chordName(c, C)).sort(), ["Am", "Dm"]);
  assert.deepEqual(substitute.candidates(ch("G"), C).map((c) => chordName(c, C)).sort(), ["Bdim", "Em"]);
  assert.deepEqual(substitute.candidates(ch("G7"), C).map((c) => chordName(c, C)).sort(), ["Bm7b5", "Em7"]);
  assert.deepEqual(substitute.candidates(ch("D7"), C), [], "a chord from outside the home is not replaced by this rule");
});

test("progress plan: colour keeps the root and the triad, adds or takes away tensions", () => {
  const offers = colour.candidates(ch("C"), C).map((c) => chordName(c, C));
  for (const n of ["C6", "Cmaj7", "C7", "Cadd9", "Cmaj9", "C13", "C7#9"]) assert.ok(offers.includes(n), n);
  assert.ok(!offers.includes("Cm7") && !offers.includes("Csus4"), "not another triad");
  assert.ok(colour.candidates(ch("C7"), C).some((c) => chordName(c, C) === "C"), "a chord with a seventh may lose it");
});

test("progress ranked plan: only free steps change; span 0 keeps them; a free written step can change, a free held step can take a chord of its own", async () => {
  const { readFileSync } = await import("node:fs");
  const { makeRankedPlan } = await import("../../src/modules/progress/plan.ts");
  const { parseChord: parse, modeIndex: mi } = await import("../../src/modules/progress/standard.ts");
  const table = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8"));
  const home = { root: 0, mode: mi("Ionian") };
  const w = ["C", null, "Am", null, "F", null, "G", null].map((t) => (t ? parse(t, home) : null));
  const key = (p: ({ root: number; type: number } | null)[]) => p.map((c) => c && `${c.root}.${c.type}`);
  const asWritten = ["0.0", "0.0", "9.1", "9.1", "5.0", "5.0", "7.0", "7.0"];
  const wide = () => ({ span: 16, rise: 127, style: null });
  // no step free: as written, whatever span and rise say
  assert.deepEqual(key(makeRankedPlan(w, home, wide, () => 0.999, table, () => false)), asWritten);
  // all free, span 0: as written
  assert.deepEqual(key(makeRankedPlan(w, home, () => ({ span: 0, rise: 127, style: null }), () => 0.999, table, () => true)), asWritten);
  // all free, a draw at the end of each pile: every step takes another chord than what is there
  const changed = makeRankedPlan(w, home, wide, () => 0.999, table, () => true);
  assert.ok([0, 2, 4, 6].some((s) => key([changed[s]])[0] !== asWritten[s]), JSON.stringify(key(changed)));
  // only step 2 (held) free: steps 1, 3 … stay; step 2 can take a chord of its own
  // (over a few draws: whether a chord beats the held one under one draw depends on the ranking)
  const rnd = (seed: number) => (s: number, k: number) => ((Math.sin(seed * 9301 + s * 49297 + k * 233) * 43758.5453) % 1 + 1) % 1;
  const ones = Array.from({ length: 20 }, (_x, seed) => makeRankedPlan(w, home, wide, rnd(seed), table, (s) => s === 1));
  for (const one of ones) assert.deepEqual(key(one).filter((_x, i) => i !== 1), asWritten.filter((_x, i) => i !== 1));
  assert.ok(ones.some((one) => key(one)[1] !== "0.0"), "the held step took a chord of its own");
});

test("progress plan: complexity 3 plays triads only (a written chord stays as it is); signature 0 takes the character of the mode away", async () => {
  const { readFileSync } = await import("node:fs");
  const { makeRankedPlan } = await import("../../src/modules/progress/plan.ts");
  const { rank, DEFAULT_WEIGHTS, notesOf, signatureWeight } = await import("../../src/modules/progress/rank.ts");
  const { parseChord: parse, modeIndex: mi } = await import("../../src/modules/progress/standard.ts");
  const table = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8"));
  const home = { root: 0, mode: mi("Ionian") };
  const w = ["Cmaj7", null, "Am7", null, "F", null, "G7", null].map((t) => (t ? parse(t, home) : null));
  for (let seed = 1; seed <= 5; seed++) {
    const p = makeRankedPlan(w, home, () => ({ span: 6, rise: 100, style: null, complexity: 3 }), (s) => ((seed * 7919 + s * 104729) % 1000) / 1000, table, () => true);
    p.forEach((c, s) => {
      const writtenHere = w[s];
      if (c && !(writtenHere && c.root === writtenHere.root && c.type === writtenHere.type)) assert.ok(notesOf(c) <= 3 || (s > 0 && p[s - 1] === c), `step ${s + 1}: ${JSON.stringify(c)}`);
    });
  }
  const E = { root: 4, mode: mi("Phrygian") };
  const em = parse("Em", E)!;
  const placeOfF = (sig: number) => rank([em, null, em, null], 1, E, { ...DEFAULT_WEIGHTS, mode: signatureWeight(sig) }, table).findIndex((r) => r.chord.root === 1 && r.chord.type === 0) + 1;
  assert.equal(placeOfF(64), 1, "signature 50 %: F first");
  assert.ok(placeOfF(0) > 5, `signature 0: F far down (#${placeOfF(0)})`);
});

test("progress colour: a richer chord on the same root that holds the chord, its added notes in the home, within max notes; colour 0 changes nothing", async () => {
  const { readFileSync } = await import("node:fs");
  const { makeRankedPlan, richerChords } = await import("../../src/modules/progress/plan.ts");
  const { parseChord: parse, modeIndex: mi, CHORD_TYPES } = await import("../../src/modules/progress/standard.ts");
  const table = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8"));
  const home = { root: 0, mode: mi("Ionian") };
  const names = (list: { chord: { type: number } }[]) => list.map((r) => CHORD_TYPES[r.chord.type].names[0]);
  const forC = names(richerChords(parse("C", home)!, home, 7, table.major.uni));
  assert.ok(forC.includes("maj7") && forC.includes("add9") && forC.includes("6/9"), forC.join(" "));
  assert.ok(!forC.includes("7"), "C7: its Bb is not in C major");
  assert.ok(names(richerChords(parse("C", home)!, home, 4, table.major.uni)).every((t) => !["maj9", "6/9", "maj13"].includes(t)), "max notes 4");
  const w = ["C", null, "Am", null].map((t) => (t ? parse(t, home) : null));
  const plain = makeRankedPlan(w, home, () => ({ span: 0, rise: 64, style: null, colour: 0 }), () => 0.1, table, () => true);
  assert.deepEqual(plain.map((c) => c && CHORD_TYPES[c.type].names[0]), ["", "", "m", "m"]);
  const coloured = makeRankedPlan(w, home, () => ({ span: 0, rise: 64, style: null, colour: 127 }), (_s, k) => ((k * 7919) % 1000) / 1000, table, () => true);
  assert.ok(coloured[0]!.root === 0 && CHORD_TYPES[coloured[0]!.type].iv.length > 3, "C coloured");
});

test("progress tension: 0 prefers consonant chords, 100 % tense ones; 50 % is the weight of before", async () => {
  const { readFileSync } = await import("node:fs");
  const { rank, DEFAULT_WEIGHTS, tensionWeight } = await import("../../src/modules/progress/rank.ts");
  const { parseChord: parse, modeIndex: mi, CHORD_TYPES } = await import("../../src/modules/progress/standard.ts");
  const table = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8"));
  const home = { root: 0, mode: mi("Ionian") };
  assert.equal(tensionWeight(64), DEFAULT_WEIGHTS.tension);
  const top = (v: number) => rank([parse("C", home), null, null, null], 1, home, { ...DEFAULT_WEIGHTS, tension: tensionWeight(v) }, table).slice(0, 6).map((r) => CHORD_TYPES[r.chord.type].names[0]);
  assert.ok(top(0).every((t) => t === "" || t === "m"), `0: triads (${top(0).join(" ")})`);
  assert.equal(top(127)[0], "7", `100 %: a dominant seventh first (${top(127).join(" ")})`);
});

test("progress plan: the span is taken exactly, not rounded: a chord at distance 2.5 is in reach at span 2.5, not at 2.25; the Quantizer still rounds", async () => {
  const { bell } = await import("../../src/modules/quantizer/curve.ts");
  assert.equal(bell(64, 2.5, 2.25, true), 0, "2.5 beyond 2.25");
  assert.ok(bell(64, 2.5, 2.5, true) > 0, "2.5 within 2.5");
  assert.ok(bell(64, 2.5, 2.75, true) > bell(64, 2.5, 2.5, true), "a little more span: a little more weight (the bell widens with it)");
  assert.equal(bell(64, 2.5, 2.25), 0, "rounded (the Quantizer): 2.25 is 2");
  assert.equal(bell(64, 3, 2.5), bell(64, 3, 3), "rounded: 2.5 is 3");
});

// --- the methods in the plan ---
const methodsPlan = async () => {
  const { readFileSync } = await import("node:fs");
  const { makeRankedPlan } = await import("../../src/modules/progress/plan.ts");
  const { parseChord: parse, modeIndex: mi, chordName: nameOf } = await import("../../src/modules/progress/standard.ts");
  const table = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8"));
  const home = { root: 0, mode: mi("Ionian") };
  const w = new Array(16).fill(null);
  w[0] = parse("C", home);
  w[4] = parse("G", home);
  w[8] = parse("C", home);
  const rnd = (seed: number) => (s: number, k: number) => ((Math.sin(seed * 9301 + s * 49297 + k * 233) * 43758.5453) % 1 + 1) % 1;
  const names = (p: ({ root: number; type: number } | null)[]) => p.map((c) => (c ? nameOf(c, home) : "·"));
  return { makeRankedPlan, table, home, w, rnd, names };
};
const off = { substitute: 0, borrow: 0, lead: 0, cadence: 0, turnaround: 0 };

test("progress plan with methods: all method knobs 0 give the same plan as without them", async () => {
  const { makeRankedPlan, table, home, w, rnd, names } = await methodsPlan();
  for (const seed of [3, 7, 11]) {
    const a = makeRankedPlan(w, home, () => ({ span: 16, rise: 100, style: null }), rnd(seed), table, () => true);
    const b = makeRankedPlan(w, home, () => ({ span: 16, rise: 100, style: null, methods: off }), rnd(seed), table, () => true);
    assert.deepEqual(names(a), names(b));
  }
});

test("progress plan with methods: turnaround 100 % makes C–Am–Dm–G on the last four steps more often (steps 13–15 free, C held on 12)", async () => {
  const { makeRankedPlan, table, home, w, rnd, names } = await methodsPlan();
  const count = (turnaround: number): number => {
    let n = 0;
    for (let seed = 0; seed < 60; seed++) {
      const p = names(makeRankedPlan(w, home, () => ({ span: 16, rise: 127, style: null, methods: { ...off, turnaround } }), rnd(seed), table, (s) => s >= 13));
      if (p.slice(12).join(" ") === "C Am Dm G") n++;
    }
    return n;
  };
  const without = count(0);
  const withIt = count(127);
  assert.ok(withIt >= without + 4, `${withIt} with, ${without} without`);
});

test("progress plan with methods: a step that is not free keeps its chord (lead into, cadence and turnaround at 100 %)", async () => {
  const { makeRankedPlan, table, home, w, rnd, names } = await methodsPlan();
  const all = { substitute: 127, borrow: 127, lead: 127, cadence: 127, turnaround: 127 };
  for (let seed = 0; seed < 20; seed++) {
    const p = names(makeRankedPlan(w, home, () => ({ span: 16, rise: 127, style: null, methods: all }), rnd(seed), table, (s) => s !== 4 && s !== 8));
    assert.equal(p[4], "G");
    assert.equal(p[8], "C");
  }
});

test("progress plan with methods: lead into locked to 100 % on step 8 only leads into 8 (step 7), not into G on 4 (step 3)", async () => {
  const { makeRankedPlan, table, home, w, rnd, names } = await methodsPlan();
  const into8 = new Set(["G7", "Db7", "Bdim7", "Bb7"]);
  let lead7 = 0;
  let plain7 = 0;
  for (let seed = 0; seed < 60; seed++) {
    const lock = makeRankedPlan(w, home, (s) => ({ span: 16, rise: 127, style: null, methods: { ...off, lead: s === 8 ? 127 : 0 } }), rnd(seed), table, () => true);
    const plain = makeRankedPlan(w, home, () => ({ span: 16, rise: 127, style: null, methods: off }), rnd(seed), table, () => true);
    const a = names(lock);
    const b = names(plain);
    assert.deepEqual(a.slice(0, 4), b.slice(0, 4), "nothing changes before G on 4");
    if (into8.has(a[7].replace("♭", "b"))) lead7++;
    if (into8.has(b[7].replace("♭", "b"))) plain7++;
  }
  assert.ok(lead7 > plain7 + 5, `${lead7} with the lock, ${plain7} without`);
});

test("progress plan with methods: the strength of lead into is read once per step and plan, not again for every step planned", async () => {
  const { makeRankedPlan, table, home, w, rnd } = await methodsPlan();
  let calls = 0;
  makeRankedPlan(w, home, () => {
    calls++;
    return { span: 16, rise: 100, style: null, methods: off };
  }, rnd(1), table, () => true);
  assert.ok(calls <= 2 * w.length, `${calls} reads of the settings for ${w.length} steps`);
});

test("progress plan: temperature low follows the ranking (few different plans over seeds), high spreads the choice (many); 50 % is the temperature of before", async () => {
  const { makeRankedPlan, table, home, w, rnd, names } = await methodsPlan();
  const { temperatureOf } = await import("../../src/modules/progress/rank.ts");
  assert.equal(temperatureOf(64), 6, "50 %: as before");
  assert.ok(temperatureOf(0) < 1 && temperatureOf(127) > 60, `${temperatureOf(0)} … ${temperatureOf(127)}`);
  const kinds = (knob: number): number => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed++) seen.add(names(makeRankedPlan(w, home, () => ({ span: 16, rise: 127, style: null, temperature: temperatureOf(knob) }), rnd(seed), table, (s) => s === 13)).join(" "));
    return seen.size;
  };
  const cold = kinds(0);
  const hot = kinds(127);
  assert.ok(cold <= 3 && hot >= 10, `${cold} plans cold, ${hot} hot`);
});
