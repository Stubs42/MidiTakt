// The Fader as a node (stage 3 part B): its fade, its press and its saves are its runtime; the page reads it from its view.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { handleOf } from "../../src/engine/stream.ts";
import type { FaderState } from "../../src/modules/fader/runtime.ts";
import { addModule, emptyChain, liveRouteOf, setConn } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

const view = (lp: LivePath): FaderState => lp.stageView("fader") as FaderState;

/** MIDI in → Fader (its toggle on the gate of MIDI in) → MIDI out; fade in 4 quarters, out 4 quarters, at 120 bpm (2 s each way). */
function faded(): Chain {
  let c = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "fader", 1), "midi-out", 2);
  // (no clock: the times are ms at 120 bpm; the auto clock would find the clock of the MIDI in, which never ticks here)
  return setConn(setConn(c, "fader", { slot: "toggle" }, { module: "midi-in", out: "gate" }), "fader", { slot: "clock" }, "none");
}

test("a Fader is a node and keeps its level", () => {
  const route = liveRouteOf(faded())!;
  assert.ok(route.nodes?.some((n) => n.id === "fader"));
  assert.equal((route as { faders?: unknown }).faders, undefined);
  const lp = new LivePath();
  // (given before its first evaluation: it takes it when it is made)
  lp.load({ fader: { level: 0.5, target: 1 } });
  lp.frame(route);
  assert.equal(view(lp).level, 0.5);
  assert.equal(view(lp).target, 1);
  assert.deepEqual(lp.saves(["fader"]), { fader: { level: 0.5, target: 1 } });
  assert.deepEqual([...(lp.liveContext().stream?.read(handleOf("fader.level")) ?? [])], [50 * 128], "half way from 0 to its maximum 100");
});

test("a press and a toggle rise in one step are two presses", () => {
  const route = liveRouteOf(faded())!;
  const lp = new LivePath();
  lp.tick(route, 0);
  lp.press("fader");
  lp.handle(route, [0x90, 60, 100]);
  assert.equal(view(lp).target, 0, "pressed on and toggled off");
});

test("a press before the first evaluation is not lost", () => {
  const route = liveRouteOf(faded())!;
  const lp = new LivePath();
  lp.press("fader");
  lp.frame(route);
  assert.equal(view(lp).target, 1);
});

test("two evaluations in one pass move it once", () => {
  const route = liveRouteOf(faded())!;
  const lp = new LivePath();
  lp.tick(route, 0);
  lp.press("fader");
  // (it starts at the step after the press: a rest counts one step at most, PASSES step 5, stage 3; then it moves by all the time that passed)
  lp.tick(route, 10);
  lp.tick(route, 1000);
  assert.equal(view(lp).level, 0.5);
  lp.frame(route);
  lp.frame(route);
  assert.equal(view(lp).level, 0.5, "an evaluation without time does not move it");
});

test("a Fader fades by the time the timer steps give, not by the clock of the path", () => {
  const route = liveRouteOf(faded())!;
  // (the clock of the path stands still: a page that steps by hand, the self test, gives its own times)
  const lp = new LivePath(() => 5);
  lp.tick(route, 1000);
  lp.press("fader");
  // (a rest counts one step at most: the step after the press starts it, then it moves by all the time the steps give)
  lp.tick(route, 1010);
  lp.tick(route, 2000);
  assert.equal(view(lp).level, 0.5, "one second of the two the fade takes");
});

test("a Crossfader's push holds the gate of a Fader as a source of its own, also before the Fader was first evaluated", () => {
  const route = liveRouteOf(faded())!;
  const lp = new LivePath();
  // (a project is loaded: the Crossfader's leading scene pushes the gate before the first evaluation)
  lp.hold("fader", true, "cross X");
  lp.frame(route);
  assert.equal(view(lp).gate, true);
  assert.equal(view(lp).target, 1, "the push opened it");
  lp.hold("fader", true, "hand");
  lp.hold("fader", false, "cross X");
  lp.frame(route);
  assert.equal(view(lp).target, 1, "the hand still holds it");
  lp.hold("fader", false, "hand");
  lp.frame(route);
  assert.equal(view(lp).gate, false);
  assert.equal(view(lp).target, 0, "no source holds it: it closes");
});
