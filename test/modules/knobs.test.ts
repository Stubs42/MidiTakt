import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import {
  liveRouteOf,
  addCcIn,
  setCcInNumber,
  emptyChain,
  addModule,
  MODULE_KINDS,
  setConn,
  setKnob,
} from "../../src/ui/strip.ts";
import { addKnob, setKnobBits } from "../../src/modules/knobs/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("a Knobs module starts with one knob, more are added; each is a value output; a CC row of MIDI out sends them", () => {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "midi-out", 1);
  const m = () => c.modules[0];
  assert.deepEqual(m().outputs, ["knob 1"]);
  c = addKnob(addKnob(c, "knobs"), "knobs");
  assert.deepEqual(m().outputs, ["knob 1", "knob 2", "knob 3"]);
  assert.deepEqual(m().knobs.map((k) => k.id), ["k1", "k2", "k3"]);
  assert.equal(m().knobs.every((k) => k.connectable && k.min === 0 && k.max === 127), true, "the knobs can be connected themselves");
  assert.equal(m().inputs.length, 0);
  // the Knobs module is no part of the note path: it never makes the route disappear; it is a node that makes its values
  assert.ok(liveRouteOf(c));
  assert.equal(liveRouteOf(addModule(addModule(c, "midi-in", 0), "quantizer", 2))!.nodes!.length, 3); // (MIDI in is a node too)
  // a CC row connected to a knob output reads what the module makes of its knob, 0..127
  c = addCcIn(c, "midi-out");
  c = setCcInNumber(c, "midi-out", "cc0", 74);
  c = setConn(c, "midi-out", { slot: "cc74" }, { module: "knobs", out: "knob 2" });
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: "knobs.knob 2" }]);
  const sent = (chain: typeof c): number | undefined => {
    const live = new LivePath();
    const out = live.frame(liveRouteOf(chain)!);
    return out.find((x) => (x[0] & 0xf0) === 0xb0 && x[1] === 74)?.[2];
  };
  assert.equal(sent(c), 0);
  c = setKnob(c, "knobs", "k2", 100);
  assert.equal(sent(c), 100);
  c = setConn(c, "midi-out", { slot: "cc74" }, { module: "knobs", out: "knob 1" });
  c = setKnob(c, "knobs", "k1", 7);
  assert.equal(sent(c), 7);
  // the picker offers it, once or more than once
  assert.ok(MODULE_KINDS.some((k) => k.type === "knobs" && !k.single));
  assert.equal(addModule(c, "knobs", 1).modules.filter((x) => x.type === "knobs").length, 2);
});

test("a knob of the Knobs module can be driven by a cable (a Turing lane): the CC row sends what the lane gives, in full until the scale of the input says otherwise", () => {
  let c = addModule(addModule(addModule(emptyChain(), "turing", 0), "knobs", 1), "midi-out", 2);
  c = addCcIn(c, "midi-out");
  c = setCcInNumber(c, "midi-out", "cc0", 42);
  c = setConn(c, "midi-out", { slot: "cc42" }, { module: "knobs", out: "knob 1" });
  c = setConn(c, "knobs", { knob: "k1" }, { module: "turing", out: "cv 1" });
  assert.deepEqual(c.modules[1].knobs.find((k) => k.id === "k1")!.conn, { module: "turing", out: "cv 1" }, "the cable stays");
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 8192 } });
  const cc = (): number | undefined => live.frame(route).find((x) => (x[0] & 0xf0) === 0xb0 && x[1] === 42)?.[2];
  assert.equal(cc(), 64, "the lane at half: the controller at half");
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 16383 } });
  assert.equal(cc(), 127, "the top of the lane: 127");
});

test("a controller into a knob of 127 steps arrives as the same number: CC 100 is 100 (the 7 bit number is the high bits of the 14 bit value), and a 14 bit top is 127", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "knobs", 1), "midi-out", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X" } : m)) };
  c = addMidiInRow(c, "midi-in", "cc", 1);
  c = setConn(c, "knobs", { knob: "k1" }, { module: "midi-in", out: "cc 1" });
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  const knob = (cc: number): number => {
    live.input(route, [0xb0 | (route.listens![0].channel - 1), 1, cc]);
    live.frame(route);
    return (live.liveContext().stream!.read(handleOf("knobs.knob 1"))?.[0] ?? 0) >> 7;
  };
  for (const cc of [0, 1, 50, 64, 100, 126, 127]) assert.equal(knob(cc), cc, `CC ${cc}`);
});

test("a knob in 14 bit sends its value as it is, in 7 bit times 128; switching converts so that it sends the same", () => {
  let c = addModule(emptyChain(), "knobs", 0);
  const out = (chain: typeof c): number => {
    const live = new LivePath();
    live.frame(liveRouteOf(chain)!);
    return live.liveContext().stream!.read(handleOf("knobs.knob 1"))?.[0] ?? -1;
  };
  c = setKnob(c, "knobs", "k1", 2);
  assert.equal(out(c), 256, "7 bit: 2 is 2 times 128");
  c = setKnobBits(c, "knobs", "k1", 14);
  assert.deepEqual([c.modules[0].knobs[0].value, c.modules[0].knobs[0].min, c.modules[0].knobs[0].max, c.modules[0].knobs[0].bits14], [256, 0, 16383, true]);
  assert.equal(out(c), 256, "the same value goes out");
  c = setKnob(c, "knobs", "k1", 2);
  assert.equal(out(c), 2, "14 bit: 2 is 2");
  c = setKnob(c, "knobs", "k1", 12000);
  c = setKnobBits(c, "knobs", "k1", 7);
  assert.deepEqual([c.modules[0].knobs[0].value, c.modules[0].knobs[0].max, "bits14" in c.modules[0].knobs[0]], [93, 127, false]);
  assert.equal(out(c), 93 * 128);
});

test("knobs: a unit after the number, kept exactly as typed, saved and loaded; empty removes it", async () => {
  const { setKnobSuffix } = await import("../../src/modules/knobs/ops.ts");
  let c = addModule(emptyChain(), "knobs", 0);
  const id = c.modules[0].id;
  const k = c.modules[0].knobs[0].id;
  c = setKnobSuffix(c, id, k, " ms");
  assert.equal(c.modules[0].knobs[0].suffix, " ms");
  const { upgradeChain } = await import("../../src/ui/strip.ts");
  assert.equal(upgradeChain(JSON.parse(JSON.stringify(c))).modules[0].knobs[0].suffix, " ms", "loaded again");
  c = setKnobSuffix(c, id, k, "");
  assert.equal(c.modules[0].knobs[0].suffix, undefined);
});
