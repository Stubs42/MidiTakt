// The Clock as a node and a listener (stage 3 part C): it takes the messages of its port like MIDI in, writes its own outputs at its place, and shows its state through its view.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { Engine } from "../../src/engine/engine.ts";
import type { EngineEvents } from "../../src/engine/engine.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";
import type { ClockView } from "../../src/modules/clock/runtime.ts";
import { POSITION_WRAP } from "../../src/modules/clock/runtime.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { openTracks } from "../engine/hostkit.ts";

const onDevice = (c: Chain, of: Record<string, string>): Chain => ({ ...c, modules: c.modules.map((m) => (of[m.id] !== undefined ? { ...m, device: of[m.id] } : m)) });
const clockOn = (device: string): Chain => onDevice({ ...addModule(emptyChain(), "clock", 0), track: "T" }, { clock: device });
const read = (lp: LivePath, key: string) => lp.liveContext().stream?.read(handleOf(key));

test("a Clock is a listener on its device and a node", () => {
  const route = liveRouteOf(clockOn("DEV"))!;
  assert.deepEqual(route.listens?.map((l) => [l.id, l.device, l.channel]), [["clock", "DEV", 0]]);
  assert.ok(route.nodes?.some((n) => n.id === "clock"));
  assert.equal((route as { clocks?: unknown }).clocks, undefined);
});

test("a Clock and a MIDI in on one port: one evaluation per tick", () => {
  const told: string[] = [];
  const events: EngineEvents = { sent() {}, received() {}, learned() {}, error: (_t, e) => assert.fail(e), clock: () => told.push("clock") };
  const engine = new Engine({ sendTo: () => true }, events, () => 0);
  const c = onDevice(addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "midi-in", 1), { clock: "DEV", "midi-in": "DEV" });
  engine.setTracks([{ id: "T", chain: c }]);
  engine.midi([0xfa], 0, "DEV");
  told.length = 0;
  engine.midi([0xf8], 21, "DEV");
  assert.deepEqual(told, ["clock"], "one evaluation of all Tracks");
});

test("the run button gives one pulse per change", () => {
  let c = setKnob(clockOn(""), "clock", "tempo", 120);
  const lp = new LivePath();
  const pulses: string[] = [];
  let t = 0;
  const step = (): void => {
    lp.tick(liveRouteOf(c)!, (t += 10));
    if ((read(lp, "clock.start") ?? []).length) pulses.push("start");
    if ((read(lp, "clock.stop") ?? []).length) pulses.push("stop");
    lp.endFrame();
  };
  for (let i = 0; i < 5; i++) step();
  assert.deepEqual(pulses, [], "the first look is no pulse");
  c = setChoice(c, "clock", "play", 1);
  for (let i = 0; i < 5; i++) step();
  c = setChoice(c, "clock", "play", 0);
  for (let i = 0; i < 5; i++) step();
  assert.deepEqual(pulses, ["start", "stop"]);
});

test("the tick lists stay the same list through a pass", () => {
  const c = clockOn("DEV");
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  lp.input(route, [0xfa], "DEV", 0);
  lp.frame(route);
  lp.endFrame();
  lp.input(route, [0xf8], "DEV", 21);
  lp.frame(route);
  const first = read(lp, "clock.clock");
  assert.deepEqual(first ? [...first] : null, [16383]);
  lp.frame(route);
  assert.equal(read(lp, "clock.clock"), first, "a second evaluation in the pass writes the same list");
  lp.endFrame();
  assert.deepEqual([...(read(lp, "clock.clock") ?? [])], []);
});

test("a note on the port of a Clock is nobody's: no evaluation", () => {
  const received: string[] = [];
  const events: EngineEvents = { sent() {}, received: (t) => received.push(t), learned() {}, error: (_t, e) => assert.fail(e), clock() {} };
  const engine = new Engine({ sendTo: () => true }, events, () => 0);
  engine.setTracks([{ id: "T", chain: clockOn("DEV") }]);
  engine.midi([0x90, 60, 100], 5, "DEV");
  assert.deepEqual(received, []);
});

test("a device that stops sending clock says so", () => {
  const route = liveRouteOf(clockOn("DEV"))!;
  const lp = new LivePath();
  let t = 0;
  lp.input(route, [0xfa], "DEV", t);
  lp.frame(route);
  lp.endFrame();
  for (let i = 0; i < 48; i++) {
    lp.input(route, [0xf8], "DEV", (t += 20.8));
    lp.frame(route);
    lp.endFrame();
  }
  assert.match((lp.stageView("clock") as ClockView).text, /bpm · running/);
  const ticks: number[] = [];
  for (let i = 0; i < 200; i++) {
    lp.tick(route, (t += 10));
    ticks.push((read(lp, "clock.clock") ?? []).length);
    lp.endFrame();
  }
  const v = lp.stageView("clock") as ClockView;
  assert.equal(v.text, "no clock");
  // (the transport stays as the device announced it until its stop: a clock that is gone does not stop it)
  assert.equal(v.running, true);
  assert.equal(v.ticks, 48);
  assert.deepEqual([...new Set(ticks)], [0], "no ticks while it is gone");
});

test("the engine has no clock status of its own", (t) => {
  const engine = new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, error() {}, clock() {} }, () => 0);
  assert.equal("clockStatus" in engine, false);
  assert.equal("firstClock" in engine, false);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const posted: FromEngine[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { posted.push(m); }, now: () => 0, timeOrigin: 0, every: () => () => undefined });
  t.after(() => host.stop());
  openTracks(host, [{ id: "T", chain: clockOn("DEV") }]);
  host.receive({ t: "resync" });
  t.mock.timers.tick(1000);
  const states = posted.filter((m) => m.t === "state" || m.t === "patch");
  assert.ok(states.length > 0);
  for (const m of states) assert.equal("firstClock" in m, false);
});

test("an internal clock counts its position", () => {
  let c = setChoice(setKnob(clockOn(""), "clock", "tempo", 120), "clock", "play", 0);
  const lp = new LivePath();
  let t = 0;
  const run = (ms: number): void => {
    for (let k = 0; k < ms; k += 10) {
      lp.tick(liveRouteOf(c)!, (t += 10));
      lp.endFrame();
    }
  };
  run(50);
  c = setChoice(c, "clock", "play", 1);
  run(1000);
  const at = read(lp, "clock.position")![0];
  assert.ok(Math.abs(at - 48) <= 1, `${at}`);
  c = setChoice(c, "clock", "play", 0);
  run(200);
  assert.equal(read(lp, "clock.position")![0], at, "held while stopped");
  c = setChoice(c, "clock", "play", 1);
  lp.tick(liveRouteOf(c)!, (t += 1));
  assert.equal(read(lp, "clock.position")![0], 0, "a start counts from 0");
});

test("position wraps at a whole number of bars", () => {
  assert.equal(POSITION_WRAP % 768, 0);
  assert.ok(POSITION_WRAP < 16384);
  const route = liveRouteOf(clockOn("DEV"))!;
  const lp = new LivePath();
  lp.input(route, [0xfa], "DEV", 0);
  for (let i = 1; i <= POSITION_WRAP + 5; i++) lp.input(route, [0xf8], "DEV", i * 20.8);
  lp.frame(route);
  assert.deepEqual([...read(lp, "clock.position")!], [5]);
});
