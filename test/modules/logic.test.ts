import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { addLogicInput, logicInputs, removeLogicInput } from "../../src/modules/logic/ops.ts";
import { combine } from "../../src/modules/logic/live.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

test("the operations: AND all high, OR one high, XOR an odd number high, NAND not all high; nothing connected is low", () => {
  const t = true;
  const f = false;
  assert.deepEqual([[t, t], [t, f], [f, f]].map((x) => combine(0, x)), [true, false, false]);
  assert.deepEqual([[t, t], [t, f], [f, f]].map((x) => combine(1, x)), [true, true, false]);
  assert.deepEqual([[t, t], [t, f], [f, f], [t, t, t]].map((x) => combine(2, x)), [false, true, false, true]);
  assert.deepEqual([[t, t], [t, f], [f, f]].map((x) => combine(3, x)), [false, true, true]);
  assert.deepEqual([[t, t], [t, f], [f, f]].map((x) => combine(4, x)), [false, false, true], "NOR: no input high");
  assert.deepEqual([[t, t], [t, f], [f, t], [f]].map((x) => combine(5, x)), [false, false, true, true], "NOT: the first input inverted, the others are not looked at");
  for (const op of [0, 1, 2, 3, 4, 5]) assert.equal(combine(op, []), false, "nothing connected: low, whatever the operation");
  assert.equal(combine(0, [t]), true, "one input alone passes (AND)");
  assert.equal(combine(3, [t]), false, "and is inverted (NAND)");
});

test("unknown operands stay unknown until the output unless true or false settles the result", () => {
  assert.equal(combine(0, [true, null]), null);
  assert.equal(combine(0, [false, null]), false);
  assert.equal(combine(1, [true, null]), true);
  assert.equal(combine(1, [false, null]), null);
  assert.equal(combine(2, [true, null]), null);
  assert.equal(combine(3, [true, null]), null);
  assert.equal(combine(4, [false, null]), null);
  assert.equal(combine(5, [null, true]), null);
});

test("the inputs: two to begin with, the + adds up to six (the lowest free number), a slot can be removed down to two; a saved module keeps them", () => {
  let c = addModule(emptyChain(), "logic", 0);
  const id = c.modules[0].id;
  assert.deepEqual(logicInputs(c, id).map((s) => s.name), ["in 1", "in 2"]);
  for (let k = 0; k < 6; k++) c = addLogicInput(c, id);
  assert.deepEqual(logicInputs(c, id).map((s) => s.name), ["in 1", "in 2", "in 3", "in 4", "in 5", "in 6"]);
  c = removeLogicInput(c, id, "in 3");
  assert.deepEqual(logicInputs(c, id).map((s) => s.name), ["in 1", "in 2", "in 4", "in 5", "in 6"]);
  c = addLogicInput(c, id);
  assert.deepEqual(logicInputs(c, id).map((s) => s.name), ["in 1", "in 2", "in 3", "in 4", "in 5", "in 6"], "the lowest free number comes back");
  for (const n of ["in 3", "in 4", "in 5", "in 6", "in 2"]) c = removeLogicInput(c, id, n);
  assert.equal(logicInputs(c, id).length, 2, "never fewer than two");
  const kept = upgradeChain(addLogicInput(addLogicInput(addModule(emptyChain(), "logic", 0), "logic"), "logic"));
  assert.equal(logicInputs(kept, kept.modules[0].id).length, 4, "upgrading a saved chain keeps the inputs it had");
  assert.deepEqual(kept.modules[0].outputs, ["out"], "and the module has no output for each input");
});

/** A Clock (a device), a Turing module with lane 1 (all steps high) and a Logic module: in 1 the lane, in 2 the `running` of the Clock. */
function build(operation = 0) {
  let c: Chain = addModule(addModule(addModule(emptyChain(), "clock", 0), "turing", 1), "logic", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4);
  c = setConn(setConn(c, "logic", { slot: "in 1" }, { module: "turing", out: "cv 1" }), "logic", { slot: "in 2" }, { module: "clock", out: "running" });
  c = setChoice(c, "logic", "operation", operation);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  for (let at = 0; at < 4; at++) lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value: 16383 } });
  let t = 0;
  const out = (): readonly number[] => lp.liveContext().stream!.read(handleOf("logic.out")) ?? [];
  const feed = (b: number): void => {
    lp.input(route, [b], "DEV", t);
    t += 21;
    lp.frame(route);
  };
  return { lp, route, out, feed, end: () => lp.endFrame() };
}

test("AND of a sequencer lane and the running state of the Clock: no gate before the start, the gate rises at the start", () => {
  const h = build(0);
  for (let i = 0; i < 5; i++) {
    h.feed(0xf8);
    h.end();
  }
  assert.deepEqual(h.out(), [0], "the lane is high but the clock is not running: no gate");
  h.feed(0xfa);
  h.end();
  assert.deepEqual(h.out(), [16383], "the start: the gate rises");
  h.feed(0xfc);
  h.end();
  assert.deepEqual(h.out(), [0], "the stop: the gate falls");
});

test("a connected empty list supplies unknown, so AND emits a low gate", () => {
  let c: Chain = addModule(addModule(addModule(emptyChain(), "turing", 0), "logic", 1), "logic", 2);
  c = setKnob(c, "turing", "lock", 127);
  // the name is published by a Track above (so the cable is there), but it has no value yet
  c = { ...c, published: ["Running"] };
  c = setConn(setConn(c, "logic", { slot: "in 1" }, { module: "turing", out: "cv 1" }), "logic", { slot: "in 2" }, { bus: "Running" });
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 16383 } });
  lp.frame(route);
  assert.deepEqual(lp.liveContext().stream!.read(handleOf("logic.out")), [0], "the name Running has no value: unknown becomes low at the output");
  lp.buses = Stream.from({ Running: [16383] });
  lp.frame(route);
  assert.deepEqual(lp.liveContext().stream!.read(handleOf("logic.out")), [16383], "now it is there and high: the gate passes");
});

test("shorter connected lists have unknown voices after their last value", () => {
  const c = addModule({ ...emptyChain(), published: ["Drums", "Mask"] }, "logic", 0);
  const wired = setConn(setConn(c, "logic", { slot: "in 1" }, { bus: "Drums" }),
    "logic", { slot: "in 2" }, { bus: "Mask" });
  const lp = new LivePath();
  const run = (op: number, Drums: number[], Mask: number[]) => {
    lp.buses = Stream.from({ Drums, Mask });
    lp.frame(liveRouteOf(setChoice(wired, "logic", "operation", op)));
    return lp.liveContext().stream!.read(handleOf("logic.out"));
  };
  const hi = 16383;
  assert.deepEqual(run(0, [hi, hi], [hi, hi, hi]), [hi, hi, 0], "a short multivoice list does not repeat");
  assert.deepEqual(run(1, [0, 0], [0, 0, hi, 0]), [0, 0, hi, 0], "true OR unknown is true");
  assert.deepEqual(run(2, [0, 0], [hi, hi, hi]), [hi, hi, 0], "XOR needs both voice values");
  assert.deepEqual(run(3, [hi, hi], [hi, hi, hi, 0]), [0, 0, 0, hi], "NAND of unknown AND false is true");
  assert.deepEqual(run(4, [0, 0], [0, hi, 0]), [hi, 0, 0], "NOR distinguishes false from unknown");
  assert.deepEqual(run(5, [0, 0], [0, hi, 0]), [hi, hi, 0], "NOT unknown remains unknown");
  assert.deepEqual(run(5, [], [hi, 0]), [0, 0], "an empty connected list is unknown");
  assert.deepEqual(run(0, [hi, 0, hi], [hi]), [hi, 0, hi], "a single high gate enables every voice");
  assert.deepEqual(run(0, [hi, 0, hi], [0]), [0, 0, 0], "a single low gate mutes every voice");
  assert.deepEqual(run(5, [0], [hi, hi, hi]), [hi, hi, hi], "NOT inverts a scalar for every output voice");
  const withoutDrums = setConn(wired, "logic", { slot: "in 1" }, "none");
  lp.buses = Stream.from({ Mask: [hi, hi, 0] });
  lp.frame(liveRouteOf(withoutDrums));
  assert.deepEqual(lp.liveContext().stream!.read(handleOf("logic.out")), [hi, hi, 0], "an unplugged input is left out");
});
