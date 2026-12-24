import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { noteOf } from "../../src/platform/signal.ts";
import { shiftOctaves } from "../../src/modules/oct/core.ts";
import { divide } from "../../src/modules/div/core.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("oct: a note moves by whole octaves and stays a note (a result outside 0..127 moves back by octaves)", () => {
  assert.equal(shiftOctaves(60, 0), 60);
  assert.equal(shiftOctaves(60, 2), 84);
  assert.equal(shiftOctaves(60, -5), 0);
  assert.equal(shiftOctaves(60, -6), 0, "-12 moves back up to 0: it stays a note");
  assert.equal(shiftOctaves(120, 2), 120, "too high: back by octaves (144 to 120)");
  assert.ok(shiftOctaves(5, -6) >= 0 && shiftOctaves(5, -6) <= 127);
  assert.ok(shiftOctaves(126, 6) <= 127);
});

test("oct: the module moves the pitch bus; the knob goes from -6 to +6 and is 0 to begin with", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "oct", 1);
  const knob = c.modules[1].knobs.find((k) => k.id === "octave")!;
  assert.deepEqual([knob.min, knob.max, knob.value], [-6, 6, 0]);
  assert.deepEqual(c.modules[1].inputs.map((i) => i.name), ["pitch"]);
  assert.deepEqual(c.modules[1].outputs, ["pitch"]);
  c = setKnob(c, "oct", "octave", 2);
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.handle(route, [0x90, 60, 100]);
  live.frame(route);
  assert.deepEqual((live.liveContext().stream?.read(handleOf("oct.pitch")) ?? []).map(noteOf), [84], "C4 two octaves up");
  c = setKnob(c, "oct", "octave", -1);
  const route2 = liveRouteOf(c)!;
  live.frame(route2);
  assert.deepEqual((live.liveContext().stream?.read(handleOf("oct.pitch")) ?? []).map(noteOf), [48]);
});

test("div: every nth clock goes out, the first one after a reset; 1 passes every clock", () => {
  const run = (n: number, clocks: number, resetAt: number[] = []): number[] => {
    const state = { skip: 0 };
    const out: number[] = [];
    for (let i = 0; i < clocks; i++) out.push(divide(state, 1, n, resetAt.includes(i)));
    return out;
  };
  assert.deepEqual(run(1, 5), [1, 1, 1, 1, 1], "1 copies the clock");
  assert.deepEqual(run(3, 9), [1, 0, 0, 1, 0, 0, 1, 0, 0], "the first clock goes out, then every third");
  assert.deepEqual(run(3, 9, [4]), [1, 0, 0, 1, 1, 0, 0, 1, 0], "a reset: the next clock goes out and the count starts from it");
  assert.deepEqual(run(4, 8, [0]), [1, 0, 0, 0, 1, 0, 0, 0], "a reset before the first clock changes nothing");
  // several clocks in one evaluation, and the largest division
  const s = { skip: 0 };
  assert.equal(divide(s, 4, 2, false), 2);
  assert.equal(divide({ skip: 0 }, 300, 128, false), 3, "128: clocks 1, 129 and 257 of 300 go out");
  assert.equal(divide({ skip: 5 }, 2, 1000, true), 1, "the most is 128; a reset in the evaluation comes before its clocks");
});

test("div: the module in a chain: clk in (no bus), reset in, clk out, the knob 1..128", () => {
  let c = addModule(addModule(addModule(emptyChain(), "math", 0), "math", 1), "div", 2);
  const [clk, rst, d] = c.modules.map((m) => m.id);
  assert.deepEqual(c.modules[2].inputs.map((i) => [i.name, i.conn]), [["clk", "auto"], ["reset", "auto"]]);
  assert.deepEqual(c.modules[2].outputs, ["clk"]);
  const knob = c.modules[2].knobs.find((k) => k.id === "div")!;
  assert.deepEqual([knob.min, knob.max, knob.value], [1, 128, 1]);
  // the first Math is a clock that ticks in every evaluation (a x b is high), the second a reset that is low
  c = setKnob(setKnob(c, clk, "a", 12000), clk, "b", 1);
  c = setKnob(setKnob(c, rst, "a", 0), rst, "b", 1);
  c = setConn(setConn(c, d, { slot: "clk" }, { module: clk, out: "r1" }), d, { slot: "reset" }, { module: rst, out: "r1" });
  c = setKnob(c, d, "div", 3);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  const outs: number[] = [];
  const frame = (r: typeof route): void => {
    live.frame(r);
    outs.push((live.liveContext().stream?.read(handleOf(`${d}.clk`)) ?? []).length);
  };
  for (let i = 0; i < 7; i++) frame(route);
  assert.deepEqual(outs, [1, 0, 0, 1, 0, 0, 1], "every third clock, the first one first");
  // a rise on reset: the next clock goes out
  const withReset = setKnob(c, rst, "a", 12000);
  route = liveRouteOf(withReset)!;
  frame(route);
  assert.equal(outs[outs.length - 1], 1, "the clock of the evaluation of the reset goes out");
  frame(route);
  frame(route);
  frame(route);
  assert.deepEqual(outs.slice(-4), [1, 0, 0, 1], "and every third from it (the reset stays high: it counts once)");
});

test("div samples a longer divisor before deciding whether the next clock is due", () => {
  const state = { skip: 0 };
  assert.equal(divide(state, 1, 1, false), 1, "the first clock advances to a new step");
  assert.deepEqual(Array.from({ length: 4 }, () => divide(state, 1, 4, false)), [0, 0, 0, 1]);
  assert.equal(divide(state, 1, 1, false), 1, "a shorter divisor can make the next clock due");
  assert.equal(divide(state, 1, 8, true), 1, "reset still emits on the first clock");
});
