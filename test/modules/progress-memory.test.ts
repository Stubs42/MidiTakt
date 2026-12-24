import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { chordAt, clearSteps, loadSlot, lockAt, reverseSteps, selectSlot, setLock, setStepChord, shiftSteps, slotFilled, storeSlot, writtenAt } from "../../src/modules/progress/ops.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { onBuses } from "../buses.ts";

const C = { root: 0, mode: modeIndex("Ionian") };
const ch = (t: string) => parseChord(t, C)!;
/** a Progress with I – vi – IV – V on every other step of eight */
const fresh = (): Chain => [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((c, [at, t]) => setStepChord(c, "progress", at as number, parseChord(t as string, C)!), addModule(emptyChain(), "progress", 0));
const pm = (c: Chain) => c.modules[0];
const knob = (c: Chain, id: string) => pm(c).knobs.find((k) => k.id === id)!.value;

test("progress memory: a slot holds the whole editing area (knobs, choices, steps, locks); load brings it back", () => {
  let c = setLock(setKnob(setChoice(fresh(), "progress", "mode", modeIndex("Dorian")), "progress", "length", 4), "progress", "span", 1, 3);
  c = storeSlot(c, "progress", 2);
  assert.equal(slotFilled(pm(c), 2), true);
  assert.equal(slotFilled(pm(c), 0), false);
  // change everything, then load
  let d = setLock(setKnob(setChoice(setStepChord(c, "progress", 0, ch("Em")), "progress", "mode", 0), "progress", "length", 8), "progress", "span", 1, null);
  d = loadSlot(d, "progress", 2);
  assert.equal(knob(d, "length"), 4);
  assert.equal(pm(d).choices!.find((x) => x.id === "mode")!.value, modeIndex("Dorian"));
  assert.deepEqual(writtenAt(pm(d), 0), ch("C"));
  assert.equal(lockAt(pm(d), "span", 1), 3);
  // an empty slot changes nothing; the step that is heard is not stored
  assert.equal(loadSlot(d, "progress", 5), d);
  assert.equal("listen" in pm(c).memory![2]!.knobs, false);
});

test("progress edit: clear empties the steps and the locks; shift turns them round the length; reverse keeps the lengths of the chords", () => {
  // C (2 steps) Am (2) F (2) G (2)
  let c = setLock(fresh(), "progress", "rise", 2, 10);
  const cleared = clearSteps(c, "progress");
  assert.equal(chordAt(pm(cleared), 0), null);
  assert.equal(lockAt(pm(cleared), "rise", 2), null);
  const right = shiftSteps(c, "progress", 1);
  assert.deepEqual(writtenAt(pm(right), 1), ch("C"));
  assert.deepEqual(chordAt(pm(right), 0), ch("G"), "the last step comes round to the first");
  assert.equal(lockAt(pm(right), "rise", 3), 10);
  assert.deepEqual(shiftSteps(right, "progress", -1).modules[0].tables, pm(c).tables);
  c = setStepChord(c, "progress", 6, null); // F held over four steps
  const rev = reverseSteps(c, "progress");
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((s) => chordAt(pm(rev), s)?.root), [5, 5, 5, 5, 9, 9, 0, 0]);
  assert.equal(lockAt(pm(rev), "rise", 5), 10);
});

test("progress mem: the first number only selects; a change plays the slot at once ; an edit of the editing area plays it again", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { liveRouteOf, setConn } = await import("../../src/ui/strip.ts");
  const { noteOf } = await import("../../src/platform/signal.ts");
  // slot 2 holds Em on every chord step; the editing area holds C Am F G
  let c = setStepChord(fresh(), "progress", 0, ch("Em"));
  c = storeSlot(c, "progress", 1);
  c = setStepChord(c, "progress", 0, ch("C"));
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  const withMem = (n: number): Chain => setKnob(setKnob(setConn(c, "progress", { slot: "mem" }, { module: math, out: "r1" }), math, "a", n), math, "b", 1);
  const live = new LivePath();
  let route = liveRouteOf(withMem(1))!;
  live.restart(route);
  const notes = (): number[] => (live.liveContext().stream?.read(handleOf("progress.child chord")) ?? []).map(noteOf);
  live.frame(route);
  assert.deepEqual(notes(), [60, 64, 67], "slot 1 selected: C plays as written");
  route = liveRouteOf(withMem(2))!;
  live.frame(route);
  assert.deepEqual(notes().map((p) => p % 12).sort((a, b) => a - b), [4, 7, 11], "slot 2 at once: Em");
  live.frame(route);
  assert.deepEqual(notes().map((p) => p % 12).sort((a, b) => a - b), [4, 7, 11], "and on, until the editing area changes");
  route = liveRouteOf(setKnob(withMem(2), "progress", "center", 66))!;
  live.frame(route);
  assert.deepEqual(notes().map((p) => p % 12).sort((a, b) => a - b), [0, 4, 7], "an edit: the editing area plays again");
});

test("selected memory passes from Progress through Turing and Sequence to Mix in the same evaluation", () => {
  let chain = emptyChain();
  for (const [at, type] of ["progress", "turing", "sequence", "mix"].entries()) chain = addModule(chain, type, at);
  // Simulate a project saved before these outputs were added.
  chain = upgradeChain({ ...chain, modules: chain.modules.map((module) => ({
    ...module, outputs: module.outputs.filter((output) => output !== "mem"),
  })) });
  const ids = chain.modules.map((module) => module.id);
  for (let i = 1; i < ids.length; i++) chain = setConn(chain, ids[i], { slot: "mem" }, { module: ids[i - 1], out: "mem" });
  const path = new LivePath();
  const selected = () => ids.map((id) => path.liveContext().stream?.read(handleOf(`${id}.mem`))?.[0]);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [1, 1, 1, 1]);
  chain = selectSlot(chain, ids[0], 15);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [16, 16, 16, 16]);
  chain = selectSlot(chain, ids[0], 4);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [5, 5, 5, 5]);
});

test("Progress keeps its selected output when the memory cable is empty and can be selected by hand", () => {
  let chain = { ...fresh(), published: ["Selection"] };
  chain = setConn(chain, "progress", { slot: "mem" }, { bus: "Selection" });
  const path = new LivePath();
  const selected = () => path.liveContext().stream?.read(handleOf("progress.mem"));
  chain = selectSlot(chain, "progress", 1);
  onBuses(path).publish(handleOf("Selection"), [8]);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [8]);
  onBuses(path).publish(handleOf("Selection"), []);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [8]);
  chain = selectSlot(chain, "progress", 1);
  path.frame(liveRouteOf(chain));
  assert.deepEqual(selected(), [2]);
});

test("progress differs: what the editing area changed against the slot last loaded or stored — knobs, choices, styles, steps; not the dice, follow or the plan held", async () => {
  const { differsFrom, setStyle } = await import("../../src/modules/progress/ops.ts");
  const c = storeSlot(fresh(), "progress", 1);
  const snap = pm(c).memory![1]!;
  const none = differsFrom(pm(c), snap);
  assert.deepEqual([[...none.knobs], [...none.choices], none.styles, [...none.steps]], [[], [], false, []]);
  let d = setKnob(setKnob(c, "progress", "tension", 100), "progress", "dice", 77);
  d = setChoice(setChoice(d, "progress", "mode", modeIndex("Dorian")), "progress", "follow", 0);
  d = setLock(setStepChord(d, "progress", 2, ch("Em")), "progress", "span", 5, 3);
  d = storeSlot(d, "progress", 9, [ch("C"), null]);
  d = setStyle(d, "progress", "pop", true);
  const got = differsFrom(pm(d), snap);
  assert.deepEqual([...got.knobs], ["tension"]);
  assert.deepEqual([...got.choices], ["mode"]);
  assert.equal(got.styles, true);
  assert.deepEqual([...got.steps].sort((a, b) => a - b), [2, 5]);
});

test("progress mem (as the Sequencer): the first number plays its slot when it holds something; the page is told which slot plays (follow off too)", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { noteOf } = await import("../../src/platform/signal.ts");
  let c = setStepChord(fresh(), "progress", 0, ch("Em"));
  c = storeSlot(c, "progress", 0);
  c = setStepChord(c, "progress", 0, ch("C"));
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  const withMem = (cc: Chain, n: number): Chain => setKnob(setKnob(setConn(cc, "progress", { slot: "mem" }, { module: math, out: "r1" }), math, "a", n), math, "b", 1);
  const live = new LivePath();
  const notes = (): number[] => (live.liveContext().stream?.read(handleOf("progress.child chord")) ?? []).map(noteOf);
  const mem = () => (live.stageView("progress") as { mem: { loads: number; loadedSlot: number | null; plays: boolean; tape: number | null } }).mem;
  let route = liveRouteOf(withMem(c, 1))!;
  live.restart(route);
  live.frame(route);
  assert.deepEqual(notes().map((p) => p % 12).sort((a, b) => a - b), [4, 7, 11], "slot 1 at the first number: Em");
  assert.deepEqual([mem().loads, mem().loadedSlot, mem().plays], [1, 0, true], "the page is told to load it, and that the node plays it");
  // follow off: a change plays the slot from the tape; the page is told which
  c = storeSlot(setStepChord(c, "progress", 0, ch("Dm")), "progress", 2);
  route = liveRouteOf(withMem(setChoice(c, "progress", "follow", 0), 3))!;
  live.frame(route);
  assert.equal(mem().tape, 2, "follow off: the tape is slot 3");
});

test("progress slot change cue restart (the Sequencer's switch): a change on mem waits for the end of the progression; play now lands at once", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { noteOf, SIGNAL_MAX } = await import("../../src/platform/signal.ts");
  // slot 2 holds Em on every chord step; the editing area C Am F G, 8 steps, a step on every evaluation
  let c = setStepChord(setKnob(fresh(), "progress", "div", 1), "progress", 0, ch("Em"));
  c = [2, 4, 6].reduce((x, at) => setStepChord(x, "progress", at, ch("Em")), c);
  c = storeSlot(c, "progress", 1);
  c = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((x, [at, t]) => setStepChord(x, "progress", at as number, ch(t as string)), c);
  c = storeSlot(c, "progress", 0);
  c = addModule(addModule(c, "math", 0), "math", 0);
  const [memM, stepM] = [c.modules[0].id, c.modules[1].id];
  c = setConn(setKnob(setKnob(c, stepM, "a", SIGNAL_MAX), stepM, "b", 1), "progress", { slot: "step" }, { module: stepM, out: "r1" });
  const withMem = (cc: Chain, n: number, mode: number): Chain => setChoice(setConn(setKnob(setKnob(cc, memM, "a", n), memM, "b", 1), "progress", { slot: "mem" }, { module: memM, out: "r1" }), "progress", "slotchange", mode);
  const live = new LivePath();
  const root = (): number => (live.liveContext().stream?.read(handleOf("progress.child chord")) ?? []).map(noteOf).map((p) => p % 12).sort((a, b) => a - b)[0];
  const st = () => live.stageView("progress") as { step: number; mem: { pending?: number | null; left?: number | null; loads: number } };
  let route = liveRouteOf(withMem(c, 1, 2))!;
  live.restart(route);
  for (let k = 0; k < 3; k++) live.frame(route);
  assert.equal(st().step, 2);
  route = liveRouteOf(withMem(c, 2, 2))!;
  live.frame(route);
  assert.equal(st().mem.pending, 1, "slot 2 waits for the end");
  assert.equal(st().mem.left, 5, "five steps to the end of the progression");
  const loads = st().mem.loads;
  for (let k = 0; k < 4; k++) live.frame(route);
  assert.equal(st().mem.loads, loads, "not yet");
  live.frame(route);
  assert.equal(st().step, 0);
  assert.equal(st().mem.loads, loads + 1, "at the end slot 2 lands (the page loads it)");
  assert.equal(root(), 4, "Em plays");
  assert.equal(st().mem.pending, null);
});

test("progress page cue (as the Sequencer's slot menu): cue restart from the page waits for the end of the progression with `slot change` on play now", async () => {
  const { SIGNAL_MAX } = await import("../../src/platform/signal.ts");
  let c = setStepChord(setKnob(fresh(), "progress", "div", 1), "progress", 0, ch("Em"));
  c = [2, 4, 6].reduce((x, at) => setStepChord(x, "progress", at, ch("Em")), c);
  c = storeSlot(c, "progress", 1);
  c = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((x, [at, t]) => setStepChord(x, "progress", at as number, ch(t as string)), c);
  c = storeSlot(c, "progress", 0);
  c = addModule(c, "math", 0);
  const stepM = c.modules[0].id;
  c = setChoice(setConn(setKnob(setKnob(c, stepM, "a", SIGNAL_MAX), stepM, "b", 1), "progress", { slot: "step" }, { module: stepM, out: "r1" }), "progress", "slotchange", 1);
  const live = new LivePath();
  const st = () => live.stageView("progress") as { step: number; mem: { pending?: number | null; loads: number } };
  const route = liveRouteOf(c)!;
  live.restart(route);
  for (let k = 0; k < 3; k++) live.frame(route);
  live.nodeCommand("progress", { op: "queue", slot: 1, at: "loopEnd" });
  live.frame(route);
  assert.equal(st().mem.pending, 1, "slot 2 waits for the end");
  const loads = st().mem.loads;
  for (let k = 0; k < 5; k++) live.frame(route);
  assert.equal(st().step, 0);
  assert.equal(st().mem.loads, loads + 1, "at the end slot 2 lands");
  live.nodeCommand("progress", { op: "queue", slot: 0, at: "now" });
  live.frame(route);
  assert.equal(st().mem.loads, loads + 2, "play now: at once");
});
