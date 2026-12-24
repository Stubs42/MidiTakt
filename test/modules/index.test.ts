import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { listOf } from "./lists.ts";
import { voiceAt } from "../../src/modules/index/live.ts";
import { addIndexPair, pairCountOf, removeIndexPair } from "../../src/modules/index/ops.ts";
import { INDEX_PAIRS_MAX } from "../../src/modules/index/definition.ts";

test("index: the voice of a list, and 0 past its voices", () => {
  assert.equal(voiceAt([10, 20, 30], 0), 10);
  assert.equal(voiceAt([10, 20, 30], 2), 30);
  assert.equal(voiceAt([10, 20, 30], 3), 0, "past the voices: 0");
  assert.equal(voiceAt([10, 20, 30], 15), 0, "the knob goes to 15, a list of three gives 0 above it");
  assert.equal(voiceAt([42], 1), 0, "a single value is not repeated");
  assert.equal(voiceAt([], 0), 0, "no voices: 0");
  assert.equal(voiceAt(null, 0), 0, "no list: 0");
});

test("index: one channel at first, + adds one, the menu takes it away (the last one stays)", () => {
  let c = emptyChain();
  c = addModule(c, "index", 0);
  const idx = c.modules[0];
  assert.deepEqual(idx.inputs.map((s) => [s.name, s.conn]), [["in 1", "auto"]]);
  assert.deepEqual(idx.outputs, ["out 1"]);
  assert.deepEqual(idx.knobs.map((k) => [k.id, k.min, k.max, k.value]), [["index", 0, 63, 0]]);

  c = addIndexPair(c, idx.id);
  c = addIndexPair(c, idx.id);
  assert.equal(pairCountOf(c.modules[0]), 3);
  assert.deepEqual(c.modules[0].inputs.map((s) => s.name), ["in 1", "in 2", "in 3"]);
  assert.deepEqual(c.modules[0].outputs, ["out 1", "out 2", "out 3"]);

  // a cable to `out 2` follows its channel when the first one goes (into the `in 1` of a second Index)
  c = addModule(c, "index", 1);
  const other = c.modules[1].id;
  c = setConn(c, other, { slot: "in 1" }, { module: idx.id, out: "out 2" });
  c = removeIndexPair(c, idx.id, 0);
  assert.deepEqual(c.modules[0].inputs.map((s) => s.name), ["in 2", "in 3"]);
  assert.deepEqual(c.modules[0].outputs, ["out 2", "out 3"]);
  assert.deepEqual(c.modules[1].inputs[0].conn, { module: idx.id, out: "out 2" }, "the cable follows its channel");

  // a cable to the channel that goes is dropped; the last channel stays
  c = setConn(c, other, { slot: "in 1" }, { module: idx.id, out: "out 2" });
  c = removeIndexPair(c, idx.id, 0);
  assert.equal(c.modules[1].inputs[0].conn, "none");
  c = removeIndexPair(c, idx.id, 0);
  assert.equal(pairCountOf(c.modules[0]), 1, "the last channel cannot be removed");

  for (let i = 1; i < INDEX_PAIRS_MAX + 3; i++) c = addIndexPair(c, idx.id);
  assert.equal(pairCountOf(c.modules[0]), INDEX_PAIRS_MAX, "not beyond the most");
});

/** Three Math modules make three numbers (a × 1); a Concat joins them into a list. */

test("index: in the live path one index is the voice of every channel", () => {
  let c = emptyChain();
  const a = listOf(c, 0, [10, 20, 30]);
  const b = listOf(a.c, 4, [100, 200, 300]);
  c = addModule(b.c, "index", 8);
  const idx = c.modules[8].id;
  c = addIndexPair(c, idx);
  c = setConn(c, idx, { slot: "in 1" }, { module: a.id, out: "out" });
  c = setConn(c, idx, { slot: "in 2" }, { module: b.id, out: "out" });
  const run = (ch: Chain) => {
    const live = new LivePath();
    const route = liveRouteOf(ch)!;
    live.restart(route);
    live.frame(route);
    return live.liveContext().stream?.record() ?? {};
  };
  let v = run(c);
  assert.deepEqual(v[`${idx}.out 1`], [10], "index 0");
  assert.deepEqual(v[`${idx}.out 2`], [100], "the same index, the other list");
  v = run(setKnob(c, idx, "index", 2));
  assert.deepEqual(v[`${idx}.out 1`], [30]);
  assert.deepEqual(v[`${idx}.out 2`], [300]);
  v = run(setKnob(c, idx, "index", 3));
  assert.deepEqual(v[`${idx}.out 1`], [0], "past the voices of the first list: 0");
  assert.deepEqual(v[`${idx}.out 2`], [0], "and of the second");
  // a channel without a cable says nothing (nothing is written)
  c = setConn(c, idx, { slot: "in 2" }, "none");
  v = run(setKnob(c, idx, "index", 1));
  assert.deepEqual(v[`${idx}.out 1`], [20]);
  assert.equal(v[`${idx}.out 2`], undefined);
});
