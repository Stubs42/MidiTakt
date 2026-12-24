import { test } from "node:test";
import assert from "node:assert/strict";
import { LANES_MAX, SLOTS, STEPS_MAX, VALUE_MAX, createState, clearLane, load, slotHoldsSteps, randomizeLane, recall, reset, setLaneCount, setLength, shift, step, store, rubberBandSteps, planStepSlide, applyStepSlide, editLaneClipboard } from "../../src/modules/turing/core.ts";
import type { StepInput, TuringState } from "../../src/modules/turing/core.ts";

const inputOf = (lanes: number, over: Partial<StepInput> = {}): StepInput => ({
  mutate: 0, balance: 1, low: 0, high: VALUE_MAX,
  locked: new Array(lanes).fill(false), ext: new Array(lanes).fill(null), extOn: false,
  rnd: new Array(lanes).fill(false), clr: new Array(lanes).fill(false), rec: new Array(lanes).fill(false),
  ...over,
});

/** Run n steps and return the values the first lane gave. */
function run(state: TuringState, inp: StepInput, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(step(state, inp).cv[0]);
  return out;
}

test("a new state has lanes with loops of 16 steps and empty memory; the lane count follows the module (up to the limit)", () => {
  const s = createState(3);
  assert.equal(s.lanes.length, 3);
  assert.ok(s.lanes.every((l) => l.length === 16 && l.steps.length === STEPS_MAX && l.head === 0));
  assert.equal(s.memory.length, SLOTS);
  assert.ok(s.memory.every((m) => m === null));
  setLaneCount(s, 5);
  assert.equal(s.lanes.length, 5);
  setLaneCount(s, 2);
  assert.equal(s.lanes.length, 2);
  setLaneCount(s, 99);
  assert.equal(s.lanes.length, LANES_MAX);
});

test("without mutation nothing changes and the loop plays round: the head moves on, except on the first step after a reset", () => {
  const s = createState(1);
  s.lanes[0].steps.splice(0, 4, 10, 20, 30, 40);
  setLength(s, 0, 4);
  reset(s);
  assert.deepEqual(run(s, inputOf(1), 9), [10, 20, 30, 40, 10, 20, 30, 40, 10], "the first step plays head 0");
  reset(s);
  assert.deepEqual(run(s, inputOf(1), 2), [10, 20], "a reset starts the loop again, the loop itself stays");
});

test("every lane has a loop length of its own", () => {
  const s = createState(2);
  s.lanes[0].steps.splice(0, 3, 1, 2, 3);
  s.lanes[1].steps.splice(0, 2, 7, 8);
  setLength(s, 0, 3);
  setLength(s, 1, 2);
  reset(s);
  const seen: number[][] = [];
  for (let i = 0; i < 6; i++) seen.push(step(s, inputOf(2)).cv);
  assert.deepEqual(seen.map((c) => c[0]), [1, 2, 3, 1, 2, 3]);
  assert.deepEqual(seen.map((c) => c[1]), [7, 8, 7, 8, 7, 8]);
  // a shorter length keeps the head inside the loop
  s.lanes[0].head = 2;
  setLength(s, 0, 2);
  assert.equal(s.lanes[0].head, 0);
  setLength(s, 0, 1000);
  assert.equal(s.lanes[0].length, STEPS_MAX);
  setLength(s, 0, 0);
  assert.equal(s.lanes[0].length, 1);
});

test("with mutate 1 and balance 1 every step becomes a random value between low and high", () => {
  const s = createState(1);
  setLength(s, 0, 8);
  reset(s);
  const vals = run(s, inputOf(1, { mutate: 1, balance: 1, low: 1000, high: 2000 }), 40);
  assert.ok(vals.every((v) => v >= 1000 && v <= 2000), vals.join());
  assert.ok(new Set(vals).size > 8, "and they differ");
});

test("Turing is free: nothing repeats by itself, a given source of chance makes a run testable", () => {
  const evolve = (random?: () => number): number[] => {
    const s = createState(1);
    setLength(s, 0, 8);
    reset(s);
    const out: number[] = [];
    for (let i = 0; i < 60; i++) out.push(...step(s, inputOf(1, { mutate: 0.5, balance: 1, random })).cv);
    return out;
  };
  assert.notDeepEqual(evolve(), evolve(), "two runs differ");
  const fixed = (): (() => number) => { let n = 0; return () => ((n++ * 0.6180339) % 1); };
  assert.deepEqual(evolve(fixed()), evolve(fixed()));
});

test("a locked lane is not changed by the replacements of chance, the other lanes are; the edit actions still work on it", () => {
  const s = createState(2);
  s.lanes[0].steps.splice(0, 2, 111, 222);
  s.lanes[1].steps.splice(0, 2, 111, 222);
  setLength(s, 0, 2);
  setLength(s, 1, 2);
  reset(s);
  const inp = inputOf(2, { mutate: 1, balance: 1, locked: [true, false] });
  for (let i = 0; i < 6; i++) step(s, inp);
  assert.deepEqual(s.lanes[0].steps.slice(0, 2), [111, 222]);
  assert.notDeepEqual(s.lanes[1].steps.slice(0, 2), [111, 222]);
  reset(s);
  step(s, inputOf(2, { locked: [true, true], clr: [true, false], low: 5 }));
  assert.equal(s.lanes[0].steps[0], 5, "clear works on a locked lane");
});

test("edit actions: clear sets the step to low, randomize forces a random value, record copies the external source", () => {
  const s = createState(1);
  s.lanes[0].steps.splice(0, 3, 500, 600, 700);
  setLength(s, 0, 3);
  reset(s);
  step(s, inputOf(1, { clr: [true], low: 40 }));
  assert.equal(s.lanes[0].steps[0], 40);
  const ev = step(s, inputOf(1, { rnd: [true], low: 100, high: 200 }));
  assert.ok(s.lanes[0].steps[1] >= 100 && s.lanes[0].steps[1] <= 200 && ev.events[0] === "random");
  step(s, inputOf(1, { rec: [true], extOn: true, ext: [9999] }));
  assert.equal(s.lanes[0].steps[2], 9999);
  // recording takes the input whatever the source is (the lane runs with 0 % lock, 0 % random and the input as source); without an input it does nothing
  reset(s);
  step(s, inputOf(1, { rec: [true], extOn: false, ext: [123] }));
  assert.equal(s.lanes[0].steps[0], 123);
  reset(s);
  step(s, inputOf(1, { rec: [true], extOn: false, ext: [null] }));
  assert.equal(s.lanes[0].steps[0], 123);
});

test("shift moves the loop one step left or right and round the end, only inside its length", () => {
  const s = createState(1);
  s.lanes[0].steps.splice(0, 4, 1, 2, 3, 4);
  s.lanes[0].steps[4] = 99;
  setLength(s, 0, 4);
  shift(s, 0, 1);
  assert.deepEqual(s.lanes[0].steps.slice(0, 5), [4, 1, 2, 3, 99]);
  shift(s, 0, -1);
  shift(s, 0, -1);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [2, 3, 4, 1]);
});

test("memory: store keeps the loops and makes the slot the source; recall only makes a slot the source (the lanes morph to it); load copies it into all lanes, locked ones too", () => {
  const s = createState(1);
  s.lanes[0].steps.splice(0, 4, 10, 20, 30, 40);
  setLength(s, 0, 4);
  store(s, 2);
  assert.equal(s.active, 2);
  s.lanes[0].steps.splice(0, 4, 1, 2, 3, 4);
  store(s, 5);
  assert.deepEqual(s.memory[2]![0].slice(0, 4), [10, 20, 30, 40]);
  assert.deepEqual(s.memory[5]![0].slice(0, 4), [1, 2, 3, 4]);
  // recall of slot 2: it becomes the source, nothing is copied
  recall(s, 2);
  assert.equal(s.active, 2);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [1, 2, 3, 4]);
  // with mutate 1 and balance 0 every step is replaced from the source: the loop morphs into slot 2 within one round
  reset(s);
  run(s, inputOf(1, { mutate: 1, balance: 0 }), 4);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [10, 20, 30, 40]);
  // a locked lane does not morph
  s.lanes[0].steps.splice(0, 4, 5, 5, 5, 5);
  reset(s);
  run(s, inputOf(1, { mutate: 1, balance: 0, locked: [true] }), 4);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [5, 5, 5, 5]);
  // load copies the slot into the lane, locked or not
  assert.equal(load(s, 5), true);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [1, 2, 3, 4]);
  // a slot nobody stored into holds zeros and is loaded like any other
  assert.equal(load(s, 9), true);
  assert.deepEqual(s.lanes[0].steps.slice(0, 4), [0, 0, 0, 0]);
  assert.equal(s.active, 9);
  assert.equal(slotHoldsSteps(s, 9), false);
  assert.equal(slotHoldsSteps(s, 5), true, "a slot with a step that is not 0");
});

test("randomize and clear of a whole lane at once", () => {
  const s = createState(1);
  setLength(s, 0, 4);
  s.lanes[0].steps[4] = 77;
  randomizeLane(s, 0, 100, 200);
  assert.ok(s.lanes[0].steps.slice(0, 4).every((v) => v >= 100 && v <= 200));
  assert.equal(s.lanes[0].steps[4], 77, "only inside the loop");
  clearLane(s, 0, 30);
  assert.deepEqual(s.lanes[0].steps.slice(0, 5), [30, 30, 30, 30, 77]);
});

test("replacement from the external source: the step takes the value of the input of its lane", () => {
  const s = createState(2);
  setLength(s, 0, 2);
  setLength(s, 1, 2);
  reset(s);
  const res = step(s, inputOf(2, { mutate: 1, balance: 0, extOn: true, ext: [321, null] }));
  assert.equal(res.cv[0], 321);
  assert.equal(res.events[0], "source");
  assert.equal(res.cv[1], 0, "a lane whose input is not connected keeps its step");
  assert.equal(res.events[1], "same");

  // with a memory slot, the lane whose input is not connected draws from the slot
  const m = createState(2);
  setLength(m, 0, 2);
  setLength(m, 1, 2);
  m.lanes[1].steps.splice(0, 2, 77, 88);
  store(m, 1);
  m.lanes[1].steps.splice(0, 2, 0, 0);
  reset(m);
  const r2 = step(m, inputOf(2, { mutate: 1, balance: 0, extOn: true, ext: [321, null] }));
  assert.equal(r2.cv[0], 321);
  assert.equal(r2.cv[1], 77, "an unconnected input draws from the active memory slot");
});

test("turing: the edit actions on a selection of steps that are not next to each other", async () => {
  const { createState, shiftSteps, randomizeSteps, clearSteps } = await import("../../src/modules/turing/core.ts");
  const st = createState(1);
  st.lanes[0].length = 8;
  [10, 20, 30, 40, 50, 60, 70, 80].forEach((v, i) => { st.lanes[0].steps[i] = v; });
  shiftSteps(st, 0, [1, 4, 6, 99], 1);
  assert.deepEqual(st.lanes[0].steps.slice(0, 8), [10, 70, 30, 40, 20, 60, 50, 80], "the values go one place along the selection, the others stay");
  shiftSteps(st, 0, [1, 4, 6], -1);
  assert.deepEqual(st.lanes[0].steps.slice(0, 8), [10, 20, 30, 40, 50, 60, 70, 80]);
  clearSteps(st, 0, [0, 7], 5);
  assert.deepEqual(st.lanes[0].steps.slice(0, 8), [5, 20, 30, 40, 50, 60, 70, 5]);
  randomizeSteps(st, 0, [2, 3, 9], 100, 100, () => 0.5);
  assert.deepEqual(st.lanes[0].steps.slice(0, 8), [5, 20, 100, 100, 50, 60, 70, 5], "a step outside the loop is ignored");
});

test("turing: ramp interpolates between the first and the last step", async () => {
  const { createState, rampSteps } = await import("../../src/modules/turing/core.ts");
  const st = createState(1);
  st.lanes[0].length = 5;
  [0, 7, 7, 7, 1000].forEach((v, i) => { st.lanes[0].steps[i] = v; });
  rampSteps(st, 0);
  assert.deepEqual(st.lanes[0].steps.slice(0, 5), [0, 250, 500, 750, 1000]);
  // a selection that is not in one piece: the steps in order
  [100, 5, 5, 5, 400].forEach((v, i) => { st.lanes[0].steps[i] = v; });
  rampSteps(st, 0, [0, 2, 4]);
  assert.deepEqual(st.lanes[0].steps.slice(0, 5), [100, 5, 250, 5, 400]);
});

test("turing: ramps from low to high and from high to low", async () => {
  const { createState, rampSteps } = await import("../../src/modules/turing/core.ts");
  const st = createState(1);
  st.lanes[0].length = 5;
  rampSteps(st, 0, undefined, 0, 1000);
  assert.deepEqual(st.lanes[0].steps.slice(0, 5), [0, 250, 500, 750, 1000]);
  rampSteps(st, 0, undefined, 1000, 0);
  assert.deepEqual(st.lanes[0].steps.slice(0, 5), [1000, 750, 500, 250, 0]);
  rampSteps(st, 0, [1, 3], 100, 300);
  assert.deepEqual(st.lanes[0].steps.slice(0, 5), [1000, 100, 500, 300, 0], "only the selected steps, in order");
});

test("turing: reverse and shuffle the values along the selected steps, or the whole loop", async () => {
  const { createState, reverseSteps, shuffleSteps } = await import("../../src/modules/turing/core.ts");
  const st = createState(1);
  st.lanes[0].length = 6;
  [1, 2, 3, 4, 5, 6].forEach((v, i) => { st.lanes[0].steps[i] = v; });
  reverseSteps(st, 0);
  assert.deepEqual(st.lanes[0].steps.slice(0, 6), [6, 5, 4, 3, 2, 1]);
  reverseSteps(st, 0, [0, 2, 5]);
  assert.deepEqual(st.lanes[0].steps.slice(0, 6), [1, 5, 4, 3, 2, 6], "the values of the selected steps change places, the others stay");
  const before = st.lanes[0].steps.slice(0, 6);
  shuffleSteps(st, 0, [1, 2, 3]);
  const after = st.lanes[0].steps.slice(0, 6);
  assert.deepEqual([after[0], after[4], after[5]], [before[0], before[4], before[5]]);
  assert.deepEqual(after.slice(1, 4).sort(), before.slice(1, 4).sort(), "every value stays, in another place");
  shuffleSteps(st, 0, undefined, () => 0);
  assert.equal(st.lanes[0].steps.slice(0, 6).length, 6);
});

test("turing: the lines of the grid are at every beat and every bar of 4/4, counted from the start of the loop", async () => {
  const { gridLines } = await import("../../src/modules/turing/core.ts");
  assert.deepEqual(gridLines(16, 1), [{ at: 4, bar: false }, { at: 8, bar: false }, { at: 12, bar: false }], "sixteenth notes: a beat every 4 steps; the end of the loop is no line");
  const long = gridLines(32, 1);
  assert.deepEqual(long.filter((l) => l.bar).map((l) => l.at), [16], "a bar every 16");
  assert.deepEqual(gridLines(8, 2).map((l) => l.at), [2, 4, 6], "eighth notes: a beat every 2 steps");
  assert.deepEqual(gridLines(32, 0.5).map((l) => l.at), [8, 16, 24], "32nd notes: a beat every 8 steps");
  assert.deepEqual(gridLines(4, 3).map((l) => l.at), [4 / 3, 8 / 3], "a step that is not a whole number of beats: lines between the edges");
});

test("custom lane grids parse step intervals and accent every requested interval", async () => {
  const { parseLaneGrid } = await import("../../src/modules/turing/ops.ts");
  const { laneGridLines } = await import("../../src/modules/turing/core.ts");
  assert.deepEqual(parseLaneGrid(" "), [0, 0]);
  assert.deepEqual(parseLaneGrid("4"), [4, 0]);
  assert.deepEqual(parseLaneGrid(" 4  3 "), [4, 3]);
  for (const bad of ["0", "-1", "1.5", "4 0", "4 3 2", "129"]) assert.equal(parseLaneGrid(bad), null);
  assert.deepEqual(laneGridLines(16, 0, 0), []);
  assert.deepEqual(laneGridLines(16, 4, 0), [
    { at: 4, bar: false }, { at: 8, bar: false }, { at: 12, bar: false },
  ]);
  assert.deepEqual(laneGridLines(13, 1, 4).filter((line) => line.bar).map((line) => line.at), [4, 8, 12]);
  assert.deepEqual(laneGridLines(24, 4, 3), [
    { at: 4, bar: false }, { at: 8, bar: false }, { at: 12, bar: true },
    { at: 16, bar: false }, { at: 20, bar: false },
  ]);
});

test("rubber band supports cut, wrapped and outside anchors with an independent span", () => {
  const tape = [100, 110, 120, 130, 140, 150, 160];
  const selection = [1, 2, 3, 4, 5];
  const options = { span: 4, curve: 0, boundary: 0 };
  const edit = (changes: Partial<typeof options>) => rubberBandSteps(tape, selection, 2, 160, { ...options, ...changes });
  assert.deepEqual(edit({}), [[1, 140], [2, 160], [3, 160], [4, 160], [5, 160]]);
  assert.deepEqual(edit({ boundary: 1 }), [[1, 140], [2, 160], [3, 160], [4, 160], [5, 170]]);
  assert.deepEqual(edit({ boundary: 2 }), [[1, 130], [2, 160], [3, 160], [4, 160], [5, 160]]);
  assert.deepEqual(edit({ curve: -100 }), [[2, 160]]);
  assert.deepEqual(edit({ curve: 100, span: 1 }), [[1, 160], [2, 160], [3, 160]]);
  assert.deepEqual(rubberBandSteps(tape, [1, 2, 4, 5], 5, 200, { ...options, span: 1, curve: 100, boundary: 1 }),
    [[1, 200], [4, 200], [5, 200]], "wrap uses the selected interval and skips unselected steps");
});

test("moving separated selected blocks swaps each with its own neighbor and moves locks", () => {
  const tape = { steps: [1, 2, 3, 4, 5, 6, 7, 8], locks: [0, 1, 0, 0, 0, 1, 1, 0] };
  const left = planStepSlide(8, [2, 5, 6], -1);
  applyStepSlide(tape, left);
  assert.deepEqual(left.steps, [1, 4, 5]);
  assert.deepEqual(tape.steps, [1, 3, 2, 4, 6, 7, 5, 8]);
  assert.deepEqual(tape.locks, [0, 0, 1, 0, 1, 1, 0, 0]);
  applyStepSlide(tape, planStepSlide(8, left.steps, 1));
  assert.deepEqual(tape.steps, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(tape.locks, [0, 1, 0, 0, 0, 1, 1, 0]);
});

test("moving across either edge wraps the selection and keeps the tape packed", () => {
  const tape = { steps: [1, 2, 3, 4, 5, 6, 7, 8, 99], locks: [1, 0, 0, 0, 0, 0, 0, 1, 0] };
  const left = planStepSlide(8, [0, 1, 3], -1);
  applyStepSlide(tape, left);
  assert.deepEqual(left.steps, [7, 0, 2]);
  assert.deepEqual(tape.steps, [2, 8, 4, 3, 5, 6, 7, 1, 99]);
  assert.deepEqual(tape.locks, [0, 1, 0, 0, 0, 0, 0, 1, 0]);
  applyStepSlide(tape, planStepSlide(8, left.steps, 1));
  assert.deepEqual(tape.steps, [1, 2, 3, 4, 5, 6, 7, 8, 99]);
  assert.deepEqual(tape.locks, [1, 0, 0, 0, 0, 0, 0, 1, 0]);

  const full = { steps: [1, 2, 3] };
  applyStepSlide(full, planStepSlide(3, [0, 1, 2], 1));
  assert.deepEqual(full.steps, [3, 1, 2]);
});

test("clipboard edits pack deleted steps and preserve gaps, values and locks when pasting", () => {
  const fixed = { steps: [1, 2, 3, 4, 5, 6], locks: [0, 1, 0, 1, 0, 0] };
  const remove = { kind: "delete", steps: [1, 3] } as const;
  assert.equal(editLaneClipboard(fixed, 6, true, remove, 0), 6);
  assert.deepEqual(fixed.steps, [1, 3, 5, 6, 2, 4]);
  assert.deepEqual(fixed.locks, [0, 0, 0, 0, 1, 1]);

  const dynamic = { steps: [1, 2, 3, 4, 5, 6, 0, 0], locks: [0, 1, 0, 1, 0, 0, 0, 0] };
  assert.equal(editLaneClipboard(dynamic, 6, false, remove, 0), 4);
  assert.deepEqual(dynamic.steps.slice(0, 6), [1, 3, 5, 6, 0, 0]);

  const paste = { kind: "paste", at: 1, cells: [[0, 2, 1], [2, 4, 1]] } as const;
  assert.equal(editLaneClipboard(dynamic, 4, false, paste, 0), 4);
  assert.deepEqual(dynamic.steps.slice(0, 4), [1, 2, 5, 4]);
  assert.equal(editLaneClipboard(dynamic, 4, false, { ...paste, insert: true }, 0), 7);
  assert.deepEqual(dynamic.steps.slice(0, 7), [1, 2, 0, 4, 2, 5, 4]);
  assert.deepEqual(dynamic.locks?.slice(0, 7), [0, 1, 0, 1, 1, 0, 1]);
  assert.equal(editLaneClipboard(fixed, 6, true, { ...paste, insert: true }, 0), 6);
  assert.deepEqual(fixed.steps, [1, 2, 0, 4, 3, 5]);
});

test("the y-grid measures displayed values from the range start and marks accents", async () => {
  const { defaultTables, laneYGridLines, parseLaneGrid } = await import("../../src/modules/turing/ops.ts");
  const tables = defaultTables();
  tables.fmt[0] = 1;
  tables.low[0] = 10 * 128;
  tables.high[0] = 22 * 128;
  tables.displayLow[0] = 1;
  tables.displayHigh[0] = 13;
  tables.yGridStep[0] = 3;
  tables.yGridAccent[0] = 2;
  const lines = () => laneYGridLines(tables, 0, tables.low[0], tables.high[0], 120);
  const expected = [{ at: 30, bar: false, value: 4 }, { at: 60, bar: true, value: 7 }, { at: 90, bar: false, value: 10 }];
  assert.deepEqual(lines(), expected);
  assert.deepEqual(laneYGridLines(tables, 0, tables.low[0], tables.high[0], 121), [
    { at: 30, bar: false, value: 4 }, { at: 61, bar: true, value: 7 }, { at: 91, bar: false, value: 10 },
  ]);
  [tables.displayLow[0], tables.displayHigh[0]] = [13, 1];
  assert.deepEqual(lines(), expected.map((line) => ({ ...line, value: 14 - line.value })), "a descending display range uses the same vertical spacing");
  tables.fmt[0] = 2;
  assert.deepEqual(lines(), [], "pitch keeps its own octave grid");
  assert.equal(parseLaneGrid("512 4"), null, "x-grid retains its step limit");
  assert.deepEqual(parseLaneGrid("512 4", Number.MAX_SAFE_INTEGER), [512, 4]);
});

test("a y-grid anchor offsets only the accents in displayed units", async () => {
  const { defaultTables, laneYGridLines, parseLaneYGrid } = await import("../../src/modules/turing/ops.ts");
  assert.deepEqual(parseLaneYGrid("4 2 -3"), [4, 2, -3]);
  assert.deepEqual(parseLaneYGrid("4 2 0"), [4, 2, 0]);
  assert.equal(parseLaneYGrid("4 2 3 1"), null);
  const tables = defaultTables();
  tables.low[0] = 0;
  tables.high[0] = 120;
  tables.displayLow[0] = -4;
  tables.displayHigh[0] = 8;
  tables.yGridStep[0] = 3;
  tables.yGridAccent[0] = 2;
  tables.yGridAnchor[0] = 0;
  assert.deepEqual(laneYGridLines(tables, 0, 0, 120, 120), [
    { at: 30, bar: false, value: -1 }, { at: 40, bar: true, value: 0 }, { at: 60, bar: false, value: 2 }, { at: 90, bar: false, value: 5 }, { at: 100, bar: true, value: 6 },
  ]);
  [tables.displayLow[0], tables.displayHigh[0]] = [8, -4];
  assert.deepEqual(laneYGridLines(tables, 0, 0, 120, 120).filter((line) => line.bar).map((line) => line.at), [20, 80]);
});

test("a dense 14-bit y-grid keeps visible gaps and distinguishes accents on a short lane", async () => {
  const { defaultTables, laneYGridLines } = await import("../../src/modules/turing/ops.ts");
  const tables = defaultTables();
  tables.yGridStep[0] = 20;
  tables.yGridAccent[0] = 50;
  tables.yGridAnchor[0] = 64;
  for (const height of [16, 24, 96]) {
    const lines = laneYGridLines(tables, 0, 0, 16383, height);
    assert.ok(lines.length < height - 1, `height ${height}: the grid leaves space between lines`);
    assert.ok(lines.some((line) => line.bar) && lines.some((line) => !line.bar), `height ${height}: both weights remain visible`);
  }
});

test("a rounded 7-bit y-grid line keeps the exact displayed value of its accent anchor", async () => {
  const { defaultTables, laneYGridLines } = await import("../../src/modules/turing/ops.ts");
  const tables = defaultTables();
  tables.fmt[0] = 1;
  tables.yGridStep[0] = 5;
  tables.yGridAccent[0] = 10;
  tables.yGridAnchor[0] = 100;
  const row = Math.round(100 * 128 / 16383 * 101);
  const lines = laneYGridLines(tables, 0, 0, 16383, 101);
  assert.deepEqual(lines.find((line) => line.at === row), { at: row, bar: true, value: 100 });
});

test("y-grid 10 5 100 accents 50 and 100 in a 7-bit lane", async () => {
  const { defaultTables, laneYGridLines } = await import("../../src/modules/turing/ops.ts");
  const tables = defaultTables();
  tables.fmt[0] = 1;
  tables.yGridStep[0] = 10;
  tables.yGridAccent[0] = 5;
  tables.yGridAnchor[0] = 100;
  const lines = laneYGridLines(tables, 0, 0, 16383, 101);
  assert.deepEqual(lines.filter((line) => line.bar).map((line) => line.value), [50, 100]);
  assert.deepEqual(lines.filter((line) => !line.bar).map((line) => line.value), [10, 20, 30, 40, 60, 70, 80, 90, 110, 120]);
});

test("lane grids inherit each module axis independently and blank disables the lane grid", async () => {
  const { gridSetting, parseGridSetting, setGridSetting } = await import("../../src/modules/turing/ops.ts");
  const { addModule, emptyChain } = await import("../../src/ui/strip.ts");
  let chain = addModule(emptyChain(), "sequence", 0);
  const grid = (axis: "x" | "y", lane: number) => gridSetting(chain.modules[0], axis, lane, true);
  assert.deepEqual(parseGridSetting("y", "0", true), [-1, 0]);
  assert.deepEqual(parseGridSetting("x", "", true), [0, 0]);
  assert.equal(parseGridSetting("y", "0", false), null);
  chain = setGridSetting(chain, "sequence", "x", [4, 3]);
  chain = setGridSetting(chain, "sequence", "y", [10, 5, 100]);
  assert.deepEqual(grid("x", 0), [4, 3]);
  assert.deepEqual(grid("y", 0), [10, 5, 100]);
  chain = setGridSetting(chain, "sequence", "y", [0, 0], 0);
  chain = setGridSetting(chain, "sequence", "x", [6, 2], 1);
  assert.deepEqual(grid("y", 0), [0, 0]);
  assert.deepEqual(grid("y", 1), [10, 5, 100]);
  assert.deepEqual(grid("x", 1), [6, 2]);
});

test("legacy module beat grids retain lane visibility when upgrading a project", async () => {
  const { addModule, emptyChain, upgradeChain } = await import("../../src/ui/strip.ts");
  const { gridSetting } = await import("../../src/modules/turing/ops.ts");
  const c = addModule(emptyChain(), "turing", 0);
  const { laneGrids, ...old } = c.modules[0];
  const legacy = { ...old, choices: [{ id: "grid", label: "grid", value: 2, options: ["off", "on", "lane"] }],
    tables: { ...old.tables, grid: [0, 1], gridstep: [-1, -1] } };
  const result = upgradeChain({ ...c, modules: [legacy] }).modules[0];
  assert.deepEqual(gridSetting(result, "x", 0, true), [0, 0]);
  assert.deepEqual(gridSetting(result, "x", 1, true), [-1, 0]);
  assert.ok(!result.choices?.some((choice) => choice.id === "grid"));
});
