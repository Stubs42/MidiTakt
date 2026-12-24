import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { tick } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { addGroup, addLane, setLaneGroup, setTuringTable } from "../../src/modules/turing/ops.ts";
import { laneShow } from "../../src/modules/head/lanes.ts";
import { Engine } from "../../src/engine/engine.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { loopView } from "./loops-of.ts";

const seq = (c: Chain) => c.modules.find((m) => m.type === "sequence")!;

test("sequence: a Turing that steps only to record: step, reset, mem and the lanes as inputs, all and a tape for each lane as outputs; the + slot adds a lane", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  assert.deepEqual(seq(c).inputs.map((s) => s.name), ["step", "reset", "mem", "sync 1", "sync 2", "sync 3", "sync 4", "in 1", "in 2"]);
  assert.deepEqual(seq(c).outputs, ["step", "reset", "landed", "group 0", "mem", "tape 1", "tape 2"]);
  c = addLane(c, seq(c).id);
  assert.deepEqual(seq(c).outputs, ["step", "reset", "landed", "group 0", "mem", "tape 1", "tape 2", "tape 3"]);
  c = addGroup(c, seq(c).id);
  assert.deepEqual(seq(c).outputs, ["step", "reset", "landed", "group 0", "mem", "tape 1", "tape 2", "tape 3", "group 1"]);
  assert.deepEqual(upgradeChain(JSON.parse(JSON.stringify(c))).modules[0].outputs, seq(c).outputs, "loaded again: the same");
});

test("sequence: the tapes are what was edited, nothing steps or changes them; all and a group are the tapes one after the other", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  c = setKnob(c, "sequence", "length", 4);
  c = setTuringTable(c, "sequence", "length", 1, 2);
  c = addGroup(c, "sequence");
  c = setLaneGroup(c, "sequence", 1, 1);
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400].forEach((value, at) => live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  [7, 8].forEach((value, at) => live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 1, at, value } }));
  for (let i = 0; i < 20; i++) tick(live, route);
  const v = live.liveContext().stream?.record()!;
  assert.deepEqual(v["sequence.tape 1"], [100, 200, 300, 400]);
  assert.deepEqual(v["sequence.tape 2"], [7, 8], "a lane with a length of its own");
  assert.deepEqual(v["sequence.group 0"], [100, 200, 300, 400], "`all` has the lanes that are in no group");
  assert.deepEqual(v["sequence.group 1"], [7, 8]);
  assert.equal(loopView(live, "sequence")!.lanes[0].head, -1, "no step is shown as playing");
});

test("sequence: store, and a change of the number on mem loads the slot (the first number only selects)", () => {
  const build = (slotNumber: number): Chain => {
    let c = addModule(addModule(emptyChain(), "math", 0), "sequence", 1);
    const m0 = c.modules[0].id;
    c = setKnob(setKnob(c, m0, "a", slotNumber), m0, "b", 1);
    return setConn(c, "sequence", { slot: "mem" }, { module: m0, out: "r1" });
  };
  const live = new LivePath();
  let route = liveRouteOf(build(1))!;
  tick(live, route);
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 500 } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "store", slot: 2 } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 900 } });
  tick(live, route);
  assert.equal(loopView(live, "sequence")!.lanes[0].steps[0], 900, "the first number only selects");
  route = liveRouteOf(build(3))!;
  tick(live, route);
  assert.equal(loopView(live, "sequence")!.lanes[0].steps[0], 500, "mem 3: slot 3 is loaded");
  assert.equal(loopView(live, "sequence")!.selected, 2);
});

test("sequence: its loops and memory are saved with the project as a Turing's; a Head shows a lane of it as the lane says", () => {
  let c = addModule(addModule(emptyChain(), "sequence", 0), "head", 1);
  c = setTuringTable(c, "sequence", "fmt", 0, 2);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "sequence", out: "tape 1" });
  assert.equal(laneShow(c, c.modules.find((m) => m.type === "head")!, 0).fmt, 2);
  const quiet = { sent: () => {}, received: () => {}, learned: () => {}, error: () => {}, clock: () => {} };
  const e = new Engine({ sendTo: () => true }, quiet, () => 0);
  e.addTrack({ id: "T", chain: { ...c, track: "T" } }, 0);
  // (a module is made at its first evaluation: the engine's next timer step)
  e.tick(0);
  e.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 1234 } });
  assert.equal((e.saves("T").sequence as { lanes: number[][] } | undefined)?.lanes[0][1], 1234);
});

test("sequence: step moves the head that records; stepping alone changes nothing, the record action writes the input of each edit lane", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "sequence", 1);
  c = setConn(c, "sequence", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  // (something on `step`; the test's clock gives the steps)
  c = setConn(c, "sequence", { slot: "step" }, { module: "midi-in", out: "gate" });
  c = setKnob(c, "sequence", "length", 4);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  [100, 200, 300, 400].forEach((value, at) => live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  live.handle(route, [0x90, 64, 100]);
  for (let i = 0; i < 60; i++) tick(live, route);
  assert.deepEqual(live.liveContext().stream!.read(handleOf("sequence.tape 1")), [100, 200, 300, 400], "ten steps: nothing replaced");
  assert.equal(loopView(live, "sequence")!.lanes[0].head, -1, "not recording: no step is marked");
  live.nodeCommand("sequence", { op: "own", cmd: { op: "hold", action: "rec", on: true } });
  for (let i = 0; i < 24; i++) tick(live, route);
  assert.ok(loopView(live, "sequence")!.lanes[0].head >= 0, "recording: the step just written is marked");
  assert.deepEqual(live.liveContext().stream!.read(handleOf("sequence.tape 1")), [64 << 7, 64 << 7, 64 << 7, 64 << 7], "recording a round: every step took the note");
  live.nodeCommand("sequence", { op: "own", cmd: { op: "hold", action: "rec", on: false } });
  assert.equal(loopView(live, "sequence")!.lanes[0].head, -1, "recording over: no mark");
});

test("sequence: no source to compare a step with: the view has no ref and no marks (the bars are in the colour of the lane, not red and green)", () => {
  const c = addModule(emptyChain(), "sequence", 0);
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.nodeCommand("sequence", { op: "own", cmd: { op: "store", slot: 0 } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 999 } });
  tick(live, route);
  const v = loopView(live, "sequence")!;
  assert.equal(v.lanes[0].ref, undefined);
  assert.equal(v.lanes[0].marks, undefined);
});
