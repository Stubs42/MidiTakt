import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import { setScaleKey } from "../../src/modules/scale/ops.ts";
import assert from "node:assert/strict";
import { driveTo, stepped } from "./drive.ts";
import { LivePath } from "../../src/platform/live.ts";
import { pitchOf } from "../../src/platform/signal.ts";
import { played } from "../legacy.ts";
import {
  liveRouteOf,
  upgradeChain,
  emptyChain,
  addModule,
  setChoice,
  setConn,
  setKnob,
} from "../../src/ui/strip.ts";

test("the live Quantizer snaps to the keys of a Scale module: nearest, down when two are as near; the Transposer shifts", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "scale", 0), "midi-in", 1), "quantizer", 2), "midi-out", 3);
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  const pitch = (p: number) => played(c, p);
  // C major (the keys the Scale module starts with): C# goes down to C (tie down), D# down to D
  assert.equal(pitch(61), 60);
  assert.equal(pitch(63), 62);
  assert.equal(pitch(64), 64);
  assert.equal(pitch(66), 65); // F# between F and G: down
  // the key C switched off: C is outside, B and D are 1 and 2 away: B
  c = setScaleKey(c, "scale", "latched", 0, 0);
  assert.equal(pitch(60), 59);
  // C and D both off: C# is 2 from B and 3 from E... B (59) is 2 below and E (64) 3 above: B
  c = setScaleKey(c, "scale", "latched", 2, 0);
  assert.equal(pitch(61), 59);
  const t = addModule(addModule(stepped(emptyChain()), "midi-in", 0), "transposer", 1);
  assert.equal(played(addModule(t, "midi-out", 2), 60), 60);
  const t7 = setKnob(addModule(t, "midi-out", 2), "transposer", "steps", 7);
  assert.equal(played(t7, 60), 67);
  assert.equal(played(t7, 125), 120, "a result above 127 moves back by whole octaves");
});

test("the Quantizer has no root and no scales of its own: the same keys are C major, D dorian and A minor; without a scale the notes pass", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "scale", 0), "midi-in", 1), "quantizer", 2), "midi-out", 3);
  const q = c.modules.find((m) => m.type === "quantizer")!;
  assert.equal(q.knobs.some((k) => k.id === "root"), false);
  assert.equal((q.choices ?? []).some((x) => x.id === "scale"), false);
  const pitch = (p: number) => played(c, p);
  // nothing connected: no scale, nothing to quantize to
  assert.equal(pitch(61), 61);
  assert.equal(pitch(66), 66);
  // connected: the keys of the Scale module are the scale, whatever the weights say about the mode
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  assert.equal(pitch(61), 60);
});

test("an older Quantizer with a root knob and a scale choice loses them and keeps what its scale input was connected to", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "scale", 0), "midi-in", 1), "quantizer", 2);
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  const old = { ...c, modules: c.modules.map((m) => (m.type === "quantizer" ? { ...m, knobs: [{ ...m.knobs[0], id: "root", label: "root", value: 5 }, ...m.knobs], choices: [{ id: "scale", label: "scale", options: ["chromatic", "major"], value: 1 }, ...(m.choices ?? [])] } : m)) };
  const up = upgradeChain(old).modules.find((m) => m.type === "quantizer")!;
  assert.equal(up.knobs.some((k) => k.id === "root"), false);
  assert.equal((up.choices ?? []).some((x) => x.id === "scale"), false);
  assert.deepEqual(up.inputs.find((x) => x.name === "scale")!.conn, { module: "scale", out: "pitch" });
});

test("the live Quantizer takes its scale from the cable another Track publishes", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "quantizer", 1), "midi-out", 2);
  c = { ...c, published: [...c.published, "Scale.pitch"], publishedTypes: { ...c.publishedTypes, "Scale.pitch": "pitch" } };
  c = setConn(c, "quantizer", { slot: "scale" }, { bus: "Scale.pitch" });
  const play = (list: number[] | undefined, key: number): number | null => {
    const live = new LivePath();
    if (list) live.buses = Stream.from({ "Scale.pitch": list.map(pitchOf) });
    return played(c, key, live);
  };
  // a C minor triad: E (64) and D (62) are nearest to Eb (63)
  assert.equal(play([48, 51, 55], 64), 63);
  assert.equal(play([48, 51, 55], 62), 63);
  // the same pitches, in any order and octave, are the same scale
  assert.equal(play([67, 36, 63], 64), 63);
  // before the first chord (an empty list, or no cable at all) the notes pass
  assert.equal(play([], 64), 64);
  assert.equal(play(undefined, 64), 64);
  // a name nobody publishes (the Track was removed) is not a scale: the notes pass
  c = { ...c, published: c.published.filter((n) => n !== "Scale.pitch") };
  assert.equal(play([48, 51, 55], 61), 61);
});

// ---- the random stage: span, rise, weights, seed, counter and reset -------------------------------------------------------

/** A Track with a Scale module (the keys given, with weights in percent of 0..127 as stored) into a Quantizer into MIDI out, on one channel. */
function randomTrack(keys: number[], over: { span?: number; rise?: number; seed?: number; cycle?: number; weights?: Record<number, number> } = {}) {
  // a seed is given by a Random in front of the Quantizer (`seed` is its own seed knob, `cycle` its step in sixteenth notes); without `seed` the Quantizer's seed input is not connected
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "scale", 0), "midi-in", 1), "quantizer", 2), "midi-out", 3);
  if (over.seed !== undefined) c = addModule(c, "random", 2);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" || m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  for (let pc = 0; pc < 12; pc++) c = setScaleKey(c, "scale", "latched", pc, keys.includes(pc) ? 100 : 0);
  for (const [pc, w] of Object.entries(over.weights ?? {})) c = setKnob(c, "scale", `w${pc}`, w);
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  // (the weights output is there while the weights are on)
  if (over.weights) c = setConn(setChoice(c, "scale", "weights", 1), "quantizer", { slot: "weights" }, { module: "scale", out: "weights" });
  c = setKnob(c, "quantizer", "span", over.span ?? 0);
  c = setKnob(c, "quantizer", "rise", over.rise ?? 127);
  // the modules get an id of their own at random: fixed here, so that two Tracks built alike draw alike
  c = setKnob(c, "quantizer", "id", 1);
  if (over.seed !== undefined) {
    c = setKnob(setKnob(c, "random", "seed", over.seed), "random", "cycle", over.cycle ?? 16383);
    c = setKnob(c, "random", "id", 1);
    c = setConn(c, "quantizer", { slot: "seed" }, { module: "random", out: "value" });
  }
  return c;
}

/** Play a key and release it: the pitch that went out. */
function play(path: LivePath, route: ReturnType<typeof liveRouteOf>, key: number): number {
  const on = path.handle(route, [0x90, key, 100]);
  path.handle(route, [0x80, key, 0]);
  return on.find((m) => (m[0] & 0xf0) === 0x90)![1];
}

test("the Quantizer with a span draws among the notes of the scale around the incoming pitch; rise 0 or span 0 is the plain snap", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11]; // C major
  let c = randomTrack(keys, { span: 4, rise: 127 });
  const route = () => liveRouteOf(c)!;
  const path = new LivePath();
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) seen.add(play(path, route(), 62)); // D: the scale notes within +-4: 58..66 without the black keys
  assert.deepEqual([...seen].sort((a, b) => a - b), [59, 60, 62, 64, 65]);
  // rise 0: only the centre; span 0: off. Both are the plain snap (D stays, C# goes down to C)
  for (const over of [{ rise: 0 }, { span: 0 }]) {
    c = randomTrack(keys, { span: 4, rise: 127, ...over });
    const p = new LivePath();
    assert.equal(play(p, route(), 62), 62);
    assert.equal(play(p, route(), 61), 60);
  }
});

test("the weights decide how often a note is drawn; a weight of 0 is never drawn but stays a note to snap to", () => {
  // C E G with the weight of E at 0: from D (62) within 3 only C (60), E (64), nothing else: E is never drawn
  const c = randomTrack([0, 4, 7], { span: 3, rise: 127, weights: { 0: 100, 4: 0, 7: 100 } });
  const path = new LivePath();
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) seen.add(play(path, liveRouteOf(c)!, 62));
  assert.deepEqual([...seen], [60]);
  // the plain snap still knows E: F (65) goes down to E (64)
  const plain = randomTrack([0, 4, 7], { span: 0, weights: { 4: 0 } });
  assert.equal(play(new LivePath(), liveRouteOf(plain)!, 65), 64);
});

test("the draw is a pure function of the seed and the note: the same seed and note always give the same pitch, another seed other ones, no seed is free", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11];
  const notes = Array.from({ length: 40 }, (_, i) => 50 + (i % 20));
  const run = (seed: number | undefined) => {
    const c = randomTrack(keys, { span: 12, rise: 127, ...(seed !== undefined ? { seed } : {}) });
    const path = new LivePath();
    const route = liveRouteOf(c)!;
    driveTo(path, route, 0);
    return notes.map((k) => play(path, route, k));
  };
  assert.deepEqual(run(7), run(7), "the same seed in a new Track: the same notes");
  assert.notDeepEqual(run(8), run(7), "another seed, other notes");
  // the same note with the same seed is the same pitch every time (nothing is counted)
  const c = randomTrack(keys, { span: 12, rise: 127, seed: 7 });
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  driveTo(path, route, 0);
  const again = Array.from({ length: 12 }, () => play(path, route, 66));
  assert.equal(new Set(again).size, 1);
  // not connected: a free draw, the same note gives different pitches
  const free = Array.from({ length: 30 }, () => play(new LivePath(), liveRouteOf(randomTrack(keys, { span: 12, rise: 127 }))!, 66));
  assert.ok(new Set(free).size > 1);
});

test("the Random delivers a repeating sequence of seeds: a new seed every sixteenth, and a Random that is started again plays the same notes again", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11];
  // the step: a cycle of 1 sixteenth = 125 ms at 120 bpm
  const c = randomTrack(keys, { span: 12, rise: 127, seed: 7, cycle: 1 });
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  let t = 0;
  const steps = (): number[] => {
    const out: number[] = [];
    driveTo(path, route, t);
    for (let i = 0; i < 12; i++) {
      out.push(play(path, route, 66));
      t += 125;
      driveTo(path, route, t);
    }
    return out;
  };
  const first = steps();
  assert.ok(new Set(first).size > 2, "the notes change with the steps");
  // the start of the sequencer starts the Random again: the same seeds, the same notes
  path.restart(route);
  assert.deepEqual(steps(), first);
});

test("a key that is held keeps its note while a knob is turned, and a key pressed again gets a new draw", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11];
  let c = randomTrack(keys, { span: 12, rise: 127, seed: 5 });
  const path = new LivePath();
  path.tick(liveRouteOf(c)!, 0);
  const first = path.handle(liveRouteOf(c)!, [0x90, 66, 100]).find((m) => (m[0] & 0xf0) === 0x90)![1];
  // knobs are turned while the key is down: no new note
  c = setKnob(c, "quantizer", "span", 3);
  assert.deepEqual(path.frame(liveRouteOf(c)!), []);
  c = setKnob(c, "random", "seed", 9);
  path.tick(liveRouteOf(c)!, 25);
  assert.deepEqual(path.frame(liveRouteOf(c)!), []);
  const off = path.handle(liveRouteOf(c)!, [0x80, 66, 0]);
  assert.equal(off.find((m) => (m[0] & 0xf0) === 0x80)![1], first);
});

// ---- the bell curve display ---------------------------------------------------------------------------------------------------

test("the bell curve: rise 0 is a single line in the centre, rise 100 % a rectangle over the span, in between a bell", async () => {
  const { bell, curveValues, CURVE_HALF } = await import("../../src/modules/quantizer/curve.ts");
  assert.equal(CURVE_HALF, 12);
  // no span: no random stage, only the note itself
  const none = curveValues(0, 64);
  assert.equal(none.length, 25);
  assert.equal(none[12], 1);
  assert.ok(none.every((v, i) => i === 12 || v === 0));
  // rise 0: only the centre, whatever the span
  const line = curveValues(10, 0);
  assert.equal(line[12], 1);
  assert.ok(line.every((v, i) => i === 12 || v === 0));
  // rise 100 %: the same weight for every note within the span, nothing beyond it
  const rect = curveValues(7, 127);
  for (let d = -7; d <= 7; d++) assert.equal(rect[12 + d], 1, `d=${d}`);
  assert.equal(rect[12 + 8], 0);
  assert.equal(rect[12 - 8], 0);
  // a bell in between: symmetric, falling to the ends, the edge of the span still has a weight, nothing beyond
  const mid = curveValues(6, 64);
  assert.equal(mid[12], 1);
  for (let d = 1; d <= 12; d++) assert.equal(mid[12 + d], mid[12 - d]);
  for (let d = 1; d <= 6; d++) assert.ok(mid[12 + d] < mid[12 + d - 1] && mid[12 + d] > 0, `d=${d}`);
  assert.equal(mid[12 + 7], 0);
  // a higher rise is fuller at every distance, and just below 100 % it is practically the rectangle
  for (let d = 1; d <= 6; d++) assert.ok(bell(100, d, 6) > bell(64, d, 6) && bell(64, d, 6) > bell(30, d, 6), `d=${d}`);
  assert.ok(bell(126, 7, 7) > 0.99);
});

test("the curve as a line: a single vertical line at rise 0 or without a span, a rectangle with straight sides at 100 %, no steps", async () => {
  const { curvePoints } = await import("../../src/modules/quantizer/curve.ts");
  assert.deepEqual(curvePoints(0, 64), [[0, 0], [0, 1]]);
  assert.deepEqual(curvePoints(9, 0), [[0, 0], [0, 1]]);
  // 100 %: from the bottom at -(span + 1) straight up, flat at 1 to +(span + 1), straight down: the limit of the bell, so the sides do not jump in
  assert.deepEqual(curvePoints(5, 127), [[-6, 0], [-6, 1], [6, 1], [6, 0]]);
  // a bell is one smooth line: a point every quarter of a semitone down to 0 at span + 1, falling from the middle to both ends, no vertical drop
  const bell = curvePoints(6, 64);
  assert.equal(bell.length, 4 * 7 * 2 + 1);
  const mid = bell.findIndex(([x]) => x === 0);
  assert.equal(bell[mid][1], 1);
  for (let i = mid + 1; i < bell.length; i++) assert.ok(bell[i][1] < bell[i - 1][1]);
  assert.deepEqual(bell[0], [-7, 0]);
  assert.deepEqual(bell[bell.length - 1], [7, 0]);
  // 50 %: a triangle, two straight lines from the top in the middle to the bottom at the ends
  const tri = curvePoints(6, 64);
  assert.ok(tri.every(([x, y]) => Math.abs(y - (1 - Math.abs(x) / 7)) < 0.01));
  assert.deepEqual(bell.map(([x]) => x), bell.map(([x]) => (x === 0 ? 0 : -x)).reverse());
});

test("rise 50 % is a triangle: the weight falls in a straight line from the note to the end of the span", async () => {
  const { bell } = await import("../../src/modules/quantizer/curve.ts");
  for (const span of [4, 9, 12]) {
    for (let d = 0; d <= span; d++) assert.ok(Math.abs(bell(63.5, d, span) - (1 - d / (span + 1))) < 1e-12, `span ${span} d ${d}`);
  }
  // below 50 % the peak is sharper than the triangle, above it fuller
  assert.ok(bell(32, 3, 9) < 1 - 3 / 10 && bell(96, 3, 9) > 1 - 3 / 10);
  // the knob's 50 % (value 64) is practically the triangle
  assert.ok(Math.abs(bell(64, 5, 12) - (1 - 5 / 13)) < 0.01);
});

test("the draw uses the same curve: at rise 100 % all notes of the scale within the span are drawn about equally often", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11];
  const c = randomTrack(keys, { span: 6, rise: 127 });
  const path = new LivePath();
  const count = new Map<number, number>();
  for (let i = 0; i < 3000; i++) {
    const n = play(path, liveRouteOf(c)!, 62);
    count.set(n, (count.get(n) ?? 0) + 1);
  }
  // from D (62) within 6: 57..68 -> A(57) B(59) C(60) D(62) E(64) F(65) G(67)
  assert.deepEqual([...count.keys()].sort((a, b) => a - b), [57, 59, 60, 62, 64, 65, 67]);
  for (const n of count.values()) assert.ok(n > 3000 / 7 / 1.5 && n < (3000 / 7) * 1.5, `each about 1/7: ${[...count.entries()]}`);
});

test("the Quantizer says which notes it holds: what came in and what went out, oldest first, gone when the key is released", () => {
  const keys = [0, 2, 4, 5, 7, 9, 11];
  // four voices: every key is a voice of its own
  const c = setKnob(randomTrack(keys, { span: 0 }), "midi-in", "voices", 4);
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  assert.deepEqual(path.stageView("quantizer"), undefined, "nothing before the first note");
  path.handle(route, [0x90, 62, 100]); // D is in the scale
  path.handle(route, [0x90, 66, 100]); // F# goes down to F
  assert.deepEqual(path.stageView("quantizer"), [{ in: 62, out: 62 }, { in: 66, out: 65 }]);
  path.handle(route, [0x80, 62, 0]);
  assert.deepEqual(path.stageView("quantizer"), [{ in: 66, out: 65 }]);
  // a key pressed again goes to the end; panic empties the list
  path.handle(route, [0x90, 61, 100]);
  assert.deepEqual(path.stageView("quantizer"), [{ in: 66, out: 65 }, { in: 61, out: 60 }]);
  path.releaseAll();
  assert.deepEqual(path.stageView("quantizer"), []);
  // a drawn note is shown as drawn, and it stays the same while the key is held
  const r = randomTrack(keys, { span: 12, rise: 127, seed: 3 });
  const p2 = new LivePath();
  p2.handle(liveRouteOf(r)!, [0x90, 66, 100]);
  const first = (p2.stageView("quantizer") as { in: number; out: number }[])[0];
  assert.equal(first.in, 66);
  p2.frame(liveRouteOf(r)!);
  assert.deepEqual((p2.stageView("quantizer") as { in: number; out: number }[])[0], first);
});

test("GRAB: a weight of 100 % in the span is taken without a draw, the nearest of them; the notes below 100 % are ignored; off by default", () => {
  // C E G A, E and A at 100 %, the others 64: from D (62) within 3 are C (60), E (64): E is taken; from F (65) the 100 % notes are E (64) and A (69): E is nearer
  const track = (grab: boolean, weights: Record<number, number>, span = 3) => {
    const c = randomTrack([0, 4, 7, 9], { span, rise: 127, weights });
    return grab ? setChoice(c, "quantizer", "grab", 1) : c;
  };
  const w = { 0: 64, 4: 127, 7: 64, 9: 127 };
  assert.equal(track(false, w).modules.find((m) => m.type === "quantizer")!.choices!.find((x) => x.id === "grab")!.value, 0, "off to begin with");
  const path = new LivePath();
  const seen = (c: ReturnType<typeof track>, key: number): number[] => {
    const out = new Set<number>();
    for (let i = 0; i < 100; i++) out.add(play(path, liveRouteOf(c)!, key));
    return [...out].sort((a, b) => a - b);
  };
  assert.deepEqual(seen(track(true, w), 62), [64], "D: E is 100 %, C is not: always E");
  assert.deepEqual(seen(track(true, w), 65), [64], "F: E (1 away) and A (4 away, out of the span 3): E");
  assert.deepEqual(seen(track(true, w, 4), 67), [69], "G: A (2 away) is nearer than E (3 away)");
  assert.deepEqual(seen(track(true, { 0: 127, 4: 64, 7: 64, 9: 127 }, 4), 62), [60], "C (2 away) and A (5, out of span): C");
  // a tie: the same distance on both sides, the lower one
  assert.deepEqual(seen(track(true, { 0: 127, 4: 127, 7: 64, 9: 64 }, 4), 62), [60], "C and E are both 2 away from D: the lower");
  // no weight at 100 % in the span: the draw as before (several different notes)
  assert.ok(seen(track(true, { 0: 64, 4: 64, 7: 64, 9: 64 }), 62).length >= 2, "no 100 %: the draw");
  // GRAB off: the 100 % notes are only more likely
  assert.ok(seen(track(false, w), 62).length >= 2, "GRAB off: a draw");
  // without a span there is nothing to grab: the plain snap
  assert.deepEqual(seen(track(true, w, 0), 62), [60], "span 0: the nearest note, down");
});
