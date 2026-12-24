import { test } from "node:test";
import assert from "node:assert/strict";
import { methodLifts } from "../../src/modules/progress/lifts.ts";
import type { MethodStrengths } from "../../src/modules/progress/lifts.ts";
import { CHORD_TYPES } from "../../src/modules/progress/standard.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Chord, Home } from "../../src/modules/progress/standard.ts";

const C: Home = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string): Chord => parseChord(t, C)!;
// a loop of 16 steps in C: C on 0, G on 4, C on 8 (steps counted from 0)
const loop = (more: Record<number, string> = {}, n = 16): (Chord | null)[] => {
  const w: (Chord | null)[] = new Array(n).fill(null);
  for (const [s, t] of Object.entries({ 0: "C", 4: "G", 8: "C", ...more })) if (Number(s) < n) w[Number(s)] = ch(t);
  return w;
};
const off: MethodStrengths = { substitute: 0, borrow: 0, cadence: 0, turnaround: 0 };
const none = (): boolean => false;
const noLead = (): number => 0;
const fullLead = (): number => 127;
/** the lift of a method on a chord (0: none) */
const lift = (m: Map<number, { id: string; value: number }[]>, name: string, id: string): number => {
  const c = ch(name);
  return m.get(c.root * CHORD_TYPES.length + c.type)?.find((p) => p.id === id)?.value ?? 0;
};

test("lifts: all strengths 0 lift nothing", () => {
  assert.equal(methodLifts(loop(), 3, C, ch("C"), off, noLead, none).size, 0);
});

test("lifts: substitute lifts Dm and Am for F; borrow lifts Fm by 6 and A♭ by 3 at 100 %", () => {
  const m = methodLifts(loop(), 2, C, ch("F"), { ...off, substitute: 127, borrow: 127 }, noLead, none);
  assert.equal(lift(m, "Dm", "substitute"), 6);
  assert.equal(lift(m, "Am", "substitute"), 6);
  assert.equal(lift(m, "Fm", "borrow"), 6);
  assert.equal(lift(m, "Ab", "borrow"), 3);
  const half = methodLifts(loop(), 2, C, ch("F"), { ...off, substitute: 63.5 }, noLead, none);
  assert.equal(lift(half, "Dm", "substitute"), 3, "scaled by the knob");
});

test("lifts: lead into on step 3 (target G on 4): D7, A♭7, F♯°7, F7 by 6; on step 2 Am7 by 6 (the start of ii–V); D7 on step 3 by 15 only when step 2 holds Am7", () => {
  const m = methodLifts(loop(), 3, C, ch("C"), off, fullLead, none);
  for (const n of ["D7", "Ab7", "F#dim7", "F7"]) assert.equal(lift(m, n, "lead"), 6, n);
  assert.equal(lift(methodLifts(loop(), 2, C, ch("C"), off, fullLead, none), "Am7", "lead"), 6);
  assert.equal(lift(methodLifts(loop({ 2: "Am7" }), 3, C, ch("C"), off, fullLead, none), "D7", "lead"), 15);
});

test("lifts: the lock of lead into is read on the target: leadAt(4) = 0 and leadAt(8) = 127 lift before 8, not before 4", () => {
  const at8 = (t: number): number => (t === 8 ? 127 : 0);
  assert.equal(lift(methodLifts(loop(), 3, C, ch("C"), off, at8, none), "D7", "lead"), 0);
  assert.equal(lift(methodLifts(loop(), 7, C, ch("G"), off, at8, none), "G7", "lead"), 6);
});

test("lifts: cadence only before the tonic: step 7 (target C on 8) lifts G7 and F; step 3 (target G) lifts nothing", () => {
  const m = methodLifts(loop(), 7, C, ch("G"), { ...off, cadence: 127 }, noLead, none);
  assert.equal(lift(m, "G7", "cadence"), 6);
  assert.equal(lift(m, "F", "cadence"), 6);
  assert.equal(lift(methodLifts(loop(), 6, C, ch("G"), { ...off, cadence: 127 }, noLead, none), "Dm7", "cadence"), 6, "ii–V starts on 6");
  assert.equal(methodLifts(loop(), 3, C, ch("C"), { ...off, cadence: 127 }, noLead, none).size, 0);
});

test("lifts: turnaround on 12–15 into C: C and Em on 12 by 6 (the starts); Am on 13 by 15 after C, not after G; Dm on 14 by 15 only when 12 and 13 are C and Am; never a lift on step 0", () => {
  const k = { ...off, turnaround: 127 };
  const at12 = methodLifts(loop(), 12, C, ch("C"), k, noLead, none);
  assert.equal(lift(at12, "C", "turnaround"), 6);
  assert.equal(lift(at12, "Em", "turnaround"), 6);
  assert.equal(lift(methodLifts(loop({ 12: "C" }), 13, C, ch("C"), k, noLead, none), "Am", "turnaround"), 15);
  assert.equal(lift(methodLifts(loop({ 12: "G" }), 13, C, ch("G"), k, noLead, none), "Am", "turnaround"), 0);
  assert.equal(lift(methodLifts(loop({ 12: "C", 13: "Am" }), 14, C, ch("Am"), k, noLead, none), "Dm", "turnaround"), 15);
  assert.equal(lift(methodLifts(loop({ 12: "C" }), 14, C, ch("C"), k, noLead, none), "Dm", "turnaround"), 0);
  assert.ok(![...methodLifts(loop(), 0, C, ch("C"), k, noLead, none).values()].flat().some((p) => p.id === "turnaround"));
});

test("lifts: ii–V is not started on step 2 when step 3 is fixed and holds C (not the target); V7 on step 3 is a single chord, still lifted there", () => {
  const w = loop({ 3: "C" });
  const fixed = (s: number): boolean => s === 3;
  assert.equal(lift(methodLifts(w, 2, C, ch("C"), off, fullLead, fixed), "Am7", "lead"), 0);
  assert.equal(lift(methodLifts(w, 2, C, ch("C"), off, fullLead, none), "Am7", "lead"), 6, "not fixed: started");
});

test("lifts: a loop of 2 steps lifts no two-chord pattern and no turnaround over step 0", () => {
  const w = loop({ 1: "G" }, 2);
  const m = methodLifts(w, 0, C, ch("C"), { ...off, turnaround: 127, cadence: 127 }, fullLead, none);
  assert.ok(![...m.values()].flat().some((p) => p.id === "turnaround"));
  assert.equal(lift(m, "Am7", "lead"), 0, "ii–V of G needs two steps");
  assert.equal(lift(m, "D7", "lead"), 6, "V7 of G, a single chord");
});

test("lifts: a pattern is not started when it would end on a step already planned in this round (round the loop): ii–V into G on 1 from step 15 needs step 0", () => {
  const w = loop({ 1: "G", 2: "C" });
  w[4] = null;
  w[8] = null;
  assert.equal(lift(methodLifts(w, 15, C, ch("C"), off, fullLead, none), "Am7", "lead"), 0);
  assert.equal(lift(methodLifts(w, 0, C, ch("C"), off, fullLead, none), "D7", "lead"), 6, "a single chord on step 0 itself is fine");
});
