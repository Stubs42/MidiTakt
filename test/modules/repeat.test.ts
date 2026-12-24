import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, renameInput, renameOutput, setConn, upgradeChain } from "../../src/ui/strip.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { loopOf, placeOf, pressBelongs, record, trim, valueAt, windowMs } from "../../src/modules/repeat/core.ts";
import type { Entry } from "../../src/modules/repeat/core.ts";
import { addRepeatPair, pairCountOf, removeRepeatPair } from "../../src/modules/repeat/ops.ts";
import { REPEAT_PAIRS_MAX } from "../../src/modules/repeat/definition.ts";

// The Repeat: the tape of a pair, its window, the loop of a press and its rounds; the pairs that the + slot adds and the menu takes away.

test("a Repeat: one pair first, then the trigger, the tempo and the button, which keep their names; slots that can be named", () => {
  const kind = MODULE_KINDS.find((k) => k.type === "repeat")!;
  assert.ok(kind && kind.node, "the picker offers it and it works in the live path");
  assert.equal(kind.title, "Repeat");
  assert.equal(kind.role, "processor");
  assert.ok(!kind.valuesOnly, "the gates and the pitches pass");
  assert.equal(kind.renameSlots, true);
  const m = kind.make("repeat", 0);
  assert.deepEqual(m.inputs.map((s) => s.name), ["in 1", "trigger", "bpm", "repeat"], "the pair first: input i and output i are a pair");
  assert.deepEqual(m.inputs.filter((s) => s.keepName).map((s) => s.name), ["trigger", "bpm", "repeat"]);
  assert.equal(m.inputs.find((s) => s.name === "repeat")?.button, true, "the button is drawn in the parameter area");
  assert.deepEqual(m.outputs, ["out 1", "trigger", "bpm"]);
  assert.deepEqual(m.knobs.map((k) => [k.id, k.value]), [["steps", 4], ["time", 4], ["ms", 500]]);
});

test("a change is written with its moment, a list that stays the same is not written again (a held controller, a chord is one entry)", () => {
  const tape: Entry[] = [];
  assert.equal(record(tape, 0, [1, 2]), true);
  assert.equal(record(tape, 10, [1, 2]), false, "the same list");
  assert.equal(record(tape, 20, [1]), true, "another number of values");
  assert.equal(record(tape, 30, []), true, "an empty list is a value");
  assert.deepEqual(tape.map((e) => e.at), [0, 20, 30]);
  // what is written is a copy: the list on the cable may change after it
  const v = [5];
  record(tape, 40, v);
  v[0] = 6;
  assert.deepEqual(tape[tape.length - 1].v, [5]);
});

test("the window: what is older goes, but the newest entry at or before its start stays, and the newest entry of all is never dropped", () => {
  const tape: Entry[] = [{ at: 0, v: [0] }, { at: 100, v: [1] }, { at: 200, v: [2] }, { at: 300, v: [3] }];
  trim(tape, 250);
  assert.deepEqual(tape.map((e) => e.at), [200, 300], "200 is what the pair is at 250");
  const quiet: Entry[] = [{ at: 0, v: [9] }];
  trim(quiet, 10000);
  assert.deepEqual(quiet.map((e) => e.at), [0], "a gate held for longer than the window: still there");
  assert.deepEqual(valueAt(tape, 250), [2]);
  assert.deepEqual(valueAt(tape, 150), [2], "before the first entry (a module that has just started): its first entry");
  assert.equal(valueAt([], 0), null);
});

test("the loop of a press is a copy of the last time, played round for round; the tape goes on behind it", () => {
  const tape: Entry[] = [{ at: 0, v: [0] }, { at: 600, v: [6] }, { at: 800, v: [8] }];
  const loop = loopOf([tape, null], 1000, 500);
  assert.equal(loop.start, 500);
  assert.equal(placeOf(loop, 1000), 500, "the press plays the start of the window");
  assert.deepEqual(valueAt(loop.tapes[0]!, placeOf(loop, 1000)), [0], "a pair that did not change before 600 is what it was then");
  assert.deepEqual(valueAt(loop.tapes[0]!, placeOf(loop, 1150)), [6]);
  assert.deepEqual(valueAt(loop.tapes[0]!, placeOf(loop, 1350)), [8]);
  assert.equal(placeOf(loop, 1500), 500, "the wrap: the round begins again");
  assert.deepEqual(valueAt(loop.tapes[0]!, placeOf(loop, 1650)), [6]);
  record(tape, 1100, [11]);
  assert.equal(loop.tapes[0]!.length, 3, "the copy does not see what the tape records after the press");
  assert.equal(loop.tapes[1], null, "a pair without a tape has none in the loop");
});

test("with a trigger a press goes to the nearest step: up to half a step late it belongs to the step that has been, later (or before two triggers) it waits", () => {
  assert.equal(pressBelongs(1020, 1000, 100), true, "20 ms late of a 100 ms step");
  assert.equal(pressBelongs(1050, 1000, 100), true, "half a step");
  assert.equal(pressBelongs(1051, 1000, 100), false, "more than half: the next step");
  assert.equal(pressBelongs(1000, 1000, null), false, "no length of a step yet");
  assert.equal(pressBelongs(1000, null, null), false);
});

test("the time without a trigger: 1/16 notes of the tempo with a bpm cable, else the ms", () => {
  assert.equal(windowMs(true, 120, 4, false, 999), 500, "4/16 at 120 bpm: a quarter note");
  assert.equal(windowMs(true, 120, 4, true, 999), 250, "4/32");
  assert.equal(windowMs(false, 120, 4, false, 750), 750);
});

test("the + slot adds a pair before the fixed slots; the menu takes one away, the pairs after it move up with their names and the cables to them follow", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "repeat", 1), "midi-out", 2);
  const id = c.modules[1].id;
  c = addRepeatPair(addRepeatPair(c, id), id);
  const rep = () => c.modules[1];
  assert.deepEqual(rep().inputs.map((s) => s.name), ["in 1", "in 2", "in 3", "trigger", "bpm", "repeat"]);
  assert.deepEqual(rep().outputs, ["out 1", "out 2", "out 3", "trigger", "bpm"]);
  c = renameOutput(renameInput(c, id, "in 3", "velocity"), id, "out 3", "velocity");
  c = renameOutput(renameInput(c, id, "in 1", "pitch"), id, "out 1", "pitch");
  c = setConn(c, c.modules[2].id, { slot: "gate" }, { module: id, out: "out 2" });
  c = setConn(c, c.modules[2].id, { slot: "velocity" }, { module: id, out: "out 3" });
  c = removeRepeatPair(c, id, 1);
  assert.equal(pairCountOf(rep()), 2);
  assert.deepEqual(rep().inputs.map((s) => [s.name, s.alias]), [["in 1", "pitch"], ["in 3", "velocity"], ["trigger", undefined], ["bpm", undefined], ["repeat", undefined]], "the surviving pair retains its number and name");
  assert.deepEqual(rep().outAlias, { "out 1": "pitch", "out 3": "velocity" });
  const out = c.modules[2];
  assert.equal(out.inputs.find((s) => s.name === "gate")?.conn, "none", "a cable to the removed pair is dropped");
  assert.deepEqual(out.inputs.find((s) => s.name === "velocity")?.conn, { module: id, out: "out 3" }, "a cable to a later pair follows it");
  assert.equal(removeRepeatPair(removeRepeatPair(c, id, 0), id, 0).modules[1].inputs.filter((s) => /^in /.test(s.name)).length, 1, "the last pair stays");
  for (let i = 0; i < 20; i++) c = addRepeatPair(c, id);
  assert.equal(pairCountOf(rep()), REPEAT_PAIRS_MAX);
});

test("a Repeat saved with three pairs loads with them, still first", () => {
  let c = addModule(emptyChain(), "repeat", 0);
  const id = c.modules[0].id;
  c = renameInput(addRepeatPair(addRepeatPair(c, id), id), id, "in 2", "gate");
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(loaded.modules[0].inputs.map((s) => s.name), ["in 1", "in 2", "in 3", "trigger", "bpm", "repeat"]);
  assert.equal(loaded.modules[0].inputs[1].alias, "gate");
  assert.deepEqual(loaded.modules[0].outputs, ["out 1", "out 2", "out 3", "trigger", "bpm"]);
});

test("a cable on the time or the steps of a Repeat is taken as the 7 bit value it carries, as it is (a Knobs knob at 16: 16 /16)", async () => {
  const { knobOut, inputScaleOf } = await import("../../src/ui/strip.ts");
  const c = addModule(emptyChain(), "repeat", 0);
  for (const id of ["time", "steps"]) {
    const k = { ...c.modules[0].knobs.find((x) => x.id === id)!, value: 1 };
    const at = (seven: number): number => Math.round(knobOut(k, k.value, (seven * 128) / 16383, inputScaleOf(k, true)));
    assert.deepEqual([1, 16, 33, 64].map(at), [1, 16, 33, 64], `${id}: 1 16 33 64 in, the same out`);
    assert.equal(at(100), 64, `${id}: above its range: its top`);
  }
});
