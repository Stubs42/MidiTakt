import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { addLane } from "../../src/modules/turing/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("a Head with the random direction moves only on its own steps, not on every tick or sixteenth", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 8);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setChoice(c, "head", "direction", 3);
  c = setKnob(c, "head", "div", 4);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400, 500, 600, 700, 800].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  let t = 0;
  const feed = (b: number): void => { lp.input(route, [b], "DEV", t); t += 21; lp.frame(route); lp.endFrame(); };
  feed(0xfa);
  const seen: number[] = [];
  for (let i = 0; i < 24 * 8; i++) {
    feed(0xf8);
    seen.push((lp.liveContext().stream!.read(handleOf("head.value 1")) ?? [0])[0]);
  }
  // the value changes at most once every 24 ticks (a quarter note = 4 sixteenths)
  let changes = 0;
  for (let i = 1; i < seen.length; i++) if (seen[i] !== seen[i - 1]) changes++;
  assert.ok(changes <= 8, `${changes} changes in 8 quarter notes`);
});

test("a seed that changes does not move the head: the seed is read when a step happens", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = addLane(c, "turing");
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 8);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setConn(c, "head", { knob: "seed" }, { module: "turing", out: "cv 2" });
  c = setChoice(c, "head", "direction", 3);
  c = setKnob(c, "head", "div", 4);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400, 500, 600, 700, 800].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  let t = 0;
  const feed = (b: number): void => { lp.input(route, [b], "DEV", t); t += 21; lp.frame(route); lp.endFrame(); };
  const value = (): number => (lp.liveContext().stream!.read(handleOf("head.value 1")) ?? [0])[0];
  feed(0xfa);
  for (let i = 0; i < 30; i++) feed(0xf8);
  const before = value();
  // the seed changes (another value on the lane that is its source): evaluations without a step
  for (let seed = 1000; seed < 1200; seed += 17) {
    [seed, seed, seed, seed, seed, seed, seed, seed].forEach((v, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at, value: v } }));
    lp.frame(route);
    lp.endFrame();
    assert.equal(value(), before, `seed ${seed}: the head did not move`);
  }
});
