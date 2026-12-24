// Sequencer `next n` and `left`: the value of each lane at the next step, the step events to the next advance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { headAhead, lanesAhead } from "../../src/modules/sequencer/ahead.ts";
import { laneLoopStep } from "../../src/modules/head/core.ts";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_LEGATO, CUE_RESTART } from "../../src/modules/sequencer/core.ts";
import { CONDITION_FORMAT, setTuringTable } from "../../src/modules/turing/ops.ts";
import { STEP_SELECT, encodeCondition } from "../../src/modules/sequencer/conditions.ts";

const main = { len: 4, free: false, from: 0, to: 0 };
const h = (pos: number, over = {}) => ({ pos, lo: 0, hi: 3, oneShot: false, fresh: false, ...over });

test("lanesAhead: forward wrap, one-shot holds, a fresh head does not move on its first step, a free lane runs its own loop", () => {
  assert.deepEqual(lanesAhead(1, h(3), [main], []), [0]);
  assert.deepEqual(lanesAhead(1, h(3, { oneShot: true }), [main], []), [3]);
  assert.deepEqual(lanesAhead(1, h(0, { fresh: true }), [main], []), [0]);
  assert.deepEqual(lanesAhead(2, h(0, { hi: 7 }), [{ len: 3, free: true, from: 0, to: 0 }], [2]), [laneLoopStep(3, 0, 0, 4)]);
  assert.deepEqual(lanesAhead(0, h(6, { hi: 7 }), [{ len: 4, free: false, from: 0, to: 0 }], []), [2], "a shorter main lane reads the head's step modulo its length");
  assert.equal(headAhead(1, h(2, { lo: 2, hi: 5 })), 3);
  assert.equal(headAhead(4, h(2, { lo: 2, hi: 5 })), 2);
});

/** A Sequencer of 8 steps with 2 lanes; knobs drive step, mem and sync 1; the outputs of each evaluation are kept. */
function rig(opts: { div?: number; change?: number; cueat?: number; cond?: boolean } = {}) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 3; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 3);
  const [kStep, kMem, kSync, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kSync, out });
  c = setKnob(c, sq, "length", 8);
  if (opts.div) c = setKnob(c, sq, "div", opts.div);
  if (opts.cond) c = setTuringTable(c, sq, "fmt", 1, CONDITION_FORMAT);
  c = setChoice(setChoice(c, sq, "slotchange", opts.change ?? CUE_RESTART), sq, "cueat", opts.cueat ?? 0);
  const st = createState(2);
  // slot 1 (index 0): lane 1 = 10 + step, lane 2 = 20 + step; slot 2 (index 1): 100 + step, 200 + step
  st.lanes[0].steps = Array.from({ length: 8 }, (_x, k) => 10 + k);
  st.lanes[1].steps = Array.from({ length: 8 }, (_x, k) => 20 + k);
  // (a condition lane: step 1 plays on the first of two passes only; the other steps have none: they play)
  if (opts.cond) st.lanes[1].steps = Array.from({ length: 8 }, (_x, k) => (k === 0 ? encodeCondition({ kind: STEP_SELECT, length: 2, passes: 1 }) : 0));
  st.memory[0] = [st.lanes[0].steps.slice(), st.lanes[1].steps.slice()];
  st.memory[1] = [Array.from({ length: 8 }, (_x, k) => 100 + k), Array.from({ length: 8 }, (_x, k) => 200 + k)];
  st.filled[0] = st.filled[1] = true;
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  let n = 0;
  const run = (): Record<string, readonly number[]> => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [16383], [`${kMem}.${out}`]: [mem], [`${kSync}.${out}`]: [n % 4 === 0 ? 16383 : 0] };
    n++;
    const got: Record<string, readonly number[]> = {};
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 3).eval(ctx, writeTo((o, v) => { got[o] = [...v]; }));
    return got;
  };
  return { run, mem: (k: number) => { mem = k; }, st };
}

test("next 0 equals the following step's group 0, over the loop's wrap", () => {
  const r = rig();
  const outs = Array.from({ length: 12 }, () => r.run());
  for (let k = 0; k < 11; k++) assert.deepEqual(outs[k]["next 0"], outs[k + 1]["group 0"], `step ${k}`);
});

test("next shows the cued slot's first step when a cue restart lands at the loop end", () => {
  const r = rig({ change: CUE_RESTART });
  const outs: Record<string, readonly number[]>[] = [];
  for (let k = 0; k < 10; k++) {
    if (k === 3) r.mem(2);
    outs.push(r.run());
  }
  // (the loop end: the step after step 7 is slot 2's first step)
  assert.deepEqual(outs[7]["next 0"], [100, 200]);
  assert.deepEqual(outs[8]["group 0"], [100, 200]);
});

test("next on cue legato at a sync shows the new slot at the head's next place, one advance before it lands", () => {
  const r = rig({ change: CUE_LEGATO, cueat: 2 });
  const outs: Record<string, readonly number[]>[] = [];
  for (let k = 0; k < 13; k++) {
    if (k === 9) r.mem(2);
    outs.push(r.run());
  }
  // (the sync rises at the evaluations 0, 4, 8, 12; the head is on step k mod 8 at evaluation k; asked at 9, slot 2 lands at 12 on step 4)
  assert.deepEqual(outs[10]["next 0"], [13, 23], "two advances before: slot 1's step 3");
  assert.deepEqual(outs[11]["next 0"], [104, 204], "one advance before: slot 2's step 4");
  assert.deepEqual(outs[12]["group 0"], [104, 204]);
});

test("a condition lane's next is worked out for the next pass: step select 1:2 is false on the wrap into pass 2", () => {
  const r = rig({ cond: true });
  const outs = Array.from({ length: 18 }, () => r.run());
  assert.equal(outs[0]["group 0"][1], 16383, "pass 1, step 1: plays");
  assert.equal(outs[7]["next 0"][1], 0, "the wrap into pass 2: step 1 does not play");
  assert.equal(outs[8]["group 0"][1], 0);
  assert.equal(outs[15]["next 0"][1], 16383, "the wrap into pass 3");
  for (let k = 0; k < 17; k++) assert.deepEqual(outs[k]["next 0"], outs[k + 1]["group 0"], `step ${k}`);
});

test("left counts the step events to the next advance: div 1 always 1; div 4 counts down 4..1", () => {
  const one = rig();
  assert.deepEqual(Array.from({ length: 4 }, () => one.run()["left"]), [[1], [1], [1], [1]]);
  const four = rig({ div: 4 });
  const left = Array.from({ length: 9 }, () => four.run()["left"][0]);
  assert.deepEqual(left, [4, 3, 2, 1, 4, 3, 2, 1, 4]);
});
