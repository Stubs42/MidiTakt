import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, renameInput, renameOutput, resolve, setConn, setKnob } from "../../src/ui/strip.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { CURVE_DEF, CURVE_MAX, CURVE_MIN, curveGamma, curvePoints, curveValue } from "../../src/modules/curve/core.ts";
import { curveVelocity } from "../../src/modules/drums/tables.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { handleOf } from "../../src/engine/stream.ts";

// The Curve: a value along a curve. A list keeps its places: every value of a chord, every voice.

test("curve: 50 % is the straight line, under it the curve sags to the bottom and over it it rises to the top", () => {
  assert.equal(curveGamma(CURVE_DEF), 1);
  assert.equal(curveGamma(25), 2, "a quarter of the range under the middle: squared");
  assert.equal(curveGamma(75), 0.5, "a quarter over it: the square root");
  for (const x of [0, 0.1, 0.25, 0.5, 0.8, 1]) assert.equal(curveValue(x, CURVE_DEF), x, `50 %: ${x} comes out as it comes in`);
  assert.equal(curveValue(0.5, 25), 0.25, "25 %: a half comes out at a quarter");
  assert.equal(curveValue(0.25, 75), 0.5, "75 %: a quarter comes out at a half");
  // the ends lie flat, as the velocity curve of the Drums module: at 0 % nothing comes out (not even the greatest value) ...
  assert.equal(curveValue(0, 0), 0);
  assert.equal(curveValue(0.9, 0), 0, "0 %: no signal goes through");
  assert.equal(curveValue(1, 0), 0, "0 %: not even a value of 1 comes out");
  assert.equal(Math.round(SIGNAL_MAX * curveValue(90 / 127, 0)), 0, "0 %: not even a 14 bit step of a 90 % input");
  // ... and at 100 % everything comes out at the top, whatever comes in
  assert.equal(curveValue(0, 100), 1, "100 %: high no matter what comes in, even nothing");
  assert.equal(curveValue(0.25, 100), 1, "100 %: a quarter in comes out at the top");
  assert.equal(curveValue(1, 100), 1);
  // just above the ends they are still almost flat: only the greatest values are left at the bottom, almost all of them at the top
  assert.ok(curveValue(0.9, 1) < 0.01, "just above 0 %: only the greatest values come out");
  assert.ok(curveValue(0.01, 99) > 0.9, "just under 100 %: almost everything is at the top");
  // out of the range of a value is kept inside
  assert.equal(curveValue(-3, CURVE_DEF), 0);
  assert.equal(curveValue(7, CURVE_DEF), 1);
});

test("curve: the same family as the velocity curve of the Drums module, whose bend is the setting either side of 50 %", () => {
  for (const bend of [-80, -50, 0, 50, 100])
    for (const vel of [16, 64, 100, 127]) {
      const drums = curveVelocity(vel, bend);
      // the drums never play a velocity under 1 (a note-on with velocity 0 is a note-off), the curve may come out as 0
      if (drums > 1) assert.equal(Math.round(127 * curveValue(vel / 127, CURVE_DEF + bend / 2)), drums, `bend ${bend} %, velocity ${vel}`);
    }
  // and its ends are theirs: at -100 % nothing plays, at +100 % every hit is at the full velocity
  assert.equal(Math.round(127 * curveValue(1, 0)), 0, "-100 %: nothing comes out");
  assert.equal(Math.round(127 * curveValue(0, 100)), 127, "+100 %: everything at the top");
});

test("the points of the display run from the lower left to the upper right, under or over the straight line", () => {
  const straight = curvePoints(CURVE_DEF, 4);
  assert.equal(straight.length, 5);
  assert.deepEqual(straight[0], [0, 0], "nothing in, nothing out");
  assert.deepEqual(straight[2], [0.5, 0.5], "the straight line goes through the middle");
  assert.deepEqual(straight[4], [1, 1], "everything in, everything out");
  for (const [x, y] of curvePoints(25, 8)) if (x > 0 && x < 1) assert.ok(y < x, `sags at ${x}`);
  for (const [x, y] of curvePoints(75, 8)) if (x > 0 && x < 1) assert.ok(y > x, `rises at ${x}`);
  // at the ends the display is one flat line: along the bottom (nothing comes out) and along the top (no step up at its left end)
  assert.deepEqual(curvePoints(0, 4).map(([, y]) => y), [0, 0, 0, 0, 0], "0 %: the line along the bottom alone");
  assert.deepEqual(curvePoints(100, 4).map(([, y]) => y), [1, 1, 1, 1, 1], "100 %: the line along the top alone");
});

test("a Curve is a slim module of values: one knob 0..100 % at 50, an `in` and an `out` with names of their own", () => {
  const kind = MODULE_KINDS.find((k) => k.type === "curve")!;
  assert.ok(kind, "the picker offers it");
  assert.equal(kind.valuesOnly, true, "values only: no gate, no pitch goes through it");
  assert.equal(kind.renameSlots, true, "the slots can be given names (a bus)");
  assert.ok(kind.node, "it works in the live path");
  const m = kind.make("curve", 0);
  assert.deepEqual(m.inputs.map((s) => s.name), ["in"]);
  assert.deepEqual(m.outputs, ["out"]);
  const k = m.knobs[0];
  assert.deepEqual([k.id, k.min, k.max, k.value, k.def, k.unit], ["curve", CURVE_MIN, CURVE_MAX, CURVE_DEF, CURVE_DEF, "%"]);
  assert.equal(k.connectable, true, "a cable can turn it");
  // one column: the curve on top in a square box (2 × 2 of the grid's units), the knob right under it (also 2 × 2)
  assert.deepEqual(m.layout, [{ at: [0, 0], span: [2, 2], display: "curve" }, { at: [0, 2], knob: "curve" }]);
  // its input and its output can be the same named bus, as on an Attenuator
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "curve", 1);
  c = setConn(c, "curve", { slot: "in" }, "auto");
  assert.equal(resolve(c, 1, "in", "auto"), null, "nothing is called `in`");
  c = renameOutput(renameInput(c, "curve", "in", "velocity"), "curve", "out", "velocity");
  assert.deepEqual(resolve(c, 1, "in", "auto"), { module: "midi-in", out: "velocity" }, "the input takes the velocity of MIDI in");
});

/** A MIDI in with 4 voices and a Curve behind it, three keys down: the values of the cables now. */
function values(percent: number): { vin?: readonly number[]; vout?: readonly number[] } {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "curve", 1);
  c = setKnob(c, "midi-in", "voices", 4);
  c = setKnob(c, "curve", "curve", percent);
  c = setConn(c, "curve", { slot: "in" }, { module: "midi-in", out: "velocity" });
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  lp.frame(route);
  lp.handle(route, [0x90, 60, 100]);
  lp.handle(route, [0x90, 64, 64]);
  lp.handle(route, [0x90, 67, 20]);
  const v = lp.liveContext().stream?.record()!;
  return { vin: v["midi-in.velocity"], vout: v["curve.out"] };
}

test("a Curve on a list: every value comes out through the curve in its place (50 % passes them unchanged)", () => {
  const straight = values(CURVE_DEF);
  assert.ok(straight.vin && straight.vin.length >= 3, "three keys are three values");
  assert.deepEqual(straight.vout, straight.vin, "50 %: what comes in comes out, value for value");
  // 25 %: every value squared, where it was (no value moves to another place)
  const low = values(25);
  assert.deepEqual(low.vout, low.vin!.map((v) => Math.round((v * v) / SIGNAL_MAX)));
  // 75 %: every value's square root
  const high = values(75);
  assert.deepEqual(high.vout, high.vin!.map((v) => Math.round(Math.sqrt(v / SIGNAL_MAX) * SIGNAL_MAX)));
  // the ends: at 0 % nothing goes through, at 100 % every value comes out at the top
  const shut = values(0);
  assert.deepEqual(shut.vout, shut.vin!.map(() => 0), "0 %: nothing comes out, not even the velocity of 100");
  const full = values(100);
  assert.deepEqual(full.vout, full.vin!.map(() => SIGNAL_MAX), "100 %: every value comes out at the top");
});

test("a Curve with nothing connected gives nothing, and it shows the curve of its knob", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "curve", 1);
  c = setConn(c, "curve", { slot: "in" }, "none");
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  assert.equal(lp.liveContext().stream!.read(handleOf("curve.out")), undefined);
  // the display shows what it works with now (which a cable may be turning)
  assert.deepEqual(lp.stageView("curve"), { percent: CURVE_DEF });
  const turned = setKnob(c, "curve", "curve", 25);
  lp.frame(liveRouteOf(turned));
  assert.deepEqual(lp.stageView("curve"), { percent: 25 });
});

test("a Curve between MIDI in and MIDI out: the velocity of each key comes out through the curve", () => {
  const play = (percent: number): { pitch: number[]; vel: number[] } => {
    let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "curve", 1), "midi-out", 2);
    c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "X" } : m)) };
    c = setKnob(c, "midi-in", "voices", 2);
    c = setKnob(c, "curve", "curve", percent);
    c = setConn(c, "curve", { slot: "in" }, { module: "midi-in", out: "velocity" });
    c = setConn(c, "midi-out", { slot: "velocity" }, { module: "curve", out: "out" });
    const lp = new LivePath();
    const route = liveRouteOf(c)!;
    // the first evaluation of a route begins with nothing down
    lp.frame(route);
    const sent = [...lp.handle(route, [0x90, 60, 100]), ...lp.handle(route, [0x90, 64, 64])];
    const on = sent.filter((m) => (m[0] & 0xf0) === 0x90);
    return { pitch: on.map((m) => m[1]), vel: on.map((m) => m[2]) };
  };
  assert.deepEqual(play(CURVE_DEF), { pitch: [60, 64], vel: [100, 64] }, "50 %: the keys play as they came in");
  assert.deepEqual(play(25), { pitch: [60, 64], vel: [78, 32] }, "25 %: squared (100 → 78, 64 → 32)");
  assert.deepEqual(play(75), { pitch: [60, 64], vel: [113, 90] }, "75 %: the square root (100 → 113, 64 → 90)");
  assert.deepEqual(play(100), { pitch: [60, 64], vel: [127, 127] }, "100 %: every key plays at the full velocity, whatever came in");
});
