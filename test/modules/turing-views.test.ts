import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addGroup, addLane, removeGroup, removeLane, setLaneGroup, setLaneVoice, swapVoices } from "../../src/modules/turing/ops.ts";
import { VIEWS, moveInView, orderedLanes, pasteView, selectView, setView, setViewHidden, setViewName, shownLanes, toggleViewGroup, viewIndex, viewOf } from "../../src/modules/turing/views.ts";

const t = (c: Chain) => c.modules.find((m) => m.type === "turing")!;
const order = (c: Chain) => orderedLanes(t(c));
const shown = (c: Chain) => shownLanes(t(c));

/** Kick and hat hits in group 1, their ratchets in group 2: lanes 0 kick, 1 hat, 2 kick ratchet (voice 1), 3 hat ratchet (voice 2). */
function drums(): Chain {
  let c = addModule(emptyChain(), "turing", 0);
  c = addGroup(addGroup(addLane(addLane(c, "turing"), "turing"), "turing"), "turing");
  c = setLaneGroup(setLaneGroup(c, "turing", 0, 1), "turing", 1, 1);
  c = setLaneGroup(setLaneGroup(c, "turing", 2, 2), "turing", 3, 2);
  c = setLaneVoice(setLaneVoice(c, "turing", 2, 1), "turing", 3, 2);
  return c;
}

test("a view not yet touched shows all lanes as they stand; there are eight of them", () => {
  const c = drums();
  assert.equal(VIEWS, 8);
  assert.equal(viewIndex(t(c)), 0);
  assert.deepEqual(order(c), [0, 1, 2, 3]);
  assert.deepEqual(shown(c), [0, 1, 2, 3]);
});

test("sorted: by voice, within a voice by group; a move swaps groups within the voice only, per voice or common", () => {
  let c = setView(drums(), "turing", { sort: true });
  assert.deepEqual(order(c), [0, 2, 1, 3]);
  assert.equal(moveInView(c, "turing", 0, 1), c, "another voice: refused");
  c = moveInView(c, "turing", 2, 0); // the kick ratchet above the kick
  assert.deepEqual(order(c), [2, 0, 1, 3], "the voice of the kick alone");
  c = setView(c, "turing", { common: true });
  assert.deepEqual(order(c), [0, 2, 1, 3], "the common order is its own");
  c = moveInView(c, "turing", 2, 0);
  assert.deepEqual(order(c), [2, 0, 3, 1], "every voice");
  c = setView(c, "turing", { common: false });
  assert.deepEqual(order(c), [2, 0, 1, 3], "the order of each voice is back");
  c = swapVoices(c, "turing", 1, 2);
  assert.deepEqual(order(c), [1, 3, 2, 0], "the order of a voice goes with it");
});

test("by hand: a move changes the view alone, not the lanes; a new lane stands at the end, a removed one is forgotten", () => {
  let c = moveInView(drums(), "turing", 3, 0);
  assert.deepEqual(order(c), [3, 0, 1, 2]);
  assert.deepEqual(t(c).inputs.filter((s) => /^in /.test(s.name)).map((s) => s.name), ["in 1", "in 2", "in 3", "in 4"]);
  c = addLane(c, "turing");
  assert.deepEqual(order(c), [3, 0, 1, 2, 4]);
  c = setViewHidden(c, "turing", 1, true);
  c = addLane(removeLane(c, "turing", 1), "turing"); // its slot number is used again
  assert.deepEqual(shown(c), order(c), "the new lane is not hidden");
});

test("each view has its own settings; filters; name, copy and paste; kept over a load; groups removed move down", () => {
  let c = toggleViewGroup(drums(), "turing", 2);
  assert.deepEqual(shown(c), [0, 1]);
  c = selectView(c, "turing", 3);
  assert.deepEqual(shown(c), [0, 1, 2, 3], "view 4 is its own");
  c = setViewName(setView(c, "turing", { sort: true, hue: 120 }), "turing", 3, "ratchets");
  assert.equal(viewOf(t(c)).name, "ratch", "5 characters");
  c = pasteView(c, "turing", 0, viewOf(t(c), 3));
  assert.deepEqual(viewOf(t(c), 0), viewOf(t(c), 3), "all of it, name and colour too");
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(t(loaded).views, t(c).views);
  c = toggleViewGroup(selectView(c, "turing", 0), "turing", 2);
  c = removeGroup(c, "turing", 1);
  assert.deepEqual(viewOf(t(c)).off, [1], "group 2 is group 1 now");
});

test("a group has a name and a colour of its own: the output keeps its name, a removed group takes them along", async () => {
  const { groupLook, groupName, setGroupLook } = await import("../../src/modules/turing/ops.ts");
  let c = drums();
  assert.equal(groupName(t(c), 2), "group 2");
  c = setGroupLook(setGroupLook(c, "turing", 2, { name: "ratchets", hue: 120 }), "turing", 0, { name: "rest" });
  assert.deepEqual(groupLook(t(c), 2), { name: "ratch", hue: 120 });
  assert.ok(t(c).outputs.includes("group 2"));
  assert.deepEqual(t(upgradeChain(JSON.parse(JSON.stringify(c)))).groupLooks, t(c).groupLooks);
  c = removeGroup(c, "turing", 1);
  assert.deepEqual(groupLook(t(c), 1), { name: "ratch", hue: 120 });
  assert.equal(groupName(t(c), 0), "rest");
});

test("lane and group names are unique aliases for Auto while pinned connections keep their IDs", async () => {
  const { outName, resolve, setConn, renameOutput } = await import("../../src/ui/chain.ts");
  const { setTuringName, setGroupLook } = await import("../../src/modules/turing/ops.ts");
  let c = addGroup(addModule(emptyChain(), "turing", 0), "turing");
  c = addModule(c, "math", 1);
  assert.equal(outName(t(c), "tape 1"), "cv 1 tape");
  assert.deepEqual(resolve(c, 1, "cv 1 tape", "auto"), { module: "turing", out: "tape 1" });
  assert.equal(resolve(c, 1, "tape 1", "auto"), null);
  assert.deepEqual(resolve(c, 1, "tape 1", { module: "turing", out: "tape 1" }), { module: "turing", out: "tape 1" });
  c = setConn(c, "math", { slot: "a1" }, { module: "turing", out: "cv 1" });
  c = setTuringName(c, "turing", 0, "Kick");
  assert.equal(outName(t(c), "cv 1"), "Kick");
  assert.equal(outName(t(c), "tape 1"), "Kick tape");
  assert.deepEqual(resolve(c, 1, "Kick", "auto"), { module: "turing", out: "cv 1" });
  assert.deepEqual(c.modules[1].inputs.find((s) => s.name === "a1")?.conn, { module: "turing", out: "cv 1" });
  assert.equal(setTuringName(c, "turing", 1, "kick"), c);
  assert.equal(setGroupLook(c, "turing", 1, { name: "step" }), c);
  assert.equal(setGroupLook(c, "turing", 1, { name: "Kick" }), c);
  assert.equal(renameOutput(c, "turing", "mem", "Kick"), c);
  const legacy = { ...t(c), groupLooks: [{ name: "", hue: -1 }, { name: "step", hue: -1 }] };
  assert.equal(outName(legacy, "group 1"), "group 1");
  assert.equal(outName(legacy, "step"), "step");
  let sequence = addModule(addModule(emptyChain(), "sequence", 0), "head", 1);
  assert.equal(outName(sequence.modules[0], "tape 1"), "cv 1 tape");
  assert.equal(resolve(sequence, 1, "tape 1", "auto"), null);
  assert.deepEqual(resolve(sequence, 1, "cv 1 tape", "auto"), { module: "sequence", out: "tape 1" });
  sequence = setTuringName(sequence, "sequence", 0, "Kick");
  assert.equal(outName(sequence.modules[0], "tape 1"), "Kick tape");
  assert.deepEqual(resolve(sequence, 1, "Kick tape", "auto"), { module: "sequence", out: "tape 1" });
});
