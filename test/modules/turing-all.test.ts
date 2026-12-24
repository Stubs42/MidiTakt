import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { LANES_MAX } from "../../src/modules/turing/core.ts";
import { GROUPS_MAX, addGroup, addLane, groupCountOf, laneGroup, laneVoice, removeGroup, removeLane, setLaneGroup, setLaneVoice, swapVoices, upgradeLaneVoices } from "../../src/modules/turing/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { loopView } from "./loops-of.ts";
import { stepped } from "./drive.ts";

const outs = (c: Chain): string[] => c.modules.find((m) => m.type === "turing")!.outputs;

test("the lanes of a Turing module go up to 64 (a constant, nowhere else is the number written)", () => {
  assert.equal(LANES_MAX, 64);
  let c = addModule(stepped(emptyChain()), "turing", 0);
  for (let i = 0; i < 70; i++) c = addLane(c, "turing");
  assert.equal(c.modules[0].inputs.filter((s) => /^in \d+$/.test(s.name)).length, LANES_MAX);
});

const turing = (c: Chain) => c.modules.find((m) => m.type === "turing")!;
const voices = (c: Chain, lanes: number) => Array.from({ length: lanes }, (_x, i) => laneVoice(turing(c), i));
const groupsOf = (c: Chain, lanes: number) => Array.from({ length: lanes }, (_x, i) => laneGroup(turing(c), i));

test("voices: a new lane is in `all` with the lowest voice that no lane has", () => {
  let c = addModule(stepped(emptyChain()), "turing", 0);
  assert.deepEqual(voices(c, 2), [1, 2]);
  c = setLaneVoice(c, "turing", 1, 12);
  c = addLane(c, "turing");
  assert.deepEqual(voices(c, 3), [1, 12, 2]);
  c = addLane(removeLane(c, "turing", 0), "turing");
  assert.deepEqual(voices(c, 3), [12, 2, 1], "the number of a removed lane is used again");
});

test("voices: one group for each lane, no voice twice in a group; lanes of other groups may share one; a swap moves all lanes of both", () => {
  let c = addGroup(addGroup(addModule(stepped(emptyChain()), "turing", 0), "turing"), "turing");
  c = addLane(addLane(c, "turing"), "turing"); // voices 1 2 3 4
  c = setLaneGroup(setLaneGroup(c, "turing", 0, 1), "turing", 1, 1); // kick and hat in group 1
  c = setLaneGroup(setLaneGroup(c, "turing", 2, 2), "turing", 3, 2); // their ratchets in group 2
  assert.equal(setLaneVoice(c, "turing", 2, 4), c, "taken in its group: refused");
  c = setLaneVoice(setLaneVoice(c, "turing", 2, 1), "turing", 3, 2);
  assert.deepEqual(voices(c, 4), [1, 2, 1, 2]);
  assert.equal(setLaneGroup(c, "turing", 2, 1), c, "the voice is taken in the group: refused");
  c = swapVoices(c, "turing", 1, 2);
  assert.deepEqual(voices(c, 4), [2, 1, 2, 1]);
  assert.deepEqual(groupsOf(c, 4), [1, 1, 2, 2]);
});

test("groups: add one, remove one; its lanes go back to `all` (a taken voice gets a free one), the later groups and their cables move down", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "drums", 1);
  c = addLane(c, "turing"); // voices 1 2 3
  c = addGroup(addGroup(c, "turing"), "turing");
  assert.deepEqual(outs(c).filter((o) => /^(step|group)/.test(o)), ["step", "group 0", "group 1", "group 2"]);
  c = setLaneGroup(setLaneGroup(c, "turing", 1, 1), "turing", 2, 2);
  c = setLaneVoice(c, "turing", 1, 1); // in group 1, as lane 1 of `all`
  c = setConn(c, "drums", { slot: "velocity" }, { module: "turing", out: "group 2" });
  const conn = (): unknown => c.modules.find((m) => m.type === "drums")!.inputs.find((s) => s.name === "velocity")!.conn;
  assert.deepEqual(outs(upgradeChain(addLane(c, "turing"))).filter((o) => o.startsWith("group")), ["group 0", "group 1", "group 2"]);
  c = removeGroup(c, "turing", 1);
  assert.deepEqual(groupsOf(c, 3), [0, 0, 1]);
  assert.deepEqual(voices(c, 3), [1, 2, 3], "voice 1 was taken in `all`: the lowest that no lane has");
  assert.deepEqual(conn(), { module: "turing", out: "group 1" });
  c = removeGroup(c, "turing", 1);
  assert.equal(conn(), "none");
  for (let i = 0; i < 20; i++) c = addGroup(c, "turing");
  assert.equal(groupCountOf(turing(c)), GROUPS_MAX);
});

test("the outputs: each lane at the place of its voice, 0 elsewhere, all as long as the highest voice; `all` has the lanes in no group", () => {
  let c = addModule(addModule(stepped(emptyChain()), "clock", 0), "turing", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = addLane(addLane(c, "turing"), "turing");
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4);
  c = addGroup(addGroup(c, "turing"), "turing");
  c = setLaneGroup(setLaneGroup(c, "turing", 0, 1), "turing", 2, 1);
  c = setLaneGroup(c, "turing", 3, 2);
  c = setLaneVoice(c, "turing", 3, 1);
  c = setLaneVoice(c, "turing", 2, 6);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400].forEach((value, lane) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane, at: 0, value } }));
  lp.input(route, [0xfa], "DEV", 0);
  lp.frame(route);
  const v = lp.liveContext().stream?.record()!;
  assert.deepEqual(v["turing.group 0"], [0, 200, 0, 0, 0, 0]);
  assert.deepEqual(v["turing.group 1"], [100, 0, 0, 0, 0, 300]);
  assert.deepEqual(v["turing.group 2"], [400, 0, 0, 0, 0, 0]);
});

test("a Turing saved before the voices (a bit for each group) loads with the same group lists: each lane its first group and its place in it", () => {
  let c = addModule(stepped(emptyChain()), "turing", 0);
  c = addGroup(addGroup(addLane(addLane(c, "turing"), "turing"), "turing"), "turing");
  const saved = JSON.parse(JSON.stringify(turing(c)));
  delete saved.tables.group;
  delete saved.tables.voice;
  saved.tables.groups = [2, 1, 2, 0]; // lanes 1 and 3 in group 2, lane 2 in group 1, lane 4 in none
  const loaded = upgradeChain({ ...c, modules: [saved] });
  assert.deepEqual(groupsOf(loaded, 4), [2, 1, 2, 0]);
  assert.deepEqual(voices(loaded, 4), [1, 1, 2, 4]);
  assert.equal(turing(loaded).tables!.groups, undefined);
  assert.equal(upgradeLaneVoices(turing(loaded)), turing(loaded), "nothing more to do");
});

test("a Turing saved with several `all` outputs (the dealing of before) loads with groups of the same lanes, and what read `all k` reads `group k`", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "drums", 1);
  c = addLane(addLane(c, "turing"), "turing");
  const saved = JSON.parse(JSON.stringify(c));
  const tm = saved.modules[0];
  tm.choices.push({ id: "allouts", label: "all outputs", options: ["1", "2", "3"], value: 1 });
  tm.outputs = ["step", "all 1", "all 2", "cv 1", "cv 2", "cv 3", "cv 4", "tape 1", "tape 2", "tape 3", "tape 4"];
  saved.modules[1].inputs.find((s: { name: string }) => s.name === "velocity").conn = { module: "turing", out: "all 2" };
  const loaded = upgradeChain(saved);
  const t = loaded.modules[0];
  assert.deepEqual(t.outputs.filter((o) => /^(step|group)/.test(o)), ["step", "group 0", "group 1", "group 2"]);
  assert.equal(t.choices!.some((x) => x.id === "allouts"), false, "the choice is gone");
  assert.deepEqual([0, 1, 2, 3].map((i) => [laneGroup(t, i), laneVoice(t, i)]), [[1, 1], [2, 1], [1, 2], [2, 2]], "lanes 1, 3 in group 1; 2, 4 in group 2");
  assert.deepEqual(loaded.modules[1].inputs.find((s) => s.name === "velocity")!.conn, { module: "turing", out: "group 2" });
});

test("a lane moves to another place: its slot and cable, its settings, its name, its loop and memory go with it; what reads its cv or tape follows", async () => {
  const { moveLane, setTuringName, setTuringTable } = await import("../../src/modules/turing/ops.ts");
  let c = addModule(addModule(addModule(stepped(emptyChain()), "knobs", 0), "turing", 1), "drums", 2);
  c = addLane(addLane(c, "turing"), "turing");
  // lane 1: a name, a length of its own, a cable on its input; the Drums read cv 1
  c = setTuringName(setTuringTable(c, "turing", "length", 0, 5), "turing", 0, "kick");
  c = setConn(c, "turing", { slot: "in 1" }, { module: "knobs", out: "knob 1" });
  c = setConn(c, "drums", { slot: "velocity" }, { module: "turing", out: "cv 1" });
  c = moveLane(c, "turing", 0, 2);
  const t = c.modules[1];
  assert.equal(t.names?.[2], "kick", "the name went to place 3");
  assert.equal(t.tables!.length[2], 5, "and its length");
  assert.equal(t.tables!.length[0], 0, "the lane that was second is first now");
  assert.deepEqual(t.inputs.find((s) => s.name === "in 1")?.conn, { module: "knobs", out: "knob 1" }, "its slot and its cable");
  assert.deepEqual(t.inputs.filter((s) => /^in \d+$/.test(s.name)).map((s) => s.name), ["in 2", "in 3", "in 1", "in 4"]);
  assert.deepEqual(c.modules[2].inputs.find((s) => s.name === "velocity")?.conn, { module: "turing", out: "cv 1" }, "the cable keeps its output name");
  // in the engine: the loops and the memory move with the lane
  const lp = new LivePath();
  const c2 = addLane(addModule(stepped(emptyChain()), "turing", 0), "turing");
  const route = liveRouteOf(c2)!;
  lp.frame(route);
  [100, 200, 300].forEach((value, lane) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane, at: 0, value } }));
  lp.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 1 } });
  lp.nodeCommand("turing", { op: "own", cmd: { op: "moveLane", from: 0, to: 2 } });
  const view = loopView(lp, "turing")!;
  assert.deepEqual(view.lanes.map((l) => l.steps[0]), [200, 300, 100], "the loops");
  lp.nodeCommand("turing", { op: "own", cmd: { op: "recall", slot: 1 } });
  assert.deepEqual(loopView(lp, "turing")!.lanes.map((l) => l.steps[0]), [200, 300, 100], "and the memory slot");
});

test("the output `all` of before is `group 0`, and what read it still does", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "drums", 1);
  c = setConn(c, "drums", { slot: "velocity" }, { module: "turing", out: "group 0" });
  const saved = JSON.parse(JSON.stringify(c).split('"group 0"').join('"all"'));
  const loaded = upgradeChain(saved);
  assert.deepEqual(loaded.modules[0].outputs, c.modules[0].outputs);
  assert.deepEqual(loaded.modules[1].inputs.find((s) => s.name === "velocity")!.conn, { module: "turing", out: "group 0" });
  assert.equal(groupCountOf(loaded.modules[0]), 0, "group 0 is always there, it is not one that was added");
});
