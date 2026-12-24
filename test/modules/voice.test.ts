import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { setHarmonyChord } from "../../src/modules/harmony/ops.ts";
import { realize } from "../../src/modules/harmony/chords.ts";
import { noteOf } from "../../src/platform/signal.ts";
import { scaleSteps, voiceChord, defaultVoiceTables, VOICE_ROWS } from "../../src/modules/voice/core.ts";
import { setVoiceRow, voicingRows } from "../../src/modules/voice/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

const C_MAJOR = [60, 62, 64, 65, 67, 69, 71];

test("voice: the scale from a list of pitches: the first is the tonic, the steps are each once, ascending", () => {
  assert.deepEqual(scaleSteps([62, 64, 65, 67, 69, 71, 72]), { tonic: 62, steps: [0, 2, 3, 5, 7, 9, 10] });
  assert.deepEqual(scaleSteps([60, 72, 64]), { tonic: 60, steps: [0, 4] }, "an octave is the same step");
  assert.equal(scaleSteps([]), null);
});

test("voice: the output is the rows of the voicing whose place is in the chord, each in its octave; a place the voicing does not list is silent", () => {
  const rows = [{ pos: 0, oct: -1 }, { pos: 0, oct: 0 }, { pos: 4, oct: 0 }, { pos: 2, oct: 1 }, { pos: -1, oct: 0 }];
  // a triad on C: the places 1 3 5 (0-based 0 2 4)
  const a = voiceChord(C_MAJOR, [0, 2, 4], rows);
  assert.deepEqual(a.pitches, [48, 60, 67, 76], "the root twice (doubling), the fifth, the third an octave up");
  assert.deepEqual(a.rowPitch, [48, 60, 67, 76, -1]);
  // the same voicing on a seventh chord: the seventh is not listed, so it is silent
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4, 6], rows).pitches, [48, 60, 67, 76]);
  // a place that the voicing lists but the chord does not have is silent
  assert.deepEqual(voiceChord(C_MAJOR, [0], rows).pitches, [48, 60]);
  // no scale: nothing
  assert.deepEqual(voiceChord([], [0, 2, 4], rows).pitches, []);
});

test("voice: a place beyond the scale is its own place (the ninth is the place 9: the second an octave up)", () => {
  const ninth = voiceChord(C_MAJOR, [0, 8], [{ pos: 0, oct: 0 }, { pos: 8, oct: 0 }, { pos: 1, oct: 0 }]);
  assert.deepEqual(ninth.pitches, [60, 74], "the ninth is D5; the second (place 2) is not in the chord");
  // in a scale of five notes (a pentatonic scale) the place 8 is the third note an octave up
  assert.deepEqual(voiceChord([60, 62, 64, 67, 69], [7], [{ pos: 7, oct: 0 }]).pitches, [76]);
});

test("voice: a new voicing puts a chord in close position from the tonic, as Harmony does", () => {
  const t = defaultVoiceTables();
  const rows = Array.from({ length: VOICE_ROWS }, (_x, r) => ({ pos: t.vpos[r], oct: t.voct[r] }));
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4, 6, 8], rows).pitches, [60, 64, 67, 71, 74]);
});

test("voice: the rows are edited in the chain: a place and an octave of a row of a slot", () => {
  let c = addModule(emptyChain(), "voice", 0);
  const id = c.modules[0].id;
  c = setVoiceRow(c, id, "vpos", 3, 0, 4);
  c = setVoiceRow(c, id, "voct", 3, 0, -2);
  assert.deepEqual(voicingRows(c.modules[0], 3)[0], { pos: 4, oct: -2 });
  assert.deepEqual(voicingRows(c.modules[0], 0)[0], { pos: 0, oct: 0 }, "another slot is as it was");
  assert.equal(setVoiceRow(c, id, "vpos", 16, 0, 1), c, "no such slot");
  assert.equal(voicingRows(setVoiceRow(c, id, "voct", 3, 0, 99).modules[0], 3)[0].oct, 4, "the octave stays in its range");
});

test("voice: Harmony's scale and chord positions go in, the voiced chord comes out; a cable on `voicing` selects the slot", () => {
  let c = addModule(addModule(emptyChain(), "harmony", 0), "voice", 1);
  const [h, v] = c.modules.map((m) => m.id);
  c = setHarmonyChord(c, h, 0, realize({ name: "maj7", voicing: [0, 4, 7, 11] }, [0, 2, 4, 5, 7, 9, 11])!);
  c = setConn(c, v, { slot: "scale" }, { module: h, out: "child scale" });
  c = setConn(c, v, { slot: "chord pos" }, { module: h, out: "chord positions" });
  // the slot 2 voices the root low and the fifth, the third and seventh above
  const id = v;
  for (const [row, pos, oct] of [[0, 0, -1], [1, 4, 0], [2, 2, 1], [3, 6, 1]] as const) {
    c = setVoiceRow(setVoiceRow(c, id, "vpos", 1, row, pos), id, "voct", 1, row, oct);
  }
  for (let r = 4; r < 16; r++) c = setVoiceRow(c, id, "vpos", 1, r, -1);
  const run = (cc: typeof c): number[] => {
    const live = new LivePath();
    const route = liveRouteOf(cc)!;
    live.restart(route);
    live.frame(route);
    live.frame(route);
    return (live.liveContext().stream?.read(handleOf(`${id}.chord`)) ?? []).map(noteOf);
  };
  // slot 1 (the new voicing): close position from the tonic
  assert.deepEqual(run(c), [60, 64, 67, 71]);
  // the knob selects the slot 2
  assert.deepEqual(run(setKnob(c, v, "slot", 2)), [48, 67, 76, 83]);
});

const triad = [{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }];

test("voice: `gates` carries one high value for each pitch of the chord (not one for each row)", async () => {
  const { SIGNAL_MAX } = await import("../../src/platform/signal.ts");
  let c = addModule(addModule(emptyChain(), "harmony", 0), "voice", 1);
  const h = "harmony";
  const v = "voice";
  c = setConn(c, v, { slot: "scale" }, { module: h, out: "child scale" });
  c = setConn(c, v, { slot: "chord pos" }, { module: h, out: "chord positions" });
  const out = (cc: typeof c): { chord: readonly number[]; gates: readonly number[] } => {
    const live = new LivePath();
    const route = liveRouteOf(cc)!;
    live.restart(route);
    live.frame(route);
    live.frame(route);
    const values = live.liveContext().stream?.record() ?? {};
    return { chord: (values[`${v}.chord`] ?? []).map(noteOf), gates: values[`${v}.gates`] ?? [] };
  };
  // the start chord of Harmony is a triad: three notes, three gates, each high
  const a = out(c);
  assert.deepEqual(a.chord, [60, 64, 67]);
  assert.deepEqual(a.gates, [SIGNAL_MAX, SIGNAL_MAX, SIGNAL_MAX]);
  // a voicing that gives one pitch from two rows is one voice: the gates follow the pitches, not the rows
  let d = c;
  for (const [row, pos] of [[0, 0], [1, 0], [2, 2], [3, 4]] as const) d = setVoiceRow(d, v, "vpos", 0, row, pos);
  for (let r = 4; r < 16; r++) d = setVoiceRow(d, v, "vpos", 0, r, -1);
  const b = out(d);
  assert.deepEqual(b.chord, [60, 64, 67], "the root comes from two rows but is one pitch");
  assert.equal(b.gates.length, b.chord.length);
});

test("voice: the inversion lifts the lowest note above the highest (or lowers the highest below the lowest); the range holds every note near its home", () => {
  const inv = (n: number, range = 1): number[] => voiceChord(C_MAJOR, [0, 2, 4], triad, { inversion: n, range }).pitches;
  assert.deepEqual(inv(0), [60, 64, 67]);
  assert.deepEqual(inv(1), [64, 67, 72]);
  assert.deepEqual(inv(2), [67, 72, 76]);
  assert.deepEqual(inv(3), [72, 76, 79], "as many inversions as notes: all an octave up");
  assert.deepEqual(inv(4), [72, 76, 79], "one more: the lowest would go a second octave up, the range holds it");
  assert.deepEqual(inv(4, 0), [76, 79, 84], "with the range off it goes on");
  assert.deepEqual(inv(-1), [55, 60, 64], "negative: the highest note goes below the lowest");
});

test("voice: the spread ranks the notes from the top: drop 2, drop 3, open", () => {
  const seventh = [0, 2, 4, 6].map((pos) => ({ pos, oct: 0 }));
  const sp = (n: number): number[] => voiceChord(C_MAJOR, [0, 2, 4, 6], seventh, { spread: n }).pitches;
  assert.deepEqual(sp(0), [60, 64, 67, 71]);
  assert.deepEqual(sp(1), [55, 60, 64, 71], "drop 2: the second from the top (G) goes down");
  assert.deepEqual(sp(2), [52, 60, 67, 71], "drop 3: the third from the top (E) goes down");
  assert.deepEqual(sp(3), [48, 55, 64, 71], "open: the second and the fourth from the top go down");
  // a chord with too few notes is not changed
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2], triad, { spread: 2 }).pitches, [60, 64]);
});

test("voice: only the note that went too far is moved back: a deep bass note stays low, the others are not touched", () => {
  // the root at the octave -2 (C2), the third and fifth at 0; an inversion lifts the root above the others (to C5: three octaves)
  const rows = [{ pos: 0, oct: -2 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }];
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], rows, { inversion: 1, range: 0 }).pitches, [64, 67, 72], "off: the root goes to C5 (the lowest note moves above the highest)");
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], rows, { inversion: 1, range: 1 }).pitches, [48, 64, 67], "range 1: the root is held one octave from home (C3), the third and fifth stay");
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], rows, { inversion: 1, range: 3 }).pitches, [64, 67, 72]);
});

test("voice: octaves nearest: each chord place sounds once, in the octave of its rows nearest to the center", () => {
  const rows = [-1, 0, 1].flatMap((oct) => [0, 2, 4].map((pos) => ({ pos, oct })));
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], rows, { octaves: "all" }).pitches, [48, 52, 55, 60, 64, 67, 72, 76, 79]);
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], rows, { octaves: "nearest", center: 67 }).pitches, [64, 67, 72], "a close voicing round G4");
  assert.deepEqual(voiceChord(C_MAJOR, [0], rows, { octaves: "nearest", center: 66 }).pitches, [60], "a tie goes to the lower note (60 and 72 are both 6 away)");
  // the rows of a place that is not in the chord are not candidates
  assert.deepEqual(voiceChord(C_MAJOR, [0, 4], rows, { octaves: "nearest", center: 67 }).pitches, [67, 72]);
});

test("voice: the controls reach the live node: the knobs, the choice and the center", () => {
  let c = addModule(addModule(emptyChain(), "harmony", 0), "voice", 1);
  const [h, v] = c.modules.map((m) => m.id);
  c = setConn(c, v, { slot: "scale" }, { module: h, out: "child scale" });
  c = setConn(c, v, { slot: "chord pos" }, { module: h, out: "chord positions" });
  c = setConn(c, v, { slot: "center" }, { module: h, out: "center" });
  const run = (cc: typeof c): number[] => {
    const live = new LivePath();
    const route = liveRouteOf(cc)!;
    live.restart(route);
    live.frame(route);
    live.frame(route);
    return (live.liveContext().stream?.read(handleOf(`${v}.chord`)) ?? []).map(noteOf);
  };
  assert.deepEqual(run(c), [60, 64, 67]);
  assert.deepEqual(run(setKnob(c, v, "inversion", 1)), [64, 67, 72]);
  assert.deepEqual(run(setKnob(c, v, "range", 0)), [60, 64, 67]);
});

const closeRows = [0, 1, 2, 3, 4, 5, 6].map((pos) => ({ pos, oct: 0 }));

test("voice: voice leading picks the inversion that moves the least from the previous chord (C to G: the G chord with B in the bass, G is held)", () => {
  const g = [4, 6, 1];
  // without leading: the G chord in close position from the tonic: D G B
  assert.deepEqual(voiceChord(C_MAJOR, g, closeRows).pitches, [62, 67, 71]);
  // with leading, after C E G: B D G (G held, C goes to B, E to D)
  assert.deepEqual(voiceChord(C_MAJOR, g, closeRows, { lead: true, previous: [60, 64, 67] }).pitches, [59, 62, 67]);
  // the first chord has nothing before it: it is not inverted
  assert.deepEqual(voiceChord(C_MAJOR, g, closeRows, { lead: true, previous: [] }).pitches, [62, 67, 71]);
  // leading and the inversion are one or the other: the knob is not used while leading is on
  assert.deepEqual(voiceChord(C_MAJOR, g, closeRows, { lead: true, previous: [60, 64, 67], inversion: 3 }).pitches, [59, 62, 67]);
  assert.deepEqual(voiceChord(C_MAJOR, g, closeRows, { lead: false, previous: [60, 64, 67], inversion: 0 }).pitches, [62, 67, 71]);
});

test("voice: a chord that is already as near as it gets is not inverted; the spread and the range are part of what is compared", () => {
  // the same chord again: every note is held
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], closeRows, { lead: true, previous: [60, 64, 67] }).pitches, [60, 64, 67]);
  // the range 1 keeps every note within an octave of its home, so a long way round is not taken
  const far = voiceChord(C_MAJOR, [0, 2, 4], closeRows, { lead: true, previous: [84, 88, 91] }).pitches;
  assert.deepEqual(far, [72, 76, 79], "the whole chord an octave up at most (the range holds it)");
  assert.deepEqual(voiceChord(C_MAJOR, [0, 2, 4], closeRows, { lead: true, previous: [84, 88, 91], range: 0 }).pitches.length, 3);
});

test("voice: the live node leads from the chord that came out before; an empty chord leaves the memory as it was", () => {
  const build = (notes: { pos: number; oct: number }[]) => {
    let c = addModule(addModule(emptyChain(), "harmony", 0), "voice", 1);
    const [h, v] = c.modules.map((m) => m.id);
    c = setHarmonyChord(c, h, 0, notes);
    c = setConn(c, v, { slot: "scale" }, { module: h, out: "child scale" });
    c = setConn(c, v, { slot: "chord pos" }, { module: h, out: "chord positions" });
    c = setChoice(c, v, "lead", 1);
    return { c, v };
  };
  const first = build([{ pos: 0, oct: 0 }, { pos: 2, oct: 0 }, { pos: 4, oct: 0 }]);
  const live = new LivePath();
  let route = liveRouteOf(first.c)!;
  live.restart(route);
  live.frame(route);
  live.frame(route);
  const out = (): number[] => (live.liveContext().stream?.read(handleOf(`${first.v}.chord`)) ?? []).map(noteOf);
  assert.deepEqual(out(), [60, 64, 67], "the first chord is not inverted");
  route = liveRouteOf(build([{ pos: 4, oct: 0 }, { pos: 6, oct: 0 }, { pos: 1, oct: 0 }]).c)!;
  live.frame(route);
  assert.deepEqual(out(), [59, 62, 67], "the G chord follows the C chord with the least movement");
  live.frame(route);
  assert.deepEqual(out(), [59, 62, 67], "and stays there while the chord is the same");
});
