import { test } from "node:test";
import assert from "node:assert/strict";
import { createState, euclidSteps } from "../../src/modules/turing/core.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { loopSaves } from "./loops-of.ts";

// the Euclidean pattern of `hits` over the steps (the loop, or the selected steps in order), from the first; a hit is the lane's high, a rest its low
const lane = (n: number) => {
  const st = createState(1);
  st.lanes[0].length = n;
  st.lanes[0].steps = new Array(n).fill(5);
  return st;
};
const pattern = (steps: number[], hi: number) => steps.map((v) => (v === hi ? "x" : ".")).join("");

test("euclidean: 3 hits in 8 steps is x..x..x., 4 in 16 a hit every 4, the first step a hit", () => {
  const st = lane(8);
  euclidSteps(st, 0, undefined, 3, 0, 100);
  assert.equal(pattern(st.lanes[0].steps, 100), "x..x..x.");
  assert.ok(st.lanes[0].steps.every((v) => v === 0 || v === 100), "a rest is the low");
  const s16 = lane(16);
  euclidSteps(s16, 0, undefined, 4, 0, 100);
  assert.equal(pattern(s16.lanes[0].steps, 100), "x...x...x...x...");
});

test("euclidean: on selected steps the selection is the length, from its first step; the others stay", () => {
  const st = lane(8);
  euclidSteps(st, 0, [2, 3, 4, 5], 2, 0, 100);
  assert.deepEqual(st.lanes[0].steps, [5, 5, 100, 0, 100, 0, 5, 5]);
});

test("euclidean: more hits than steps is all hits, 0 hits all rests", () => {
  const a = lane(4);
  euclidSteps(a, 0, undefined, 9, 0, 100);
  assert.equal(pattern(a.lanes[0].steps, 100), "xxxx");
  const b = lane(4);
  euclidSteps(b, 0, undefined, 0, 0, 100);
  assert.deepEqual(b.lanes[0].steps, [0, 0, 0, 0]);
});

test("euclidean, live: the command fills the lanes marked edit with their own high and low; a kept step of a Turing is passed by", () => {
  let c = addModule(emptyChain(), "turing", 0);
  c = setKnob(c, "turing", "length", 8);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  live.frame(route);
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 77 } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 1, on: true } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "euclid", hits: 3 } });
  const steps = loopSaves(live, ["turing"]).turing.lanes[0].slice(0, 8);
  assert.equal(steps[1], 77, "kept");
  assert.equal(steps[0], 16383, "a hit is the lane's high (full range here)");
  assert.equal(steps[2], 0, "a rest its low");
});
