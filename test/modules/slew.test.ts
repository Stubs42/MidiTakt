import { test } from "node:test";
import assert from "node:assert/strict";
import { SlewVoice, slewSettings } from "../../src/modules/slew/core.ts";

// time: every change takes the time; rate: at most so many 7-bit steps (128 in 14 bit) per second, or per quarter note with a tempo
test("slew, time mode: a jump takes the time, a straight line from where it is", () => {
  const v = new SlewVoice();
  const s = slewSettings("time", 100, false);
  assert.equal(v.step(0, 0, s), 0, "a new voice starts at its input");
  assert.equal(v.step(1000, 0, s), 0);
  assert.equal(v.step(1000, 50, s), 500);
  assert.equal(v.step(1000, 100, s), 1000);
  assert.equal(v.step(1000, 150, s), 1000);
});

test("slew, time mode: a new target while it moves starts a new line from where it is, again taking the whole time", () => {
  const v = new SlewVoice();
  const s = slewSettings("time", 100, false);
  v.step(0, 0, s);
  v.step(1000, 0, s);
  assert.equal(v.step(1000, 50, s), 500);
  assert.equal(v.step(0, 50, s), 500);
  assert.equal(v.step(0, 100, s), 250);
  assert.equal(v.step(0, 150, s), 0);
});

test("slew, rate mode: at most rate × 128 a second, a big jump takes longer than a small one", () => {
  const v = new SlewVoice();
  const s = slewSettings("rate", 127, false);
  v.step(0, 0, s);
  v.step(16256, 0, s);
  assert.equal(v.step(16256, 500, s), 8128, "half the range in half a second");
  assert.equal(v.step(16256, 1000, s), 16256);
  const w = new SlewVoice();
  w.step(0, 0, s);
  w.step(1016, 0, s);
  assert.equal(w.step(1016, 500, s), 1016, "a small jump is there sooner");
});

test("slew: 0 is no slew in both modes", () => {
  for (const mode of ["time", "rate"] as const) {
    const v = new SlewVoice();
    const s = slewSettings(mode, 0, false);
    v.step(0, 0, s);
    assert.equal(v.step(9000, 10, s), 9000, mode);
  }
});

test("slew synced: time in 1/1024 of a whole note, rate per quarter note, counted in ticks (24 a quarter note)", () => {
  const t = slewSettings("time", 256, true);
  assert.equal(t.ms, 24, "256/1024 = a quarter note: 24 ticks");
  const r = slewSettings("rate", 127, true);
  const v = new SlewVoice();
  v.step(0, 0, r);
  v.step(16256, 0, r);
  assert.equal(v.step(16256, 12, r), 8128, "the full 127 steps in a quarter note: half in 12 ticks");
});

test("slew without a tempo: time in ms (the knob's number)", () => {
  assert.equal(slewSettings("time", 400, false).ms, 400);
});

// --- in the live path ---
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Signal } from "../../src/platform/signal.ts";
import type { Chain } from "../../src/modules/types.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

function player(chain: Chain) {
  let now = 0;
  const path = new LivePath(() => now);
  const route = liveRouteOf(chain)!;
  return (time: number, buses: Record<string, Signal>) => {
    now = time;
    path.buses = Stream.from(buses);
    path.tick(route, time);
    const out = path.liveContext().stream?.read(handleOf("slew.out"));
    path.endFrame();
    return out;
  };
}

test("Slew in the live path: each voice glides in the time of the knob; nothing connected, nothing out", () => {
  let chain: Chain = { ...addModule(emptyChain(), "slew", 0), published: ["Input"] };
  chain = setKnob(setConn(chain, "slew", { slot: "in" }, { bus: "Input" }), "slew", "slew", 100);
  const tick = player(chain);
  assert.deepEqual(tick(0, { Input: [0, 1000] }), [0, 1000]);
  assert.deepEqual(tick(10, { Input: [1000, 0] }), [0, 1000]);
  assert.deepEqual(tick(60, { Input: [1000, 0] }), [500, 500]);
  assert.deepEqual(tick(110, { Input: [1000, 0] }), [1000, 0]);
});

test("Slew in the live path: rate mode, 127 steps a second", () => {
  let chain: Chain = { ...addModule(emptyChain(), "slew", 0), published: ["Input"] };
  chain = setChoice(setKnob(setConn(chain, "slew", { slot: "in" }, { bus: "Input" }), "slew", "slew", 127), "slew", "mode", 1);
  const tick = player(chain);
  tick(0, { Input: [0] });
  tick(0, { Input: [16256] });
  assert.deepEqual(tick(500, { Input: [16256] }), [8128]);
});
