// the `in` slot of a lane is called after its lane: its name (without `in`), else `in <voice>`; it follows a new voice or name, and auto looks for that name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, resolve } from "../../src/ui/strip.ts";
import { slotName } from "../../src/ui/chain.ts";
import { addGroup, addLane, removeLane, setLaneGroup, setLaneVoice, setTuringName } from "../../src/modules/turing/ops.ts";
import { stepped } from "./drive.ts";
import type { Chain } from "../../src/ui/strip.ts";

const mod = (c: Chain, id: string) => c.modules.find((m) => m.id === id)!;
const shown = (c: Chain, id: string): string[] => {
  const m = mod(c, id);
  return m.inputs.filter((s) => /^in \d+$/.test(s.name)).map((s) => slotName(s, m));
};

for (const kind of ["sequencer", "turing"]) {
  test(`${kind}: a lane's in slot shows its voice, and follows a new voice`, () => {
    let c = addModule(stepped(emptyChain()), kind, 0);
    const id = c.modules[0].id;
    while (shown(c, id).length < 3) c = addLane(c, id);
    assert.deepEqual(shown(c, id), ["in 1", "in 2", "in 3"]);
    c = setLaneVoice(c, id, 2, 5);
    assert.deepEqual(shown(c, id), ["in 1", "in 2", "in 5"]);
  });

  test(`${kind}: after removing and adding lanes the in slots still name their lanes`, () => {
    let c = addModule(stepped(emptyChain()), kind, 0);
    const id = c.modules[0].id;
    while (shown(c, id).length < 3) c = addLane(c, id);
    c = setLaneVoice(c, id, 0, 4);
    c = removeLane(c, id, 1);
    c = addLane(c, id);
    // the new lane takes the lowest voice no lane has: 1
    assert.deepEqual(shown(c, id), ["in 4", "in 3", "in 1"]);
  });

  test(`${kind}: a named lane's in slot carries the name; a name the user gave the slot wins`, () => {
    let c = addModule(stepped(emptyChain()), kind, 0);
    const id = c.modules[0].id;
    while (shown(c, id).length < 2) c = addLane(c, id);
    c = setTuringName(c, id, 1, "Hats");
    assert.deepEqual(shown(c, id), ["in 1", "Hats"], "the lane's name alone");
    const m = mod(c, id);
    assert.equal(slotName({ ...m.inputs.find((s) => s.name === "in 1")!, alias: "mine" }, m), "mine");
  });

  test(`${kind}: two unnamed lanes with one voice in two groups are told apart by the group`, () => {
    let c = addModule(stepped(emptyChain()), kind, 0);
    const id = c.modules[0].id;
    while (shown(c, id).length < 2) c = addLane(c, id);
    c = addGroup(c, id);
    c = setLaneGroup(c, id, 1, 1);
    c = setLaneVoice(c, id, 1, 1);
    assert.deepEqual(shown(c, id), ["in 1", "in 1.1"]);
  });
}

test("auto on a lane's in slot looks for the lane's name on the left", () => {
  let c = addModule(addModule(stepped(emptyChain()), "sequencer", 0), "sequencer", 1);
  const [a, b] = c.modules.map((m) => m.id);
  c = setTuringName(c, a, 0, "Kick");
  c = setTuringName(c, b, 0, "Kick");
  // the right Sequencer's first lane: `Kick`; the left Sequencer's lane is called so: auto finds it
  const at = c.modules.findIndex((m) => m.id === b);
  const s = mod(c, b).inputs.find((x) => x.name === "in 1")!;
  assert.deepEqual(resolve({ ...c, modules: c.modules.map((m) => (m.id === b ? { ...m, inputs: m.inputs.map((x) => (x.name === "in 1" ? { ...x, conn: "auto" as const } : x)) } : m)) }, at, "in 1", "auto"), { module: a, out: "value 1" });
  assert.equal(slotName(s, mod(c, b)), "Kick");
});

test("sequencer: an unnamed lane's outputs follow its voice (value <voice>, cv <voice> tape); a named one keeps its name", async () => {
  const { outName } = await import("../../src/ui/chain.ts");
  let c = addModule(stepped(emptyChain()), "sequencer", 0);
  const id = c.modules[0].id;
  while (shown(c, id).length < 3) c = addLane(c, id);
  c = setLaneVoice(c, id, 2, 7);
  c = setTuringName(c, id, 0, "Kick");
  const m = mod(c, id);
  assert.deepEqual(["value 1", "value 2", "value 3"].map((o) => outName(m, o)), ["Kick", "value 2", "value 7"]);
  assert.deepEqual(["tape 1", "tape 3"].map((o) => outName(m, o)), ["Kick tape", "cv 7 tape"]);
});

test("turing: unnamed lanes sharing a voice in two groups: cv <voice>.<group>", async () => {
  const { outName } = await import("../../src/ui/chain.ts");
  let c = addModule(stepped(emptyChain()), "turing", 0);
  const id = c.modules[0].id;
  while (shown(c, id).length < 2) c = addLane(c, id);
  c = setLaneGroup(addGroup(c, id), id, 1, 1);
  c = setLaneVoice(c, id, 1, 1);
  const m = mod(c, id);
  assert.deepEqual(["cv 1", "cv 2"].map((o) => outName(m, o)), ["cv 1", "cv 1.1"]);
});
