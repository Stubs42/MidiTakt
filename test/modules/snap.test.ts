import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { canSnap, snapKnob } from "../../src/ui/knob-display.ts";
import { knobOut } from "../../src/ui/chain.ts";
import { addModule, emptyChain, liveRouteOf, setKnob, setKnobSettings, upgradeChain } from "../../src/ui/strip.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";

test("a knob with snap stands on and delivers only the numbers it shows", () => {
  const k = { min: 0, max: 127, displayRange: [0, 2] as [number, number], snap: true };
  assert.deepEqual([0, 30, 33, 64, 94, 96, 127].map((v) => snapKnob(k, v)), [0, 0, 64, 64, 64, 127, 127]);
  assert.equal(snapKnob({ ...k, snap: false }, 33), 33);
  assert.equal(snapKnob({ min: 0, max: 2, snap: true }, 1.4), 1, "without a display range: whole numbers");
  assert.equal(knobOut(k, 0, 40 / 127, 1), 64, "what a cable makes of it too");
  assert.equal(canSnap(k, false), true);
  assert.equal(canSnap({ min: 0, max: 127 }, false), false, "nothing to snap");
  assert.equal(canSnap({ min: 0, max: 127 }, true), true, "a cable can leave it between");
});

test("a value set on a snapped knob is a shown one; the stored value is left until then, and the setting is kept over a load", () => {
  let c = addModule(emptyChain(), "attenuator", 0);
  c = setKnobSettings(c, "attenuator", "scale", { displayRange: [0, 2] });
  c = setKnob(c, "attenuator", "scale", 10);
  c = setKnobSettings(c, "attenuator", "scale", { snap: true });
  assert.equal(c.modules[0].knobs.find((k) => k.id === "scale")!.value, 10, "not rewritten by switching it on");
  c = setKnob(c, "attenuator", "scale", 150);
  assert.equal(c.modules[0].knobs.find((k) => k.id === "scale")!.value, 200);
  assert.equal(upgradeChain(JSON.parse(JSON.stringify(c))).modules[0].knobs.find((k) => k.id === "scale")!.snap, true);
});

test("a lane with snap puts out whole values of its format; the tape keeps what it holds", () => {
  let c = addModule(emptyChain(), "turing", 0);
  c = setKnob(c, "turing", "length", 2);
  c = setTuringTable(c, "turing", "fmt", 0, 2);
  const run = (snap: number) => {
    const chain = setTuringTable(c, "turing", "snap", 0, snap);
    const live = new LivePath();
    const route = liveRouteOf(chain)!;
    live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 60 * 128 + 100 } });
    live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 61 * 128 + 127 } });
    live.frame(route);
    const v = live.liveContext().stream?.record()!;
    return [v["turing.cv 1"], v["turing.tape 1"]];
  };
  assert.deepEqual(run(1), [[60 * 128], [60 * 128, 61 * 128]]);
  assert.deepEqual(run(0), [[60 * 128 + 100], [60 * 128 + 100, 61 * 128 + 127]]);
});
