import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { liveKnob } from "../../src/ui/chain.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { OPERATIONS, OPERATIONS2, OPERATIONS3, cableNumber, calculate, calculateStage } from "../../src/modules/math/core.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

test("math: every operation on whole numbers; a division is rounded, a division by 0 gives 0, a power is held below a limit", () => {
  const r = (op: string, a: number, b: number): number => calculate(OPERATIONS.indexOf(op as (typeof OPERATIONS)[number]), a, b);
  assert.equal(r("a1 + b1", 3, 4), 7);
  assert.equal(r("a1 − b1", 3, 4), -1);
  assert.equal(r("a1 × b1", 16, 2), 32);
  assert.equal(r("a1 ÷ b1", 10, 4), 3);
  assert.equal(r("a1 ÷ b1", 7, 0), 0);
  assert.equal(r("a1 mod b1", 10, 4), 2);
  assert.equal(r("a1 mod b1", 10, 0), 0);
  assert.equal(r("min", 3, 9), 3);
  assert.equal(r("max", 3, 9), 9);
  assert.equal(r("a1 ^ b1", 2, 10), 1024);
  assert.equal(r("a1 ^ b1", 16383, 16383), 1e9);
});

test("math: the result goes on the cable as the number it is, held between 0 and 16383", () => {
  assert.equal(cableNumber(32), 32);
  assert.equal(cableNumber(-5), 0);
  assert.equal(cableNumber(20000), 16383);
});

test("math: the second stage has the same formulas on r1 and c, and the ones that depend on the order twice, once each way round", () => {
  const r = (op: string, r1: number, c: number): number => calculateStage(OPERATIONS2.indexOf(op), r1, c);
  assert.equal(r("off", 12, 5), 12, "off: r2 is r1");
  assert.equal(r("a2 + b2", 12, 5), 17);
  assert.equal(r("a2 − b2", 12, 5), 7);
  assert.equal(r("b2 − a2", 12, 5), -7);
  assert.equal(r("a2 × b2", 12, 5), 60);
  assert.equal(r("a2 ÷ b2", 20, 5), 4);
  assert.equal(r("b2 ÷ a2", 5, 20), 4);
  assert.equal(r("b2 ÷ a2", 5, 0), 0, "a division by 0");
  assert.equal(r("a2 mod b2", 12, 5), 2);
  assert.equal(r("b2 mod a2", 5, 12), 2);
  assert.equal(r("min", 12, 5), 5);
  assert.equal(r("max", 12, 5), 12);
  assert.equal(r("a2 ^ b2", 2, 10), 1024);
  assert.equal(r("b2 ^ a2", 10, 2), 1024);
  // every formula is there once: the order twice only where it matters
  assert.equal(OPERATIONS2.length, 13);
  assert.deepEqual(OPERATIONS3.slice(0, 4), ["off", "a3 + b3", "a3 − b3", "b3 − a3"], "the third stage works on r2 and d");
});

/** A Math module (a × b, then r1 × c) whose r2 is the cycle of a Random. */
const nested = (a: number, b: number, c: number): Chain => {
  let ch = addModule(addModule({ ...emptyChain(), track: "T" }, "math", 0), "random", 1);
  const id = ch.modules[0].id;
  ch = setKnob(setKnob(setKnob(ch, id, "a", a), id, "b", b), id, "c", c);
  ch = setChoice(ch, id, "operation2", OPERATIONS2.indexOf("a2 × b2"));
  ch = setConn(ch, "random", { knob: "cycle" }, { module: id, out: "r2" });
  return ch;
};

test("math: the numbers reach a Random exactly, without any scaling: 4 beats of 4 steps, doubled, is a cycle of 32", () => {
  const ch = nested(4, 4, 2);
  const lp = new LivePath();
  lp.frame(liveRouteOf(ch));
  const ri = ch.modules.findIndex((m) => m.type === "random");
  assert.equal(Math.round(liveKnob(ch, ri, "cycle", lp.liveContext())), 32);
  const ch2 = nested(3, 4, 3);
  const lp2 = new LivePath();
  lp2.frame(liveRouteOf(ch2));
  assert.equal(Math.round(liveKnob(ch2, ri, "cycle", lp2.liveContext())), 36);
});

test("math: the three results are on the cable and shown; a stage that is off passes the result before", () => {
  let ch = addModule({ ...emptyChain(), track: "T" }, "math", 0);
  const id = ch.modules[0].id;
  assert.deepEqual(ch.modules[0].outputs, ["r1", "r2", "r3"]);
  ch = setKnob(setKnob(ch, id, "a", 10), id, "b", 7);
  ch = setChoice(ch, id, "operation", OPERATIONS.indexOf("a1 mod b1"));
  const lp = new LivePath();
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r1`)), [3]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [3]);
  ch = setChoice(setKnob(ch, id, "c", 4), id, "operation2", OPERATIONS2.indexOf("b2 − a2"));
  const lp2 = new LivePath();
  lp2.frame(liveRouteOf(ch));
  assert.deepEqual(lp2.liveContext().stream?.read(handleOf(`${id}.r2`)), [1], "r1 is 3, c is 4: c − r1 = 1");
  // the third stage works on r2 and d: r2 × d with d = 6
  ch = setChoice(setKnob(ch, id, "d", 6), id, "operation3", OPERATIONS3.indexOf("a3 × b3"));
  const lp3 = new LivePath();
  lp3.frame(liveRouteOf(ch));
  assert.deepEqual(lp3.liveContext().stream?.read(handleOf(`${id}.r3`)), [6]);
  const view = lp3.stageView(id) as { r: number[]; held: boolean[] };
  assert.deepEqual(view.r, [3, 1, 6]);
  assert.deepEqual(view.held, [false, false, false]);
});

test("Math patches all six operands and repeats the last voice of a short cable", () => {
  const values = { a1: [10, 20, 30], b1: [1, 2], a2: [100], b2: [3, 4], a3: [8, 9], b3: [2] };
  let ch = addModule({ ...emptyChain(), published: Object.keys(values) }, "math", 0);
  const id = ch.modules[0].id;
  assert.deepEqual(ch.modules[0].inputs.map((slot) => slot.name), Object.keys(values));
  for (const slot of Object.keys(values)) ch = setConn(ch, id, { slot }, { bus: slot });
  ch = setChoice(setChoice(setChoice(ch, id, "operation", 0), id, "operation2", 4), id, "operation3", 5);
  const lp = new LivePath();
  lp.buses = Stream.from(values);
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r1`)), [11, 22, 32]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [300, 400, 400]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r3`)), [4, 5, 5]);

  ch = setConn(setConn(ch, id, { slot: "a2" }, "none"), id, { slot: "a3" }, "none");
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [33, 88, 128]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r3`)), [17, 44, 64]);
});

test("Math retains fractional and out-of-range intermediates until output", () => {
  let ch = nested(1, 3, 300);
  const id = ch.modules[0].id;
  ch = setChoice(ch, id, "operation", 3);
  const lp = new LivePath();
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [0]);
  ch = { ...ch, modules: ch.modules.map((m) => m.id === id ? { ...m, tables: { mathFloat: [1] } } : m) };
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r1`)), [0]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [100]);
  ch = setChoice(setKnob(setKnob(ch, id, "a", 1000), id, "b", 1000), id, "operation", 2);
  ch = setChoice(setKnob(ch, id, "c", 100), id, "operation2", 5);
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r1`)), [16383]);
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [10000]);
  assert.equal((lp.stageView(id) as { r: number[] }).r[0], 1000000);
});


test("Math keeps a 7-bit field in 14-bit units and quantizes only the configured result", async () => {
  const { mathFieldDisplay, setMathBits } = await import("../../src/modules/math/model.ts");
  let ch = nested(64, 1, 2);
  const id = ch.modules[0].id;
  assert.equal(mathFieldDisplay(ch.modules[0], "a"), null, "64 remains literal in 14-bit mode");
  ch = setMathBits(ch, id, "a", 7);
  const display = mathFieldDisplay(ch.modules[0], "a")!;
  assert.equal(display.parse("64"), 8192);
  assert.equal(display.parse("128"), null);
  assert.equal(display.format(8192), "64");
  ch = setMathBits(setKnob(ch, id, "a", display.parse("64")!), id, "r1", 7);
  ch = setChoice(setKnob(ch, id, "b", 63), id, "operation", 0);
  ch = setChoice(ch, id, "operation2", 1);
  ch = upgradeChain(JSON.parse(JSON.stringify(ch)));
  const lp = new LivePath();
  lp.frame(liveRouteOf(ch));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r1`)), [8192], "low bits are removed from the output");
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.r2`)), [8257], "r2 still gets the full intermediate result");
});

test("an operand is cabled on its slot only: a cable an old project had on the operand's knob moves to the slot when it is loaded, and the knob takes none", async () => {
  const { addModule: add, emptyChain: empty, upgradeChain: upgrade } = await import("../../src/ui/strip.ts");
  let c = add(add(empty(), "random", 0), "math", 1);
  const math = c.modules[1];
  // an old project: the cable on the knob `a`, the slot `a1` free
  c = { ...c, modules: c.modules.map((m, i) => (i !== 1 ? m : { ...m, knobs: m.knobs.map((k) => (k.id === "a" ? { ...k, conn: { module: "random", out: c.modules[0].outputs[0] } } : k)) })) };
  const up = upgrade(JSON.parse(JSON.stringify(c)));
  const m = up.modules[1];
  assert.deepEqual(m.inputs.find((s) => s.name === "a1")?.conn, { module: "random", out: c.modules[0].outputs[0] }, "the cable is on the slot");
  assert.equal(m.knobs.find((k) => k.id === "a")?.conn, "none", "and not on the knob");
  assert.ok(m.knobs.every((k) => k.connectable === false), "the knobs take no cable");
  void math;
});
