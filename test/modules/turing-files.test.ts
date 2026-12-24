import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf } from "../../src/ui/strip.ts";
import { addLane, laneDisplay, laneStepDefaults, parseLaneRange, setLaneStepDefaults, setTuringName, setTuringTable } from "../../src/modules/turing/ops.ts";
import { SLOTS, STEPS_MAX } from "../../src/modules/turing/core.ts";
import { applyLaneSettings, laneLabel, laneLength, laneSettings, parseLane, parseSequence, repeatSteps, serializeLane, serializeSequence } from "../../src/modules/turing/files.ts";
import { loopSaves } from "./loops-of.ts";

const strip = () => addModule(addModule(addModule(emptyChain(), "midi-in", 0), "turing", 1), "midi-out", 2);

test("a sequence file is the loop of one lane; values are kept inside 0..16383 and at most 128 steps", () => {
  const back = parseSequence(serializeSequence({ name: "bass", steps: [0, 100, 16383] }));
  assert.deepEqual(back, { name: "bass", steps: [0, 100, 16383] });
  const odd = parseSequence(JSON.stringify({ format: "berlin-turing-sequence", version: 1, steps: [-5, 99999, 1.6, ...new Array(200).fill(7)] }));
  assert.ok(typeof odd !== "string");
  if (typeof odd === "string") return;
  assert.deepEqual(odd.steps.slice(0, 3), [0, 16383, 2]);
  assert.equal(odd.steps.length, STEPS_MAX);
  assert.equal(typeof parseSequence("{}"), "string");
  assert.equal(typeof parseSequence(serializeLane({ name: "", settings: {}, tape: [1], memory: [] })), "string", "a lane file is no sequence");
  assert.equal(typeof parseSequence(JSON.stringify({ format: "berlin-turing-sequence", version: 99, steps: [1] })), "string");
});

test("a lane file takes the settings and the name of a lane; they go onto another lane of another module", () => {
  let c = strip();
  const id = c.modules[1].id;
  c = setTuringTable(c, id, "length", 1, 12);
  c = setTuringTable(c, id, "low", 1, 2000);
  c = setTuringTable(c, id, "hue", 1, 200);
  c = setTuringName(c, id, 1, "Bass");
  const m = c.modules[1];
  assert.equal(laneLabel(m, 1), "Bass");
  assert.equal(laneLabel(m, 0), "lane 1");
  const { settings, name } = laneSettings(m, 1);
  assert.deepEqual([settings.length, settings.low, settings.hue, name], [12, 2000, 200, "Bass"]);
  const memory = Array.from({ length: SLOTS }, (_x, k) => (k === 2 ? [5, 6] : null));
  const back = parseLane(serializeLane({ name, settings, tape: [1, 2, 3], memory }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.deepEqual(back.memory[2], [5, 6]);
  assert.equal(back.memory[3], null);
  // onto lane 0 of a new module
  let d = strip();
  const did = d.modules[1].id;
  d = applyLaneSettings(d, did, 0, back);
  const got = laneSettings(d.modules[1], 0);
  assert.deepEqual([got.settings.length, got.settings.low, got.settings.hue, got.name], [12, 2000, 200, "Bass"]);
});

test("the live path puts a sequence into a tape and into one lane of a memory slot; an empty slot gets the low values in its other lanes", () => {
  let c = strip();
  const id = c.modules[1].id;
  c = addLane(c, id);
  c = setTuringTable(c, id, "low", 1, 300);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  live.frame(route);
  live.nodeCommand(id, { op: "own", cmd: { op: "tape", lane: 0, steps: [10, 20, 30] } });
  live.nodeCommand(id, { op: "own", cmd: { op: "slotLane", slot: 4, lane: 0, steps: [7, 8] } });
  const snap = loopSaves(live, [id])[id];
  assert.deepEqual(snap.lanes[0].slice(0, 4), [10, 20, 30, 0], "past the end of the file: the low value of the lane");
  assert.equal(snap.lanes[0].length, STEPS_MAX);
  assert.deepEqual(snap.memory[4]![0].slice(0, 3), [7, 8, 0]);
  assert.deepEqual(snap.memory[4]![1].slice(0, 2), [300, 300], "the other lane of a new slot holds its low value");
  assert.equal(snap.memory[3], null, "the other slots stay empty");
  // null: the lane of the slot holds its low value again
  live.nodeCommand(id, { op: "own", cmd: { op: "slotLane", slot: 4, lane: 0, steps: null } });
  assert.deepEqual(loopSaves(live, [id])[id].memory[4]![0].slice(0, 2), [0, 0]);
});

test("the length of a lane is its own or the module's; a sequence is repeated over the tape, so a loop of any length plays it repeated or cut", () => {
  let c = strip();
  const id = c.modules[1].id;
  c = addLane(c, id);
  c = setTuringTable(c, id, "length", 1, 5);
  const m = c.modules[1];
  assert.equal(laneLength(m, 0), 16, "lane 1 follows the length knob of the module");
  assert.equal(laneLength(m, 1), 5);
  const r = repeatSteps([1, 2, 3]);
  assert.equal(r.length, STEPS_MAX);
  assert.deepEqual(r.slice(0, 8), [1, 2, 3, 1, 2, 3, 1, 2], "repeated: a loop of 8 plays the 3 steps again and again");
  assert.deepEqual(repeatSteps(Array.from({ length: 20 }, (_x, k) => k)).slice(0, 5), [0, 1, 2, 3, 4], "cut: a loop of 5 plays the first 5 of 20");
  assert.deepEqual(repeatSteps([]), []);
});


test("a divider lane displays and edits 1–16 over 7-bit values 0–15 after lane export and import", () => {
  let c = strip();
  const id = c.modules[1].id;
  const bounds = parseLaneRange(1, "0 15");
  assert.deepEqual(bounds, [0, 15 * 128]);
  c = setTuringTable(c, id, "fmt", 0, 1);
  c = setTuringTable(c, id, "high", 0, bounds![1]);
  c = setTuringTable(c, id, "displayLow", 0, 1);
  c = setTuringTable(c, id, "displayHigh", 0, 16);
  c = setLaneStepDefaults(c, id, 0, [0, 15 * 128]);
  const file = parseLane(serializeLane({ ...laneSettings(c.modules[1], 0), tape: [0, 15 * 128], memory: [] }));
  assert.notEqual(typeof file, "string");
  if (typeof file === "string") return;
  assert.deepEqual(file.tape, [0, 15 * 128]);
  const imported = applyLaneSettings(c, id, 1, file).modules[1];
  assert.deepEqual(laneStepDefaults(imported, 1), [0, 15 * 128]);
  const tables = imported.tables!;
  const display = laneDisplay(tables, 1)!;
  assert.equal(display.format(0), "1");
  assert.equal(display.format(15 * 128), "16");
  assert.equal(display.parse("8"), 7 * 128);
  assert.equal(display.parse("16"), 15 * 128);
  assert.equal(display.parse("17"), null);
  assert.equal(display.parse("17", true), 16 * 128);
  assert.equal(display.parse("129", true), null);
  assert.equal(display.parse("0", true), null);
});
