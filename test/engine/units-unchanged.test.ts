// Undo of one's own (approach B): a unit is taken back only where the value is still what its step left; what changed since, by anyone or anything, is left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unchangedSince } from "../../src/engine/units.ts";
import type { Unit } from "../../src/engine/units.ts";

const root = { a: { b: 2 }, list: [{ id: "x", v: 1 }, { id: "y", v: 2 }, { id: "z", v: 3 }], nums: [5, 9] };

test("a value still as the step left it is taken back", () => {
  const u: Unit = { at: ["a", "b"], was: 2, set: 1 };
  assert.deepEqual(unchangedSince(root, u), u);
});

test("a value changed since is left", () => {
  assert.equal(unchangedSince(root, { at: ["a", "b"], was: 7, set: 1 }), null);
});

test("a value changed and changed back is taken back", () => {
  const u: Unit = { at: ["list", { k: "y" }, "v"], was: 2, set: 0 };
  assert.deepEqual(unchangedSince(root, u), u);
});

test("cells: only the cells still as they were are taken", () => {
  assert.deepEqual(unchangedSince(root, { at: ["nums"], cells: [[0, 5, 1], [1, 6, 2]] }), { at: ["nums"], cells: [[0, 5, 1]] });
  assert.equal(unchangedSince(root, { at: ["nums"], cells: [[0, 4, 1]] }), null);
});

test("an order whose keys still stand as they were is taken; one reordered since is left", () => {
  const u: Unit = { at: ["list"], order: ["z", "x"], was: ["x", "z"] };
  assert.deepEqual(unchangedSince(root, u), u);
  assert.equal(unchangedSince(root, { at: ["list"], order: ["x", "z"], was: ["z", "x"] }), null);
});

test("an add whose target is still absent is taken; a removal whose target is gone is left", () => {
  const add: Unit = { at: ["list", { k: "w" }], set: { id: "w", v: 0 } };
  assert.deepEqual(unchangedSince(root, add), add);
  assert.equal(unchangedSince(root, { at: ["list", { k: "w" }], was: { id: "w", v: 0 } }), null);
  assert.equal(unchangedSince(root, { at: ["list", { k: "x" }], set: { id: "x", v: 5 } }), null, "an add whose target is there now is left");
});
