// What reads an output across the Tracks (Heads on Tracks below that play a published tape are drawn on the Sequence): the rule of the engine (which Publish row a
// published name reads, `publishersFor`) shared with the page, so both find the same reader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, addPublishRow, emptyChain, renamePublishRow, setConn, setPublishLate } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";
import { publishersFor, readersAcross } from "../src/ui/readers.ts";
import { lateBusKey } from "../src/ui/chain.ts";

/** The readers that are Heads (a Publish row reads the tape too). */
const heads = (list: { track: number; module: string; slot: string }[]) => list.filter((r) => r.slot.startsWith("tape"));
/** A Track with a Sequence whose `tape 1` is published as `name` (late or not). */
function sequenceTrack(name: string, late = false): Chain {
  let c = addModule(addModule(emptyChain(), "sequence", 0), "publish", 1);
  c = renamePublishRow(addPublishRow(c, "publish", { module: c.modules[0].id, out: "tape 1" }), "publish", "s1", name);
  return late ? setPublishLate(c, "publish", "s1", true) : c;
}
/** A Track with a Head whose `tape 1` reads the published name (the Track knows the name as the page tells it: above, or late below). */
function headTrack(name: string, late = false): Chain {
  const c = { ...addModule(emptyChain(), "head", 0), ...(late ? { laterPublished: { [name]: { visible: true } } } : { published: [name] }) } as Chain;
  return setConn(c, c.modules[0].id, { slot: "tape 1" }, { bus: name, ...(late ? { late: true } : {}) });
}

test("readers across: a Head in the strip of the Sequence reads its tape", () => {
  let c = addModule(addModule(emptyChain(), "sequence", 0), "head", 1);
  c = setConn(c, c.modules[1].id, { slot: "tape 1" }, { module: c.modules[0].id, out: "tape 1" });
  assert.deepEqual(readersAcross([c], 0, c.modules[0].id, "tape 1"), [{ track: 0, module: c.modules[1].id, slot: "tape 1" }]);
  assert.deepEqual(readersAcross([c], 0, c.modules[0].id, "tape 2"), []);
});

test("readers across: a Head on a Track below reads the published tape; the nearest publisher above wins, as in the engine", () => {
  const top = sequenceTrack("seq");
  const mid = sequenceTrack("seq");
  const below = headTrack("seq");
  const seqOf = (c: Chain) => c.modules[0].id;
  assert.deepEqual(heads(readersAcross([top, below], 0, seqOf(top), "tape 1")).map((r) => [r.track, r.slot]), [[1, "tape 1"]]);
  // (the Track between publishes the same name: the Head reads that one)
  assert.deepEqual(heads(readersAcross([top, mid, below], 0, seqOf(top), "tape 1")), []);
  assert.equal(heads(readersAcross([top, mid, below], 1, seqOf(mid), "tape 1")).length, 1);
  assert.deepEqual(publishersFor([top, mid, below], 2, "seq").map((p) => p.track), [1, 0]);
});

test("readers across: a late cable reads the late row from any Track, a Head above too", () => {
  const head = headTrack("seq", true);
  const seq = sequenceTrack("seq", true);
  assert.deepEqual(heads(readersAcross([head, seq], 1, seq.modules[0].id, "tape 1")).map((r) => r.track), [0]);
  assert.deepEqual(publishersFor([head, seq], 0, lateBusKey("seq")).map((p) => p.track), [1]);
});
