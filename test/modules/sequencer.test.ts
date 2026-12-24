// The Sequencer on the live path: its node plays its own lanes (the editor, or the playing slot's memory), switches the
// slot that plays by `on slot change`, and merges the lead and tail cells around a switch. Driven here by a node evaluation with its lanes given through `lanesOf`.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { createState } from "../../src/modules/turing/core.ts";
import type { TuringState } from "../../src/modules/turing/core.ts";
import { sequencerNode, type SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setEdgeCell, setEdgeLength, storeEdges } from "../../src/modules/sequencer/edges.ts";
import { setStepLocks } from "../../src/modules/turing/ops.ts";
import { laneOutputIds } from "../../src/modules/turing/output-names.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const HI = 16383;
const steps = (...v: number[]): number[] => [...v, ...new Array<number>(128 - v.length).fill(0)];

/** Three Knobs modules (their outputs stand for the cables: step, mem, load) and a Sequencer with a loop of 4; `lanes` is the editor and memory the node reads. */
function rig(over: (c: Chain) => Chain = (c) => c, cables: { mem?: boolean; load?: boolean } = { mem: true, load: true }) {
  let c = addModule(addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "knobs", 0), "knobs", 1), "knobs", 2), "sequencer", 3);
  const [kStep, kMem, kLoad, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  if (cables.mem) c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  if (cables.load) c = setConn(c, sq, { slot: "load" }, { module: kLoad, out });
  c = setKnob(c, sq, "length", 4);
  // (follow on: the head plays the editor's lanes, the test's; a test of the edit buffer apart from the tape sets it off.)
  c = setChoice(c, sq, "follow", 1);
  c = over(c);
  const st: TuringState = createState(2);
  let loads = 0;
  // the lane store's side for the node (§5): the page's queue and goto, the slot the node says plays, and its loads into the editor (no load counted)
  let playing: number | null = null;
  const show = (slot: number): void => { st.lanes.forEach((l, i) => { l.steps = (st.memory[slot]?.[i] ?? new Array<number>(128).fill(0)).slice(); }); st.active = slot; };
  const runtimes = new Map<string, StageRuntime>();
  let last: Record<string, readonly number[]> = {};
  let mem = 1;
  let load = false;
  const run = (step = true): void => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [step ? HI : 0], [`${kMem}.${out}`]: [mem], [`${kLoad}.${out}`]: [load ? HI : 0] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads, setPlaying: (slot: number) => { playing = slot; }, show })) };
    last = {};
    sequencerNode(c, 3).eval(ctx, writeTo((out, sig) => { last[out] = sig; }));
  };
  const command = (cmd: NodeCommand): void => {
    if (!runtimes.has(sq)) run(false);
    runtimes.get(sq)?.command?.(cmd);
  };
  return {
    st, run,
    chain: () => c,
    set: (f: (c: Chain) => Chain) => { c = f(c); },
    value: (lane = 1) => last[`value ${lane}`]?.[0],
    out: (name: string) => last[name]?.[0],
    mem: (n: number) => { mem = n; },
    load: (on: boolean) => { load = on; },
    id: sq,
    // (the page's playback commands reach the node's runtime, as the engine's nodeCommand gives them)
    queue: (slot: number | null, at: "loopEnd" | "now" = "loopEnd") => { command({ op: "queue", slot, at }); },
    goto: (pos: number | null, at?: "now" | "cue") => { command({ op: "goto", pos, ...(at ? { at } : {}) }); },
    show,
    loads: () => loads,
    playing: () => playing,
    view: () => (runtimes.get(sq) as unknown as { view(): SequencerViewState }).view(),
    runtime: () => runtimes.get(sq) as { up(): void; reset(): void },
  };
}

test("a Sequencer lane has a value and a tape output", () => {
  const r = rig();
  const m = r.chain().modules[3];
  assert.deepEqual(laneOutputIds(m, 0), ["value 1", "tape 1"]);
  assert.ok(m.outputs.includes("value 1") && m.outputs.includes("tape 1") && m.outputs.includes("loop"));
});

test("it plays its lanes like a Head (the editor, while it holds the playing slot)", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 6; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [100, 200, 300, 400, 100, 200]);
});

test("ignore (the default): a change on mem alone switches nothing; a load event lands at once, the head on its place", () => {
  const r = rig();
  r.st.memory[2] = [steps(7, 7, 7, 7), steps()];
  r.run();
  r.mem(3);
  r.run();
  r.run();
  r.run();
  r.run();
  assert.equal(r.out("mem"), 1, "mem alone: still slot 1");
  r.run();
  r.st.memory[2] = [steps(7, 8, 9, 10), steps()];
  r.load(true);
  r.run(false);
  r.load(false);
  assert.equal(r.out("mem"), 3, "at once");
  assert.equal(r.value(), 8, "on the head's step");
  r.run();
  assert.equal(r.value(), 9);
});

test("loop end: a change on mem switches at the next pass start and puts out the slot", () => {
  const r = rig((c) => setChoice(c, "sequencer", "slotchange", 2));
  r.st.memory[1] = [steps(9, 9, 9, 9), steps()];
  r.run();
  r.run();
  r.mem(2);
  r.run();
  r.run();
  assert.equal(r.out("mem"), 1);
  r.run();
  assert.equal(r.out("mem"), 2);
  assert.equal(r.value(), 9);
});

test("the tail of the slot left and the lead of the slot to come play around the switch", () => {
  const r = rig((c) => {
    let x = setChoice(c, "sequencer", "slotchange", 2);
    x = setEdgeLength(setEdgeLength(x, "sequencer", 0, "tail", 1), "sequencer", 0, "lead", 1);
    // slot 1 (the editor) has a tail of 5000, stored; slot 2 a lead of 6000
    x = setEdgeCell(x, "sequencer", 0, "tail", 0, 5000);
    x = storeEdges(x, "sequencer", 0);
    x = setEdgeCell(setEdgeCell(x, "sequencer", 0, "tail", 0, null), "sequencer", 0, "lead", 0, 6000);
    x = storeEdges(x, "sequencer", 1);
    // the editor holds slot 1 again (its tail, no lead)
    return setEdgeCell(setEdgeCell(x, "sequencer", 0, "lead", 0, null), "sequencer", 0, "tail", 0, 5000);
  });
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  r.st.memory[1] = [steps(10, 20, 30, 40), steps()];
  const seen: (number | undefined)[] = [];
  r.run(); seen.push(r.value());
  r.mem(2);
  for (let i = 0; i < 5; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [100, 200, 300, 6000, 5000, 20], "the lead on the old pass's last step, the tail on the new pass's first");
});

test("through the live path: the lanes kept by the live path are what the Sequencer's node plays", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { liveRouteOf } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "knobs", 0), "sequencer", 1);
  const [k, sq] = c.modules.map((m) => m.id);
  c = setConn(c, sq, { slot: "step" }, { module: k, out: c.modules[0].outputs[0] });
  c = setKnob(setKnob(c, sq, "length", 4), k, c.modules[0].knobs[0].id, c.modules[0].knobs[0].max);
  // (follow on: the head plays the editor)
  c = setChoice(c, sq, "follow", 1);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400].forEach((value, at) => lp.nodeCommand(sq, { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  const seen: number[] = [];
  for (let i = 0; i < 5; i++) {
    lp.frame(route);
    seen.push(lp.liveContext().stream?.read(handleOf(`${sq}.value 1`))?.[0] ?? -1);
  }
  assert.deepEqual(seen, [100, 200, 300, 400, 100]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${sq}.tape 1`))?.slice(0, 4), [100, 200, 300, 400], "the tape output as a Sequence's");
});

test("immediate: a change on mem in the evaluation of the pass's first step lands there with the tail (review I-1)", () => {
  // (the cells of slot 1)
  const r = rig((c) => storeEdges(setEdgeCell(setEdgeLength(setChoice(c, "sequencer", "slotchange", 1), "sequencer", 0, "tail", 1), "sequencer", 0, "tail", 0, 5000), "sequencer", 0));
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  r.st.memory[1] = [steps(10, 20, 30, 40), steps()];
  for (let i = 0; i < 4; i++) r.run();
  r.mem(2);
  r.run();
  assert.equal(r.out("mem"), 2);
  assert.equal(r.value(), 5000, "the tail of the slot left, on the new slot's first step");
});

test("loop end: a change on mem that comes with the second step waits for the loop end (review I-1)", () => {
  const r = rig((c) => setChoice(c, "sequencer", "slotchange", 2));
  r.st.memory[1] = [steps(9, 9, 9, 9), steps()];
  for (let i = 0; i < 5; i++) r.run();
  r.mem(2);
  r.run();
  assert.equal(r.out("mem"), 1, "not in the middle of the pass");
});

test("panic or a route change keeps the slot that plays and keeps following mem (review I-4)", () => {
  const r = rig((c) => setChoice(c, "sequencer", "slotchange", 1));
  r.st.memory[2] = [steps(7, 7, 7, 7), steps()];
  r.run();
  r.mem(3);
  r.run();
  assert.equal(r.out("mem"), 3);
  r.runtime().up();
  r.run();
  assert.equal(r.out("mem"), 3, "still slot 3 after up()");
  r.mem(1);
  r.run();
  assert.equal(r.out("mem"), 1, "and mem still switches");
});

test("a load event with a mem cable switches to the slot mem names now (review I-5)", () => {
  const r = rig((c) => setChoice(c, "sequencer", "slotchange", 2));
  r.st.memory[2] = [steps(7, 7, 7, 7), steps()];
  r.run();
  r.mem(3);
  for (let i = 0; i < 4; i++) r.run();
  assert.equal(r.out("mem"), 3);
  r.load(true);
  r.run();
  r.load(false);
  for (let i = 0; i < 4; i++) r.run();
  assert.equal(r.out("mem"), 3, "the load asks for slot 3, not the first number 1");
});

test("step locks: on a lane with step locks an unlocked step plays the master, from the editor (the knob) and from a slot (its stored master)", () => {
  const r = rig((c) => setKnob(setStepLocks(c, "sequencer", 0, true), "sequencer", "master 1", 5000));
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.lanes[0].locks = [1, 0, 1, 0, ...new Array<number>(124).fill(0)];
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 4; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [100, 5000, 300, 5000], "the editor: the master knob");
  const slot = rig((c) => choose("follow", 0)(setKnob(setStepLocks(c, "sequencer", 0, true), "sequencer", "master 1", 5000)));
  slot.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  slot.st.memLocks[0] = [[0, 1, 0, 0, ...new Array<number>(124).fill(0)], new Array<number>(128).fill(0)];
  slot.st.memMasters[0] = [7000, 0];
  const stored: (number | undefined)[] = [];
  // follow off, the editor on another slot: slot 1 plays from its tape, the slot's copy
  slot.st.playing = 0;
  slot.show(3);
  for (let i = 0; i < 4; i++) { slot.run(); stored.push(slot.value()); }
  assert.deepEqual(stored, [7000, 200, 7000, 7000], "a slot: its stored master on its unlocked steps");
});

test("step locks off: every step plays as stored", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.lanes[0].locks = [1, 0, 0, 0, ...new Array<number>(124).fill(0)];
  const seen: (number | undefined)[] = [];
  for (let i = 0; i < 4; i++) { r.run(); seen.push(r.value()); }
  assert.deepEqual(seen, [100, 200, 300, 400]);
});

test("the Sequencer plays forward only: no direction, bounce ends, stride, seed or weights", () => {
  const m = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0).modules[0];
  for (const k of ["stride", "seed"]) assert.ok(!m.knobs.some((x) => x.id === k), `no knob ${k}`);
  for (const ch of ["direction", "ends"]) assert.ok(!m.choices?.some((x) => x.id === ch), `no choice ${ch}`);
  assert.ok(!m.inputs.some((x) => x.name === "weights"), "no weights input");
  for (const kept of ["div", "from", "to", "length"]) assert.ok(m.knobs.some((x) => x.id === kept), `keeps ${kept}`);
  for (const kept of ["play", "link"]) assert.ok(m.choices?.some((x) => x.id === kept), `keeps ${kept}`);
  for (const kept of ["pos", "set pos", "reset"]) assert.ok(m.inputs.some((x) => x.name === kept), `keeps ${kept}`);
});

// follow, write through, freeze, goto and the queue
const choose = (id: string, v: number) => (c: Chain) => setChoice(c, "sequencer", id, v);
const values = (r: ReturnType<typeof rig>, n: number): (number | undefined)[] => Array.from({ length: n }, () => { r.run(); return r.value(); });

test("freeze: step events hold the head; off goes on from the held step", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  assert.deepEqual(values(r, 2), [100, 200]);
  r.set(choose("freeze", 1));
  assert.deepEqual(values(r, 3), [200, 200, 200]);
  r.set(choose("freeze", 0));
  assert.deepEqual(values(r, 3), [300, 400, 100]);
});

test("freeze: a slot waiting for loop end lands where the pass would end, at the frozen step; a goto lands and the head stays frozen there", () => {
  const r = rig(choose("slotchange", 2));
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  r.st.memory[1] = [steps(1, 2, 3, 4), steps()];
  values(r, 2);
  r.set(choose("freeze", 1));
  r.mem(2);
  assert.deepEqual(values(r, 3), [200, 200, 2], "the pass counts on: the slot lands where it would end, at the frozen step");
  assert.equal(r.out("mem"), 2);
  r.goto(3);
  assert.deepEqual(values(r, 3), [4, 4, 4], "the goto lands and the head stays frozen there");
  r.set(choose("freeze", 0));
  assert.deepEqual(values(r, 2), [1, 2], "unfrozen: on from there");
});

test("goto next step: the head lands on the next step and goes on from there", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  values(r, 2);
  r.goto(3);
  assert.deepEqual(values(r, 3), [400, 100, 200]);
});

test("goto cue at the loop end: the head lands where the pass would end; a pending slot lands with it", () => {
  const r = rig((c) => choose("slotchange", 2)(c));
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  r.st.memory[1] = [steps(10, 20, 30, 40), steps()];
  values(r, 2);
  r.goto(2, "cue");
  assert.deepEqual(values(r, 2), [300, 400], "the pass plays to its end");
  r.mem(2);
  r.run();
  assert.equal(r.out("mem"), 2, "the slot landed with the goto");
  assert.equal(r.value(), 30, "on the target step");
});

test("goto while frozen lands on the next step event and stays frozen", () => {
  const r = rig(choose("freeze", 1));
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.run();
  r.goto(2);
  assert.deepEqual(values(r, 3), [300, 300, 300]);
});

test("goto: a new target replaces the waiting one, a null takes it back, the view shows the waiting one", () => {
  const r = rig();
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  values(r, 2);
  r.goto(3);
  r.run(false);
  assert.equal(r.view().goto, 3);
  r.goto(0);
  assert.deepEqual(values(r, 1), [100]);
  assert.equal(r.view().goto, null, "landed");
  r.goto(3);
  r.goto(null);
  assert.deepEqual(values(r, 1), [200], "taken back: the head steps on");
});

for (const mode of [0, 1, 2]) test(`queue at loop end lands at the end of the pass (on slot change ${mode})`, () => {
  const r = rig(choose("slotchange", mode));
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.run();
  r.queue(4);
  values(r, 3);
  assert.equal(r.out("mem"), 1);
  assert.equal(r.view().pending, 4, "it waits (the button blinks)");
  r.run();
  assert.equal(r.out("mem"), 5);
  assert.equal(r.value(), 5);
});

test("queue now lands at once; queuing the playing slot takes the waiting one back", () => {
  const r = rig();
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  values(r, 2);
  r.queue(4, "now");
  r.run();
  assert.equal(r.out("mem"), 5);
  r.queue(1);
  r.run();
  r.queue(4);
  values(r, 4);
  assert.equal(r.out("mem"), 5, "the playing slot queued: nothing waits");
});

test("with a mem cable the queue lands too, and the next mem change switches again", () => {
  const r = rig(choose("slotchange", 2));
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.st.memory[2] = [steps(3, 3, 3, 3), steps()];
  r.run();
  r.queue(4);
  values(r, 4);
  assert.equal(r.out("mem"), 5);
  r.mem(3);
  values(r, 4);
  assert.equal(r.out("mem"), 3);
});

test("with a mem cable and ignore the queued slot lands", () => {
  const r = rig();
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.run();
  r.queue(4);
  values(r, 4);
  assert.equal(r.out("mem"), 5);
});

test("follow: the editor takes the playing slot when it changes and when follow is turned on; no load counted", () => {
  const r = rig(choose("follow", 1));
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.run();
  r.queue(4, "now");
  r.run();
  assert.equal(r.st.active, 4);
  assert.equal(r.st.lanes[0].steps[0], 5);
  assert.equal(r.loads(), 0);
  r.set(choose("follow", 0));
  r.show(2);
  r.run();
  assert.equal(r.st.active, 2, "follow off: the editor stays");
  r.set(choose("follow", 1));
  r.run();
  assert.equal(r.st.active, 4, "follow on: at once");
});

test("follow on, write through off: when the slot stops playing its edits are gone, the slot as stored", () => {
  const r = rig();
  r.st.memory[0] = [steps(1, 1, 1, 1), steps()];
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.st.lanes[0].steps = steps(1, 1, 1, 1);
  r.run();
  r.st.lanes[0].steps = steps(2, 2, 2, 2);
  r.run();
  assert.equal(r.value(), 2, "the edit plays");
  assert.equal(r.view().changed, true, "red");
  r.queue(4, "now");
  r.run();
  assert.equal(r.st.active, 4, "the editor follows");
  assert.equal(r.st.memory[0]?.[0][0], 1, "slot 1 as stored");
});

test("stored: the slot the edit buffer holds as stored, also off the slot that plays; null with follow and write through on", () => {
  const r = rig();
  r.st.memory[0] = [steps(1, 1, 1, 1), steps()];
  r.st.memory[3] = [steps(3, 3, 3, 3), steps()];
  r.run();
  assert.deepEqual(r.view().stored?.[0], [1, 1, 1, 1]);
  r.set(choose("writethrough", 1));
  r.run();
  assert.equal(r.view().stored, null, "write through: no red");
  r.set(choose("follow", 0));
  r.show(3);
  r.run();
  assert.deepEqual(r.view().stored?.[0], [3, 3, 3, 3], "follow off: the shown slot, write through or not");
});

test("follow off: the head plays the tape (the slot's copy), whatever the edit buffer holds", () => {
  const r = rig(choose("follow", 0));
  r.st.memory[0] = [steps(1, 1, 1, 1), steps()];
  r.st.lanes[0].steps = steps(1, 1, 1, 1);
  r.run();
  r.st.lanes[0].steps = steps(2, 2, 2, 2);
  r.run();
  assert.equal(r.value(), 1);
  r.show(3);
  r.st.lanes[0].steps = steps(7, 7, 7, 7);
  r.run();
  assert.equal(r.value(), 1, "slot 1 plays on");
  assert.equal(r.playing(), 0, "the node tells the store which slot plays");
});

test("the editor's lead and tail cells do not play: the cells of the slot that plays do", () => {
  const r = rig((c) => {
    let x = choose("slotchange", 2)(c);
    x = setEdgeLength(x, "sequencer", 0, "tail", 1);
    // a tail in the editor's tables only (not in slot 1)
    return setEdgeCell(x, "sequencer", 0, "tail", 0, 5000);
  });
  r.st.memory[0] = [steps(100, 200, 300, 400), steps()];
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  r.st.memory[1] = [steps(10, 20, 30, 40), steps()];
  r.run();
  r.mem(2);
  assert.deepEqual(values(r, 4), [200, 300, 400, 10]);
});

test("moved loop markers take the head along at its next step, not at once", () => {
  const r = rig();
  r.set((c) => setKnob(c, "sequencer", "length", 8));
  r.st.lanes[0].steps = steps(100, 200, 300, 400, 500, 600, 700, 800);
  assert.deepEqual(values(r, 6), [100, 200, 300, 400, 500, 600]);
  r.set((c) => setKnob(c, "sequencer", "to", 4));
  r.run(false);
  assert.equal(r.value(), 600, "no step: still where it was");
  assert.deepEqual(values(r, 2), [100, 200], "the next step: into the new range");
});

test("frozen on the first step of a pass, a queue for the loop end lands a pass later, the head frozen (review I-2)", () => {
  const r = rig(choose("freeze", 1));
  r.st.memory[4] = [steps(5, 5, 5, 5), steps()];
  r.run();
  r.queue(4);
  // (the start's own event confirmed the start: four steps the head would make end the pass of 4)
  const mems = Array.from({ length: 4 }, () => { r.run(); return r.out("mem"); });
  assert.deepEqual(mems, [1, 1, 1, 5], "it lands where the pass would end");
  assert.equal(r.value(), 5);
});

test("a reset clears a waiting goto", () => {
  const r = rig((c) => setConn(c, "sequencer", { slot: "reset" }, { module: c.modules[2].id, out: c.modules[2].outputs[0] }), { mem: true, load: false });
  r.st.lanes[0].steps = steps(100, 200, 300, 400);
  values(r, 2);
  r.goto(3);
  r.load(true);
  r.run(false);
  r.load(false);
  assert.equal(r.view().goto, null, "dropped by the reset");
  assert.deepEqual(values(r, 2), [100, 200], "the head steps on from the start");
});
