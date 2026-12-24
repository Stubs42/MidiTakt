import { test } from "node:test";
import assert from "node:assert/strict";
import { methodItems } from "../../src/modules/progress/methodmenu.ts";
import { chordName, modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Chord, Home } from "../../src/modules/progress/standard.ts";

const C: Home = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string): Chord => parseChord(t, C)!;
const loop = (): (Chord | null)[] => {
  const w: (Chord | null)[] = new Array(16).fill(null);
  w[0] = ch("C");
  w[4] = ch("G");
  w[8] = ch("C");
  return w;
};

test("progress method menu: the six submenus of a step, in order; lead into names its target", () => {
  const items = methodItems(loop(), 0, C, () => false, (cs) => cs, () => undefined);
  assert.deepEqual(items.map((i) => i.label), ["substitute", "colour", "borrow", "lead into G", "cadence", "turnaround"]);
  assert.ok(items.every((i) => (i.children?.length ?? 0) > 0));
});

test("progress method menu: an entry writes all its steps in one write; the turnaround names its steps", () => {
  const got: { step: number; chord: Chord | null }[][] = [];
  const items = methodItems(loop(), 2, C, () => false, (cs) => cs, (w) => got.push(w));
  const turn = items.find((i) => i.label === "turnaround")!.children![0];
  assert.equal(turn.value, "steps 13–16");
  turn.run!();
  assert.equal(got.length, 1, "one write");
  assert.deepEqual(got[0].map((w) => `${w.chord ? chordName(w.chord, C) : "-"}@${w.step}`), ["C@12", "Am@13", "Dm@14", "G@15"]);
});

test("progress method menu: an entry that would write over a fixed step holding a chord is greyed, its title says which", () => {
  const w = loop();
  w[3] = ch("C");
  const items = methodItems(w, 2, C, (s) => s === 3, (cs) => cs, () => undefined);
  const iiV = items.find((i) => i.label.startsWith("lead into"))!.children!.find((c) => c.label.includes("ii–V"))!;
  assert.equal(iiV.enabled, false);
  assert.match(iiV.title ?? "", /step 4 is fixed/);
  const v7 = items.find((i) => i.label.startsWith("lead into"))!.children!.find((c) => c.label.includes("dominant"))!;
  assert.notEqual(v7.enabled, false);
});

test("progress method menu: no next chord and no tonic: one greyed line each that says why; an empty step has no substitute and no colour", () => {
  const w: (Chord | null)[] = new Array(8).fill(null);
  w[0] = ch("F");
  const items = methodItems(w, 3, C, () => false, (cs) => cs, () => undefined);
  assert.deepEqual(items.map((i) => i.label), ["borrow", "lead into", "cadence", "turnaround"]);
  for (const label of ["lead into", "cadence"]) {
    const sub = items.find((i) => i.label === label)!;
    assert.equal(sub.children?.length, 1);
    assert.equal(sub.children![0].enabled, false);
  }
});
