// Sequence-like modules are known by what they have (their lane slots say so), not by their type: a module whose lanes the live path keeps as loops, and one whose lanes never step by
// chance (a Sequence; later the Sequencer).

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { isStepless, keepsLoops } from "../../src/modules/turing/core.ts";
import { laneOutputIds } from "../../src/modules/turing/output-names.ts";
import type { Module } from "../../src/modules/types.ts";

const made = (type: string): Module => addModule(emptyChain(), type, 0).modules.find((m) => m.type === type)!;

test("keepsLoops: a Turing and a Sequence keep loops, a Head does not", () => {
  assert.equal(keepsLoops(made("turing")), true);
  assert.equal(keepsLoops(made("sequence")), true);
  assert.equal(keepsLoops(made("head")), false);
});

test("isStepless: a Sequence is stepless, a Turing is not", () => {
  assert.equal(isStepless(made("sequence")), true);
  assert.equal(isStepless(made("turing")), false);
});

test("a module whose lane slots say stepless has a Sequence's lane outputs, whatever its type", () => {
  const seq = made("sequence");
  const other: Module = { ...seq, type: "something" };
  assert.deepEqual(laneOutputIds(other, 0), ["tape 1"]);
  assert.deepEqual(laneOutputIds(made("turing"), 0), ["cv 1", "tape 1"]);
});
