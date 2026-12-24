import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { addLane } from "../../src/modules/turing/ops.ts";
import { pickRandom } from "../../src/modules/head/core.ts";
import type { HeadSettings } from "../../src/modules/head/core.ts";
import { handleOf } from "../../src/engine/stream.ts";

const settings = (weights: number[] | undefined, lo = 0, hi = 7): HeadSettings => ({ direction: 3, play: 0, stride: 1, ends: 0, lo, hi, weights });

test("the random pick follows the weights: more weight is more likely, 0 never; no weights or all 0: all steps equal", () => {
  // a mask: only steps 2 and 5 can be drawn
  const mask = [0, 0, 100, 0, 0, 100, 0, 0];
  const picked = new Set<number>();
  for (let k = 0; k < 200; k++) picked.add(pickRandom(settings(mask), k / 200));
  assert.deepEqual([...picked].sort(), [2, 5]);
  // the draw is cut into parts by the weights: 1 : 3
  assert.equal(pickRandom(settings([1, 3], 0, 1), 0.2), 0);
  assert.equal(pickRandom(settings([1, 3], 0, 1), 0.3), 1);
  assert.equal(pickRandom(settings([1, 3], 0, 1), 0.999999), 1);
  // not connected, empty, or all 0 in the range: as without weights
  for (const w of [undefined, [], [0, 0, 0, 0, 0, 0, 0, 0]]) assert.equal(pickRandom(settings(w), 0.5), 4, `${JSON.stringify(w)}`);
  // only the loop range counts: the weight outside it does not
  assert.equal(pickRandom(settings([0, 0, 0, 0, 0, 0, 7, 0], 0, 3), 0.99), 3, "all 0 in the range: equal");
  // a list that is shorter than the tape repeats
  const seen = new Set<number>();
  for (let k = 0; k < 100; k++) seen.add(pickRandom(settings([0, 5], 0, 7), k / 100));
  assert.deepEqual([...seen].sort(), [1, 3, 5, 7]);
});

/** A Clock, a Turing module with two lanes (lane 1 the values, lane 2 the weights) and a Head in the random direction. */
function build(weightsLane: number[]) {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = addLane(c, "turing");
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 8);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setConn(c, "head", { slot: "weights" }, { module: "turing", out: "tape 2" });
  c = setChoice(c, "head", "direction", 3);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400, 500, 600, 700, 800].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  weightsLane.forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at, value } }));
  let t = 0;
  const feed = (b: number): void => { lp.input(route, [b], "DEV", t); t += 21; lp.frame(route); lp.endFrame(); };
  feed(0xfa);
  feed(0xf8); // the first tick after the start: the first event of the Div
  const values: number[] = [];
  for (let i = 0; i < 6 * 120; i++) {
    feed(0xf8);
    if (i % 6 === 5) values.push((lp.liveContext().stream!.read(handleOf("head.value 1")) ?? [0])[0]);
  }
  return values;
}

test("a Head with weights from a lane only plays the steps that have a weight", () => {
  const values = build([0, 0, 16383, 0, 0, 16383, 0, 0]);
  assert.deepEqual([...new Set(values)].sort(), [300, 600], "a gate lane as the mask: only the steps with a gate");
});

test("a Head whose weights are all 0 plays as without weights", () => {
  const values = build([0, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(new Set(values).size >= 5, `${[...new Set(values)].join()}`);
});
