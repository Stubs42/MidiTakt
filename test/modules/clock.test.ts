import { test } from "node:test";
import { handleOf } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob, setChoice } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { ClockRuntime } from "../../src/modules/clock/runtime.ts";
import type { ClockListener, ClockView } from "../../src/modules/clock/runtime.ts";
import { loopView, turingOf } from "./loops-of.ts";
import { onBuses } from "../buses.ts";

// a Clock, a Div of 6 (a 1/16 step) and a Turing that steps on it
const clockTrack = (device = "DEV"): Chain => {
  let c = addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device } : m)) };
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  return setKnob(c, "turing", "lock", 127);
};
const heads = (lp: LivePath): number[] => loopView(lp, "turing")!.lanes.map((l) => l.head);

/** One message of the clock device, then the evaluation and the end of it (what the page does for every message). */
function feed(lp: LivePath, c: Chain, bytes: number[], t: number): void {
  const route = liveRouteOf(c)!;
  lp.input(route, bytes, "DEV", t);
  lp.frame(route);
  lp.endFrame();
}

test("a Clock module takes the clock and the transport of its device: a sequencer steps by its ticks, every 6 ticks is a sixteenth", () => {
  const c = clockTrack();
  const route = liveRouteOf(c)!;
  assert.deepEqual(route.listens!.map((l) => l.device), ["DEV"]);
  assert.equal(turingOf(c).step!.length, 1);
  const lp = new LivePath();
  // the transport is not running: the ticks do nothing
  for (let i = 0; i < 12; i++) feed(lp, c, [0xf8], i * 21);
  assert.equal(heads(lp)[0], 0, "a sequencer that has not started stands still (nothing steps when the page is loaded)");
  feed(lp, c, [0xfa], 300);
  // the first step happens on the first tick, then one every 6 ticks
  const seen: number[] = [];
  for (let i = 0; i < 20; i++) {
    feed(lp, c, [0xf8], 320 + i * 21);
    seen.push(heads(lp)[0]);
  }
  assert.deepEqual(seen.slice(0, 8), [0, 0, 0, 0, 0, 0, 1, 1], "the first step on the first tick (the Div passes it), the second 6 ticks later");
  assert.equal(seen[19], 3, "and so on: 20 ticks are three steps after the first");
  // a stop: no more steps
  feed(lp, c, [0xfc], 800);
  const at = heads(lp)[0];
  for (let i = 0; i < 12; i++) feed(lp, c, [0xf8], 820 + i * 21);
  assert.equal(heads(lp)[0], at, "stopped: the sequencer stands still");
});

test("the outputs of the Clock module: a pulse for the start, running while the transport runs, the ticks of the evaluation as a list, the tempo", () => {
  const c = clockTrack();
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const id = c.modules[0].id;
  const values = () => lp.liveContext().stream?.record()!;
  lp.input(route, [0xfa], "DEV", 0);
  lp.frame(route);
  assert.deepEqual(values()[`${id}.start`], [16383], "a pulse in the evaluation of the start");
  assert.deepEqual(values()[`${id}.running`], [16383]);
  lp.endFrame();
  assert.deepEqual(values()[`${id}.start`], [], "gone in the next one");
  // 24 ticks 20.833 ms apart: 120 bpm
  for (let i = 0; i < 30; i++) {
    lp.input(route, [0xf8], "DEV", i * 20.833);
    lp.frame(route);
    if (i === 29) assert.deepEqual(values()[`${id}.clock`], [16383], "one tick in this evaluation");
    lp.endFrame();
  }
  const bpm = values()[`${id}.bpm`][0];
  assert.ok(Math.abs((bpm * 300) / 16383 - 120) < 1.5, `${(bpm * 300) / 16383} bpm`);
  assert.deepEqual(values()[`${id}.clock`], [], "no tick between the messages");
  // another port is not its business
  lp.input(route, [0xf8], "OTHER", 1000);
  lp.frame(route);
  assert.deepEqual(values()[`${id}.clock`], [], "no tick from another port");
});

test("an internal clock makes the ticks of its tempo from the timer, running with the button; a device that is not playing makes none", () => {
  let c = setChoice(clockTrack(""), "clock", "play", 1);
  c = setKnob(c, "clock", "tempo", 120);
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  // 120 bpm: 48 ticks a second; the timer looks every 10 ms
  for (let t = 0; t <= 1000; t += 10) {
    lp.tick(route, t);
    lp.endFrame();
  }
  const h = heads(lp)[0];
  assert.ok(h >= 7 && h <= 9, `a second at 120 bpm: 8 steps of a sixteenth (${h})`);
  // a device clock that is not playing makes no ticks by itself
  const d = setKnob(clockTrack(), "clock", "tempo", 120);
  const r = liveRouteOf(d)!;
  const l = new LivePath();
  for (let t = 0; t <= 1000; t += 10) {
    l.tick(r, t);
    l.endFrame();
  }
  assert.equal(heads(l)[0] ?? 0, 0, "it stands still");
});

test("a sequencer starts again at the start of the clock when its reset is connected to the start output; a clock in another Track reaches it through a published name", () => {
  let c = clockTrack();
  c = setConn(setConn(c, "turing", { slot: "reset" }, { module: "clock", out: "start" }), "div", { slot: "reset" }, { module: "clock", out: "start" });
  const route = liveRouteOf(c)!;
  assert.deepEqual(turingOf(c).resetOn, { key: "clock.start" });
  const lp = new LivePath();
  feed(lp, c, [0xfa], 0);
  for (let i = 0; i < 20; i++) feed(lp, c, [0xf8], 10 + i * 21);
  assert.ok(heads(lp)[0] >= 3);
  feed(lp, c, [0xfa], 500);
  feed(lp, c, [0xf8], 520);
  assert.equal(heads(lp)[0], 0, "a start: back to the beginning");
  // the Turing in a Track below, the clock published by a Track above
  const top: Chain = { ...addModule(addModule(emptyChain(), "clock", 0), "publish", 1), track: "Clock" };
  const topC = { ...top, modules: top.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  const lower: Chain = { ...addModule(emptyChain(), "turing", 0), track: "Seq", published: ["Clock.clock"], publishedTypes: { "Clock.clock": "event" } };
  const pinned = setConn(setKnob(setKnob(lower, "turing", "lock", 127), "turing", "div", 6), "turing", { slot: "step" }, { bus: "Clock.clock" });
  const rt = liveRouteOf(pinned)!;
  assert.equal(typeof turingOf(pinned).step, "function");
  const topLp = new LivePath();
  const lowLp = new LivePath();
  onBuses(lowLp).publish(handleOf("Clock.clock"), []);
  lowLp.frame(rt);
  assert.equal(heads(lowLp)[0], 0, "the first value");
  onBuses(lowLp).publish(handleOf("Clock.clock"), [16383]);
  lowLp.frame(rt);
  assert.equal(heads(lowLp)[0], 0, "the first event is the first step");
  onBuses(lowLp).publish(handleOf("Clock.clock"), [16383, 16383, 16383, 16383, 16383, 16383]);
  lowLp.frame(rt);
  assert.equal(heads(lowLp)[0], 1, "six more events on the published cable, with div 6: the second step");
  void topLp;
  void topC;
});

test("the runtime of a Clock: the ticks of a device are counted only while it runs, the timer makes none for a device that is there", () => {
  const rt = new ClockRuntime();
  rt.feed([0xf8], 0, false);
  assert.equal(rt.ticks, 0, "not running: no tick");
  rt.feed([0xfa], 1, false);
  assert.equal(rt.start, true);
  rt.feed([0xf8], 2, false);
  assert.equal(rt.ticks, 1);
  rt.endFrame();
  assert.equal(rt.ticks + Number(rt.start), 0);
  rt.timer(5, false, 120);
  rt.timer(30, false, 120);
  assert.equal(rt.ticks, 0, "a device clock that is running makes no ticks on the timer");
  // assume running: the first tick of a clock that never said start
  const a = new ClockRuntime();
  a.feed([0xf8], 0, true);
  assert.equal(a.ticks, 1);
});

test("the transport button of an internal clock: stopped makes no ticks and a stop pulse, running again a start pulse; the first look is no pulse", () => {
  const rt = new ClockRuntime();
  rt.transport(true);
  assert.equal(rt.start || rt.stop, false);
  rt.timer(0, true, 120);
  rt.timer(500, true, 120);
  assert.equal(rt.ticks, 24, "a beat at 120 bpm is 24 ticks");
  rt.endFrame();
  rt.transport(false);
  assert.equal(rt.stop, true);
  assert.equal(rt.running(true, 500), false);
  rt.timer(1000, true, 120);
  assert.equal(rt.ticks, 0);
  rt.endFrame();
  rt.transport(true);
  assert.equal(rt.start, true);
});

test("a clock that only ticks (a stopped sequencer may send clock all the time) is not running until its start: the page does not start a sequence by itself", () => {
  let c = addModule(emptyChain(), "clock", 0);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  assert.equal((route.listens![0] as ClockListener).assume, false, "the default: nothing is assumed");
  for (let i = 0; i < 48; i++) {
    lp.input(route, [0xf8], "DEV", i * 21);
    lp.frame(route);
    lp.endFrame();
  }
  assert.equal((lp.stageView("clock") as ClockView).running, false, "ticks alone do not start it");
  lp.input(route, [0xfa], "DEV", 48 * 21);
  lp.frame(route);
  assert.equal((lp.stageView("clock") as ClockView).running, true, "its start does");
});
