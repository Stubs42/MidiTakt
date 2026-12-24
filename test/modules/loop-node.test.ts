// The Turing, the Sequence and the Sequencer as nodes (stage 3 part D, Task 2): their loops are their runtime's; the page reads them from their views and `saves`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { stepped, tick } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

type LoopsView = { lanes: { steps: number[]; head: number }[]; active: number };
const view = (lp: LivePath, id: string): LoopsView => lp.stageView(id) as LoopsView;

test("a Turing, a Sequence and a Sequencer are nodes", () => {
  const c = ["turing", "sequence", "sequencer"].reduce((x, type, at) => addModule(x, type, at), { ...emptyChain(), track: "T" });
  const route = liveRouteOf(c)!;
  assert.equal((route as { turings?: unknown }).turings, undefined);
  for (const m of c.modules) assert.ok(route.nodes?.some((n) => n.id === m.id), m.type);
});

test("the loops come back from saves before and after the first evaluation, and in a new live path", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "sequence", 0);
  const id = c.modules[0].id;
  const route = liveRouteOf(c);
  const lp = new LivePath();
  lp.frame(route);
  lp.nodeCommand(id, { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 5000 } });
  lp.nodeCommand(id, { op: "own", cmd: { op: "store", slot: 3 } });
  const kept = lp.saves([id]);
  const before = new LivePath();
  before.load(kept);
  assert.deepEqual(before.saves([id]), kept, "kept until it is made");
  before.frame(route);
  assert.equal(view(before, id).lanes[0].steps[1], 5000);
  assert.deepEqual(JSON.parse(JSON.stringify(before.saves([id]))), JSON.parse(JSON.stringify(kept)));
  const running = new LivePath();
  running.frame(route);
  running.load(kept);
  assert.equal(view(running, id).lanes[0].steps[1], 5000, "given to a module that runs");
});

test("two evaluations in one pass step a Turing once", () => {
  const c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "turing", 1), "midi-out", 2);
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  lp.frame(route);
  lp.restart(route);
  for (let i = 0; i < 6; i++) tick(lp, route);
  const head = view(lp, "turing").lanes[0].head;
  lp.frame(route);
  assert.equal(view(lp, "turing").lanes[0].head, head, "a second evaluation without a tick does not step");
});

test("a MIDI start drops a step that waits for its delay; a gated lane's dip ends at the time a quiet Track asks for", () => {
  // a Turing whose steps read MIDI in (source on) and wait 50 ms for the note
  let c = addModule(addModule(stepped({ ...emptyChain(), track: "T" }), "midi-in", 0), "turing", 1);
  c = setConn(setChoice(c, "turing", "source", 1), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setKnob(setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "length", 4), "turing", "div", 1), "turing", "delay", 50);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  lp.frame(route);
  const step = (): void => { for (let i = 0; i < 6; i++) tick(lp, route, t); };
  lp.handle(route, [0x90, 60, 100]);
  step();
  // another key, held before the next step: the step would write it when its time is up
  t = 490;
  lp.handle(route, [0x80, 60, 0]);
  lp.handle(route, [0x90, 64, 100]);
  const lane = (): number[] => (lp.saves(["turing"]) as Record<string, { lanes: number[][] }>).turing.lanes[0].slice(0, 4);
  t = 500;
  step(); // the step waits until 550 for a note
  assert.equal(lp.dueAt(route), 550, "the quiet Track is woken when the step's time is up");
  const before = lane();
  t = 510;
  lp.restart(route);
  t = 560;
  lp.frame(route);
  assert.equal(view(lp, "turing").lanes[0].head, 0, "the start put the head back");
  assert.deepEqual(lane(), before, "the step planned before the start did not happen after it");
  assert.equal(lp.dueAt(route), undefined, "nothing waits any more");

  // a gated lane: a high step dips its cv for a millisecond; the quiet Track is woken at the dip's end and the value is back
  let g = setKnob(setKnob(addModule(stepped({ ...emptyChain(), track: "G" }), "turing", 0), "turing", "lock", 127), "turing", "length", 4);
  g = setTuringTable(g, "turing", "gated", 0, 1);
  let u = 0;
  const gp = new LivePath(() => u);
  const gr = liveRouteOf(g)!;
  gp.frame(gr);
  for (let k = 0; k < 4; k++) gp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: k, value: 16383 } });
  const cv = (): number => gp.liveContext().stream!.read(handleOf("turing.cv 1"))![0];
  for (let i = 0; i < 6; i++) tick(gp, gr, u);
  u = 500;
  for (let i = 0; i < 6; i++) tick(gp, gr, u);
  assert.equal(cv(), 0, "the dip");
  assert.equal(gp.dueAt(gr), 501, "woken at the dip's end");
  u = 501;
  gp.frame(gr);
  assert.equal(cv(), 16383, "the value is back at the dip's end");
  assert.equal(gp.dueAt(gr), undefined);
});

test("a Sequencer's slot settings come back from saves (a restart, a file, an undo)", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const id = c.modules[0].id;
  const route = liveRouteOf(c);
  const lp = new LivePath();
  lp.frame(route);
  const settings = { length: 4, from: 1, to: 0, play: 0, lanes: [{ length: 0, loop: 0, from: 0, to: 0 }, { length: 0, loop: 0, from: 0, to: 0 }] };
  lp.nodeCommand(id, { op: "own", cmd: { op: "slotSettings", slot: 3, settings } });
  const kept = JSON.parse(JSON.stringify(lp.saves([id]))) as Record<string, { memorySettings?: unknown[] }>;
  assert.deepEqual(kept[id].memorySettings?.[3], settings);
  const again = new LivePath();
  again.load(kept);
  again.frame(route);
  assert.deepEqual(JSON.parse(JSON.stringify(again.saves([id]))), kept);
});
