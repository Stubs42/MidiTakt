// Stage 2a, the controlled first write: a module writes its output into one of two lists of its own that take turns, filled from its input; what it read stays as it was.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { noteOf } from "../../src/platform/signal.ts";
import type { Chain } from "../../src/modules/types.ts";

/** MIDI in (3 voices), then the modules of `types` one after the other */
function chainOf(...types: string[]): Chain {
  let c = addModule(emptyChain(), "midi-in", 0);
  c = setKnob(c, "midi-in", "voices", 3);
  types.forEach((t, i) => (c = addModule(c, t, i + 1)));
  return c;
}

const pitchOf = (p: LivePath, id: string) => p.liveContext().stream!.read(handleOf(`${id}.pitch`));

test("a branch stays as it was: the Transposer writes its own list, the MIDI in's pitch is untouched; a second run in the step starts from the input again", () => {
  const c = setKnob(chainOf("transposer"), "transposer", "steps", 2);
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  p.handle(route, [0x90, 60, 100]);
  p.frame(route);
  assert.deepEqual(pitchOf(p, "midi-in")!.map(noteOf), [60]);
  assert.deepEqual(pitchOf(p, "transposer")!.map(noteOf), [62]);
  p.frame(route, null, true);
  p.frame(route, null, true);
  assert.deepEqual(pitchOf(p, "transposer")!.map(noteOf), [62], "not 64 or 66: each run reads the input");
  assert.deepEqual(pitchOf(p, "midi-in")!.map(noteOf), [60]);
});

test("the lists of an output take turns: two runs give two lists, the third the first again, and neither is the input's", () => {
  const c = setKnob(chainOf("transposer"), "transposer", "steps", 2);
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  p.handle(route, [0x90, 60, 100]);
  p.frame(route);
  const first = pitchOf(p, "transposer");
  // (a module runs again when something marks it: here by hand)
  p.mark("transposer");
  p.frame(route, null, true);
  const second = pitchOf(p, "transposer");
  p.mark("transposer");
  p.frame(route, null, true);
  const third = pitchOf(p, "transposer");
  assert.notEqual(first, second);
  assert.equal(third, first);
  assert.notEqual(first, pitchOf(p, "midi-in"));
  assert.notEqual(second, pitchOf(p, "midi-in"));
});

test("a record of the values taken after a pass stays as it was through the passes after it", () => {
  const c = setKnob(chainOf("transposer"), "transposer", "steps", 2);
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  p.handle(route, [0x90, 60, 100]);
  p.frame(route);
  const rec = p.liveContext().stream!.record();
  const before = JSON.stringify(rec);
  p.handle(route, [0x90, 64, 100]);
  p.frame(route);
  p.frame(route, null, true);
  assert.equal(JSON.stringify(rec), before);
});

test("three voices through Quantizer and Oct: the values as before, in lists that take turns", () => {
  let c = chainOf("quantizer", "oct");
  c = setKnob(c, "oct", "octave", 1);
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  for (const n of [60, 64, 67]) p.handle(route, [0x90, n, 100]);
  p.frame(route);
  const q1 = pitchOf(p, "quantizer");
  const o1 = pitchOf(p, "oct");
  assert.deepEqual(q1!.map(noteOf), [60, 64, 67]);
  assert.deepEqual(o1!.map(noteOf), [72, 76, 79]);
  p.frame(route, null, true);
  p.frame(route, null, true);
  assert.equal(pitchOf(p, "quantizer"), q1);
  assert.equal(pitchOf(p, "oct"), o1);
  assert.deepEqual(pitchOf(p, "oct")!.map(noteOf), [72, 76, 79]);
});
