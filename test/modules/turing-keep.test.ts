import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setKnob, liveRouteOf } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { createState, step } from "../../src/modules/turing/core.ts";
import { loopView, loopSaves } from "./loops-of.ts";

// a locked step of a Turing lane is kept: nothing automatic writes over it (chance, randomize, clear, record); by hand it is still set
const input = (more = {}) => ({ mutate: 1, balance: 1, low: 0, high: 16383, locked: [false], ext: [null], extOn: false, rnd: [false], clr: [false], rec: [false], random: () => 0.5, keepLocked: true, ...more });

/** One step of the lane onto step `k` (the head moves on first). */
const onto = (st: ReturnType<typeof createState>, k: number, more = {}): void => {
  st.lanes[0].head = (k + st.lanes[0].length - 1) % st.lanes[0].length;
  st.justReset = false;
  step(st, input(more));
};
const lane4 = () => {
  const st = createState(1);
  st.lanes[0].length = 4;
  st.lanes[0].steps = [1, 2, 3, 4];
  st.lanes[0].locks = [0, 1, 0, 0];
  return st;
};

test("turing keep, core: a locked step is not replaced by chance, nor by randomize, clear or record; a free step is", () => {
  const st = lane4();
  onto(st, 1);
  onto(st, 1, { rnd: [true] });
  onto(st, 1, { clr: [true] });
  onto(st, 1, { rec: [true], ext: [7000] });
  assert.equal(st.lanes[0].steps[1], 2);
  onto(st, 2);
  assert.notEqual(st.lanes[0].steps[2], 3, "a free step changes");
});

test("turing keep, core: a Sequence (no keepLocked) is not affected: its locks mean own value or master", () => {
  const st = lane4();
  onto(st, 1, { keepLocked: false });
  assert.notEqual(st.lanes[0].steps[1], 2);
});

function turing() {
  let c = addModule(emptyChain(), "turing", 0);
  c = setKnob(c, "turing", "length", 4);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  live.frame(route);
  [10, 20, 30, 40].forEach((value, at) => live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  const lane = () => loopSaves(live, ["turing"]).turing.lanes[0];
  return { live, route, lane };
}

test("turing keep, live: lock marks the step and leaves its value; randomize and clear of the loop pass it by; unlock lets them in again", () => {
  const { live, route, lane } = turing();
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: true } });
  assert.equal(lane()[2], 30, "locking does not change the value (no master)");
  live.nodeCommand("turing", { op: "own", cmd: { op: "clear", lane: 0 } });
  assert.equal(lane()[2], 30);
  assert.notEqual(lane()[0], 10, "the others are cleared");
  live.nodeCommand("turing", { op: "own", cmd: { op: "randomize", lane: 0 } });
  assert.equal(lane()[2], 30);
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: false } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "clear", lane: 0 } });
  assert.notEqual(lane()[2], 30);
});

test("turing keep, live: by hand a locked step is still set; shift moves it with its lock", () => {
  const { live, route, lane } = turing();
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 1, on: true } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 99 } });
  assert.equal(lane()[1], 99);
  live.nodeCommand("turing", { op: "own", cmd: { op: "shift", direction: 1, lane: 0 } });
  const view = loopView(live, "turing") as { lanes: { steps: number[]; locks?: number[] }[] };
  const at = view.lanes[0].steps.indexOf(99);
  assert.ok(at >= 0 && at !== 1, `moved: ${view.lanes[0].steps.join(",")}`);
  assert.equal(view.lanes[0].locks?.[at], 1, "the lock went with it");
});

test("turing keep, live: lock and unlock several steps at once (a selection)", () => {
  const { live, route } = turing();
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 0, on: true, steps: [0, 2, 3] } });
  const locks = () => (loopView(live, "turing") as { lanes: { locks?: number[] }[] }).lanes[0].locks?.slice(0, 4);
  assert.deepEqual(locks(), [1, 0, 1, 1]);
  live.nodeCommand("turing", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: false, steps: [2, 3] } });
  assert.deepEqual(locks(), [1, 0, 0, 0]);
});
