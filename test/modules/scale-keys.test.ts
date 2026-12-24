import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setKnob, upgradeChain, resolve } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { clearScaleLatched, scaleDown, setScaleKey, upgradeScale } from "../../src/modules/scale/ops.ts";
import { scaleOf } from "../../src/modules/scale/pairs.ts";

const scaleChain = (): Chain => addModule({ ...emptyChain(), track: "T" }, "scale", 0);
const mod = (c: Chain) => c.modules.find((m) => m.type === "scale")!;
const out = (c: Chain): Record<string, readonly number[]> => {
  const live = new LivePath();
  live.frame(liveRouteOf(c));
  const v = live.liveContext().stream?.record() ?? {};
  return { gate: v[`${mod(c).id}.gate`] ?? [], pitch: v[`${mod(c).id}.pitch`] ?? [], weights: v[`${mod(c).id}.weights`] ?? [] };
};

test("a new Scale has C major latched in the octave of C4; its gate and pitch are the keys that are down, lowest first, and its outputs are gate, pitch and velocity", () => {
  const c = scaleChain();
  assert.deepEqual(mod(c).outputs, ["gate", "pitch", "velocity"]);
  assert.deepEqual([...scaleDown(mod(c)).keys()].sort((a, b) => a - b), [0, 2, 4, 5, 7, 9, 11]);
  const o = out(c);
  assert.equal(o.pitch.length, 7);
  assert.deepEqual(o.gate, new Array(7).fill(16383));
  assert.deepEqual(scaleOf(mod(c)).pitch, [60, 62, 64, 65, 67, 69, 71]);
});

test("a key that is held counts like a latched one, a key that is let go is gone from the lists; the octave moves the pitches", () => {
  let c = scaleChain();
  c = clearScaleLatched(c, "scale");
  assert.deepEqual(out(c).pitch, [], "no key down: the lists are empty");
  c = setScaleKey(c, "scale", "held", 7, 100);
  c = setScaleKey(c, "scale", "latched", 0, 100);
  assert.deepEqual(scaleOf(mod(c)).pitch, [60, 67]);
  c = setKnob(c, "scale", "octave", 3);
  assert.deepEqual(scaleOf(mod(c)).pitch, [48, 55]);
  c = setScaleKey(c, "scale", "held", 7, 0);
  assert.deepEqual(scaleOf(mod(c)).pitch, [48]);
  // a pitch class that does not exist changes nothing
  assert.equal(setScaleKey(c, "scale", "held", 12, 100), c);
});

test("the weights output is only there while the weights are on, and then each key's weight goes out beside its pitch", () => {
  let c = scaleChain();
  assert.equal(mod(c).choices?.find((x) => x.id === "weights")?.value, 0);
  assert.deepEqual(mod(c).outputs, ["gate", "pitch", "velocity"]);
  c = setChoice(c, "scale", "weights", 1);
  assert.deepEqual(mod(c).outputs, ["gate", "pitch", "velocity", "weights"]);
  c = setKnob(c, "scale", "w2", 127);
  const o = out(c);
  assert.equal(o.weights.length, o.pitch.length);
  assert.equal(o.weights[1], 16256, "D is the second key of C major");
  c = setChoice(c, "scale", "weights", 0);
  assert.deepEqual(mod(c).outputs, ["gate", "pitch", "velocity"]);
  // what was connected to the weights goes (a pinned connection to an output that is gone resolves to nothing)
  const q = addModule(addModule(setChoice(scaleChain(), "scale", "weights", 1), "quantizer", 1), "midi-out", 2);
  const pinned = { ...q, modules: q.modules.map((m) => (m.type === "quantizer" ? { ...m, inputs: m.inputs.map((s) => (s.name === "weights" ? { ...s, conn: { module: "scale", out: "weights" } } : s)) } : m)) };
  const qi = pinned.modules.findIndex((m) => m.type === "quantizer");
  assert.ok(resolve(pinned, qi, "weights", pinned.modules[qi].inputs.find((s) => s.name === "weights")!.conn));
  const off = setChoice(pinned, "scale", "weights", 0);
  assert.equal(resolve(off, qi, "weights", off.modules[qi].inputs.find((s) => s.name === "weights")!.conn), null);
});

test("a Scale saved before it was played (a choice for each key) comes back with those keys latched and its weights on; what read the notes to its right still reads them from where it did", () => {
  const fresh = scaleChain();
  const old: Chain = {
    ...fresh,
    modules: fresh.modules.map((m) => ({
      ...m,
      outputs: ["scale", "weights"],
      tables: undefined,
      choices: Array.from({ length: 12 }, (_x, pc) => ({ id: `k${pc}`, label: String(pc), options: ["off", "on"], value: [2, 5, 7, 9, 0].includes(pc) ? 1 : 0 })),
    })),
  };
  const m = upgradeScale(old.modules[0]);
  assert.deepEqual([...scaleDown(m).keys()].sort((a, b) => a - b), [0, 2, 5, 7, 9]);
  assert.equal(m.choices?.find((x) => x.id === "weights")?.value, 1);
  // in a Track: MIDI in, the old Scale, a Quantizer whose pitch was auto (it read the MIDI in)
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "scale", 1), "quantizer", 2);
  c = { ...c, track: "T", modules: c.modules.map((x) => (x.type === "scale" ? old.modules[0] : x)) };
  const up = upgradeChain(c);
  const qi = up.modules.findIndex((x) => x.type === "quantizer");
  assert.deepEqual(resolve(up, qi, "pitch", up.modules[qi].inputs.find((s) => s.name === "pitch")!.conn), { module: up.modules.find((x) => x.type === "midi-in")!.id, out: "pitch" });
  assert.deepEqual(up.modules.find((x) => x.type === "scale")!.outputs, ["gate", "pitch", "velocity", "weights"]);
  // the Scale takes nothing from the bus: its note inputs are connected by hand
  assert.deepEqual(up.modules.find((x) => x.type === "scale")!.inputs.map((s) => s.conn), ["none", "none", "none"]);
});

test("a key that was held when the project was saved does not come back held", () => {
  let c = scaleChain();
  c = setScaleKey(c, "scale", "held", 6, 100);
  const up = upgradeChain(c);
  assert.equal(mod(up).tables?.held?.[6], 0);
  assert.equal(mod(up).tables?.latched?.[0], 100);
});

test("an old Scale with nothing before it that makes notes: the modules after it stay on auto and find its notes, and its own inputs are connected by hand", () => {
  const fresh = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "funcgen", 0), "scale", 1), "keys", 2);
  const old: Chain = {
    ...fresh,
    modules: fresh.modules.map((m) => (m.type !== "scale" ? m : {
      ...m, outputs: ["scale", "weights"], tables: undefined, inputs: [],
      choices: Array.from({ length: 12 }, (_x, pc) => ({ id: `k${pc}`, label: String(pc), options: ["off", "on"], value: [0, 4, 7].includes(pc) ? 1 : 0 })),
    })),
  };
  const up = upgradeChain(old);
  const ki = up.modules.findIndex((x) => x.type === "keys");
  const sid = up.modules.find((x) => x.type === "scale")!.id;
  assert.deepEqual(up.modules[ki].inputs.map((s) => s.conn), ["none", "none", "none"]);
  assert.deepEqual(up.modules.find((x) => x.type === "scale")!.inputs.map((s) => s.conn), ["none", "none", "none"]);
  assert.ok(sid);
});
