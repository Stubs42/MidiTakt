import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, resetKnob, setConn, setKnob, setKnobSettings, setUserRange, upgradeChain, withChoiceRanges } from "../src/ui/strip.ts";
import { kind, mkKnob } from "../src/modules/helpers.ts";
import { knobDisplay } from "../src/ui/knob-display.ts";
import { LivePath } from "../src/platform/live.ts";
import { from7 } from "../src/platform/signal.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";

test("a sampled knob follows source changes and lets the hand take over between them", () => {
  let c = addModule({ ...emptyChain(), published: ["Source"] }, "knobs", 0);
  c = setConn(c, "knobs", { knob: "k1" }, { bus: "Source" });
  c = setKnobSettings(c, "knobs", "k1", { holdOnChange: true });
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  const path = new LivePath();
  const value = (source: number[]) => {
    path.buses = Stream.from({ Source: source });
    path.frame(liveRouteOf(c));
    return path.liveContext().stream?.read(handleOf("knobs.knob 1"))?.[0];
  };
  assert.equal(value([from7(40), from7(99)]), from7(40));
  c = setKnob(c, "knobs", "k1", 65);
  assert.equal(value([from7(40)]), from7(65));
  assert.equal(value([]), from7(65));
  const held = path.liveContext().heldKnobs?.["knobs.k1"];
  assert.deepEqual(held, { base: 65, value: 65, sample: 40 });
  const reset = resetKnob(c, "knobs", "k1", true, 10000, undefined, undefined, held?.sample ?? undefined);
  assert.equal(reset.modules[0].knobs[0].value, 40);
  assert.equal(value([from7(40)]), from7(65));
  assert.equal(value([from7(55)]), from7(55));
  assert.equal(value([]), from7(55));
  c = setConn(setKnob(c, "knobs", "k1", 55), "knobs", { knob: "k1" }, "none");
  c = setKnob(c, "knobs", "k1", 27);
  assert.equal(value([from7(90)]), from7(27));
});

test("incoming sample and user default come before the original defaults", () => {
  let c = addModule(emptyChain(), "attenuator", 0);
  c = setKnobSettings(c, "attenuator", "scale", { userDefault: 75, displayRange: [-100, 100], displayUnit: "%", style: "bar centered" });
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  const knob = () => c.modules[0].knobs.find((k) => k.id === "scale")!;
  assert.equal(knob().style, "bar centered");
  assert.deepEqual(knob().displayRange, [-100, 100]);
  assert.equal(knob().displayUnit, "%");
  c = resetKnob(c, "attenuator", "scale", undefined, 1000, undefined, undefined, 60);
  assert.equal(knob().value, 60);
  c = resetKnob(c, "attenuator", "scale", undefined, 1100, undefined, undefined, 60);
  assert.equal(knob().value, 75);
  c = resetKnob(c, "attenuator", "scale", undefined, 1200, undefined, undefined, 60);
  assert.equal(knob().value, 100);
});

test("a custom display range maps the active raw range while built-in percentages use the full scale", () => {
  let c = addModule(emptyChain(), "delay", 0);
  c = setUserRange(c, "delay", "delay", [0, 64], [0, 127]);
  const knob = c.modules[0].knobs[0];
  const percent = knobDisplay(knob, [0, 127])!;
  assert.equal(percent.format(knob.max), "50 %");
  assert.equal(percent.parse("50%"), 64);
  const mapping = knobDisplay({ ...knob, displayRange: [100, 200], displayUnit: "ms" }, [0, 127])!;
  assert.equal(mapping.format(0), "100 ms");
  assert.equal(mapping.format(32), "150 ms");
  assert.equal(mapping.parse("150 ms"), 32);
  const legacy = knobDisplay({ ...knob, max: 127, format: undefined, displayRange: [0, 100], suffix: "%" }, [0, 127])!;
  assert.equal(legacy.format(64), "50%");
  assert.equal(legacy.parse("50%"), 64);
  c = setUserRange(c, "delay", "delay", null, [0, 127]);
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.equal(c.modules[0].knobs[0].max, 127);
  assert.equal(c.modules[0].knobs[0].userRange, undefined);
});

test("module definitions can declare a narrower starting user range", () => {
  const definition = kind("test", "Test", "processor", "", () => ({
    inputs: [], outputs: [], knobs: [{ ...mkKnob("n", "n", 0, 127, 64), defaultUserRange: [20, 80] }],
  }));
  const [knob] = withChoiceRanges(definition.make("test", 0).knobs, undefined);
  assert.deepEqual([knob.min, knob.max, knob.value], [20, 80, 64]);
  assert.deepEqual(knob.userRange, [20, 80]);
});

test("user default lists persist and cycle before the knob's built-in default", () => {
  let c = addModule(emptyChain(), "knobs", 0);
  c = setKnobSettings(c, "knobs", "k1", { userDefaults: [32, 64] });
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  const values = [10000, 10100, 10200, 10400, 12000].map((now) => {
    c = resetKnob(c, "knobs", "k1", undefined, now);
    return c.modules[0].knobs[0].value;
  });
  assert.deepEqual(values, [32, 64, 0, 32, 32]);
});
