import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { setCorpus } from "../../src/modules/progress/corpus.ts";
import { setFree, setStepChord, setStyle } from "../../src/modules/progress/ops.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";

setCorpus(JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8")));
const C = { root: 0, mode: modeIndex("Ionian") };

/** a Progress with I – vi – IV – V, every step free, a wide span, a seed from a Math module (a × b = 7), and a step on every evaluation */
function patch(): Chain {
  let c = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((x, [at, t]) => setStepChord(x, "progress", at as number, parseChord(t as string, C)!), addModule(emptyChain(), "progress", 0));
  c = setKnob(setKnob(setKnob(c, "progress", "span", 16), "progress", "rise", 127), "progress", "div", 1);
  for (let st = 0; st < 8; st++) c = setFree(c, "progress", st, true);
  c = addModule(addModule(c, "math", 0), "math", 0);
  const [seedM, stepM] = [c.modules[0].id, c.modules[1].id];
  c = setKnob(setKnob(c, seedM, "a", 7), seedM, "b", 1);
  c = setKnob(setKnob(c, stepM, "a", SIGNAL_MAX), stepM, "b", 1);
  c = setConn(c, "progress", { slot: "seed" }, { module: seedM, out: "r1" });
  return setConn(c, "progress", { slot: "step" }, { module: stepM, out: "r1" });
}

const planOf = (live: LivePath): string => JSON.stringify((live.stageView("progress") as { plan: unknown }).plan);

test("progress plan: with a seed the same settings give the same plan, every round; a change of a knob makes it again once it is still; a style added and taken away gives the plan of before", () => {
  const c = patch();
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const first = planOf(live);
  for (let k = 0; k < 20; k++) live.frame(route);
  assert.equal(planOf(live), first, "the same plan after two rounds and more");
  live.frame(liveRouteOf(setKnob(c, c.modules[0].id, "a", 11))!);
  assert.notEqual(planOf(live), first, "changing the seed input replans immediately");
  live.frame(route);
  assert.equal(planOf(live), first, "returning to the original seed restores its plan");
  // a knob changes: the plan waits until it has been still a moment, then it is made again
  route = liveRouteOf(setKnob(c, "progress", "span", 2))!;
  live.frame(route, 1000);
  assert.equal(planOf(live), first, "while it moves: the plan of before");
  // (in the test the time reaches the evaluation one frame later)
  for (const t of [1050, 1200, 1400]) live.frame(route, t);
  assert.notEqual(planOf(live), first, "still for a moment: span 2 gives another plan");
  // back, and a style in and out again
  route = liveRouteOf(setStyle(c, "progress", "reggae", true))!;
  live.frame(route);
  route = liveRouteOf(c)!;
  live.frame(route);
  assert.equal(planOf(live), first, "the plan of before");
});

test("progress plan: without a seed the plan is kept while nothing changes (no new one each round); a new root is the same plan, transposed", () => {
  // seed 0 (no cable): all steps free, a wide span
  let c = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((x, [at, t]) => setStepChord(x, "progress", at as number, parseChord(t as string, C)!), addModule(emptyChain(), "progress", 0));
  c = setKnob(setKnob(c, "progress", "span", 16), "progress", "rise", 127);
  for (let st = 0; st < 8; st++) c = setFree(c, "progress", st, true);
  c = addModule(c, "math", 0);
  const stepM = c.modules[0].id;
  c = setConn(setKnob(setKnob(c, stepM, "a", SIGNAL_MAX), stepM, "b", 1), "progress", { slot: "step" }, { module: stepM, out: "r1" });
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const first = planOf(live);
  for (let k = 0; k < 30; k++) live.frame(route);
  assert.equal(planOf(live), first, "the same plan after several rounds");
  // a new root (D): the plan is the same (its chords are intervals from the root)
  route = liveRouteOf(setKnob(c, "progress", "root", 2))!;
  live.frame(route);
  assert.equal(planOf(live), first, "transposed, not drawn again");
});

test("progress memory: a slot keeps the plan as it played; a load plays it, whatever the seed is then; a change after the load draws again", async () => {
  const { storeSlot, loadSlot } = await import("../../src/modules/progress/ops.ts");
  const c = patch();
  const seedM = c.modules[0].id;
  const live = new LivePath();
  live.restart(liveRouteOf(c)!);
  live.frame(liveRouteOf(c)!);
  const stored = planOf(live);
  const stored7 = storeSlot(c, "progress", 1, JSON.parse(stored));
  live.frame(liveRouteOf(stored7)!);
  assert.equal(planOf(live), stored, "a store changes nothing that plays");
  // another seed: another plan
  const seed11 = setKnob(stored7, seedM, "a", 11);
  live.frame(liveRouteOf(seed11)!);
  const other = planOf(live);
  assert.notEqual(other, stored);
  // the load brings the plan back, though the seed is still 11
  const loaded = loadSlot(seed11, "progress", 1);
  live.frame(liveRouteOf(loaded)!);
  for (let k = 0; k < 20; k++) live.frame(liveRouteOf(loaded)!);
  assert.equal(planOf(live), stored, "the stored progression plays, round after round");
  // a new seed after the load: drawn again
  live.frame(liveRouteOf(setKnob(loaded, seedM, "a", 13))!);
  assert.notEqual(planOf(live), stored, "a seed change after the load draws again");
  // a saved project with the plan held: a fresh engine plays it too
  const fresh = new LivePath();
  fresh.restart(liveRouteOf(loaded)!);
  fresh.frame(liveRouteOf(loaded)!);
  assert.equal(planOf(fresh), stored, "the project plays the progression it was saved with");
});

test("progress memory: a slot switched by mem plays its plan as stored, and on when the page loads it", async () => {
  const { storeSlot, loadSlot } = await import("../../src/modules/progress/ops.ts");
  let c = addModule(patch(), "math", 0);
  const memM = c.modules[0].id;
  const seedM = c.modules[1].id;
  c = setConn(setKnob(setKnob(c, memM, "a", 1), memM, "b", 1), "progress", { slot: "mem" }, { module: memM, out: "r1" });
  const live = new LivePath();
  live.restart(liveRouteOf(c)!);
  live.frame(liveRouteOf(c)!);
  const stored = planOf(live);
  c = storeSlot(c, "progress", 1, JSON.parse(stored));
  live.frame(liveRouteOf(c)!);
  c = setKnob(c, seedM, "a", 11);
  live.frame(liveRouteOf(c)!);
  assert.notEqual(planOf(live), stored);
  c = setKnob(c, memM, "a", 2);
  live.frame(liveRouteOf(c)!);
  assert.equal(planOf(live), stored, "mem 2: the stored progression at once");
  live.frame(liveRouteOf(loadSlot(c, "progress", 1))!);
  assert.equal(planOf(live), stored, "the page loads the slot: the same");
});

test("progress follow off: edits and the dice draw the editor's plan, not heard; the seed input draws what plays; follow on plays the editor's plan", async () => {
  const { setChoice } = await import("../../src/ui/strip.ts");
  const c = patch();
  const seedM = c.modules[0].id;
  const live = new LivePath();
  const view = () => live.stageView("progress") as { plan: unknown; editPlan: unknown; follow: boolean };
  const go = (x: Chain) => live.frame(liveRouteOf(x)!);
  live.restart(liveRouteOf(c)!);
  go(c);
  const playing = JSON.stringify(view().plan);
  const off = setChoice(c, "progress", "follow", 0);
  go(off);
  assert.equal(view().follow, false);
  assert.equal(JSON.stringify(view().editPlan), playing, "the editor starts from what plays");
  // the dice: a new plan in the editor, what plays stays
  const thrown = setKnob(off, "progress", "dice", 1234);
  go(thrown);
  const edited = JSON.stringify(view().editPlan);
  assert.notEqual(edited, playing, "the dice draw the editor's plan");
  assert.equal(JSON.stringify(view().plan), playing, "what plays stays");
  // an edit: not heard
  const written = setStepChord(thrown, "progress", 1, parseChord("Em", C)!);
  go(written);
  assert.equal(JSON.stringify(view().plan), playing, "an edit is not heard with follow off");
  const editedNow = JSON.stringify(view().editPlan);
  // the seed input: what plays is drawn again, the editor's plan stays
  const reseeded = setKnob(written, seedM, "a", 11);
  go(reseeded);
  assert.notEqual(JSON.stringify(view().plan), playing, "the seed input draws what plays");
  assert.equal(JSON.stringify(view().editPlan), editedNow, "and not the editor's plan");
  // follow on: the editor plays, with the plan it showed
  go(setChoice(reseeded, "progress", "follow", 1));
  assert.equal(JSON.stringify(view().plan), editedNow, "follow on: the editor's plan plays");
  assert.equal(view().editPlan, null);
});

test("progress follow off: mem plays the slot (with its plan), the editor is not loaded", async () => {
  const { setChoice } = await import("../../src/ui/strip.ts");
  const { storeSlot } = await import("../../src/modules/progress/ops.ts");
  let c = addModule(patch(), "math", 0);
  const memM = c.modules[0].id;
  c = setConn(setKnob(setKnob(c, memM, "a", 1), memM, "b", 1), "progress", { slot: "mem" }, { module: memM, out: "r1" });
  const live = new LivePath();
  const view = () => live.stageView("progress") as { plan: unknown; editPlan: unknown; mem: { loads: number } };
  live.restart(liveRouteOf(c)!);
  live.frame(liveRouteOf(c)!);
  const slotPlan = [{ root: 2, type: 1 }, { root: 7, type: 0 }, { root: 0, type: 0 }, { root: 0, type: 0 }, { root: 0, type: 0 }, { root: 0, type: 0 }, { root: 0, type: 0 }, { root: 0, type: 0 }];
  c = setChoice(storeSlot(c, "progress", 1, slotPlan), "progress", "follow", 0);
  live.frame(liveRouteOf(c)!);
  const editBefore = JSON.stringify(view().editPlan);
  c = setKnob(c, memM, "a", 2);
  live.frame(liveRouteOf(c)!);
  assert.equal(JSON.stringify(view().plan), JSON.stringify(slotPlan), "slot 2 plays with its plan");
  assert.equal(view().mem.loads, 0, "the page is not told to load it");
  assert.equal(JSON.stringify(view().editPlan), editBefore, "the editor keeps what it holds");
});

test("progress freeze: the step events are ignored, the step holds and no step goes out; off goes on", async () => {
  const { setChoice } = await import("../../src/ui/strip.ts");
  const { handleOf } = await import("../../src/engine/stream.ts");
  let c = patch();
  const live = new LivePath();
  const at = () => (live.stageView("progress") as { step: number }).step;
  const stepOut = () => live.liveContext().stream!.read(handleOf("progress.step")) ?? [];
  live.restart(liveRouteOf(c)!);
  for (let k = 0; k < 3; k++) live.frame(liveRouteOf(c)!);
  const before = at();
  assert.ok((stepOut()[0] ?? 0) >= SIGNAL_MAX / 2, "running: the step goes out");
  c = setChoice(c, "progress", "freeze", 1);
  for (let k = 0; k < 3; k++) live.frame(liveRouteOf(c)!);
  assert.equal(at(), before, "frozen: the step holds");
  assert.ok((stepOut()[0] ?? 0) < SIGNAL_MAX / 2, "frozen: no step goes out");
  c = setChoice(c, "progress", "freeze", 0);
  live.frame(liveRouteOf(c)!);
  assert.equal(at(), (before + 1) % 8, "off: it goes on");
});
