import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { SIGNAL_MAX, noteOf } from "../../src/platform/signal.ts";
import { isExtension, progressOutputs } from "../../src/modules/progress/core.ts";
import { chordAt, chordStart, homeOf, setStepChord, writtenAt } from "../../src/modules/progress/ops.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import type { Home } from "../../src/modules/progress/standard.ts";
import { handleOf } from "../../src/engine/stream.ts";

const C: Home = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string, home: Home = C) => parseChord(t, home)!;

test("progress: the outputs of a chord are what Harmony puts out (scale from the tonic round the center, the chord, the places for Voice)", () => {
  const out = progressOutputs(ch("Dm7"), C, 67);
  // D Dorian from D4 (62: the octave from the tonic that holds the center G4)
  assert.deepEqual(out.childScale, [62, 64, 65, 67, 69, 71, 72]);
  assert.deepEqual(out.childChord, [62, 65, 69, 72]);
  assert.deepEqual(out.chordPositions, [1, 3, 5, 7]);
  assert.deepEqual(out.childWeights, [100, 40, 100, 40, 100, 40, 100]);
  // the home: C major from C4
  assert.deepEqual(out.motherScale, [60, 62, 64, 65, 67, 69, 71]);
  assert.deepEqual(out.motherWeights, [100, 64, 64, 64, 64, 64, 100]);
});

test("Progress gives the home tonic and modal signature notes full Mother weight across chords", () => {
  const home: Home = { root: 4, mode: modeIndex("Phrygian") };
  const tonic = progressOutputs(ch("Em", home), home, 67);
  const flatSecond = progressOutputs(ch("F", home), home, 67);
  assert.deepEqual(tonic.motherScale, [64, 65, 67, 69, 71, 72, 74]);
  assert.deepEqual(tonic.motherWeights, [100, 100, 64, 64, 64, 64, 64]);
  assert.deepEqual(flatSecond.motherWeights, tonic.motherWeights);
});

test("Progress accents the flat sixth in Aeolian Mother Weights", () => {
  const home: Home = { root: 9, mode: modeIndex("Aeolian") };
  const out = progressOutputs(ch("Am", home), home, 69);
  assert.deepEqual(out.motherScale.filter((_note, i) => out.motherWeights[i] === 100), [69, 77]);
});

test("progress: the ninth, eleventh and thirteenth are an octave up, and are 9, 11, 13 for Voice; a sus2 and a 6 keep theirs", () => {
  const nine = progressOutputs(ch("Cmaj9"), C, 67);
  assert.deepEqual(nine.chordPositions, [1, 3, 5, 7, 9]);
  assert.ok(nine.childChord.includes(60 + 14) || nine.childChord.some((p) => p % 12 === 2 && p > nine.childChord[0] + 12));
  assert.deepEqual(progressOutputs(ch("G13"), C, 67).chordPositions, [1, 3, 5, 7, 9, 13]);
  assert.equal(isExtension(2, [0, 2, 7]), false, "sus2");
  assert.equal(isExtension(9, [0, 4, 7, 9]), false, "6");
  assert.equal(isExtension(9, [0, 4, 7, 9, 10]), true, "13");
});

const withChords = (chords: [number, string][], length = 8): Chain => {
  // (div 1: a step at every event, as the tests step; a new module has 16)
  let c = setKnob(setKnob(addModule(emptyChain(), "progress", 0), "progress", "length", length), "progress", "div", 1);
  for (let i = 0; i < length; i++) c = setStepChord(c, "progress", i, null);
  for (const [at, t] of chords) c = setStepChord(c, "progress", at, ch(t));
  return c;
};

test("progress: an empty step goes on with the chord before it (round the loop); the start of a chord", () => {
  const m = withChords([[2, "Am"], [5, "F"]]).modules[0];
  assert.equal(writtenAt(m, 3), null);
  assert.deepEqual(chordAt(m, 3), ch("Am"));
  assert.deepEqual(chordAt(m, 6), ch("F"));
  assert.deepEqual(chordAt(m, 0), ch("F"), "the empty steps at the start go on with the last chord of the loop");
  assert.equal(chordStart(m, 4), 2);
  assert.equal(chordAt(withChords([]).modules[0], 0), null);
});

test("progress: a new module starts empty; the home is the knob root and the choice mode", () => {
  const m = addModule(emptyChain(), "progress", 0).modules[0];
  assert.deepEqual([0, 2, 4, 6].map((s) => chordAt(m, s)), [null, null, null, null]);
  const e = setChoice(setKnob(addModule(emptyChain(), "progress", 0), "progress", "root", 4), "progress", "mode", modeIndex("Phrygian")).modules[0];
  assert.deepEqual(homeOf(e), { root: 4, mode: modeIndex("Phrygian") });
});

test("progress: in the live path it steps on every div-th event, round its length, and puts out the chord", () => {
  // a Math module makes a steady high value on `step` (one event in every evaluation)
  let c = withChords([[0, "C"], [1, "Dm7"], [2, "G7"]], 3);
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  c = setKnob(setKnob(c, math, "a", SIGNAL_MAX), math, "b", 1);
  c = setConn(c, "progress", { slot: "step" }, { module: math, out: "r1" });
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  const notes = (): number[] => (live.liveContext().stream?.read(handleOf("progress.child chord")) ?? []).map(noteOf);
  live.frame(route);
  assert.deepEqual(notes(), [60, 64, 67], "the first event is the first step: C");
  live.frame(route);
  assert.deepEqual(notes(), [62, 65, 69, 72], "Dm7");
  assert.equal(live.liveContext().stream?.read(handleOf("progress.chord change"))?.[0], SIGNAL_MAX);
  live.frame(route);
  live.frame(route);
  assert.deepEqual(notes(), [60, 64, 67], "round the length of 3: C again");
  // (a step in every evaluation here: the gate of the pair is low for the evaluation of a step)
  assert.deepEqual(live.liveContext().stream?.read(handleOf("progress.gate")), [0, 0, 0], "the gate goes low at a step (a new note)");
  // div 2: a step on every other event
  const c2 = setKnob(c, "progress", "div", 2);
  const r2 = liveRouteOf(c2)!;
  const l2 = new LivePath();
  l2.restart(r2);
  const n2 = (): number[] => (l2.liveContext().stream?.read(handleOf("progress.child chord")) ?? []).map(noteOf);
  l2.frame(r2);
  assert.deepEqual(n2(), [60, 64, 67]);
  l2.frame(r2);
  assert.deepEqual(n2(), [60, 64, 67], "the second event is no step");
  l2.frame(r2);
  assert.deepEqual(n2(), [62, 65, 69, 72]);
  assert.deepEqual(l2.liveContext().stream?.read(handleOf("progress.gate")), [0, 0, 0, 0], "low at the step");
  l2.frame(r2);
  assert.deepEqual(l2.liveContext().stream?.read(handleOf("progress.gate")), [SIGNAL_MAX, SIGNAL_MAX, SIGNAL_MAX, SIGNAL_MAX], "high between the steps: the pair plays the chord");
});

test("progress: a clicked step is heard on the pair before it has stepped", () => {
  const c = setKnob(withChords([[0, "C"], [4, "Am"]]), "progress", "listen", 5);
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  assert.deepEqual((live.liveContext().stream?.read(handleOf("progress.pitch")) ?? []).map(noteOf).sort(), [57, 60, 64].sort(), "Am round G4: A3 C4 E4");
});

test("progress: what plays is taken at a step: a change in the middle of a step is heard from the next step on", () => {
  let c = withChords([[0, "C"]], 4);
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  c = setKnob(setKnob(setKnob(c, math, "a", SIGNAL_MAX), math, "b", 1), "progress", "div", 4);
  c = setConn(c, "progress", { slot: "step" }, { module: math, out: "r1" });
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  const pitch = (): number[] => (live.liveContext().stream?.read(handleOf("progress.pitch")) ?? []).map(noteOf);
  live.frame(route);
  assert.deepEqual(pitch(), [60, 64, 67], "the first step: C");
  // in the middle of the step the chord becomes Am: still C until the next step
  route = liveRouteOf(setStepChord(c, "progress", 0, ch("Am")))!;
  live.frame(route);
  assert.deepEqual(pitch(), [60, 64, 67], "not under the held gate");
  live.frame(route);
  live.frame(route);
  live.frame(route);
  assert.deepEqual(pitch().sort(), [57, 60, 64].sort(), "the next step: Am");
});

test("progress: a step let go after it was heard: the pair is silent until the next step (no second note)", () => {
  let c = withChords([[0, "C"], [2, "Am"]], 4);
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  c = setKnob(setKnob(setKnob(c, math, "a", SIGNAL_MAX), math, "b", 1), "progress", "div", 4);
  c = setConn(c, "progress", { slot: "step" }, { module: math, out: "r1" });
  const live = new LivePath();
  const gate = (): readonly number[] => live.liveContext().stream?.read(handleOf("progress.gate")) ?? [];
  let route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  live.frame(route);
  assert.ok(gate().length === 3 && gate().every((g) => g > 0), "running: the chord plays");
  route = liveRouteOf(setKnob(c, "progress", "listen", 3))!;
  live.frame(route);
  // (the press: the gates low for one evaluation)
  live.frame(route);
  assert.ok(gate().length === 3 && gate().every((g) => g > 0), "held: the step is heard");
  route = liveRouteOf(c)!;
  live.frame(route);
  assert.ok(gate().every((g) => g === 0), "let go: silent (the pitch is there, the gates low)");
  live.frame(route);
  live.frame(route);
  assert.ok(gate().length === 3 && gate().every((g) => g > 0), "the next step: the chord plays again");
});

test("progress: a step pressed to hear it while it runs is a new note (its gate low for one evaluation)", () => {
  let c = withChords([[0, "C"], [2, "Am"]], 4);
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  c = setKnob(setKnob(setKnob(c, math, "a", SIGNAL_MAX), math, "b", 1), "progress", "div", 8);
  c = setConn(c, "progress", { slot: "step" }, { module: math, out: "r1" });
  const live = new LivePath();
  const gate = (): readonly number[] => live.liveContext().stream?.read(handleOf("progress.gate")) ?? [];
  let route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  live.frame(route);
  assert.equal(gate()[0], SIGNAL_MAX, "running, between the steps: high");
  route = liveRouteOf(setKnob(c, "progress", "listen", 3))!;
  live.frame(route);
  assert.equal(gate()[0], 0, "pressed: low for one evaluation");
  live.frame(route);
  assert.equal(gate()[0], SIGNAL_MAX, "held: high");
});

test("progress: the pitch always carries a chord, also stopped and before the first step; the gate low then", () => {
  const c = withChords([[0, "C"], [2, "Am"]], 4);
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const v = live.liveContext().stream?.record() ?? {};
  assert.deepEqual((v["progress.pitch"] ?? []).map(noteOf), [60, 64, 67], "C, the chord of the first step");
  assert.ok((v["progress.gate"] ?? []).every((g) => g === 0), "not running: the gates low");
});

test("progress: stopped, a step pressed to hear it sounds at once (no gate held low first)", () => {
  const c = withChords([[0, "C"], [2, "Am"]], 4);
  const live = new LivePath();
  live.restart(liveRouteOf(c)!);
  live.frame(liveRouteOf(c)!);
  const route = liveRouteOf(setKnob(c, "progress", "listen", 3))!;
  live.frame(route);
  const gate = live.liveContext().stream?.read(handleOf("progress.gate")) ?? [];
  assert.ok(gate.length === 3 && gate.every((g) => g > 0), `the first evaluation of the press: high (${JSON.stringify(gate)})`);
});

test("progress: the dot of a step with nothing written plays the chord the plan plays there", () => {
  // nothing written: the plan assumes the tonic
  const c = withChords([], 4);
  const live = new LivePath();
  live.restart(liveRouteOf(c)!);
  live.frame(liveRouteOf(c)!);
  const route = liveRouteOf(setKnob(c, "progress", "listen", 3))!;
  live.frame(route);
  const v = live.liveContext().stream?.record() ?? {};
  assert.deepEqual((v["progress.pitch"] ?? []).map(noteOf), [60, 64, 67], "C, the tonic the plan plays");
  assert.ok((v["progress.gate"] ?? []).every((g) => g > 0), "gate high");
});
