import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BENCH } from "../bench/progress-bench.ts";
import { rank } from "../../src/modules/progress/rank.ts";
import type { CorpusTable } from "../../src/modules/progress/rank.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Chord, Home } from "../../src/modules/progress/standard.ts";

const corpus = JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8")) as CorpusTable;
const PCS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pcOf = (n: string): number => (PCS[n[0]] + (n[1] === "#" ? 1 : n[1] === "b" ? -1 : 0) + 12) % 12;

// the test bench (test/bench/progress-bench.ts, `npm run bench` prints it): every case without a style passes with the corpus — the chords that must rank high are in the first 12, the ones that
// must rank low below all of them
for (const c of BENCH.filter((x) => !x.style)) {
  test(`progress rank, bench: ${c.name}`, () => {
    const home: Home = { root: pcOf(c.home[0]), mode: modeIndex(c.home[1]) };
    const written = c.steps.map((s): Chord | null => (s === "?" || s === "-" ? null : parseChord(s, home)));
    const list = rank(written, c.steps.indexOf("?"), home, undefined, corpus);
    const place = (name: string): number => {
      const ch = parseChord(name, home)!;
      return list.findIndex((r) => r.chord.root === ch.root && r.chord.type === ch.type) + 1;
    };
    const highs = c.high.map(place);
    const worst = Math.max(...highs);
    assert.ok(highs.every((p) => p > 0 && p <= 12), `high: ${c.high.map((n, i) => `${n} #${highs[i]}`).join(", ")}`);
    for (const n of c.low) assert.ok(place(n) > worst, `low: ${n} #${place(n)} is above a high one (#${worst})`);
  });
}

test("progress rank: every chord has its parts; the chord before is ranked too", () => {
  const home: Home = { root: 0, mode: modeIndex("Ionian") };
  const list = rank([parseChord("G7", home), null], 1, home, undefined, corpus);
  assert.equal(list.length, 12 * 36);
  assert.ok(list.every((r) => r.parts.some((p) => p.id === "snippets")));
  assert.ok(list.some((r) => r.chord.root === 7 && r.chord.type === parseChord("G7", home)!.type));
});

test("progress rank: in E Phrygian the tonic Em is first on an empty progression, and it is offered after itself", () => {
  const home: Home = { root: 4, mode: modeIndex("Phrygian") };
  const em = parseChord("Em", home)!;
  assert.deepEqual(rank(new Array(8).fill(null), 0, home, undefined, corpus)[0].chord, em);
  const after = rank([em, null, null, null], 2, home, undefined, corpus);
  // (ranked, but low: the corpus holds no chord written again after itself; the menu has the tonic in a place of its own)
  assert.ok(after.some((r) => r.chord.root === em.root && r.chord.type === em.type), "Em ranked after Em");
});

test("progress surprise: 0 the long runs decide, 50 % as before, 100 % only the neighbours; the length that decided is told", async () => {
  const { surpriseBackoff, DEFAULT_WEIGHTS } = await import("../../src/modules/progress/rank.ts");
  assert.ok(Math.abs(surpriseBackoff(63.5) - Math.log(0.4)) < 0.01, "50 %: log 0.4");
  assert.ok(surpriseBackoff(0) < surpriseBackoff(64) && surpriseBackoff(64) < surpriseBackoff(127));
  const home: Home = { root: 0, mode: modeIndex("Ionian") };
  const w = ["C", "Am", null, "G"].map((t) => (t ? parseChord(t, home) : null));
  const lengths = (v: number) => rank(w, 2, home, { ...DEFAULT_WEIGHTS, backoff: surpriseBackoff(v) }, corpus).slice(0, 10).map((r) => r.parts.find((p) => p.id === "snippets")?.why?.length ?? 0);
  assert.ok(lengths(127).every((l) => l === 2), `100 %: ${lengths(127).join(" ")}`);
  assert.ok(lengths(0).filter((l) => l >= 4).length > lengths(127).filter((l) => l >= 4).length, `0 %: ${lengths(0).join(" ")}`);
});

test("progress rank: the parts of a chord are foreign, motion, root, flow, tension, release (and the table's parts with a table); no common", () => {
  const home: Home = { root: 0, mode: modeIndex("Ionian") };
  const list = rank([parseChord("C", home), null, parseChord("G", home), null], 1, home);
  for (const r of list) assert.deepEqual(r.parts.map((p) => p.id), ["foreign", "motion", "root", "flow", "tension", "release"]);
});

test("progress rank: no part corpus with a table; the chords no snippet run has are ranked below every run, by how many songs play them", () => {
  const home: Home = { root: 0, mode: modeIndex("Ionian") };
  const list = rank([parseChord("C", home), null, parseChord("G", home), parseChord("Am", home)], 1, home, undefined, corpus);
  assert.ok(list.every((r) => !r.parts.some((p) => p.id === "corpus")), "no corpus");
  const snip = (r: (typeof list)[number]) => r.parts.find((p) => p.id === "snippets")!;
  const withRun = list.filter((r) => snip(r).why);
  const without = list.filter((r) => !snip(r).why);
  assert.ok(withRun.length > 0 && without.length > 10);
  const lowestRun = Math.min(...withRun.map((r) => snip(r).value));
  assert.ok(without.every((r) => snip(r).value < lowestRun), "below every run");
  const songs = (r: (typeof list)[number]) => corpus.major.uni[`${r.chord.root}.${r.chord.type}`] ?? 0;
  const sorted = without.slice().sort((a, b) => snip(b).value - snip(a).value);
  for (let i = 1; i < sorted.length; i++) assert.ok(songs(sorted[i - 1]) >= songs(sorted[i]), `${songs(sorted[i - 1])} before ${songs(sorted[i])}`);
  assert.ok(new Set(without.map((r) => snip(r).value)).size > 1, "graded, not one flat floor");
});
