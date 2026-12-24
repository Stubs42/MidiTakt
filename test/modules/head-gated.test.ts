import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { addHeadLane, removeHeadLane, setHeadGated } from "../../src/modules/head/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A Clock, a Turing module whose lane 1 is high on every step, and a Head with stride 4 that reads it (the steps are always high: with no dip they would be one long gate). */
function build(gated: boolean) {
  let c: Chain = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 16);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setKnob(setKnob(c, "head", "div", 4), "head", "stride", 4);
  if (gated) c = setHeadGated(c, "head", 0, true);
  let now = 0;
  const lp = new LivePath(() => now);
  const route = liveRouteOf(c)!;
  for (let at = 0; at < 16; at++) lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value: 16383 } });
  const out: number[] = [];
  const feed = (b: number): void => {
    lp.input(route, [b], "DEV", now);
    lp.frame(route);
    out.push((lp.liveContext().stream!.read(handleOf("head.value 1")) ?? [-1])[0]);
    lp.endFrame();
  };
  feed(0xfa);
  // a clock of 24 ticks to a quarter, one tick every 21 ms, and an evaluation in between (the timer of the page)
  for (let i = 0; i < 24 * 5; i++) {
    now += 10;
    feed(0xf8);
    now += 11;
    lp.frame(route);
    out.push((lp.liveContext().stream!.read(handleOf("head.value 1")) ?? [-1])[0]);
    lp.endFrame();
  }
  return out;
}

test("a gated lane of a Head gives a new gate at every step with a high value: the output goes low between two steps", () => {
  const plain = build(false);
  assert.ok(plain.every((v) => v === 16383), "without gated: one long gate");
  const gated = build(true);
  // one dip for every step (the quarters: 4 of them in 5 quarters, and the start)
  let dips = 0;
  for (let i = 1; i < gated.length; i++) if (gated[i] === 0 && gated[i - 1] !== 0) dips++;
  assert.ok(dips >= 4, `${dips} dips in 4 quarters`);
  assert.ok(gated.includes(16383), "and the value comes back after each dip");
});

test("the gated setting is kept in the lane when another lane is removed", () => {
  let c: Chain = addModule(emptyChain(), "head", 0);
  c = addHeadLane(addHeadLane(c, "head"), "head");
  c = setHeadGated(c, "head", 2, true);
  c = removeHeadLane(c, "head", 0);
  assert.deepEqual(c.modules[0].tables!.gated.slice(0, 3), [0, 1, 0], "lane 3 is lane 2 now");
});
