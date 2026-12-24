import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import { setScaleKey } from "../../src/modules/scale/ops.ts";
import assert from "node:assert/strict";
import {
  addPublishRow,
  liveRouteOf,
  emptyChain,
  addModule,
  setChoice,
  scaleOf,
  sortPairs,
  setConn,
  setKnob,
} from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { played } from "../legacy.ts";
import { publishedValuesOf } from "../published.ts";


test("a Scale module gives its keys and weights; the Quantizer quantizes to them", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "scale", 0), "midi-in", 1), "quantizer", 2), "midi-out", 3);
  const sm = () => c.modules.find((m) => m.type === "scale")!;
  // C major is on to begin with, every weight 64
  assert.deepEqual(scaleOf(sm()).pitch, [60, 62, 64, 65, 67, 69, 71]);
  assert.deepEqual(scaleOf(sm()).weight, [64, 64, 64, 64, 64, 64, 64]);
  // switch the keys: D minor pentatonic-ish, D F G A C, and weigh some
  for (let pc = 0; pc < 12; pc++) c = setScaleKey(c, "scale", "latched", pc, [2, 5, 7, 9, 0].includes(pc) ? 100 : 0);
  c = setKnob(c, "scale", "w2", 127);
  assert.deepEqual(scaleOf(sm()).pitch, [60, 62, 65, 67, 69]);
  assert.deepEqual(scaleOf(sm()).weight, [64, 127, 64, 64, 64]);
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  // E (64) between D (62) and F (65): nearest is F; B (71) between A (69) and C (72 is not in the octave: the pool repeats at every octave)
  assert.equal(played(c, 64), 65);
  assert.equal(played(c, 71), 72);
  // the same scale, a key switched off, changes what comes out at once
  c = setScaleKey(c, "scale", "latched", 5, 0);
  assert.equal(played(c, 64), 62);
});

test("pitches and weights are sorted as pairs, a pitch twice counts once", () => {
  assert.deepEqual(sortPairs([67, 60, 64], [10, 20, 30]), { pitch: [60, 64, 67], weight: [20, 30, 10] });
  assert.deepEqual(sortPairs([67, 60, 67], [10, 20, 30]), { pitch: [60, 67], weight: [20, 30] });
  // a missing weight counts as 64
  assert.deepEqual(sortPairs([62, 60], [100]), { pitch: [60, 62], weight: [64, 100] });
  assert.deepEqual(sortPairs([]), { pitch: [], weight: [] });
});

test("a Scale module publishes its keys and weights as cables; the Quantizer of another Track quantizes to them", () => {
  // the Track "Scale": a Scale module and a Publish module with its two outputs
  let a = addModule(addModule(emptyChain(), "scale", 0), "publish", 1);
  a = { ...a, track: "Scale" };
  // (the weights output is there while the weights are on)
  a = setChoice(a, "scale", "weights", 1);
  a = addPublishRow(addPublishRow(a, "publish", { module: "scale", out: "pitch" }), "publish", { module: "scale", out: "weights" });
  for (let pc = 0; pc < 12; pc++) a = setScaleKey(a, "scale", "latched", pc, [2, 5, 7, 9, 0].includes(pc) ? 100 : 0);
  a = setKnob(a, "scale", "w2", 127);
  const publish = (): Record<string, readonly number[]> => {
    const live = new LivePath();
    live.frame(liveRouteOf(a));
    return publishedValuesOf(a, live.liveContext().stream);
  };
  const lists = publish();
  assert.deepEqual(Object.keys(lists), ["pitch", "weights"]);
  assert.deepEqual(lists["pitch"].map((v) => v >> 7), [60, 62, 65, 67, 69]);
  // a Track below: its Quantizer takes the published pitches as its scale
  let b = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "quantizer", 1), "midi-out", 2);
  b = { ...b, published: [...b.published, "pitch"], publishedTypes: { ...b.publishedTypes, "pitch": "pitch" } };
  b = setConn(b, "quantizer", { slot: "scale" }, { bus: "pitch" });
  const play = (): number | null => {
    const live = new LivePath();
    live.buses = Stream.from(publish());
    return played(b, 64, live);
  };
  // E (64) is between D (62) and F (65): F is nearer
  assert.equal(play(), 65);
  // another key set changes it at once
  a = setScaleKey(a, "scale", "latched", 5, 0);
  assert.equal(play(), 62);
});

test("monophonic: only one key is latched at a time; switching it on keeps the lowest latched key, latching another key takes the place of the one before", async () => {
  const { setScaleKey, setScaleMono, scaleMono } = await import("../../src/modules/scale/ops.ts");
  let c = addModule(emptyChain(), "scale", 0);
  const latched = (): number[] => c.modules[0].tables!.latched.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(latched(), [0, 2, 4, 5, 7, 9, 11], "C major to begin with");
  assert.equal(scaleMono(c.modules[0]), false, "off to begin with");
  c = setScaleKey(c, "scale", "latched", 1, 100);
  assert.deepEqual(latched(), [0, 1, 2, 4, 5, 7, 9, 11], "not monophonic: keys add up");
  c = setScaleMono(c, "scale", true);
  assert.deepEqual(latched(), [0], "on: the lowest latched key stays");
  c = setScaleKey(c, "scale", "latched", 4, 100);
  assert.deepEqual(latched(), [4], "another key latched: the one before is gone");
  c = setScaleKey(c, "scale", "latched", 7, 100);
  assert.deepEqual(latched(), [7]);
  c = setScaleKey(c, "scale", "latched", 7, 0);
  assert.deepEqual(latched(), [], "a key that is let go: no key");
  c = setScaleKey(c, "scale", "held", 2, 100);
  assert.equal(c.modules[0].tables!.held[2], 100, "a key that is held is not a latch: it plays on top");
  c = setScaleMono(c, "scale", false);
  c = setScaleKey(setScaleKey(c, "scale", "latched", 0, 100), "scale", "latched", 4, 100);
  assert.deepEqual(latched(), [0, 4], "off: keys add up again");
});
