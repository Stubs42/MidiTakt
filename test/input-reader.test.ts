// Stage 2a, one reader for every input: these pin what the readers give today (written before the readers were joined), for a slot, a knob, a choice and a voice list: not
// connected, connected to a source that has nothing yet, connected to an empty list, and lists of voices; and what Math and Logic make of a missing voice.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setChoice, setConn, setKnob, setListMode, setSlotScaling } from "../src/ui/strip.ts";
import { combineVoice, knobSource, liveChoice, liveKnob, liveSlot, liveVoices } from "../src/ui/chain.ts";
import { mathNode } from "../src/modules/math/live.ts";
import { logicNode } from "../src/modules/logic/live.ts";
import { Stream } from "../src/engine/stream.ts";
import type { LiveContext } from "../src/platform/live.ts";
import type { Signal } from "../src/platform/signal.ts";
import type { Chain } from "../src/modules/types.ts";

const ctxOf = (buses: Record<string, Signal>): LiveContext => ({ stream: new Stream(), buses: Stream.from(buses) });
const NAMES = ["A", "B", "E"];
const chainOf = (type: string): Chain => ({ ...addModule(emptyChain(), type, 0), published: NAMES });
const id = (c: Chain): string => c.modules[0].id;

test("a slot: not connected null, connected to nothing yet [], connected to an empty list [], a list as it is, scaled voice by voice", () => {
  const c = chainOf("attenuator");
  const none = setConn(c, id(c), { slot: "in" }, "none");
  assert.equal(liveSlot(none, 0, "in", ctxOf({ A: [5] })), null);
  const wired = setConn(c, id(c), { slot: "in" }, { bus: "A" });
  assert.deepEqual(liveSlot(wired, 0, "in", ctxOf({})), []);
  assert.deepEqual(liveSlot(wired, 0, "in", ctxOf({ A: [] })), []);
  assert.deepEqual(liveSlot(wired, 0, "in", ctxOf({ A: [1, 2, 3] })), [1, 2, 3]);
  const scaled = setSlotScaling(wired, id(c), "in", 64, 10);
  assert.deepEqual(liveSlot(scaled, 0, "in", ctxOf({ A: [0, 16383] })), [1280, 9536]);
});

test("a knob: not connected or connected to nothing its own value; knobSource undefined for nothing and for an empty list", () => {
  const c = setKnob(chainOf("attenuator"), "attenuator", "offset", 7);
  assert.equal(liveKnob(c, 0, "offset", ctxOf({ A: [8192] })), 7);
  const wired = setConn(c, "attenuator", { knob: "offset" }, { bus: "A" });
  assert.equal(liveKnob(wired, 0, "offset", ctxOf({})), 7);
  assert.equal(knobSource(wired, 0, "offset", ctxOf({})), undefined);
  assert.equal(knobSource(wired, 0, "offset", ctxOf({ A: [] })), undefined);
  assert.equal(knobSource(wired, 0, "offset", ctxOf({ A: [16383] })), 1);
});

test("a choice: not connected or connected to nothing its stored option", () => {
  let c = addModule(chainOf("math"), "arp", 1);
  c = setChoice(c, "arp", "direction", 4);
  assert.equal(liveChoice(c, 1, "direction", ctxOf({ A: [3 * 128] })), 4);
  c = setConn(c, "arp", { choice: "direction" }, { bus: "A" });
  assert.equal(liveChoice(c, 1, "direction", ctxOf({})), 4);
  assert.equal(liveChoice(c, 1, "direction", ctxOf({ A: [] })), 4);
});

test("a voice list on a knob: null without a list or with an empty one; each voice combined with the knob by the five modes", () => {
  const c = chainOf("gate");
  assert.equal(liveVoices(c, 0, "length", ctxOf({ A: [300] })), null);
  const wired = setConn(c, id(c), { slot: "lengths" }, { bus: "A" });
  assert.equal(liveVoices(wired, 0, "length", ctxOf({})), null);
  assert.equal(liveVoices(wired, 0, "length", ctxOf({ A: [] })), null);
  for (let mode = 0; mode < 5; mode++) {
    const m = setListMode(wired, id(c), "length", mode);
    const k = m.modules[0].knobs.find((x) => x.id === "length")!;
    const value = mode === 0 ? 0 : liveKnob(m, 0, "length", ctxOf({ A: [100, 300, 9000] }));
    assert.deepEqual(liveVoices(m, 0, "length", ctxOf({ A: [100, 300, 9000] })), [100, 300, 9000].map((v) => combineVoice(k, mode, v, value)), `mode ${mode}`);
  }
});

/** what a node writes, by output */
const run = (node: { eval: (ctx: LiveContext, write: never) => void }, ctx: LiveContext): Record<string, Signal> => {
  const out: Record<string, Signal> = {};
  node.eval(ctx, ((o: string, s: Signal) => { out[o] = s; }) as never);
  return out;
};

test("Math: a list shorter than the other repeats its last voice; an operand connected to an empty list makes no voice of its stage", () => {
  let c = setChoice(chainOf("math"), "math", "operation", 0);
  c = setConn(setConn(c, "math", { slot: "a1" }, { bus: "A" }), "math", { slot: "b1" }, { bus: "B" });
  const r = run(mathNode(c, 0), ctxOf({ A: [100, 200, 300], B: [10] }));
  const one = run(mathNode(c, 0), ctxOf({ A: [100], B: [10] }));
  assert.equal(r.r1.length, 3);
  assert.deepEqual(r.r1.map((v) => v - one.r1[0]), [0, 100, 200]);
  const empty = setConn(setChoice(c, "math", "operation2", 1), "math", { slot: "a2" }, { bus: "E" });
  assert.deepEqual(run(mathNode(empty, 0), ctxOf({ A: [100], B: [10], E: [] })).r2, []);
});

test("Logic: a connected input with an empty list is unknown (AND gives low); an input without a cable is left out", () => {
  let c = setChoice(chainOf("logic"), "logic", "operation", 0);
  c = setConn(setConn(c, "logic", { slot: "in 1" }, "none"), "logic", { slot: "in 2" }, { bus: "B" });
  assert.deepEqual(run(logicNode(c, 0), ctxOf({ B: [16383] })).out, [16383]);
  c = setConn(c, "logic", { slot: "in 1" }, { bus: "E" });
  assert.deepEqual(run(logicNode(c, 0), ctxOf({ B: [16383], E: [] })).out, [0]);
});
