// Stage 2a: what becomes of a cable through the edits (server processing plan, "Stream and connections"). A pinned cable follows its output; when the output is deleted
// the cable is disconnected; a cable by name looks again; a disconnected input stays disconnected.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, addPublishRow, emptyChain, moveModule, renameOutput, resolve, setConn } from "../src/ui/strip.ts";
import { removeModule, setChoiceConn } from "../src/ui/chain.ts";
import { addMidiInRow, removeMidiInRow } from "../src/modules/midi-in/ops.ts";
import { parseProject, serializeProject, newStrip } from "../src/ui/project.ts";
import { Session } from "../src/ui/session.ts";
import type { Chain, Conn } from "../src/modules/types.ts";

/** a Math on the left; an Attenuator (slot `in`, knob `offset`) and an Arp (choice `direction`) pinned to its r1, and a Publish row of it */
function pinned(): Chain {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "math", 0), "attenuator", 1), "arp", 2), "publish", 3);
  const r1 = { module: "math", out: "r1" };
  c = setConn(c, "attenuator", { slot: "in" }, r1);
  c = setConn(c, "attenuator", { knob: "offset" }, r1);
  c = setChoiceConn(c, "arp", "direction", r1);
  return addPublishRow(c, "publish", r1);
}
const connOf = (c: Chain, id: string, what: "slot" | "knob" | "choice", name: string): Conn | undefined => {
  const m = c.modules.find((x) => x.id === id)!;
  if (what === "slot") return m.inputs.find((s) => s.name === name)?.conn;
  if (what === "knob") return m.knobs.find((k) => k.id === name)?.conn;
  return m.choices?.find((x) => x.id === name)?.conn;
};

test("deleting a module disconnects every cable pinned to it: a slot, a knob, a choice and a Publish row; undo brings the pins back", () => {
  const before = pinned();
  const pub = before.modules.find((m) => m.type === "publish")!.inputs[0].name;
  const after = removeModule(before, "math");
  assert.equal(connOf(after, "attenuator", "slot", "in"), "none", "a slot is disconnected, it does not look for a name");
  assert.equal(connOf(after, "attenuator", "knob", "offset"), "none");
  assert.equal(connOf(after, "arp", "choice", "direction"), undefined, "a choice without a cable");
  assert.equal(connOf(after, "publish", "slot", pub), "none");
  let chain = before;
  const s = new Session({ limit: 10, timer: { set: (fn: () => void) => { fn(); return 0; }, clear: () => undefined } });
  s.add("chain", { capture: () => chain, restore: (c: Chain) => { chain = c; } } as never);
  s.reset();
  chain = after;
  s.changed(["chain"]);
  assert.equal(s.undo(), true);
  assert.deepEqual(connOf(chain, "attenuator", "slot", "in"), { module: "math", out: "r1" });
  assert.deepEqual(connOf(chain, "attenuator", "knob", "offset"), { module: "math", out: "r1" });
  assert.deepEqual(connOf(chain, "arp", "choice", "direction"), { module: "math", out: "r1" });
});

test("removing a MIDI in row disconnects the slot pinned to it", () => {
  let c = addMidiInRow(addModule(addModule(emptyChain(), "midi-in", 0), "attenuator", 1), "midi-in", "cc", 74);
  c = setConn(c, "attenuator", { slot: "in" }, { module: "midi-in", out: "cc 74" });
  assert.equal(connOf(removeMidiInRow(c, "midi-in", "cc 74"), "attenuator", "slot", "in"), "none");
});

test("renaming an output keeps the pins on it; a slot by name finds the output of the new name", () => {
  let c = pinned();
  c = setConn(c, "attenuator", { slot: "offset" }, "auto");
  const renamed = renameOutput(c, "math", "r1", "level");
  assert.deepEqual(resolve(renamed, 1, "in", connOf(renamed, "attenuator", "slot", "in")!), { module: "math", out: "r1" });
  const byName = renameOutput(c, "math", "r1", "offset");
  assert.deepEqual(resolve(byName, 1, "offset", "auto"), { module: "math", out: "r1" });
});

test("moving a module within its limits keeps every pin", () => {
  let c = addModule(pinned(), "math", 0);
  const other = c.modules[0].id;
  c = moveModule(c, 0, 2);
  assert.notEqual(c.modules[0].id, other);
  assert.deepEqual(connOf(c, "attenuator", "slot", "in"), { module: "math", out: "r1" });
  assert.deepEqual(connOf(c, "attenuator", "knob", "offset"), { module: "math", out: "r1" });
  assert.deepEqual(connOf(c, "arp", "choice", "direction"), { module: "math", out: "r1" });
});

test("an input set to none is none after the project is saved and loaded", () => {
  let c = { ...addModule(addModule(emptyChain(), "math", 0), "attenuator", 1), track: "Track 1" };
  c = setConn(c, "attenuator", { slot: "in" }, "none");
  const back = parseProject(serializeProject({ name: "P", strips: [{ ...newStrip("Track 1"), chain: c }], settings: {} }));
  assert.ok(typeof back !== "string", "the project loads");
  const loaded = back.strips[0].chain;
  assert.equal(connOf(loaded, "attenuator", "slot", "in"), "none");
});
