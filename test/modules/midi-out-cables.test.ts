// MIDI out sends what its cables carry: the controllers without a pair of their own, the mod wheel, the bend, the aftertouch as channel or poly pressure.
// Nothing goes through raw.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { resolve } from "../../src/ui/chain.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** MIDI in (channel 1, `voices`) → MIDI out (channel `out`), every input of the MIDI out connected by itself. */
const thru = (voices = 1, out = 1): Chain => {
  const c = addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "midi-out", 1);
  return setKnob(setKnob(c, "midi-in", "voices", voices), "midi-out", "ch", out);
};
const plain = (msgs: number[][]): number[][] => msgs.map((m) => [...m]);
const of = (msgs: number[][], status: number): number[][] => plain(msgs).filter((m) => (m[0] & 0xf0) === status);

test("a controller nobody takes passes through the cables, on the channel of MIDI out, once", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(1, 3))!;
  assert.deepEqual(of(p.handle(route, [0xb0, 74, 10]), 0xb0), [[0xb2, 74, 10]]);
  p.endFrame();
  assert.deepEqual(of(p.tick(route, 10), 0xb0), [], "the next step sends nothing");
});

test("a CC row takes its controller away from the pass", () => {
  let c = thru();
  c = addCcIn(c, "midi-out");
  const row = c.modules[1].inputs.find((s) => s.cc !== undefined)!;
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, inputs: m.inputs.map((s) => (s.name === row.name ? { ...s, cc: 74 } : s)) } : m)) };
  const p = new LivePath();
  assert.deepEqual(of(p.handle(liveRouteOf(c)!, [0xb0, 74, 10]), 0xb0), []);
});

test("the mod wheel and bank select are not on `controllers`: they have their pairs", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  p.input(route, [0xb0, 0, 1]);
  p.input(route, [0xb0, 32, 2]);
  p.input(route, [0xb0, 1, 3]);
  p.tick(route, 10);
  assert.deepEqual(p.liveContext().stream!.read(handleOf("midi-in.controllers")), []);
});

test("a burst of controllers goes out in order", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  p.input(route, [0xb0, 20, 1]);
  p.input(route, [0xb0, 21, 2]);
  p.input(route, [0xb0, 20, 3]);
  assert.deepEqual(of(p.tick(route, 10), 0xb0), [[0xb0, 20, 1], [0xb0, 21, 2], [0xb0, 20, 3]]);
  assert.deepEqual(of(p.tick(route, 20), 0xb0), [], "not again");
});

test("pitch bend and mod wheel are sent when they change", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru())!;
  assert.deepEqual(of(p.handle(route, [0xe0, 0, 0x40]), 0xe0), [[0xe0, 0, 0x40]]);
  assert.deepEqual(of(p.handle(route, [0xe0, 0, 0x40]), 0xe0), [], "the same bend again: nothing");
  assert.deepEqual(of(p.handle(route, [0xe0, 5, 0x41]), 0xe0), [[0xe0, 5, 0x41]]);
  assert.deepEqual(of(p.handle(route, [0xb0, 1, 64]), 0xb0), [[0xb0, 1, 64]]);
  assert.deepEqual(of(p.handle(route, [0xb0, 1, 64]), 0xb0), []);
});

test("channel pressure is the highest voice that is down", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(2))!;
  p.handle(route, [0x90, 60, 100]);
  p.handle(route, [0x90, 64, 100]);
  p.handle(route, [0xa0, 64, 90]);
  const out = p.handle(route, [0xa0, 60, 30]);
  assert.deepEqual(of(out, 0xd0), [], "90 went out already");
  assert.equal(of(out, 0xa0).length, 0, "no poly pressure on a channel MIDI out");
  const q = new LivePath();
  q.handle(route, [0x90, 60, 100]);
  assert.deepEqual(of(q.handle(route, [0xd0, 40]), 0xd0), [[0xd0, 40]]);
});

test("poly pressure goes to each ringing note", () => {
  const p = new LivePath();
  const route = liveRouteOf(setChoice(thru(2), "midi-out", "atmode", 1))!;
  p.handle(route, [0x90, 60, 100]);
  p.handle(route, [0x90, 64, 100]);
  assert.deepEqual(of(p.handle(route, [0xa0, 64, 90]), 0xa0), [[0xa0, 64, 90]]);
  assert.deepEqual(of(p.handle(route, [0xd0, 40]), 0xa0).sort((a, b) => a[1] - b[1]), [[0xa0, 60, 40], [0xa0, 64, 40]]);
  assert.deepEqual(of(p.handle(route, [0xd0, 40]), 0xd0), [], "no channel pressure on a poly MIDI out");
});

test("a note that ends forgets its poly pressure", () => {
  const p = new LivePath();
  const route = liveRouteOf(setChoice(thru(1), "midi-out", "atmode", 1))!;
  p.handle(route, [0x90, 60, 100]);
  assert.deepEqual(of(p.handle(route, [0xa0, 60, 50]), 0xa0), [[0xa0, 60, 50]]);
  p.handle(route, [0x80, 60, 0]);
  // the key again, its pressure 0: nothing is sent (the memory of the note that ended is gone, 0 is where a note starts)
  assert.deepEqual(of(p.handle(route, [0x90, 60, 100]), 0xa0), []);
});

test("a mono MIDI in lets the pressure fall after the key is up: the release does not keep it", () => {
  const p = new LivePath();
  const route = liveRouteOf(thru(1))!;
  p.handle(route, [0x90, 60, 100]);
  assert.deepEqual(of(p.handle(route, [0xd0, 100]), 0xd0), [[0xd0, 100]]);
  p.handle(route, [0x80, 60, 0]);
  assert.deepEqual(of(p.handle(route, [0xd0, 0]), 0xd0), [[0xd0, 0]]);
});

test("a MIDI out whose pitchbend input is not connected sends no bend", () => {
  const p = new LivePath();
  const route = liveRouteOf(setConn(thru(), "midi-out", { slot: "pitchbend" }, "none"))!;
  assert.deepEqual(of(p.handle(route, [0xe0, 0, 0x40]), 0xe0), []);
});

test("a new MIDI out right of a MIDI in connects every input, sysex too (not pan and sync: unconnected)", () => {
  const c = thru();
  const out = c.modules[1];
  for (const s of out.inputs) {
    if (s.cc !== undefined || s.name === "pan" || s.name === "sync") continue;
    assert.equal(resolve(c, 1, s.name, s.conn)?.module, "midi-in", `${s.name} is connected to the MIDI in`);
  }
});
