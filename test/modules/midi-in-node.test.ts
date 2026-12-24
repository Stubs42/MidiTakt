// MIDI in is a node: each MIDI in listens to its own device and channel, keeps its own keys and controllers, and puts them on its outputs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { SIGNAL_MAX, from7 } from "../../src/platform/signal.ts";

const H = SIGNAL_MAX;

/** MIDI in (device KEYS, channel 1) → MIDI out (SYNTH). */
const thru = (voices = 1): Chain => {
  const c = addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "midi-out", 1);
  return setKnob({ ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) }, "midi-in", "voices", voices);
};

/** A second MIDI in in front of the first (its own id, device and channel). */
const withSecond = (c: Chain, device: string, ch: number): Chain => {
  const first = c.modules.find((m) => m.type === "midi-in")!;
  const second = { ...first, id: "midi-in-2", device, knobs: first.knobs.map((k) => (k.id === "ch" ? { ...k, value: ch } : k)) };
  return { ...c, modules: [second, ...c.modules] };
};

const read = (p: LivePath, key: string): number[] | undefined => p.liveContext().stream!.read(handleOf(key))?.slice();

test("a MIDI in is a node: its outputs are what the path made before, and the controllers and program changes are gone in the next pass", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(2))!;
  assert.ok(route.listens?.some((l) => l.id === "midi-in"), "the route lists the MIDI in as a listener");
  p.handle(route, [0x90, 60, 100]);
  p.handle(route, [0x90, 64, 90]);
  p.handle(route, [0xb0, 74, 10]);
  // an evaluation shows the controllers that came since the one before it
  assert.deepEqual(read(p, "midi-in.ccnumber"), [from7(74)]);
  assert.deepEqual(read(p, "midi-in.ccvalue"), [from7(10)]);
  p.handle(route, [0xc0, 5]);
  assert.deepEqual(read(p, "midi-in.ccnumber"), [], "shown once");
  assert.deepEqual(read(p, "midi-in.gate"), [H, H]);
  assert.deepEqual(read(p, "midi-in.pitch"), [from7(60), from7(64)]);
  assert.deepEqual(read(p, "midi-in.velocity"), [from7(100), from7(90)]);
  assert.deepEqual(read(p, "midi-in.program"), [from7(5)]);
  assert.deepEqual(read(p, "midi-in.program change"), [H]);
  p.endFrame();
  p.tick(route, 10);
  assert.deepEqual(read(p, "midi-in.ccnumber"), []);
  assert.deepEqual(read(p, "midi-in.program change"), []);
  assert.deepEqual(read(p, "midi-in.program"), [from7(5)], "the program stays");
});

test("each MIDI in takes only its own device and channel", () => {
  const p = new LivePath();
  const route = liveRouteOf(withSecond(thru(), "PADS", 2))!;
  p.handle(route, [0x90, 60, 100], "KEYS");
  assert.deepEqual(read(p, "midi-in.gate"), [H]);
  assert.deepEqual(read(p, "midi-in-2.gate"), []);
  p.handle(route, [0x91, 62, 100], "PADS");
  assert.deepEqual(read(p, "midi-in-2.pitch"), [from7(62)]);
  p.handle(route, [0x90, 70, 100], "PADS");
  assert.deepEqual(read(p, "midi-in-2.pitch"), [from7(62)], "PADS on channel 1 is not the second MIDI in's");
  assert.deepEqual(read(p, "midi-in.pitch"), [from7(60)], "and not the first's: it is not its device");
});

test("a MIDI in that changes its channel lets go of its keys: MIDI out ends the note", () => {
  const p = new LivePath();
  const c = thru();
  p.handle(liveRouteOf(c)!, [0x90, 60, 100]);
  const out = p.tick(liveRouteOf(setKnob(c, "midi-in", "ch", 2))!, 10);
  assert.deepEqual(read(p, "midi-in.gate"), [0]);
  assert.ok(out.some((m) => m[0] === 0x80 && m[1] === 60), `the note ends: ${JSON.stringify(out)}`);
});

test("panic forgets the keys, not the controller values", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  p.handle(route, [0x90, 60, 100]);
  p.handle(route, [0xb0, 7, 90]);
  p.releaseAll();
  p.tick(route, 10);
  assert.deepEqual(read(p, "midi-in.gate"), [0]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.saves()))["midi-in"], { ccs: { "7": 90 } });
});

test("the CC values of each MIDI in come back through load", () => {
  let c = withSecond(thru(), "PADS", 2);
  c = addMidiInRow(addMidiInRow(c, "midi-in", "cc", 20), "midi-in-2", "cc", 21);
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  p.load({ "midi-in": { ccs: { "20": 100 } }, "midi-in-2": { ccs: { "21": 5 } } });
  p.tick(route, 10);
  assert.deepEqual(read(p, "midi-in.cc 20"), [from7(100)]);
  assert.deepEqual(read(p, "midi-in-2.cc 21"), [from7(5)]);
});

test("a new CC value moves keptRev; the same value again does not", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  const before = p.keptRev;
  p.handle(route, [0xb0, 7, 100]);
  const after = p.keptRev;
  assert.ok(after > before);
  p.handle(route, [0xb0, 7, 100]);
  assert.equal(p.keptRev, after);
});

test("channel pressure sets every voice", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(3))!;
  for (const n of [60, 64, 67]) p.handle(route, [0x90, n, 100]);
  p.handle(route, [0xd0, 50]);
  assert.deepEqual(read(p, "midi-in.aftertouch"), [from7(50), from7(50), from7(50)]);
});

test("poly pressure goes to the voice of its key", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(3))!;
  for (const n of [60, 64, 67]) p.handle(route, [0x90, n, 100]);
  p.handle(route, [0xd0, 50]);
  p.handle(route, [0xa0, 64, 90]);
  assert.deepEqual(read(p, "midi-in.aftertouch"), [from7(50), from7(90), from7(50)]);
});

test("a new key starts with the channel pressure", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(3))!;
  p.handle(route, [0x90, 60, 100]);
  p.handle(route, [0xd0, 20]);
  p.handle(route, [0x90, 72, 100]);
  assert.deepEqual(read(p, "midi-in.aftertouch"), [from7(20), from7(20)]);
  // with one voice: the last key, and its pressure
  const q = new LivePath();
  const mono = liveRouteOf(thru(1))!;
  q.handle(mono, [0x90, 60, 100]);
  assert.deepEqual(read(q, "midi-in.aftertouch"), [0]);
  q.handle(mono, [0xa0, 60, 33]);
  assert.deepEqual(read(q, "midi-in.aftertouch"), [from7(33)]);
});

test("pitch bend is one 14 bit value; nothing before the first bend", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  p.handle(route, [0x90, 60, 100]);
  assert.deepEqual(read(p, "midi-in.pitchbend"), []);
  p.handle(route, [0xe0, 0x00, 0x40]);
  assert.deepEqual(read(p, "midi-in.pitchbend"), [8192]);
  p.handle(route, [0xe0, 0x7f, 0x7f]);
  assert.deepEqual(read(p, "midi-in.pitchbend"), [16383]);
});
