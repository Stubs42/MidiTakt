import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addCountPair, removeCountPair, setCountHue, setCountName } from "../../src/modules/count/ops.ts";
import { COUNT_PAIRS_MAX } from "../../src/modules/count/definition.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { handleOf } from "../../src/engine/stream.ts";

const cnt = (c: Chain) => c.modules.find((m) => m.type === "count")!;

test("count: one pair, inputs count 1 / cycles 1, output start 1; + adds up to 6; the pairs stand side by side", () => {
  let c = addModule(emptyChain(), "count", 0);
  const id = cnt(c).id;
  assert.deepEqual(cnt(c).inputs.map((s) => s.name), ["count 1", "cycles 1", "progress 1"]);
  assert.deepEqual(cnt(c).outputs, ["start 1"]);
  assert.equal(MODULE_KINDS.find((k) => k.type === "count")!.slotPairs, true);
  for (let i = 0; i < 8; i++) c = addCountPair(c, id);
  assert.equal(COUNT_PAIRS_MAX, 6);
  assert.deepEqual(cnt(c).inputs.map((s) => s.name), [1, 2, 3, 4, 5, 6].flatMap((n) => [`count ${n}`, `cycles ${n}`, `progress ${n}`]));
  assert.deepEqual(cnt(c).outputs, ["start 1", "start 2", "start 3", "start 4", "start 5", "start 6"]);
});

test("count: a pair taken out of the middle moves the rest up with names, colours and cables; saved and loaded the same", () => {
  let c = addModule(addModule(emptyChain(), "math", 0), "count", 1);
  const id = cnt(c).id;
  const math = c.modules[0].id;
  c = addCountPair(addCountPair(c, id), id);
  c = setCountName(setCountName(c, id, 1, "Bar"), id, 2, "Phrase");
  c = setCountHue(c, id, 2, 200);
  c = setConn(c, id, { slot: "count 3" }, { module: math, out: "r1" });
  c = addModule(c, "math", 2);
  const reader = c.modules[2].id;
  c = setConn(c, reader, { slot: "a1" }, { module: id, out: "start 3" });
  c = removeCountPair(c, id, 1);
  const m = cnt(c);
  assert.deepEqual(m.inputs.map((s) => s.name), ["count 1", "cycles 1", "progress 1", "count 3", "cycles 3", "progress 3"]);
  assert.deepEqual(m.inputs.find((s) => s.name === "count 3")!.conn, { module: math, out: "r1" }, "the surviving input keeps its cable");
  assert.equal(m.names?.[1], "Phrase");
  assert.equal(m.tables?.hue?.[1], 200);
  assert.deepEqual(c.modules[2].inputs.find((s) => s.name === "a1")!.conn, { module: id, out: "start 3" }, "a cable to its start follows it");
  const again = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(cnt(again).inputs.map((s) => s.name), m.inputs.map((s) => s.name), "loaded again: the pairs are there");
  assert.deepEqual(cnt(again).outputs, ["start 1", "start 3"]);
  assert.equal(cnt(again).names?.[1], "Phrase");
});

test("count: start n fires when count n becomes 1 (a start, each round), once on a jump to 1, never while it stays 1; no cable: no event and the row is empty", async () => {
  const { LivePath } = await import("../../src/platform/live.ts");
  const { liveRouteOf, setKnob, setChoice } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule(addModule(emptyChain(), "math", 0), "math", 1), "count", 2);
  const [mc, mn, id] = c.modules.map((m) => m.id);
  for (const m of [mc, mn]) c = setKnob(setChoice(c, m, "operation", 0), m, "b", 0);
  c = addCountPair(c, id);
  c = setConn(setConn(c, id, { slot: "count 1" }, { module: mc, out: "r1" }), id, { slot: "cycles 1" }, { module: mn, out: "r1" });
  c = setKnob(c, mn, "a", 4);
  // (a third Math as the progress of the row)
  c = addModule(c, "math", 2);
  const mp = c.modules[2].id;
  c = setKnob(setKnob(setChoice(c, mp, "operation", 0), mp, "b", 0), mp, "a", 8192);
  c = setConn(c, id, { slot: "progress 1" }, { module: mp, out: "r1" });
  const lp = new LivePath();
  const fire: number[] = [];
  const play = (counts: number[]): void => {
    for (const n of counts) {
      c = setKnob(c, mc, "a", n);
      lp.frame(liveRouteOf(c));
      fire.push((lp.liveContext().stream?.read(handleOf(`${id}.start 1`))?.[0] ?? 0) > 0 ? 1 : 0);
      lp.endFrame();
    }
  };
  play([1, 2, 3, 4, 1, 2, 3, 4, 1]);
  assert.deepEqual(fire, [1, 0, 0, 0, 1, 0, 0, 0, 1], "the start and each new round");
  fire.length = 0;
  play([2, 1, 1, 1, 3]);
  assert.deepEqual(fire, [0, 1, 0, 0, 0], "a jump to 1 fires once; staying at 1 does not");
  const view = lp.stageView(id) as { rows: { count: number | null; cycles: number | null; progress: number | null }[] };
  assert.deepEqual(view.rows[0], { count: 3, cycles: 4, progress: 8192 });
  assert.deepEqual(view.rows[1], { count: null, cycles: null, progress: null }, "a pair without cables");
});

test("count: a Count saved before progress gets a progress slot in every row on a load, in its place, its cables kept", () => {
  let c = addModule(addModule(emptyChain(), "math", 0), "count", 1);
  const math = c.modules[0].id;
  const id = cnt(c).id;
  // as it was saved before: two pairs of count | cycles, the cycles of the second connected
  const old = { ...c, modules: c.modules.map((m) => (m.id === id ? { ...m, inputs: [1, 2].flatMap((n) => [{ name: `count ${n}`, type: "value" as const, conn: "none" as const }, { name: `cycles ${n}`, type: "value" as const, conn: (n === 2 ? { module: math, out: "r1" } : "none") as never }]), outputs: ["start 1", "start 2"] } : m)) };
  const up = cnt(upgradeChain(JSON.parse(JSON.stringify(old))));
  assert.deepEqual(up.inputs.map((s) => s.name), ["count 1", "cycles 1", "progress 1", "count 2", "cycles 2", "progress 2"]);
  assert.deepEqual(up.inputs.find((s) => s.name === "cycles 2")!.conn, { module: math, out: "r1" }, "the cables stay");
  assert.equal(up.inputs.find((s) => s.name === "progress 2")!.conn, "none");
});
