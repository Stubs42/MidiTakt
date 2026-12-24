// Condition lanes on the live path: the Sequencer's node turns the condition at the head into a gate,
// counting each lane's passes from entering the slot, reading `fill` and `pre` when the head steps.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { createState } from "../../src/modules/turing/core.ts";
import type { TuringState } from "../../src/modules/turing/core.ts";
import { sequencerLive, sequencerNode } from "../../src/modules/sequencer/live.ts";
import { setEdgeCell, setEdgeLength, storeEdges } from "../../src/modules/sequencer/edges.ts";
import { CONDITION_FORMAT, addGroup, addLane, setTuringTable } from "../../src/modules/turing/ops.ts";
import { encodeCondition } from "../../src/modules/sequencer/conditions.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;
const steps = (...v: number[]): number[] => [...v, ...new Array<number>(128 - v.length).fill(0)];
const C = (kind: number, length = 1, passes = 0): number => encodeCondition({ kind, length, passes });
const FILL = C(2), PRE = C(4), NPRE = C(5), FIRST = C(6), NFIRST = C(7);

/** Knobs modules standing for the cables step, mem, fill, pre, and a Sequencer with a loop of 4 whose lane 1 is a condition lane. */
function rig(over: (c: Chain) => Chain = (c) => c, cables: { pre?: boolean; pos?: boolean; setPos?: boolean } = { pre: true }) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 6; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 6);
  const [kStep, kMem, kFill, kPre, kPos, kSetPos, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "fill" }, { module: kFill, out });
  if (cables.pre) c = setConn(c, sq, { slot: "pre" }, { module: kPre, out });
  if (cables.pos) c = setConn(c, sq, { slot: "pos" }, { module: kPos, out });
  if (cables.setPos) c = setConn(c, sq, { slot: "set pos" }, { module: kSetPos, out });
  c = setKnob(c, sq, "length", 4);
  c = setTuringTable(c, sq, "fmt", 0, CONDITION_FORMAT);
  // (follow on: the head plays the editor's lanes, the test's)
  c = setChoice(c, sq, "follow", 1);
  c = over(c);
  const st: TuringState = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  let last: Record<string, readonly number[]> = {};
  let mem = 1;
  let fill = 0;
  let pre: number[] = [];
  let pos = 0;
  let setPos = false;
  const run = (step = true): void => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [step ? H : 0], [`${kMem}.${out}`]: [mem], [`${kFill}.${out}`]: [fill], [`${kPre}.${out}`]: pre, [`${kPos}.${out}`]: [pos], [`${kSetPos}.${out}`]: [setPos ? H : 0] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0 })) };
    last = {};
    sequencerNode(c, 6).eval(ctx, writeTo((o, sig) => { last[o] = sig; }));
  };
  return {
    st, run,
    chain: () => c,
    value: (lane = 1) => last[`value ${lane}`]?.[0],
    out: (name: string) => last[name],
    mem: (n: number) => { mem = n; },
    fill: (v: number) => { fill = v; },
    pre: (v: number[]) => { pre = v; },
    pos: (v: number) => { pos = v; },
    setPos: (on: boolean) => { setPos = on; },
    lanePass: () => (runtimes.get(sq) as unknown as { lanePass: number[] }).lanePass,
    view: () => (runtimes.get(sq)?.view?.() ?? {}) as { decided?: (readonly number[] | null)[] },
  };
}

test("a condition lane puts out high where the condition is true", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(0, C(1, 2, 0b01), FILL, FIRST);
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 8; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [H, H, 0, H, H, 0, 0, 0]);
});

test("each lane counts its own passes", () => {
  // the master (lane 1) is 8 steps long and plays values; lane 2 is a condition lane of 4 steps, `1:2` on its first step
  const r = rig((c) => setTuringTable(setTuringTable(setTuringTable(c, c.modules[6].id, "fmt", 0, 0), c.modules[6].id, "length", 0, 8), c.modules[6].id, "fmt", 1, CONDITION_FORMAT));
  r.st.lanes[1].steps = steps(C(1, 2, 0b01), 0, 0, 0);
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 16; i++) { r.run(); seen.push(r.value(2)); }
  assert.deepEqual([seen[0], seen[4], seen[8], seen[12]], [H, 0, H, 0], "lane passes 1, 2, 3, 4 on master steps 1, 5, 9, 13");
  assert.deepEqual(r.lanePass(), [2, 4]);
});

test("a slot switch starts every lane's count again, also for a lane in the middle of its cycle", () => {
  // immediate: the slot lands on the step the change comes with; lane 2 (3 steps under a master of 4) is in the middle of its cycle there
  const r = rig((c) => setTuringTable(setTuringTable(setChoice(c, "sequencer", "slotchange", 1), c.modules[6].id, "fmt", 1, CONDITION_FORMAT), c.modules[6].id, "length", 1, 3));
  const lanes = [steps(FIRST, FIRST, FIRST, FIRST), steps(FIRST, FIRST, FIRST)];
  r.st.lanes[0].steps = lanes[0].slice();
  r.st.lanes[1].steps = lanes[1].slice();
  r.st.memory[0] = lanes.map((l) => l.slice());
  r.st.memory[1] = lanes.map((l) => l.slice());
  const one: (number | undefined)[] = [];
  const two: (number | undefined)[] = [];
  for (let i = 0; i < 9; i++) {
    if (i === 5) r.mem(2);
    r.run();
    one.push(r.value(1));
    two.push(r.value(2));
  }
  assert.deepEqual([one[4], two[4]], [0, 0], "before the switch: the master's second pass, lane 2's third");
  assert.deepEqual([one[5], two[5]], [H, H], "the new slot's pass 1 starts at the switch, for every lane");
  assert.equal(two[7], 0, "lane 2 wraps: its second pass");
  assert.equal(one[8], 0, "the master wraps: its second pass");
});

test("fill is read when the head steps and held for the step", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(FILL, FILL, FILL, FILL);
  r.run();
  assert.equal(r.value(), 0);
  r.fill(H);
  r.run(false);
  assert.equal(r.value(), 0, "no step: the fill of the step holds");
  r.run();
  assert.equal(r.value(), H);
  r.fill(0);
  r.run(false);
  assert.equal(r.value(), H, "let go in the middle of the step: the gate stays");
  r.run();
  assert.equal(r.value(), 0);
});

test("pre: the lane's voice reads its value on the cable; no cable or no value for the voice: true", () => {
  const voice2 = (c: Chain): Chain => setTuringTable(c, c.modules[6].id, "voice", 0, 2);
  const r = rig(voice2);
  r.st.lanes[0].steps = steps(PRE, NPRE, PRE, NPRE);
  r.pre([0, H]);
  r.run(); const a = r.value();
  r.run(); const b = r.value();
  assert.deepEqual([a, b], [H, 0]);
  r.pre([H]);
  r.run(); const c1 = r.value();
  r.run(); const c2 = r.value();
  assert.deepEqual([c1, c2], [H, 0], "no value for voice 2: the flag stays");
  const none = rig(voice2, { pre: false });
  none.st.lanes[0].steps = steps(PRE, NPRE, PRE, NPRE);
  none.run(); const d1 = none.value();
  none.run(); const d2 = none.value();
  assert.deepEqual([d1, d2], [H, H], "no cable");
});

test("a tail cell's condition counts the new slot's pass 1; an empty cell lets the loop's condition through", () => {
  // (the cells of slot 1)
  const r = rig((c) => storeEdges(setEdgeCell(setEdgeLength(setChoice(c, "sequencer", "slotchange", 2), "sequencer", 0, "tail", 2), "sequencer", 0, "tail", 0, NFIRST), "sequencer", 0));
  r.st.lanes[0].steps = steps(0, 0, 0, 0);
  r.st.memory[0] = [steps(0, 0, 0, 0), steps()];
  r.st.memory[1] = [steps(0, NFIRST, 0, 0), steps()];
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 10; i++) {
    if (i === 5) r.mem(2);
    r.run();
    seen.push(r.value());
  }
  assert.equal(seen[8], 0, "the tail's !first on the new slot's first pass");
  assert.equal(seen[9], 0, "the empty second tail cell: the loop's !first, on pass 1");
});

test("recording leaves a condition lane alone; its steps are not step locked", () => {
  let c: Chain = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const id = c.modules[0].id;
  c = setTuringTable(setTuringTable(c, id, "steplocks", 0, 1), id, "steplocks", 1, 1);
  c = setTuringTable(c, id, "fmt", 0, CONDITION_FORMAT);
  const lt = sequencerLive(c, 0);
  assert.deepEqual(lt.edit.slice(0, 2), [false, true]);
  assert.deepEqual(lt.stepLocks?.slice(0, 2), [false, true]);
});

test("pos alone moves the head: a wrap to the lane's first step ends its pass (review I-1)", () => {
  const r = rig((c) => c, { pre: true, pos: true });
  r.st.lanes[0].steps = steps(NFIRST, 0, 0, 0);
  const seen: (number | undefined)[] = [];
  for (const p of [0, 1, 2, 3, 0]) { r.pos(p); r.run(false); seen.push(r.value()); }
  assert.deepEqual([seen[0], seen[4]], [0, H], "pass 1, then pass 2 after the wrap");
});

test("set pos back to the start ends the pass (review I-1)", () => {
  const r = rig((c) => c, { pre: true, setPos: true });
  r.st.lanes[0].steps = steps(NFIRST, 0, 0, 0);
  r.run(); r.run(); r.run(false);
  r.setPos(true);
  r.run(false);
  assert.equal(r.value(), H, "the jump to the start begins pass 2");
});

// a group of condition lanes is a list of conditions, one per voice: a voice without a lane has no condition, so it is true ("they are logically true and have an
// implicit value even if there is no lane for it"); a Math `min` of a velocity group and it lets the velocities through where the condition is high
test("a group of only condition lanes puts out high at the voices no lane has; a group of value lanes keeps 0 there", () => {
  const r = rig((c) => {
    const sq = c.modules[6].id;
    let n = addGroup(addLane(addLane(c, sq), sq), sq);
    // lane 1 (the condition) alone in group 1 at voice 1; lanes 2..4 values in group 0 at voices 2..4
    n = setTuringTable(setTuringTable(n, sq, "group", 0, 1), sq, "voice", 0, 1);
    for (let i = 1; i < 4; i++) n = setTuringTable(setTuringTable(n, sq, "group", i, 0), sq, "voice", i, i + 1);
    return n;
  });
  r.st.lanes.push(...createState(4).lanes.slice(2));
  r.st.lanes[0].steps = steps(FILL, FILL, FILL, FILL);
  for (let i = 1; i < 4; i++) r.st.lanes[i].steps = steps(100 * i, 100 * i, 100 * i, 100 * i);
  r.run();
  assert.deepEqual(r.out("group 1"), [0, H, H, H]);
  assert.equal(r.out("group 0")?.[0], 0);
});

// the pre flag of a lane (user's protocol): at each step the voice's value on `pre` (the random decision of the step before) sets it: 127 played, 0 dropped, 64
// no decision (the flag stays); a step that decides (step select, fill, first and their opposites) sets it to its result; pre and !pre read it: the latest decision
const LANE2 = (c: Chain): Chain => setKnob(c, c.modules[6].id, "length", 2);

test("pre after a step select follows that step's result (no pre cable)", () => {
  const r = rig(LANE2, {});
  r.st.lanes[0].steps = steps(C(1, 2, 0b01), PRE);
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 8; i++) { r.run(); seen.push(r.value()); }
  // pass 1: 1:2 true, pre true; pass 2: false, false; …
  assert.deepEqual(seen, [H, H, 0, 0, H, H, 0, 0]);
});

const HALF = 8192;

test("64 on pre leaves the flag: the local condition's result stands", () => {
  const r = rig(LANE2);
  r.st.lanes[0].steps = steps(C(1, 2, 0b10), PRE);
  // pass 1: the step select is false, no random decision after it (64): pre reads low
  r.pre([HALF]);
  r.run(); r.run();
  assert.equal(r.value(), 0);
  // pass 2: true, no random decision: high
  r.run(); r.run();
  assert.equal(r.value(), H);
});

test("0 or 127 on pre sets the flag: the random decision after a local condition counts", () => {
  const r = rig(LANE2);
  r.st.lanes[0].steps = steps(C(1, 1, 0b1), PRE);
  r.pre([HALF]);
  r.run();
  // the hit of step 1 (its condition true) was dropped by the heat
  r.pre([0]);
  r.run();
  assert.equal(r.value(), 0);
  // a false condition whose note reached Drums anyway and played
  r.st.lanes[0].steps = steps(C(1, 1, 0b0), PRE);
  r.pre([HALF]);
  r.run();
  r.pre([H]);
  r.run();
  assert.equal(r.value(), H);
});

test("the same random outcome twice is read twice: a dropped hit, a true condition, a dropped hit", () => {
  const r = rig((c) => setKnob(c, c.modules[6].id, "length", 3));
  r.st.lanes[0].steps = steps(0, C(1, 1, 0b1), PRE);
  r.pre([0]);
  r.run();
  r.pre([0]);
  r.run();
  r.pre([0]);
  r.run();
  assert.equal(r.value(), 0, "step 2 set it high, its hit (read at step 3) dropped");
});

test("pre and !pre do not set the flag: 1:2, !pre, pre plays A / not A / A", () => {
  const r = rig((c) => setKnob(c, c.modules[6].id, "length", 3), {});
  r.st.lanes[0].steps = steps(C(1, 2, 0b01), NPRE, PRE);
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 6; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [H, 0, H, 0, H, 0]);
});

test("the view keeps each condition step's last decision: 0 false, 1 + the pass dot that made it true; none for a step without a condition", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(0, C(1, 2, 0b01), FILL, FIRST);
  const decided = (): readonly number[] | null | undefined => r.view().decided?.[0];
  for (let i = 0; i < 4; i++) r.run();
  assert.deepEqual(decided()?.slice(0, 4), [-1, 1, 0, 1], "pass 1: 1:2 true by its first dot, fill false, first true");
  for (let i = 0; i < 4; i++) r.run();
  assert.deepEqual(decided()?.slice(0, 4), [-1, 0, 0, 0], "pass 2: 1:2 false, first false");
  r.st.lanes[0].steps = steps(0, C(1, 2, 0b11), FILL, FIRST);
  for (let i = 0; i < 4; i++) r.run();
  assert.deepEqual(decided()?.slice(0, 2), [-1, 1], "pass 3: true by dot 1");
  for (let i = 0; i < 4; i++) r.run();
  assert.deepEqual(decided()?.slice(0, 2), [-1, 2], "pass 4: true by dot 2");
});
