import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { attenuate, attenuatorNode } from "../../src/modules/attenuator/live.ts";
import { writeTo } from "../write.ts";
import { from7, SIGNAL_HALF, SIGNAL_MAX } from "../../src/platform/signal.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

test("unipolar the scale multiplies the value; bipolar it multiplies the distance from the centre (a negative scale turns it over)", () => {
  // a 7 bit output: max 127; the input at 0, a half and the full range
  assert.equal(attenuate(1, 100, 0, 127, "zero", false), 127);
  assert.equal(attenuate(1, 50, 0, 127, "zero", false), 64);
  assert.equal(attenuate(0.5, 200, 0, 127, "zero", false), 127);
  assert.equal(attenuate(0, 50, 0, 127, "zero", false), 0, "zero stays zero");
  // around the centre: the middle stays, the ends move towards it (or away from it)
  assert.equal(attenuate(0.5, 50, 0, 127, "centre", false), 64);
  assert.equal(attenuate(1, 50, 0, 127, "centre", false), 95);
  assert.equal(attenuate(1, -100, 0, 127, "centre", false), 0, "upside down");
  assert.equal(attenuate(0, -100, 0, 127, "centre", false), 127);
  // 14 bit
  assert.equal(attenuate(1, 100, 0, 16383, "zero", false), 16383);
  assert.equal(attenuate(0.5, 100, 0, 16383, "zero", false), 8192);
});

test("the offset is added after the scale or before it, and the output is kept inside its range", () => {
  assert.equal(attenuate(0.5, 50, 20, 127, "zero", false), 52, "scale first: 64 / 2 + 20");
  assert.equal(attenuate(0.5, 50, 20, 127, "zero", true), 42, "offset first: (64 + 20) / 2");
  assert.equal(attenuate(1, 100, 50, 127, "zero", false), 127, "not above the largest value");
  assert.equal(attenuate(0, 100, -50, 127, "zero", false), 0, "not below 0");
});

test("the offset knob runs from minus to plus the largest value of the output depth", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "attenuator", 1), "midi-out", 2);
  const range = (ch: typeof c) => { const k = ch.modules.find((m) => m.type === "attenuator")!.knobs.find((x) => x.id === "offset")!; return [k.min, k.max]; };
  assert.deepEqual(range(c), [-127, 127]);
  c = setChoice(c, "attenuator", "depth", 1);
  assert.deepEqual(range(c), [-16383, 16383]);
  c = setKnob(c, "attenuator", "offset", 5000);
  c = setChoice(c, "attenuator", "depth", 0);
  assert.deepEqual(range(c), [-127, 127]);
  assert.equal(c.modules.find((m) => m.type === "attenuator")!.knobs.find((x) => x.id === "offset")!.value, 127, "kept inside the range");
  // saved and loaded: the range of the depth it has
  c = setChoice(c, "attenuator", "depth", 1);
  assert.deepEqual(range(upgradeChain(JSON.parse(JSON.stringify(c)))), [-16383, 16383]);
  // the scale runs from -200 to 200 %
  const sc = c.modules.find((m) => m.type === "attenuator")!.knobs.find((x) => x.id === "scale")!;
  assert.deepEqual([sc.min, sc.max, sc.def], [-200, 200, 100]);
});

test("an Attenuator works on what it is connected to: scale and offset change its output, and a CC row can send it", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "random", 1), "attenuator", 2), "midi-out", 3);
  const rid = c.modules.find((m) => m.type === "random")!.id;
  c = setKnob(setKnob(c, rid, "seed", 5), rid, "cycle", 4);
  c = setConn(c, "attenuator", { slot: "in" }, { module: rid, out: "value" });
  const out = (ch: typeof c): readonly number[] | undefined => {
    const lp = new LivePath();
    const route = liveRouteOf(ch)!;
    lp.tick(route, 0);
    const ctx = lp.liveContext();
    return ctx.stream?.read(handleOf("attenuator.out"));
  };
  // a 7 bit output is a value of 128 steps on the 14 bit scale of the cable (127 -> 16383)
  const v7 = (s: readonly number[]): number => s[0] >> 7;
  const base = out(c)!;
  assert.ok(base[0] % 128 === 0, "7 bit: whole steps of 128");
  assert.ok(v7(base) >= 0 && v7(base) <= 127);
  const half = out(setKnob(c, "attenuator", "scale", 50))!;
  assert.ok(Math.abs(v7(half) - Math.round(v7(base) / 2)) <= 1, `${v7(half)} vs ${v7(base)}`);
  const up = out(setKnob(setKnob(c, "attenuator", "scale", 0), "attenuator", "offset", 40))!;
  assert.equal(v7(up), 40, "scale 0 and an offset of 40: a constant 40");
  const wide = out(setChoice(c, "attenuator", "depth", 1))!;
  assert.ok(wide[0] >= 0 && wide[0] <= 16383, "14 bit");
  // not connected: nothing comes out
  assert.equal(out(setConn(c, "attenuator", { slot: "in" }, "none")), undefined);
});

test("a double click on the scale knob goes round 100 %, 0 % and -100 %", async () => {
  const { resetKnob } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "attenuator", 1), "midi-out", 2);
  const scale = () => c.modules.find((m) => m.type === "attenuator")!.knobs.find((k) => k.id === "scale")!.value;
  c = setKnob(c, "attenuator", "scale", 37);
  const seen: number[] = [];
  for (let i = 0; i < 4; i++) {
    c = resetKnob(c, "attenuator", "scale");
    seen.push(scale());
  }
  // from a value that is none of them: the first, then the next ones in turn, round again
  assert.deepEqual(seen, [100, 0, -100, 100]);
  // loaded again, the knob still has its three values
  assert.deepEqual(upgradeChain(JSON.parse(JSON.stringify(c))).modules.find((m) => m.type === "attenuator")!.knobs.find((k) => k.id === "scale")!.defaults, [100, 0, -100]);
});

test("Attenuator overrides each voice independently and falls back to its knobs", () => {
  let c = { ...addModule(emptyChain(), "attenuator", 0), published: ["Signal", "Offsets", "Scales"] };
  c = setKnob(setKnob(c, "attenuator", "offset", 10), "attenuator", "scale", 50);
  c = setConn(c, "attenuator", { slot: "in" }, { bus: "Signal" });
  c = setConn(c, "attenuator", { slot: "offset" }, { bus: "Offsets" });
  c = setConn(c, "attenuator", { slot: "scale" }, { bus: "Scales" });

  const output = (chain: typeof c, signal: number[]) => {
    let out: number[] | undefined;
    attenuatorNode(chain, 0).eval({
      buses: Stream.from({ Signal: signal, Offsets: [SIGNAL_HALF, SIGNAL_MAX], Scales: [SIGNAL_HALF, SIGNAL_HALF, SIGNAL_MAX] }),
    }, writeTo((name, v) => { if (name === "out") out = [...v]; }));
    return out;
  };
  assert.deepEqual(output(c, [40, 40, 40, 40].map(from7)), [0, 127, 90, 30].map(from7));
  const wide = setChoice(c, "attenuator", "depth", 1);
  assert.deepEqual(output(wide, [100, 100, 100, 100]), [0, 16383, 210, 60]);
  assert.deepEqual(output(c, []), []);
});

// (the `in` the module was saved with keeps its connection, auto since ; the slots the upgrade adds are not connected)
test("upgrading an older Attenuator adds disconnected control slots and keeps knob modulation", () => {
  let c = addModule(emptyChain(), "attenuator", 0);
  c = setConn(c, "attenuator", { knob: "offset" }, { bus: "Modulation" });
  const [m] = c.modules;
  const upgraded = upgradeChain({ ...c, modules: [{ ...m, inputs: m.inputs.filter((slot) => slot.name === "in") }] }).modules[0];
  assert.deepEqual(upgraded.inputs.map(({ name, conn }) => [name, conn]), [["in", "auto"], ["offset", "none"], ["scale", "none"]]);
  assert.deepEqual(upgraded.knobs.find((knob) => knob.id === "offset")?.conn, { bus: "Modulation" });
});
