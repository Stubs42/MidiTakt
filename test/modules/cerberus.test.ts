import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

/**
 * A rig: a Keys that plays the gates (src), a Keys that holds the pool, three Math modules that make numbers (value, heat, reset) and the Cerberus. The Cerberus reads gate and pitch from the source,
 * and the pool from the other Keys; the value, the heat and the reset from the Math modules when a test connects them.
 */
function rig() {
  let c = emptyChain();
  c = addModule(c, "keys", 0);
  c = addModule(c, "keys", 1);
  c = addModule(c, "math", 2);
  c = addModule(c, "math", 3);
  c = addModule(c, "math", 4);
  c = addModule({ ...c, track: "T" }, "cerberus", 5);
  const [src, poolKeys, mValue, mHeat, mReset, k] = c.modules.map((m) => m.id);
  // the math modules make their `a` as r1 (a + b, b = 0)
  for (const id of [mValue, mHeat, mReset]) c = setKnob(setChoice(c, id, "operation", 0), id, "b", 0);
  // the Keys of the pool take no notes of the bus (they would pass the played notes on into the pool)
  for (const slot of ["gate", "pitch", "velocity"]) c = setConn(c, poolKeys, { slot }, "none");
  c = setConn(c, k, { slot: "gate" }, { module: src, out: "gate" });
  c = setConn(c, k, { slot: "pitch" }, { module: src, out: "pitch" });
  // (a new module gets a random id, which is part of the draw: it is fixed here so that two rigs draw alike)
  c = setKnob(c, k, "id", 4242);
  const lp = new LivePath();
  return { c, lp, ids: { src, poolKeys, mValue, mHeat, mReset, k } };
}

const frame = (lp: LivePath, c: Chain): void => {
  lp.frame(liveRouteOf(c));
};
const out = (lp: LivePath, id: string): readonly number[] => lp.liveContext().stream?.read(handleOf(`${id}.gate`)) ?? [];

/** A key of the source goes down (a gate rises) and the output of the Cerberus at that moment (voice 0: 16383 or 0). */
function play(lp: LivePath, c: Chain, ids: { src: string; k: string }, note: number): { c: Chain; gate: number } {
  let next = setKey(c, ids.src, "held", note, 100);
  frame(lp, next);
  const gate = out(lp, ids.k)[0] ?? 0;
  // ... and up again (the voice stays on its pitch with the gate low)
  next = setKey(next, ids.src, "held", note, 0);
  frame(lp, next);
  return { c: next, gate };
}

/** `n` gates in a row on the note 60: which passed. */
function pattern(lp: LivePath, c0: Chain, ids: { src: string; k: string }, n: number): boolean[] {
  let c = c0;
  const seen: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const r = play(lp, c, ids, 60);
    c = r.c;
    seen.push(r.gate > 0);
  }
  return seen;
}

test("cerberus: with nothing set every gate passes, and the pitch is not touched (the outputs are the gate and its pre)", () => {
  const { c, lp, ids } = rig();
  assert.deepEqual(c.modules.find((m) => m.id === ids.k)!.outputs, ["gate", "pre"]);
  assert.deepEqual(pattern(lp, c, ids, 4), [true, true, true, true]);
});

test("cerberus: the threshold: the value plus the knob has to reach 100 %; at 0 % nothing passes, at 100 % the stage is off, and without a value the stage is off", () => {
  let { c, lp, ids } = rig();
  c = setKnob(c, ids.k, "threshold", 0);
  assert.deepEqual(pattern(lp, c, ids, 2), [true, true], "no value connected: the threshold stage is off, whatever the knob says");
  // a value of about 20 %
  c = setConn(c, ids.k, { slot: "value" }, { module: ids.mValue, out: "r1" });
  c = setKnob(c, ids.mValue, "a", 3277);
  c = setKnob(c, ids.k, "threshold", 0);
  assert.deepEqual(pattern(lp, c, ids, 2), [false, false], "0 %: nothing passes");
  c = setKnob(c, ids.k, "threshold", 70);
  assert.deepEqual(pattern(lp, c, ids, 2), [false, false], "20 % + 70 % does not reach 100 %");
  c = setKnob(c, ids.k, "threshold", 80);
  assert.deepEqual(pattern(lp, c, ids, 2), [true, true], "20 % + 80 % reaches it");
  c = setKnob(c, ids.k, "threshold", 100);
  c = setKnob(c, ids.mValue, "a", 0);
  assert.deepEqual(pattern(lp, c, ids, 2), [true, true], "100 %: whatever the value");
  // a high value passes at a low knob
  c = setKnob(c, ids.mValue, "a", 16383);
  c = setKnob(c, ids.k, "threshold", 5);
  assert.deepEqual(pattern(lp, c, ids, 2), [true, true]);
});

/** A gate for each seed: the seed that comes in (from the Math module `mReset`) is set before each gate. Which gates passed. */
function seededPattern(r: ReturnType<typeof rig>, seeds: number[], heat = 50): boolean[] {
  let c = setConn(r.c, r.ids.k, { slot: "seed" }, { module: r.ids.mReset, out: "r1" });
  c = setKnob(c, r.ids.k, "heat", heat);
  const seen: boolean[] = [];
  for (const seed of seeds) {
    c = setKnob(c, r.ids.mReset, "a", seed);
    const g = play(r.lp, c, r.ids, 60);
    c = g.c;
    seen.push(g.gate > 0);
  }
  return seen;
}

test("cerberus: the heat: the chance is the input times the knob; 0 and 100 % are certain", () => {
  let { c, lp, ids } = rig();
  c = setKnob(c, ids.k, "heat", 0);
  assert.deepEqual(pattern(lp, c, ids, 4), [false, false, false, false], "heat 0 %");
  c = setKnob(c, ids.k, "heat", 100);
  assert.deepEqual(pattern(lp, c, ids, 4), [true, true, true, true], "heat 100 %");
  // the input heat: 0 %: nothing passes, 100 %: the knob alone decides
  c = setConn(c, ids.k, { slot: "heat" }, { module: ids.mHeat, out: "r1" });
  c = setKnob(c, ids.mHeat, "a", 0);
  assert.deepEqual(pattern(lp, c, ids, 3), [false, false, false], "input 0 %");
  c = setKnob(c, ids.mHeat, "a", 16383);
  assert.deepEqual(pattern(lp, c, ids, 3), [true, true, true], "input 100 %, knob 100 %");
});

test("cerberus: the seed that comes in on each step decides the draw: the same seeds give the same line, the same seed the same verdict, other seeds another line; without a seed the draws are free", () => {
  const seeds = Array.from({ length: 32 }, (_x, i) => 100 + i * 37);
  const a = seededPattern(rig(), seeds);
  assert.deepEqual(seededPattern(rig(), seeds), a, "the same sequence of seeds, the same line");
  assert.ok(a.includes(true) && a.includes(false), "about half pass");
  assert.notDeepEqual(seededPattern(rig(), seeds.map((x) => x + 5)), a, "another sequence of seeds, another line");
  // the same seed on every step: the same verdict on every step (the pitch and the place do not count)
  const same = seededPattern(rig(), new Array<number>(8).fill(777));
  assert.ok(same.every((x) => x === same[0]));
  // no seed connected: free draws (nothing on the seed slot): both verdicts come
  let { c, lp, ids } = rig();
  c = setKnob(c, ids.k, "heat", 50);
  const free = pattern(lp, c, ids, 60);
  assert.ok(free.includes(true) && free.includes(false));
});

test("cerberus: the pool: only the pitches of the pool pass, exactly (the octave counts); the button toggles the filter; no pitch or no pool: the filter is off", () => {
  let { c, lp, ids } = rig();
  c = setConn(c, ids.k, { slot: "pool" }, { module: ids.poolKeys, out: "pitch" });
  // the pool: C4 (60) and E4 (64)
  c = setKey(setKey(c, ids.poolKeys, "latched", 60, 100), ids.poolKeys, "latched", 64, 100);
  const one = (note: number): boolean => {
    const r = play(lp, c, ids, note);
    c = r.c;
    return r.gate > 0;
  };
  assert.equal(one(60), true, "in the pool");
  assert.equal(one(64), true);
  assert.equal(one(61), false, "not in the pool");
  assert.equal(one(72), false, "the same note an octave up is not the same note");
  // the button: the filter is off, everything passes
  lp.press(ids.k);
  assert.equal(one(61), true, "the pool filter is off");
  lp.press(ids.k);
  assert.equal(one(61), false, "and on again");
  // no pitch: the filter is off
  const noPitch = setConn(c, ids.k, { slot: "pitch" }, "none");
  const r = play(lp, noPitch, ids, 61);
  assert.ok(r.gate > 0, "without a pitch the pool is not used");
});

test("cerberus: the pool filter can start off; its event input toggles it on a rise", () => {
  let { c, lp, ids } = rig();
  c = setConn(c, ids.k, { slot: "pool" }, { module: ids.poolKeys, out: "pitch" });
  c = setKey(c, ids.poolKeys, "latched", 60, 100);
  c = setChoice(c, ids.k, "start", 1);
  let g = play(lp, c, ids, 61);
  assert.ok(g.gate > 0, "the pool is off at the start");
  c = g.c;
  c = setConn(c, ids.k, { slot: "toggle" }, { module: ids.mReset, out: "r1" });
  c = setKnob(c, ids.mReset, "a", 16383);
  frame(lp, c);
  g = play(lp, c, ids, 61);
  assert.equal(g.gate, 0, "the event switched the pool filter on: 61 is not in the pool");
});

test("cerberus: the verdict is made when the gate rises and holds until it falls", () => {
  let { c, lp, ids } = rig();
  c = setKnob(c, ids.k, "threshold", 0);
  c = setConn(c, ids.k, { slot: "value" }, { module: ids.mValue, out: "r1" });
  c = setKey(c, ids.src, "held", 60, 100);
  frame(lp, c);
  assert.equal(out(lp, ids.k)[0], 0, "swallowed");
  // the knob opens while the gate is up: this gate stays swallowed
  c = setKnob(c, ids.k, "threshold", 100);
  frame(lp, c);
  assert.equal(out(lp, ids.k)[0], 0, "it does not come back in the middle of the gate");
  c = setKey(c, ids.src, "held", 60, 0);
  frame(lp, c);
  c = setKey(c, ids.src, "held", 60, 100);
  frame(lp, c);
  assert.ok(out(lp, ids.k)[0] > 0, "the next gate passes");
});

test("cerberus: value from gate and heat from gate: the level of the gate is the value or the heat while that input is not connected; a gate is up above 0", () => {
  let { c, lp, ids } = rig();
  // the gate is a level from a Math module (a velocity line): it rises from 0 to the level, and falls again
  c = setConn(c, ids.k, { slot: "gate" }, { module: ids.mReset, out: "r1" });
  const gateAt = (level: number): number => {
    c = setKnob(c, ids.mReset, "a", 0);
    frame(lp, c);
    c = setKnob(c, ids.mReset, "a", level);
    frame(lp, c);
    return out(lp, ids.k)[0] ?? 0;
  };
  c = setKnob(c, ids.k, "threshold", 50);
  assert.equal(gateAt(3000), 0, "off: a gate below the half is no gate");
  assert.equal(gateAt(12000), 12000, "off: above the half it passes (no value: the threshold stage is off)");
  c = setChoice(c, ids.k, "valuegate", 1);
  assert.equal(gateAt(3000), 0, "value from gate: 18 % + 50 % does not reach 100 %: swallowed");
  assert.equal(gateAt(9000), 9000, "55 % + 50 % reaches it: it passes with its level");
  // a connected value takes the switch out of play: the gate is a gate again (from the half on)
  c = setConn(c, ids.k, { slot: "value" }, { module: ids.mValue, out: "r1" });
  c = setKnob(c, ids.mValue, "a", 16383);
  assert.equal(gateAt(3000), 0, "with a value connected the gate is a gate: below the half none");
  assert.equal(gateAt(12000), 12000);
  c = setConn(c, ids.k, { slot: "value" }, "none");
  c = setChoice(c, ids.k, "valuegate", 0);
  // heat from gate: the level is the chance; 0 % and 100 % are certain
  c = setChoice(c, ids.k, "heatgate", 1);
  c = setKnob(c, ids.k, "threshold", 100);
  assert.equal(gateAt(16383), 16383, "heat from gate: a full gate always passes");
  const soft = gateAt(3000);
  assert.ok(soft === 0 || soft === 3000, `a soft gate is a gate, it passes by chance (with its level): ${soft}`);
  c = setKnob(c, ids.k, "heat", 0);
  assert.equal(gateAt(16383), 0, "the knob at 0 %: none");
});
