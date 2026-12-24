import { test } from "node:test";
import { Stream } from "../src/engine/stream.ts";
import assert from "node:assert/strict";
import { addModule, emptyChain, renameInput, renameOutput, resolve, setConn, slotName, upgradeChain } from "../src/ui/strip.ts";
import { parseProject, serializeProject } from "../src/ui/project.ts";
import { liveSlot } from "../src/ui/chain.ts";

// MIDI in (gate, pitch, velocity ...) → Attenuator → MIDI out
const chain = () => addModule(addModule(addModule(emptyChain(), "midi-in", 0), "attenuator", 1), "midi-out", 2);
const at = (c: ReturnType<typeof chain>, type: string) => c.modules.findIndex((m) => m.type === type);

test("auto falls back to a published name only when no local output matches", () => {
  let c = { ...chain(), published: ["velocity", "brightness"] };
  const att = c.modules[1].id;
  c = setConn(c, att, { slot: "in" }, "auto");
  c = renameInput(c, att, "in", "velocity");
  assert.deepEqual(resolve(c, 1, "in", "auto"), { module: c.modules[0].id, out: "velocity" });

  c = renameInput(c, att, "in", "brightness");
  assert.deepEqual(resolve(c, 1, "in", "auto"), { module: null, out: "brightness", bus: "brightness" });
  assert.deepEqual(liveSlot(c, 1, "in", { buses: Stream.from({ brightness: [1234] }) }), [1234]);
  assert.equal(resolve({ ...c, published: ["Brightness"] }, 1, "in", "auto"), null);
  assert.equal(resolve(c, 1, "in", "none"), null);
});

test("a bus: the input and the output of an Attenuator named velocity, with auto: it takes the velocity on the left and is the velocity for MIDI out", () => {
  let c = chain();
  const att = c.modules[1].id;
  c = setConn(c, att, { slot: "in" }, "auto");
  // before: the input finds nothing (no output is called `in`), MIDI out's velocity comes from MIDI in
  assert.equal(resolve(c, 1, "in", "auto"), null);
  assert.deepEqual(resolve(c, at(c, "midi-out"), "velocity", "auto"), { module: c.modules[0].id, out: "velocity" });
  c = renameOutput(renameInput(c, att, "in", "velocity"), att, "out", "velocity");
  assert.equal(slotName(c.modules[1].inputs[0]), "velocity");
  assert.deepEqual(resolve(c, 1, "in", "auto"), { module: c.modules[0].id, out: "velocity" }, "the input takes the velocity of MIDI in");
  assert.deepEqual(resolve(c, at(c, "midi-out"), "velocity", "auto"), { module: att, out: "out" }, "MIDI out takes the velocity of the Attenuator");
  // names of their own, different: the input takes velocity, the output is something else
  const other = renameOutput(c, att, "out", "cutoff");
  assert.deepEqual(resolve(other, at(other, "midi-out"), "velocity", "auto"), { module: other.modules[0].id, out: "velocity" }, "the output is no velocity any more");
});

test("a pinned cable is an address: a rename of the output does not touch it; the names are unique in a module; an empty name is the own name again", () => {
  let c = chain();
  const att = c.modules[1].id;
  c = setConn(c, c.modules[2].id, { slot: "velocity" }, { module: att, out: "out" });
  c = renameOutput(c, att, "out", "brightness");
  assert.deepEqual(c.modules[2].inputs.find((s) => s.name === "velocity")!.conn, { module: att, out: "out" });
  assert.deepEqual(resolve(c, 2, "velocity", c.modules[2].inputs.find((s) => s.name === "velocity")!.conn), { module: att, out: "out" }, "still connected");
  // a name another input of the module has is refused (the Turing has several inputs)
  let t = addModule(emptyChain(), "turing", 0);
  t = renameInput(t, t.modules[0].id, "in 1", "velocity");
  assert.equal(renameInput(t, t.modules[0].id, "in 2", "velocity"), t, "a name another input has is refused");
  assert.equal("alias" in renameInput(c, att, "in", "").modules[1].inputs[0], false);
  assert.equal("outAlias" in renameOutput(c, att, "out", "").modules[1], false, "an empty name: its own again");
});

test("the names are kept over a save and a load", () => {
  let c = chain();
  const att = c.modules[1].id;
  c = renameOutput(renameInput(c, att, "in", "velocity"), att, "out", "velocity");
  const up = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.equal(up.modules[1].inputs[0].alias, "velocity");
  assert.deepEqual(up.modules[1].outAlias, { out: "velocity" });
  const back = parseProject(serializeProject({ name: "P", strips: [{ id: "Track 1", name: "Track 1", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.equal(back.strips[0].chain.modules[1].inputs[0].alias, "velocity");
});
