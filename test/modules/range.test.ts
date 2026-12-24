import { test } from "node:test";
import { played } from "../legacy.ts";
import assert from "node:assert/strict";
import {
  liveRouteOf,
  emptyChain,
  addModule,
  MODULE_KINDS,
  setKnob,
} from "../../src/ui/strip.ts";

test("a Range module has two note knobs and keeps only the notes between them; it never breaks the route", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "range", 1), "midi-out", 2);
  const m = () => c.modules[1];
  assert.equal(m().title, "Range");
  assert.deepEqual(m().outputs, ["gate", "pitch", "velocity"]);
  assert.deepEqual(m().knobs.map((k) => [k.id, k.format, k.value]), [["lo", "note", 48], ["hi", "note", 127]]);
  assert.deepEqual(m().inputs.map((x) => x.name), ["gate", "pitch", "velocity"]);
  assert.ok(MODULE_KINDS.some((k) => k.type === "range"));
  assert.equal(played(c, 47), null);
  assert.equal(played(c, 48), 48);
  assert.equal(played(c, 127), 127);
  c = setKnob(setKnob(c, "range", "lo", 36), "range", "hi", 60);
  assert.equal(played(c, 35), null);
  assert.equal(played(c, 60), 60);
  assert.equal(played(c, 61), null);
  // the knobs may be crossed: the lower one is the lower end
  c = setKnob(setKnob(c, "range", "lo", 72), "range", "hi", 60);
  assert.equal(played(c, 66), 66);
  assert.equal(played(c, 50), null);
  // it sits among the other pitch modules; the modules after it see only what it lets pass
  const q = addModule(c, "quantizer", 2);
  assert.equal(liveRouteOf(q)!.nodes!.length, 3); // (MIDI in is a node too)
});
