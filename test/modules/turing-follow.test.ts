// Turing: follow, freeze and the first number on `mem` (the slot logic of the Sequencer and Progress, for the Turing too).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { tick, stepped } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { loopView } from "./loops-of.ts";
import type { Chain } from "../../src/modules/types.ts";
import { addLane, removeLane, setTuringTable } from "../../src/modules/turing/ops.ts";

/** A Turing at lock 100 % (nothing is replaced), its first lane 100, 200, … on 16 steps; a Math module for the number on `mem`. */
function rig(over: (c: Chain, t: string, math: string) => Chain = (c) => c) {
  let c = addModule(addModule(stepped(emptyChain()), "math", 0), "turing", 1);
  const [math, t] = c.modules.map((m) => m.id);
  c = setKnob(c, t, "lock", 127);
  c = over(c, t, math);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  tick(live, route);
  for (let i = 0; i < 16; i++) live.nodeCommand(t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: (i + 1) * 100 } });
  const cv = (): number => live.liveContext().stream!.read(handleOf(`${t}.cv 1`))?.[0] ?? -1;
  const view = () => loopView(live, t)! as ReturnType<typeof loopView> & { playing?: number };
  const steps = (n: number): void => { for (let k = 0; k < n * 6; k++) tick(live, route); };
  return { live, t, math, cv, view, steps, get c() { return c; }, set: (next: Chain) => { c = next; route = liveRouteOf(c)!; } };
}

test("turing follow off: the tape plays on as it was, an edit goes into the editor only; follow on: the editor shows what plays", () => {
  const r = rig();
  r.set(setChoice(r.c, r.t, "follow", 0));
  r.steps(1);
  const before = r.cv();
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: (r.view().lanes[0].head + 1) % 16, value: 5 } });
  r.steps(1);
  assert.notEqual(r.cv(), 5, "the edit is not heard");
  assert.equal(r.cv(), before + 100, "the tape plays on");
  assert.ok(r.view().lanes[0].steps.includes(5), "the editor holds the edit");
  r.set(setChoice(r.c, r.t, "follow", 1));
  r.steps(1);
  assert.ok(!r.view().lanes[0].steps.includes(5), "follow on: the editor shows the tape that played (the offline edit is gone)");
});

test("turing follow off: `mem` loads what plays, not the editor; the page is told which slot plays", () => {
  const r = rig((c, t, math) => setChoice(setConn(setKnob(setKnob(c, math, "a", 1), math, "b", 1), t, { slot: "mem" }, { module: math, out: "r1" }), t, "memchange", 2));
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "store", slot: 2 } });
  for (let i = 0; i < 16; i++) r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 7 } });
  r.set(setChoice(r.c, r.t, "follow", 0));
  r.steps(1);
  r.set(setKnob(r.c, r.math, "a", 3));
  r.steps(1);
  assert.notEqual(r.cv(), 7, "slot 3 plays");
  assert.equal(r.view().lanes[0].steps[0], 7, "the editor keeps what it holds");
  assert.equal(r.view().playing, 2, "the page is told slot 3 plays");
});

test("turing freeze: the steps are ignored, no step goes out; off goes on", () => {
  const r = rig();
  r.steps(2);
  const at = r.cv();
  r.set(setChoice(r.c, r.t, "freeze", 1));
  let stepped = 0;
  for (let k = 0; k < 18; k++) { tick(r.live, liveRouteOf(r.c)!); if ((r.live.liveContext().stream!.read(handleOf(`${r.t}.step`))?.[0] ?? 0) > 8000) stepped++; }
  assert.equal(r.cv(), at, "frozen: the value holds");
  assert.equal(stepped, 0, "frozen: no step event");
  r.set(setChoice(r.c, r.t, "freeze", 0));
  r.steps(1);
  assert.equal(r.cv(), at + 100, "off: it steps on");
});

test("turing mem (as the Sequencer): the first number acts as `on slot change` says", () => {
  let built = false;
  const r = rig((c, t, math) => { built = true; return setChoice(c, t, "memchange", 2); });
  assert.ok(built);
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "store", slot: 1 } });
  for (let i = 0; i < 16; i++) r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 7 } });
  r.set(setConn(setKnob(setKnob(r.c, r.math, "a", 2), r.math, "b", 1), r.t, { slot: "mem" }, { module: r.math, out: "r1" }));
  r.steps(1);
  assert.notEqual(r.view().lanes[0].steps[0], 7, "the first number loads slot 2");
});

/** A Turing of 4 steps (lock 100 %) with slot 2 holding 7 on every step, the tape 100 … 400, and `mem` on 1; `on slot change` as given. */
function cueRig(change: number, over: (c: Chain, t: string) => Chain = (c) => c) {
  const r = rig((c, t, math) => over(setChoice(setConn(setKnob(setKnob(setKnob(c, t, "length", 4), math, "a", 1), math, "b", 1), t, { slot: "mem" }, { module: math, out: "r1" }), t, "memchange", change), t));
  for (let i = 0; i < 16; i++) r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 7 } });
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "store", slot: 1 } });
  for (let i = 0; i < 16; i++) r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: (i + 1) * 100 } });
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "store", slot: 0 } });
  // (the reset puts the head on the first step: the next step plays it)
  const toStep = (k: number): void => { while (r.view().lanes[0].head !== k) r.steps(1); };
  return { ...r, toStep, view: () => r.view() as ReturnType<typeof r.view> & { pending?: number | null; left?: number | null } };
}

test("turing cue restart (the Sequencer's switch): a change on mem waits for the loop end, the slot that waits is told with the steps left", () => {
  const r = cueRig(3);
  r.toStep(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.cv(), 300, "not yet: the old slot plays on");
  assert.equal(r.view().pending, 1, "slot 2 waits");
  assert.equal(r.view().left, 2, "two steps to the loop end");
  r.steps(1);
  assert.equal(r.cv(), 400);
  r.steps(1);
  assert.equal(r.cv(), 7, "at the loop end slot 2 plays");
  assert.equal(r.view().pending, null);
});

test("turing cue at steps: the slot lands at the next point of the grid, on its first step (restart)", () => {
  // (a grid of 3 on a loop of 4: cue points on steps 1 and 4)
  const r = cueRig(3, (c, t) => setChoice(setChoice(c, t, "cueat", 1), t, "cuesteps", 2));
  r.toStep(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.cv(), 300, "step 3: not on the grid");
  r.steps(1);
  assert.equal(r.cv(), 7, "step 4: on the grid, slot 2 plays");
  assert.equal(r.view().lanes[0].head, 0, "from its first step");
});

test("turing on slot change load: at once, as before", () => {
  const r = cueRig(2);
  r.toStep(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.cv(), 7);
});

test("turing follow off: a lane removed keeps the offline edits of the others out of what plays", () => {
  const r = rig((c, t) => addLane(c, t));
  r.set(setChoice(r.c, r.t, "follow", 0));
  r.steps(1);
  for (let i = 0; i < 16; i++) r.live.nodeCommand(r.t, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 5 } });
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "removeLane", lane: 1 } });
  r.set(removeLane(r.c, r.t, 1));
  r.steps(2);
  assert.notEqual(r.cv(), 5, "the offline edit stays unheard");
  assert.equal(r.view().lanes[0].steps[0], 5, "the editor keeps it");
});

test("turing cue: a slot that waits is dropped when `on slot change` leaves the cue", () => {
  const r = cueRig(3);
  r.toStep(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.view().pending, 1);
  r.set(setChoice(r.c, r.t, "memchange", 2));
  r.steps(1);
  assert.equal(r.view().pending ?? null, null, "no slot waits any more");
});

test("turing cue restart at the loop end: a lane of its own length starts on its first step too", () => {
  const r = cueRig(3, (c, t) => setTuringTable(addLane(c, t), t, "length", 1, 3));
  r.toStep(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  r.steps(1);
  r.steps(1);
  assert.equal(r.cv(), 7, "slot 2 plays");
  assert.equal(r.view().lanes[0].head, 0);
  assert.equal(r.view().lanes[1].head, 0, "the lane of 3 steps on its first step");
});

test("turing cue restart: a change that comes with the step off the 1 waits for the loop end, as on the Sequencer", () => {
  // (the ticks from the head on the 1 to the step that leaves it, counted on a twin rig)
  const probe = cueRig(3);
  probe.toStep(0);
  let k = 0;
  while (probe.view().lanes[0].head === 0) { tick(probe.live, liveRouteOf(probe.c)!); k++; }
  const r = cueRig(3);
  r.toStep(0);
  for (let i = 0; i < k - 1; i++) tick(r.live, liveRouteOf(r.c)!);
  const next = setKnob(r.c, r.math, "a", 2);
  r.set(next);
  tick(r.live, liveRouteOf(next)!);
  assert.equal(r.view().lanes[0].head, 1, "it stepped in that evaluation");
  assert.equal(r.cv(), 200, "the old slot plays on");
  assert.equal(r.view().pending, 1, "slot 2 waits");
});

test("turing follow off (as the Sequencer): a change on mem plays the slot but leaves the selection of the editor", () => {
  const r = rig((c, t, math) => setChoice(setConn(setKnob(setKnob(c, math, "a", 1), math, "b", 1), t, { slot: "mem" }, { module: math, out: "r1" }), t, "memchange", 2));
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "store", slot: 2 } });
  r.set(setChoice(r.c, r.t, "follow", 0));
  r.steps(1);
  r.live.nodeCommand(r.t, { op: "own", cmd: { op: "select", slot: 5 } });
  r.set(setKnob(r.c, r.math, "a", 3));
  r.steps(1);
  const v = r.view() as ReturnType<typeof r.view> & { selected: number };
  assert.equal(v.playing, 2, "slot 3 plays");
  assert.equal(v.selected, 5, "the selection stays");
  assert.equal(r.live.liveContext().stream!.read(handleOf(`${r.t}.mem`))?.[0], 6, "mem out names the selection");
});

test("turing page cue (as the Sequencer's slot menu): cue restart from the page waits for the loop end and starts the slot on its first step, with `slot change` on load", () => {
  const r = cueRig(2);
  r.toStep(1);
  r.live.nodeCommand(r.t, { op: "queue", slot: 1, at: "loopEnd" });
  r.steps(1);
  assert.equal(r.cv(), 300, "not yet: the old slot plays on");
  assert.equal(r.view().pending, 1, "slot 2 waits");
  r.steps(2);
  assert.equal(r.cv(), 7, "at the loop end slot 2 plays");
  assert.equal(r.view().pending, null);
});
