// A lane's loop: `main` reads the step at the module's head (it starts again with the main loop); `free` runs over its own length with every step of the head and
// does not start again at the main loop's end: polyrhythms. A free lane comes back in line with the head on a reset, when a slot lands and on a jump of the head.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import type { TuringState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;

/** A Sequencer with a main loop of 4 (lane 1) and lane 2 of 3 steps, `free` or `main`; knobs modules stand for the cables step, mem and reset. */
function rig(free: boolean, from = 0, to = 0, laneLength = 3) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 3; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 3);
  const [kStep, kMem, kReset, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "reset" }, { module: kReset, out });
  c = setKnob(c, sq, "length", 4);
  c = setTuringTable(c, sq, "length", 1, laneLength);
  if (free) c = setTuringTable(c, sq, "freeloop", 1, 1);
  c = setTuringTable(setTuringTable(c, sq, "loopfrom", 1, from), sq, "loopto", 1, to);
  // a new number on `mem` lands at the main loop's end
  c = setChoice(c, sq, "slotchange", 2);
  const st: TuringState = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  let reset = false;
  const run = (): void => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [H], [`${kMem}.${out}`]: [mem], [`${kReset}.${out}`]: [reset ? H : 0] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0 })) };
    sequencerNode(c, 3).eval(ctx, writeTo(() => undefined));
  };
  const at = (): number => ((runtimes.get(sq)?.view?.() ?? {}) as { at?: number[] }).at?.[1] ?? -1;
  /** The step lane 2 reads at each of `n` steps of the head. */
  const play = (n: number): number[] => Array.from({ length: n }, () => { run(); return at(); });
  return { st, play, mem: (n: number) => { mem = n; }, reset: (on: boolean) => { reset = on; } };
}

test("a main lane starts again with the main loop", () => {
  assert.deepEqual(rig(false).play(8), [0, 1, 2, 0, 0, 1, 2, 0]);
});

// a lane set to `main` length always plays the main loop: a `lane` loop it kept from before is not played
test("a main-length lane plays the main loop, even with its loop set to lane", () => {
  assert.deepEqual(rig(true, 2, 3, 0).play(8), [0, 1, 2, 3, 0, 1, 2, 3]);
});

test("a free lane runs over its own length across the main loop's end", () => {
  assert.deepEqual(rig(true).play(8), [0, 1, 2, 0, 1, 2, 0, 1]);
});

test("a free lane starts again on a reset", () => {
  const r = rig(true);
  r.play(5);
  r.reset(true);
  const [first] = r.play(1);
  r.reset(false);
  assert.equal(first, 0);
  assert.deepEqual(r.play(2), [1, 2]);
});

test("a free lane starts again when a new slot lands at the main loop's end", () => {
  const r = rig(true);
  r.play(3);
  r.mem(2);
  // the head ends the pass after its 4th step; the new slot lands on the 1
  assert.deepEqual(r.play(5), [0, 0, 1, 2, 0]);
});

// a lane loop with steps of its own: lane 2 is 3 steps long
test("a lane loop over steps 2 to 3 runs round them across the main loop's end", () => {
  assert.deepEqual(rig(true, 2, 3).play(7), [1, 2, 1, 2, 1, 2, 1]);
});

test("a lane loop from step 2 to the end", () => {
  assert.deepEqual(rig(true, 2, 0).play(5), [1, 2, 1, 2, 1]);
});

test("a lane loop goes back to its start on a reset", () => {
  const r = rig(true, 2, 3);
  r.play(3);
  r.reset(true);
  const [first] = r.play(1);
  r.reset(false);
  assert.equal(first, 1);
  assert.deepEqual(r.play(2), [2, 1]);
});

test("a main lane does not take the steps of a lane loop", () => {
  assert.deepEqual(rig(false, 2, 3).play(4), [0, 1, 2, 0]);
});
