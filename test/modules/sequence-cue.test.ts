// Sequence: the slot logic of the Turing: a cue on `mem` waits for the loop end of the steps that pass through (or `cue steps`, a sync input), follow off
// leaves the editor apart, and `landed` gives an event when a slot lands (patched into the Heads' reset, a cue restart starts them on their first step).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { tick, stepped } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { loopView } from "./loops-of.ts";
import type { Chain, LayoutItem } from "../../src/modules/types.ts";

/** A Sequence of 4 steps: slot 1 holds 100 … 400, slot 2 holds 7 on every step; `mem` from a Math module on 1; `slot change` as given. */
function rig(change: number, over: (c: Chain, s: string) => Chain = (c) => c) {
  let c = addModule(addModule(stepped(emptyChain()), "math", 0), "sequence", 1);
  const [math, s] = c.modules.map((m) => m.id);
  c = over(setChoice(setConn(setKnob(setKnob(setKnob(c, s, "length", 4), math, "a", 1), math, "b", 1), s, { slot: "mem" }, { module: math, out: "r1" }), s, "memchange", change), s);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  tick(live, route);
  const fill = (f: (i: number) => number): void => { for (let i = 0; i < 4; i++) live.nodeCommand(s, { op: "own", cmd: { op: "set", lane: 0, at: i, value: f(i) } }); };
  fill(() => 7);
  live.nodeCommand(s, { op: "own", cmd: { op: "store", slot: 1 } });
  fill((i) => (i + 1) * 100);
  live.nodeCommand(s, { op: "own", cmd: { op: "store", slot: 0 } });
  let landed = 0;
  const read = (out: string) => live.liveContext().stream!.read(handleOf(`${s}.${out}`));
  const steps = (n: number): void => { for (let k = 0; k < n * 6; k++) { tick(live, route); if ((read("landed")?.[0] ?? 0) > 8000) landed++; } };
  const tape = (): number => read("tape 1")?.[0] ?? -1;
  const view = () => loopView(live, s)! as ReturnType<typeof loopView> & { pending?: number | null; left?: number | null; playing?: number };
  return { live, s, math, steps, tape, view, landedCount: () => landed, get c() { return c; }, set: (next: Chain) => { c = next; route = liveRouteOf(c)!; } };
}

test("sequence cue restart (as the Turing): a change on mem waits for the loop end of the steps that pass, then the slot lands and `landed` fires", () => {
  const r = rig(3);
  r.steps(2);
  const before = r.landedCount();
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.tape(), 100, "not yet: the old tapes play on");
  assert.equal(r.view().pending, 1, "slot 2 waits");
  r.steps(2);
  assert.equal(r.tape(), 7, "at the loop end slot 2 is the tape");
  assert.equal(r.view().pending, null);
  assert.equal(r.landedCount(), before + 1, "one event on landed");
});

test("sequence cue at steps: the slot lands at the next point of the grid", () => {
  // (a grid of 2 steps on a loop of 4)
  const r = rig(4, (c, s) => setChoice(setChoice(c, s, "cueat", 1), s, "cuesteps", 1));
  r.steps(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.tape(), 7, "on the grid: slot 2 is the tape");
});

test("sequence slot change load: at once, as before, and `landed` fires", () => {
  const r = rig(2);
  r.steps(2);
  const before = r.landedCount();
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.tape(), 7);
  assert.equal(r.landedCount(), before + 1);
});

test("sequence follow off (as the Turing): a change on mem plays the slot, the editor keeps its selection", () => {
  const r = rig(2, (c, s) => setChoice(c, s, "follow", 0));
  r.steps(1);
  r.set(setKnob(r.c, r.math, "a", 2));
  r.steps(1);
  assert.equal(r.tape(), 7, "slot 2 plays");
  assert.equal(r.view().selected, 0, "the editor stays on slot 1 (what `mem` gives out)");
});

const layoutOf = (type: string): LayoutItem[] => addModule(emptyChain(), type, 0).modules[0].layout ?? [];
const pagesX = (l: LayoutItem[]): number => l.find((it) => it.display === "pages")!.at[0];
const buttons = (l: LayoutItem[]): Map<string, string> => new Map(l.filter((it) => it.button).map((it) => [it.button!, `${it.at[0] - pagesX(l)},${it.at[1]} ${(it.span ?? [1, 1]).join("x")}`]));

test("sequence face (as the Turing): follow, length mode, slot change and cue at stand at the Sequencer's cells", () => {
  const q = buttons(layoutOf("sequence"));
  const s = buttons(layoutOf("sequencer"));
  for (const b of ["follow", "lengthmode", "cueat"]) assert.equal(q.get(b), s.get(b), b);
  assert.equal(q.get("memchange"), s.get("slotchange"));
  assert.equal(q.get("memchange"), buttons(layoutOf("turing")).get("memchange"), "where the Turing has it");
});

test("sequence cue without steps: nothing on `step`, a cue at the loop end lands at once (no step would reach it)", () => {
  let c = addModule(addModule(emptyChain(), "math", 0), "sequence", 1);
  const [math, s] = c.modules.map((m) => m.id);
  c = setChoice(setConn(setKnob(setKnob(c, math, "a", 1), math, "b", 1), s, { slot: "mem" }, { module: math, out: "r1" }), s, "memchange", 3);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  tick(live, route);
  for (let i = 0; i < 4; i++) live.nodeCommand(s, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 7 } });
  live.nodeCommand(s, { op: "own", cmd: { op: "store", slot: 1 } });
  for (let i = 0; i < 4; i++) live.nodeCommand(s, { op: "own", cmd: { op: "set", lane: 0, at: i, value: 100 } });
  live.nodeCommand(s, { op: "own", cmd: { op: "store", slot: 0 } });
  for (let k = 0; k < 6; k++) tick(live, route);
  c = setKnob(c, math, "a", 2);
  route = liveRouteOf(c)!;
  for (let k = 0; k < 6; k++) tick(live, route);
  assert.equal(live.liveContext().stream!.read(handleOf(`${s}.tape 1`))?.[0], 7, "slot 2 is the tape");
});

test("sequence page cue (as the Sequencer's slot menu): cue restart waits for the loop end whatever `slot change` says; play now lands at once", () => {
  // (`slot change` load: the page's cue is a cue all the same)
  const r = rig(2);
  r.steps(2);
  r.live.nodeCommand(r.s, { op: "queue", slot: 1, at: "loopEnd" });
  r.steps(1);
  assert.equal(r.tape(), 100, "not yet");
  assert.equal(r.view().pending, 1, "slot 2 waits");
  r.steps(2);
  assert.equal(r.tape(), 7, "at the loop end slot 2 is the tape");
  r.live.nodeCommand(r.s, { op: "queue", slot: 0, at: "now" });
  r.steps(1);
  assert.equal(r.tape(), 100, "play now: at once");
});
