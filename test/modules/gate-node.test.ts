// The Gate as a node (stage 3 part B): its voices are its runtime; it closes a gate by its length and tells the live path when (dueAfter).

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addKnob } from "../../src/modules/knobs/ops.ts";

const read = (lp: LivePath, key: string) => [...(lp.liveContext().stream?.read(handleOf(key)) ?? [])];

/** Knobs (`knob 1` into the Gate, `knob 2` its trigger) → Gate of `ms` milliseconds. */
function gated(ms: number, trigger = false): Chain {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "knobs", 0), "gate", 1);
  c = setConn(c, "gate", { slot: "in" }, { module: "knobs", out: "knob 1" });
  if (trigger) c = setConn(addKnob(c, "knobs"), "gate", { slot: "trigger" }, { module: "knobs", out: "knob 2" });
  return setKnob(setKnob(c, "gate", "length", ms), "gate", "threshold", 127);
}

test("a Gate is a node", () => {
  const route = liveRouteOf(gated(100))!;
  assert.ok(route.nodes?.some((n) => n.id === "gate"));
  assert.equal((route as { gates?: unknown }).gates, undefined);
});

test("a gate ends when its length is over, in a quiet Track", () => {
  let c = gated(100);
  const lp = new LivePath();
  let t = 0;
  lp.tick(liveRouteOf(c)!, t);
  c = setKnob(c, "knobs", "k1", 100);
  const seen: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    lp.tick(liveRouteOf(c)!, (t += 10));
    seen.push([t, read(lp, "gate.gate")[0] ?? -1]);
    lp.endFrame();
  }
  const open = seen.filter(([, g]) => g > 0).map(([at]) => at);
  assert.equal(open[0], 10);
  assert.equal(open.at(-1), 100, `the gate is high until its length is over: ${JSON.stringify(seen)}`);
  assert.equal(lp.dueAt(liveRouteOf(c)!), undefined, "nothing due once it closed");
});

test("an open gate says when it ends", () => {
  let c = gated(100);
  const lp = new LivePath();
  lp.tick(liveRouteOf(c)!, 0);
  c = setKnob(c, "knobs", "k1", 100);
  lp.tick(liveRouteOf(c)!, 10);
  assert.equal(lp.dueAt(liveRouteOf(c)!), 110);
});

test("two evaluations in one pass open one gate", () => {
  let c = setKnob(gated(1000, true), "knobs", "k1", 100);
  const lp = new LivePath();
  lp.tick(liveRouteOf(c)!, 0);
  lp.endFrame();
  c = setKnob(c, "knobs", "k2", 127);
  const route = liveRouteOf(c)!;
  lp.frame(route, 10);
  assert.equal(read(lp, "gate.gate")[0], 16383);
  lp.frame(route, 11);
  assert.equal(read(lp, "gate.gate")[0], 16383, "the second evaluation does not count the trigger again (a reopen would make it low)");
});

/** MIDI in (its gate into the Gate's `in`, no trigger) → Gate of 200 ms. */
function keyed(): Chain {
  const c = addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "gate", 1);
  return setKnob(setConn(c, "gate", { slot: "in" }, { module: "midi-in", out: "gate" }), "gate", "length", 200);
}

test("without a trigger the first key after a start opens the Gate, and each voice of a first chord", () => {
  const route = liveRouteOf(keyed())!;
  const lp = new LivePath();
  lp.tick(route, 0);
  lp.handle(route, [0x90, 60, 100]);
  assert.deepEqual(read(lp, "gate.gate"), [16383], "the first key opens it");
  // (MIDI in with two voices: the second key is a voice of its own)
  const chord = new LivePath();
  const two = liveRouteOf(setKnob(keyed(), "midi-in", "voices", 2))!;
  chord.tick(two, 0);
  chord.handle(two, [0x90, 60, 100]);
  chord.handle(two, [0x90, 64, 100]);
  assert.deepEqual(read(chord, "gate.gate"), [16383, 16383], "the second voice of the first chord opens too");
});

test("a value that is high at the first look is no rise (a project that loads with it)", () => {
  let c = gated(100);
  c = setKnob(c, "knobs", "k1", 100);
  const lp = new LivePath();
  lp.tick(liveRouteOf(c)!, 0);
  assert.deepEqual(read(lp, "gate.gate"), [0]);
});
