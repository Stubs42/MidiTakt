import { test } from "node:test";
import assert from "node:assert/strict";
import { blockLimits, moveBlock } from "../src/ui/chain.ts";
import { pasteModules } from "../src/ui/clipboard.ts";
import { addModule, emptyChain, setConn } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";

const ids = (c: Chain): string[] => c.modules.map((m) => m.id);
/** five free modules: Text, Knobs, Range, Text, Range (no cables) */
function five(): Chain {
  let c = emptyChain();
  for (const t of ["text", "knobs", "range", "text", "range"]) c = addModule(c, t, c.modules.length);
  return c;
}

test("a block of neighbours moves as a whole, its order kept; the place is that of its first module among the others", () => {
  const c = five();
  const [a, b, x, d, e] = ids(c);
  // b and x together to the end (behind the other three: place 3), and to the front
  assert.deepEqual(ids(moveBlock(c, 1, 2, 3)), [a, d, e, b, x]);
  assert.deepEqual(ids(moveBlock(c, 1, 2, 0)), [b, x, a, d, e]);
  assert.deepEqual(ids(moveBlock(c, 1, 2, 1)), ids(c), "the place it has is no change");
  assert.equal(moveBlock(c, 1, 2, 1), c);
  // out of range is clamped, a block of one is a plain move
  assert.deepEqual(ids(moveBlock(c, 3, 2, 99)), ids(c));
  assert.deepEqual(ids(moveBlock(c, 3, 2, -5)), [d, e, a, b, x]);
  assert.deepEqual(ids(moveBlock(c, 0, 1, 2)), [b, x, a, d, e]);
  assert.deepEqual(blockLimits(c, 1, 2), [0, 3]);
});

test("a block stays behind what it is pinned to and before what is pinned to it", () => {
  let c = five();
  const [a, b, x, d, e] = ids(c);
  // pin a knob of the Range x to an output of the Knobs module b
  c = setConn(c, x, { knob: c.modules[2].knobs[0].id }, { module: b, out: c.modules[1].outputs[0] });
  // moving the block [x, d] cannot go in front of b (x is pinned to it)
  assert.deepEqual(blockLimits(c, 2, 2), [2, 3]);
  assert.deepEqual(ids(moveBlock(c, 2, 2, 0)), ids(c));
  assert.deepEqual(ids(moveBlock(c, 2, 2, 3)), [a, b, e, x, d]);
  // the block [a, b] cannot go behind x (x is pinned to b)
  c = setConn(c, e, { knob: c.modules[4].knobs[0].id }, { module: x, out: "pitch" });
  assert.deepEqual(blockLimits(c, 0, 2), [0, 0]);
  // the block [x, d] cannot go behind e (e is pinned to x): from place 2 (behind a, b) to place 2
  assert.deepEqual(blockLimits(c, 2, 2), [2, 2]);
});

test("a paste tells which id each module got", () => {
  const c = five();
  const r = pasteModules(c, { modules: [c.modules[0], c.modules[2]] }, 5);
  assert.equal(r.ids.length, 2);
  assert.deepEqual([...r.renamed.keys()], [c.modules[0].id, c.modules[2].id]);
  assert.deepEqual([...r.renamed.values()], r.ids);
  assert.ok(r.ids.every((id) => !ids(c).includes(id)), "the ids that are taken got new ones");
});
