import { test } from "node:test";
import assert from "node:assert/strict";
import { MODULE_KINDS } from "../src/modules/registry.ts";
import { LivePath } from "../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../src/ui/strip.ts";
import { setChoiceConn, setChoiceMode } from "../src/ui/chain.ts";
import { Stream } from "../src/engine/stream.ts";

// the buttons of the live processing that take a cable. A new choice has to be decided here.
const CONNECTABLE: Record<string, string[]> = {
  arp: ["direction", "restart", "wrap"],
  clock: ["play"],
  echo: ["overlap", "panshape", "panside"],
  fader: ["loop"],
  gate: ["heat", "long"],
  harmony: ["childmode"],
  head: ["direction", "ends", "play"],
  sequencer: ["play", "slotchange"],
  mix: ["hold"],
  progress: ["mode"],
  turing: ["source"],
  voice: ["lead", "octaves"],
};

test("exactly the decided choices take a cable", () => {
  const got: Record<string, string[]> = {};
  for (const k of MODULE_KINDS) {
    const ids = (k.make("x", 0).choices ?? []).filter((c) => c.connectable).map((c) => c.id).sort();
    if (ids.length > 0) got[k.type] = ids;
  }
  assert.deepEqual(got, CONNECTABLE);
});

test("a cable on the Arp's order changes what plays (locked: index 1 is down)", () => {
  let c = addModule(addModule(addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "midi-in", 2), "knobs", 3), "arp", 4), "midi-out", 5);
  c = setChoice(c, "clock", "play", 1);
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "arp", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(c, "midi-in", "voices", 16);
  // a Knobs knob at 1 (7 bit: 128 on the cable) is index 1 of the order: down
  const out = c.modules.find((m) => m.type === "knobs")!.outputs[0];
  c = setKnob(c, "knobs", c.modules.find((m) => m.type === "knobs")!.knobs[0].id, 1);
  c = setChoiceMode(setChoiceConn(c, "arp", "direction", { module: "knobs", out }), "arp", "direction", 0);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const sent: number[][] = [];
  const run = (to: number): void => { while (t < to) { t += 5; sent.push(...live.tick(route, t)); live.endFrame(); } };
  run(5);
  for (const n of [60, 64, 67]) { sent.push(...live.handle(route, [0x90, n, 100])); live.endFrame(); }
  run(1100);
  const ons = sent.filter((m) => (m[0] & 0xf0) === 0x90 && m[1] !== 60 + 100).map((m) => m[1]).filter((n) => n !== undefined);
  assert.deepEqual(ons.slice(0, 6), [67, 64, 60, 67, 64, 60]);
});

test("a cable on the Turing's source switches it to input (locked: above 0 is input)", async () => {
  const { turingLive } = await import("../src/modules/turing/live.ts");
  let c = addModule(addModule(emptyChain(), "math", 0), "turing", 1);
  c = setChoiceMode(setChoiceConn(c, "turing", "source", { module: "math", out: "r1" }), "turing", "source", 0);
  const ctx = (v: number) => ({ stream: Stream.from({ "math.r1": [v] }) }) as never;
  const tn = turingLive(c, 1);
  assert.deepEqual([tn.extOn(ctx(0)), tn.extOn(ctx(5))], [false, true]);
});
