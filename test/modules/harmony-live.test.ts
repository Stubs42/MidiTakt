import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { setHarmonyTable } from "../../src/modules/harmony/ops.ts";
import { noteOf, to7 } from "../../src/platform/signal.ts";
import { handleOf } from "../../src/engine/stream.ts";

type Ch = ReturnType<typeof emptyChain>;

/** A MIDI in with 16 voices and a Harmony (a Track without MIDI out: only the cables); `control` is connected to the pitch of the MIDI in unless `control` is false. */
function build(over: (c: Ch) => Ch = (c) => c, control = true) {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "harmony", 1);
  c = setKnob(c, "midi-in", "voices", 16);
  if (control) c = setConn(c, "harmony", { slot: "control" }, { module: "midi-in", out: "pitch" });
  c = over(c);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  // the events are pulses of one evaluation: count the evaluations in which they are high
  const pulses: Record<string, number> = { "scale change": 0, "chord change": 0 };
  const look = (): void => {
    for (const k of Object.keys(pulses)) if ((live.liveContext().stream!.read(handleOf("harmony." + k)) ?? [0])[0] >= 8192) pulses[k]++;
  };
  const key = (bytes: number[]): void => { live.handle(route, bytes); look(); live.endFrame(); };
  const run = (ms: number): void => { const to = t + ms; while (t < to) { t += 5; live.tick(route, t); look(); live.endFrame(); } };
  const out = (name: string): readonly number[] => live.liveContext().stream!.read(handleOf("harmony." + name)) ?? [];
  const notes = (name: string): number[] => out(name).map(noteOf);
  return { live, key, run, out, notes, pulses };
}

/** The slots of a scale that is played, connected to the MIDI in. */
const played = (c: Ch): Ch => {
  let x = setConn(c, "harmony", { slot: "pitch" }, { module: "midi-in", out: "pitch" });
  x = setConn(x, "harmony", { slot: "gate" }, { module: "midi-in", out: "gate" });
  return setConn(x, "harmony", { slot: "velocity" }, { module: "midi-in", out: "velocity" });
};

// the keys of the control with the base octave 1: scale 24..35, root 36..47, child 48..59, chord 60..71 (the pitch class is the value)

test("control: the octave of the keys says scale, root, child and chord; the mother and the child come out; there is no gate", () => {
  const a = build();
  a.run(5);
  // the start: scale 1 (the major pattern), root C4, child 0, chord 1
  assert.deepEqual(a.notes("mother scale"), [60, 62, 64, 65, 67, 69, 71]);
  assert.deepEqual(a.notes("child scale"), [60, 62, 64, 65, 67, 69, 71]);
  assert.deepEqual(a.notes("child chord"), [60, 64, 67]);
  // the scale 1 (24), the root D (38), the child 2 semitones above (50), the chord 2 (61: the pitch class 1), all at once
  for (const n of [24, 38, 50, 61]) a.key([0x90, n, 90]);
  a.run(30);
  // D major from the root, and the mode on its second note: E dorian
  assert.deepEqual(a.notes("mother scale"), [62, 64, 66, 67, 69, 71, 73]);
  assert.deepEqual(a.notes("child scale"), [64, 66, 67, 69, 71, 73, 74]);
  // the second chord is the sus2: on the root D E A, on the child E F# B
  assert.deepEqual(a.notes("mother chord"), [62, 64, 69]);
  assert.deepEqual(a.notes("child chord"), [64, 66, 71]);
  assert.deepEqual(a.out("gate"), [], "Harmony has no gate");
  assert.deepEqual(a.out("root"), [], "and no root or child output: the first value of the scales is the root and the tonic");
});

test("a chord that comes in key by key is taken at once: one change, no intermediate state", () => {
  const a = build();
  a.run(5);
  const before = [...a.notes("child chord")];
  a.key([0x90, 38, 90]); // the root key alone
  // nothing happens yet: the chord window has not passed
  assert.deepEqual(a.notes("mother scale")[0], 60);
  assert.deepEqual(a.notes("child chord"), before);
  a.key([0x90, 61, 100]);
  a.run(30);
  assert.deepEqual(a.notes("mother scale")[0], 62);
  assert.deepEqual(a.notes("mother chord"), [62, 64, 69]);
  // the events: the root changed (the mode), the chord changed: once each
  assert.equal(a.pulses["scale change"], 1);
  assert.equal(a.pulses["chord change"], 1);
});

test("a part that is not played stays", () => {
  const a = build();
  a.run(5);
  a.key([0x90, 43, 100]); // the root G
  a.run(30);
  assert.deepEqual(a.notes("mother scale"), [67, 69, 71, 72, 74, 76, 78]);
  assert.deepEqual(a.notes("mother chord"), [67, 71, 74]);
  a.key([0x80, 43, 0]);
  a.key([0x90, 63, 100]); // the chord 4: the seventh chord
  a.run(30);
  assert.deepEqual(a.notes("mother scale")[0], 67, "the root stays");
  assert.deepEqual(a.notes("mother chord"), [67, 71, 74, 78]);
  assert.equal(a.pulses["scale change"], 1, "the chord alone is no change of the scale");
});

test("the registers are placed round the pitch center: A is A3, the child A# of the root B is A#3; the center moves them", () => {
  const a = build();
  a.run(5);
  a.key([0x90, 45, 100]); // the root A (the pitch class 9)
  a.run(30);
  assert.deepEqual(a.notes("mother scale")[0], 57, "A is A3: the octave above A4 would not contain G4");
  // the root B (47) and the child 11 semitones above it (the key 59: the pitch class 11): the mother begins at B3, the child at A#3
  a.key([0x80, 45, 0]);
  a.key([0x90, 47, 100]);
  a.key([0x90, 59, 100]);
  a.run(30);
  assert.deepEqual(a.notes("mother scale")[0], 59);
  assert.deepEqual(a.notes("child scale")[0], 58);
  // the pitch center is a knob: with G3 (55) the root C is C3
  const b = build((c) => setKnob(c, "harmony", "center", 55));
  b.run(5);
  assert.deepEqual(b.notes("mother scale")[0], 48);
});

test("without control the knobs say scale, root, child and chord; with control they are ignored", () => {
  let a = build((c) => setKnob(setKnob(c, "harmony", "root", 4), "harmony", "child", 4), false);
  a.run(5);
  assert.deepEqual(a.notes("mother scale")[0], 64);
  assert.deepEqual(a.notes("child scale")[0], 56, "four semitones above the root E: G#, placed round the center: G#3");
  a = build((c) => setKnob(setKnob(c, "harmony", "root", 4), "harmony", "chord", 4));
  a.run(5);
  assert.deepEqual(a.notes("mother scale")[0], 60, "control is connected: the knobs do not say");
  assert.deepEqual(a.notes("child chord"), [60, 64, 67]);
});

test("the weights belong to the scale and the child: the child scale has the weights of its mode", () => {
  const a = build((c) => {
    let x = setHarmonyTable(c, "harmony", "weights", (0 * 12 + 2) * 12 + 2, 127);
    x = setHarmonyTable(x, "harmony", "weights", (0 * 12 + 2) * 12 + 5, 100);
    return x;
  });
  a.run(5);
  assert.deepEqual(a.out("mother weights").map(to7), [64, 64, 64, 64, 64, 64, 64]);
  a.key([0x90, 50, 100]); // the child D (two semitones above the root C)
  a.run(30);
  assert.deepEqual(a.notes("child scale"), [62, 64, 65, 67, 69, 71, 72]);
  assert.deepEqual(a.out("child weights").map(to7), [127, 64, 100, 64, 64, 64, 64], "D and F are pushed in the mode D");
  assert.deepEqual(a.out("mother weights").map(to7), [64, 64, 64, 64, 64, 64, 64], "the mother has her own");
});

test("a scale that is played replaces the stored scales: the held keys, the velocities as weights, the lowest key as the root; the child is ignored", () => {
  const a = build(played, false);
  a.run(5);
  assert.deepEqual(a.notes("mother scale"), [60, 62, 64, 65, 67, 69, 71], "no key yet: the stored scale");
  // C D E with other velocities; the triad is built in this scale of three notes: the places 0 2 4 are C, E and the D of the next octave
  a.key([0x90, 60, 100]);
  a.key([0x90, 62, 50]);
  a.key([0x90, 64, 80]);
  a.run(30);
  assert.deepEqual(a.notes("mother scale"), [60, 62, 64]);
  assert.deepEqual(a.notes("child scale"), [60, 62, 64]);
  assert.deepEqual(a.out("mother weights").map(to7), [100, 50, 80]);
  assert.deepEqual(a.notes("mother chord"), [60, 64, 74]);
  // the keys are let go: the scale stays
  for (const n of [60, 62, 64]) a.key([0x80, n, 0]);
  a.run(30);
  assert.deepEqual(a.notes("mother scale"), [60, 62, 64]);
  // a lower key is the new root (it is part of the scale now)
  a.key([0x90, 55, 70]);
  a.key([0x90, 62, 50]);
  a.run(30);
  assert.deepEqual(a.notes("mother scale")[0], 67, "the lowest key is G: the root is placed round the center, G4");
  assert.equal(a.pulses["scale change"], 2);
});

test("harmony: the outputs come in the order mother, child, the gates and the places of the chord, the events; with short labels", async () => {
  const { harmonyDefinition } = await import("../../src/modules/harmony/definition.ts");
  const c = addModule(emptyChain(), "harmony", 0);
  assert.deepEqual(c.modules[0].outputs, ["mother scale", "mother weights", "mother chord", "child scale", "child weights", "child chord", "chord gates", "chord positions", "center", "scale change", "chord change"]);
  assert.equal(harmonyDefinition.outLabels?.["chord gates"], "chd gates");
  assert.equal(harmonyDefinition.outLabels?.["chord positions"], "chd pos");
  assert.equal(harmonyDefinition.outLabels?.["child chord"], "cld chd");
  for (const o of c.modules[0].outputs) assert.ok(harmonyDefinition.outLabels?.[o], `a short label for ${o}`);
});

test("harmony: chord gates carry one high value for each note of the chord, for the mother and the child alike", async () => {
  const { SIGNAL_MAX } = await import("../../src/platform/signal.ts");
  const { setHarmonyChord } = await import("../../src/modules/harmony/ops.ts");
  // the start chord is the triad: three notes
  const a = build((c) => c, false);
  a.run(20);
  assert.deepEqual(a.out("chord gates"), [SIGNAL_MAX, SIGNAL_MAX, SIGNAL_MAX]);
  assert.equal(a.out("chord gates").length, a.notes("child chord").length, "as many gates as the chord has notes");
  assert.equal(a.out("chord gates").length, a.notes("mother chord").length);
  // a seventh: four notes
  const b = build((c) => setHarmonyChord(c, "harmony", 0, [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }, { pos: 6, oct: 0 }]), false);
  b.run(20);
  assert.deepEqual(b.notes("mother chord"), [60, 64, 67, 71]);
  assert.equal(b.out("chord gates").length, 4);
  // a doubled root: four notes, three places (the gates follow the notes, not the places)
  const d = build((c) => setHarmonyChord(c, "harmony", 0, [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }, { pos: 0, oct: -1 }]), false);
  d.run(20);
  assert.equal(d.out("chord gates").length, 4);
  assert.deepEqual(d.out("chord positions"), [1, 3, 5]);
  assert.equal(d.out("chord gates").length, d.notes("child chord").length);
});

test("harmony: chord positions are the places of the chord, each once, octaves left out; a ninth is not a second", async () => {
  const { setHarmonyChord } = await import("../../src/modules/harmony/ops.ts");
  // (1,0) (3,0) (5,0) (1,-1): the places 1 3 5 (the octave of the root does not make another place)
  const a = build((c) => setHarmonyChord(c, "harmony", 0, [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }, { pos: 0, oct: -1 }]), false);
  a.run(20);
  assert.deepEqual(a.out("chord positions"), [1, 3, 5]);
  assert.equal(a.notes("child chord").length, 4, "the voiced chord keeps all four notes");
  // 1 2 5 is another chord than 1 9 5: the ninth is the place 9
  const b = build((c) => setHarmonyChord(c, "harmony", 0, [{ pos: 0, oct: 0 }, { pos: 1, oct: 0 }, { pos: 4, oct: 0 }]), false);
  b.run(20);
  assert.deepEqual(b.out("chord positions"), [1, 2, 5]);
  const d = build((c) => setHarmonyChord(c, "harmony", 0, [{ pos: 0, oct: 0 }, { pos: 8, oct: 0 }, { pos: 4, oct: 0 }]), false);
  d.run(20);
  assert.deepEqual(d.out("chord positions"), [1, 5, 9]);
});

test("harmony: the output center is the pitch center as one pitch", () => {
  const a = build((c) => setKnob(c, "harmony", "center", 60), false);
  a.run(20);
  assert.deepEqual(a.notes("center"), [60]);
  const b = build((c) => c, false);
  b.run(20);
  assert.deepEqual(b.notes("center"), [67], "G4 is the start value");
});
