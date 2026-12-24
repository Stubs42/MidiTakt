// Main lanes keep one length: the module's `length` toggle (fixed | dynamic) is the length mode of the lanes
// set to `main`; a dynamic insert or delete on them moves the `length` knob and the loop markers `from` / `to`. An own-length lane keeps its own length and mode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { setChoice, setKnob } from "../../src/ui/chain.ts";
import { clipboardEditChain, setTuringTable } from "../../src/modules/turing/ops.ts";
import type { Chain } from "../../src/modules/types.ts";

const knob = (c: Chain, id: string, k: string): number => c.modules.find((m) => m.id === id)!.knobs.find((x) => x.id === k)!.value;
function sequencer(dynamic: boolean) {
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = setKnob(setKnob(setKnob(c, id, "length", 8), id, "from", 3), id, "to", 6);
  if (dynamic) c = setChoice(c, id, "lengthmode", 1);
  return { c, id };
}

test("every module with lanes has the length toggle, fixed to start with", () => {
  for (const type of ["turing", "sequence", "sequencer"]) {
    const m = addModule(emptyChain(), type, 0).modules[0];
    const choice = m.choices?.find((x) => x.id === "lengthmode");
    assert.deepEqual(choice?.options, ["fixed", "dynamic"], type);
    assert.equal(choice?.value, 0, type);
    assert.ok(m.layout?.some((x) => x.button === "lengthmode"), `${type}: on the face`);
  }
});

test("dynamic: an insert on the main lanes makes the length knob one longer and moves the loop end", () => {
  const { c, id } = sequencer(true);
  const next = clipboardEditChain(c, id, [0, 1].map((lane) => ({ lane, edit: { kind: "insert" as const, at: 3, from: 3 } })), 8, false);
  assert.ok(next);
  assert.equal(knob(next, id, "length"), 9);
  assert.equal(knob(next, id, "from"), 3);
  assert.equal(knob(next, id, "to"), 7);
  const tables = next.modules[0].tables!;
  assert.equal(tables.length?.[0] ?? 0, 0, "lane 1 stays main");
  assert.equal(tables.length?.[1] ?? 0, 0, "lane 2 stays main");
});

test("dynamic: a delete before the loop pulls both markers back", () => {
  const { c, id } = sequencer(true);
  const next = clipboardEditChain(c, id, [0, 1].map((lane) => ({ lane, edit: { kind: "delete" as const, steps: [0] } })), 8, false);
  assert.equal(knob(next!, id, "length"), 7);
  assert.equal(knob(next!, id, "from"), 2);
  assert.equal(knob(next!, id, "to"), 5);
});

test("fixed: the strip does not change", () => {
  const { c, id } = sequencer(false);
  assert.equal(clipboardEditChain(c, id, [{ lane: 0, edit: { kind: "insert", at: 3, from: 3 } }], 8, true), c);
});

test("the page and the strip disagree on the mode: nothing", () => {
  const { c, id } = sequencer(false);
  assert.equal(clipboardEditChain(c, id, [{ lane: 0, edit: { kind: "insert", at: 3, from: 3 } }], 8, false), null);
});

test("an own-length lane keeps its own mode; the main length and the markers stay", () => {
  let { c, id } = sequencer(false);
  c = setTuringTable(setTuringTable(c, id, "length", 1, 8), id, "lengthMode", 1, 1);
  const next = clipboardEditChain(c, id, [{ lane: 1, edit: { kind: "insert", at: 2, from: 2 } }], 8, false);
  assert.equal(next!.modules[0].tables!.length[1], 9);
  assert.equal(knob(next!, id, "length"), 8);
  assert.equal(knob(next!, id, "to"), 6);
});
