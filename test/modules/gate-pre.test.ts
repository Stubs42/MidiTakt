// The Gate's `pre` output (as the Drums one): for each voice the random decision of its latest hit: 127 where the heat played a random hit, 0 where it dropped one,
// 64 where there was no random decision (a hit that always plays, no hit, the mode threshold). With a trigger every trigger writes every voice; without one only a voice whose value rises.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { from7 } from "../../src/platform/signal.ts";
import { tick, stepped } from "./drive.ts";
import { handleOf } from "../../src/engine/stream.ts";

const H = 16383;
const HALF = 8192;
const RANDOM = 30;
const ALWAYS = 100;

/** A Turing whose lane 1 is `value` on every step into a Gate (trigger: the step, or none), the mode and the threshold given; returns the Gate's `pre` after a bar. */
function preAfter(value: number, threshold: number, heat: boolean, trigger = true): readonly number[] {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "midi-out", 2);
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  if (trigger) c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", threshold), g, "length", 30);
  if (heat) c = setChoice(c, g, "heat", 1);
  const route = liveRouteOf(c)!;
  let now = 1000;
  const live = new LivePath(() => now);
  live.update(route);
  live.frame(route);
  live.endFrame();
  live.restart(route);
  // without a trigger the value must rise: the first step low, the others the value
  for (let i = 0; i < 16; i++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: !trigger && i === 0 ? 0 : value } });
  for (let i = 0; i < 30; i++) {
    now += 60000 / 120 / 24;
    tick(live, route, now);
  }
  return live.liveContext().stream?.read(handleOf(`${g}.pre`)) ?? [];
}

test("Gate has a pre output", () => {
  const c = addModule(emptyChain(), "gate", 0);
  assert.ok(c.modules[0].outputs.includes("pre"));
});

test("Gate pre with a trigger: a random hit dropped by the heat 0, played 127, a sure hit 64, no hit 64", () => {
  assert.deepEqual(preAfter(from7(RANDOM), 0, true), [0]);
  assert.deepEqual(preAfter(from7(RANDOM), 127, true), [H]);
  assert.deepEqual(preAfter(from7(ALWAYS), 0, true), [HALF], "a hit that always plays is no random decision");
  assert.deepEqual(preAfter(0, 127, true), [HALF], "no hit");
});

test("Gate pre in the mode threshold: never a random decision", () => {
  assert.deepEqual(preAfter(from7(RANDOM), 127, false), [HALF]);
  assert.deepEqual(preAfter(from7(RANDOM), 0, false), [HALF]);
});

test("Gate pre without a trigger: the rise of the value decides", () => {
  assert.deepEqual(preAfter(from7(RANDOM), 0, true, false), [0]);
  assert.deepEqual(preAfter(from7(RANDOM), 127, true, false), [H]);
});
