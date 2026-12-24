// PASSES step 5, stage 2: a pass runs only the modules something marked; a module that does not run keeps its outputs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { LivePath } from "../src/platform/live.ts";
import type { LiveNode, LiveRoute } from "../src/platform/live.ts";
import { handleOf } from "../src/engine/stream.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../src/ui/strip.ts";
import type { Chain } from "../src/modules/types.ts";
import { twoMaths } from "./published.ts";


type Evaluate = (route: LiveRoute, dt: number, localOnly: boolean, timed: boolean, runs?: (node: LiveNode, at: number) => boolean) => number;
const r1 = (lp: LivePath, id: string): number[] | undefined => lp.liveContext().stream!.read(handleOf(`${id}.r1`))?.map((v) => v >> 7);

test("a module that does not run keeps its outputs", () => {
  const { chain, second } = twoMaths(9);
  const route = liveRouteOf(chain)!;
  const lp = new LivePath();
  lp.frame(route);
  const evaluate = (lp as unknown as { evaluate: Evaluate }).evaluate.bind(lp);
  const ran = evaluate(route, 0, false, false, (n) => n.id !== "math");
  assert.equal(ran, 1, "only the second Math ran");
  assert.deepEqual(r1(lp, "math"), [9]);
  assert.deepEqual(r1(lp, second), [9]);
});

/** MIDI in (DEV) → Slew (in: modwheel, 300 ms) → Math (a1: the Slew) ; Div (clk: the MIDI in gate) ; Fader ; Math alone ; MIDI out (the keys) */
function mixed(): { route: LiveRoute; ids: Record<string, string> } {
  let c: Chain = { ...emptyChain(), track: "M", published: [], publishedTypes: {} };
  for (const [at, type] of ["midi-in", "slew", "math", "div", "fader", "math", "midi-out"].entries()) c = addModule(c, type, at);
  const [inId, slew, math, div, fader, alone] = c.modules.map((m) => m.id);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "DEV" } : m)) };
  c = setKnob(c, slew, "slew", 300);
  c = setConn(c, slew, { slot: "in" }, { module: inId, out: "modwheel" });
  c = setChoice(setKnob(c, math, "b", 0), math, "operation", 0);
  c = setConn(c, math, { slot: "a1" }, { module: slew, out: "out" });
  c = setConn(c, div, { slot: "clk" }, { module: inId, out: "gate" });
  return { route: liveRouteOf(c)!, ids: { inId, slew, math, div, fader, alone } };
}

test("only the modules a change reaches run", () => {
  const { route, ids } = mixed();
  let now = 0;
  const lp = new LivePath(() => now);
  const last = (id: string): number | undefined => (lp as unknown as { lastRun: Map<string, number> }).lastRun.get(id);
  for (now = 10; now <= 60; now += 10) lp.tick(route, now);
  assert.equal(lp.ran, 0, "a Track where nothing moves runs nothing");
  lp.mark(ids.alone);
  lp.tick(route, (now += 10));
  assert.equal(lp.ran, 1);
  assert.equal(last(ids.alone), now);
  lp.input(route, [0xb0, 1, 100], "DEV", now);
  lp.frame(route, (now += 3));
  assert.equal(last(ids.slew), now, "the Slew takes the controller at once");
  assert.equal(last(ids.math), now, "and the Math that reads the Slew");
  assert.notEqual(last(ids.alone), now, "the Math that reads nothing does not run");
  assert.notEqual(last(ids.div), now, "nor the Div: its gate did not change");
});

test("a path with marks sends and holds what a path that runs every module does, step by step", () => {
  const { route, ids } = mixed();
  let now = 0;
  const marked = new LivePath(() => now);
  const all = new LivePath(() => now);
  const events = new Map<number, number[] | "press">([[15, [0xb0, 1, 100]], [33, [0x90, 60, 100]], [57, [0x80, 60, 0]], [81, [0xb0, 1, 0]], [123, [0x90, 62, 90]], [125, [0x80, 62, 0]], [204, "press"], [262, [0x90, 64, 80]], [266, [0x80, 64, 0]]]);
  const step = (lp: LivePath, ev: number[] | "press" | undefined, timed: boolean): number[][] => {
    if (lp === all) lp.markAll();
    const outs: number[][] = [];
    if (ev === "press") lp.press(ids.fader);
    else if (ev) outs.push(...lp.input(route, ev, "DEV", now));
    if (lp === all) lp.markAll();
    outs.push(...(timed ? lp.tick(route, now) : lp.frame(route, now)));
    lp.endFrame();
    return outs;
  };
  for (now = 1; now <= 600; now++) {
    const ev = events.get(now);
    const timed = now % 10 === 0;
    if (!ev && !timed) continue;
    const a = step(marked, ev, timed);
    const b = step(all, ev, timed);
    assert.deepEqual(a, b, `the same messages at ${now} ms`);
    assert.deepEqual(marked.liveContext().stream!.record(), all.liveContext().stream!.record(), `the same values at ${now} ms`);
  }
});

test("a module that failed runs again at the next evaluation", () => {
  const { chain } = twoMaths(9);
  const route = liveRouteOf(chain)!;
  const at = route.nodes!.findIndex((n) => n.id === "math");
  const real = route.nodes![at];
  let fail = false;
  (route.nodes as LiveNode[])[at] = { ...real, eval: (...a) => { if (fail) { fail = false; throw new Error("once"); } real.eval(...a); } };
  let now = 0;
  const lp = new LivePath(() => now);
  for (now = 10; now <= 40; now += 10) lp.tick(route, now);
  lp.mark("math");
  fail = true;
  assert.throws(() => lp.tick(route, (now += 10)));
  lp.tick(route, (now += 10));
  assert.deepEqual(lp.liveContext().stream!.read(handleOf("math.r1"))?.map((v) => v >> 7), [9], "its output is back");
});
