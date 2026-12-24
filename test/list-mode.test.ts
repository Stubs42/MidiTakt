import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { addModule, combineVoice, emptyChain, listCentre, listModeOf, liveRouteOf, liveVoices, setConn, setKnob, setListMode, upgradeChain } from "../src/ui/strip.ts";
import { gateLengths } from "../src/modules/gate/live.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";

// a Gate whose `lengths` list comes from a published name
const gateWithList = () => ({ ...setConn(addModule(emptyChain(), "gate", 0), "gate", { slot: "lengths" }, { bus: "L" }), published: ["L"] });
const ctxOf = (list: number[]) => ({ stream: new Stream(), buses: Stream.from({ L: list }) }) as never;

test("list modes: ignore, offset, attenuate and relative work on each voice and stay in the range of the knob", () => {
  const k = gateWithList().modules[0].knobs.find((x) => x.id === "length")!;
  assert.equal(k.min, 20, "the minimum gate length");
  assert.equal(listCentre(k), 8202);
  assert.equal(combineVoice(k, 0, 300, 50), 300, "ignore: the voice");
  assert.equal(combineVoice(k, 1, 300, 70), 350, "offset: the knob above its minimum is added");
  assert.equal(combineVoice(k, 2, 300, 8192), 150, "attenuate: the knob is a share of its maximum");
  assert.equal(combineVoice(k, 3, 300, 8202), 300, "relative: the knob in the middle changes nothing");
  assert.equal(combineVoice(k, 3, 300, 8202 + 100), 400);
  assert.equal(combineVoice(k, 3, 300, 8202 - 100), 200);
  // center: the knob is the value, the list is a bipolar offset around it (the whole range of the list is the whole range of the knob)
  assert.equal(combineVoice(k, 4, 8191.5, 500), 500, "a voice in the middle of its range changes nothing");
  assert.equal(combineVoice(k, 4, 16383, 500), Math.round(500 + 0.5 * (16383 - 20)), "the top of the list adds half of the range");
  assert.equal(combineVoice(k, 4, 0, 9000), Math.round(9000 - 0.5 * (16383 - 20)), "the bottom takes half of it");
  const t = { ...k, min: 0, max: 127 };
  assert.equal(combineVoice(t, 4, 16383, 60), 124, "a 0..127 knob: half of its range up (limited to the maximum)");
  assert.equal(combineVoice(k, 1, 16000, 1000), 16383, "limited to the maximum");
  assert.equal(combineVoice(k, 3, 50, 20), 20, "and to the minimum");
});

test("list modes: the mode is a setting of the knob, a change puts the knob on the default of the new mode, and it is saved", () => {
  let c = gateWithList();
  const knob = () => c.modules[0].knobs.find((x) => x.id === "length")!;
  assert.equal(listModeOf(knob()), 0, "the Gate: ignore to begin with");
  c = setListMode(c, "gate", "length", 1);
  assert.equal(listModeOf(knob()), 1);
  assert.equal(knob().value, 20, "offset: the minimum, no offset");
  c = setListMode(c, "gate", "length", 2);
  assert.equal(knob().value, 16383, "attenuate: 100 %");
  c = setListMode(c, "gate", "length", 3);
  assert.equal(knob().value, 8202, "relative: the middle");
  c = setListMode(c, "gate", "length", 4);
  assert.equal(knob().value, 128, "center: the own default of the knob");
  c = setListMode(c, "gate", "length", 3);
  const again = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.equal(listModeOf(again.modules[0].knobs.find((x) => x.id === "length")!), 3, "saved and loaded");
  // a knob without a list input has the mode of its own cable: offset to begin with, changed like any mode
  const th = (cc: typeof c) => cc.modules[0].knobs.find((x) => x.id === "threshold")!;
  assert.equal(listModeOf(th(c)), 1);
  assert.equal(listModeOf(th(setListMode(c, "gate", "threshold", 2))), 2);
});

test("list modes: a knob has one value for each voice of the list; without the list (or with nothing on it) it is one value", () => {
  let c = gateWithList();
  assert.deepEqual(liveVoices(c, 0, "length", ctxOf([100, 200, 300])), [100, 200, 300], "ignore: the list");
  assert.equal(liveVoices(addModule(emptyChain(), "gate", 0), 0, "length", ctxOf([100])), null, "no cable on the list: one value");
  assert.equal(liveVoices(c, 0, "length", ctxOf([])), null, "a list with nothing on it: one value");
  c = setKnob(setListMode(c, "gate", "length", 1), "gate", "length", 70);
  assert.deepEqual(liveVoices(c, 0, "length", ctxOf([100, 200])), [150, 250], "offset 50 ms for every voice");
  c = setKnob(setListMode(c, "gate", "length", 4), "gate", "length", 1000);
  assert.deepEqual(liveVoices(c, 0, "length", ctxOf([8192, 8192 + 1638])), [1000, 1000 + 1636], "center: the list moves the value up and down around the knob");
});

test("gate: the lengths of the voices come from the list, a short list repeats its last element, nothing is shorter than the minimum", () => {
  const c = gateWithList();
  assert.deepEqual(gateLengths(c, 0, ctxOf([100, 300, 5])), [100, 300, 20], "the minimum of the build");
  assert.deepEqual(gateLengths(c, 0, ctxOf([])), [128], "without a list: the knob");
});

test("gate: many voices make a gate each, with their own lengths (the output has as many values as the input)", () => {
  let now = 1000;
  let values = [0, 0, 0];
  // a Gate whose input is the list `V` and whose lengths are the list `L` (100 and 300 ms)
  let c = { ...addModule(emptyChain(), "gate", 0), published: ["V", "L"] };
  c = setConn(setConn(setKnob(c, "gate", "threshold", 64), "gate", { slot: "in" }, { bus: "V" }), "gate", { slot: "lengths" }, { bus: "L" });
  const route = liveRouteOf(c)!;
  const live = new LivePath(() => now);
  const frame = (): void => {
    live.buses = Stream.from({ V: values, L: [100, 300] });
    live.frame(route);
  };
  const out = (): readonly number[] => live.liveContext().stream!.read(handleOf("gate.gate")) ?? [];
  frame();
  live.endFrame();
  assert.deepEqual(out(), [0, 0, 0]);
  values = [16383, 0, 16383];
  now += 10;
  frame();
  live.endFrame();
  assert.deepEqual(out(), [16383, 0, 16383], "the voices that rose are open");
  now += 150;
  frame();
  live.endFrame();
  assert.deepEqual(out(), [0, 0, 16383], "the first has its length of 100 ms, the third the last length of the list (300 ms)");
  now += 200;
  frame();
  live.endFrame();
  assert.deepEqual(out(), [0, 0, 0]);
});
