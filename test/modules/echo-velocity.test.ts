import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { from7, SIGNAL_MAX, type Signal } from "../../src/platform/signal.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

test("a note keeps the velocity it came in with, also when its cable drops and it is played again after the dip", () => {
  let c: Chain = { ...emptyChain(), published: ["P", "G", "V"] };
  c = addModule(addModule(c, "echo", 0), "midi-out", 1);
  for (const [slot, bus] of [["pitch", "P"], ["gate", "G"], ["velocity", "V"]]) c = setConn(c, "echo", { slot }, { bus });
  c = setKnob(setKnob(c, "echo", "count", 1), "echo", "ms", 100);
  for (const slot of ["pitch", "gate", "velocity"]) c = setConn(c, "midi-out", { slot }, { module: "echo", out: slot });
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "OUT" } : m)) };
  let now = 0;
  const path = new LivePath(() => now);
  const route = liveRouteOf(c)!;
  const ons: number[] = [];
  // a note of 60 ms; its echo rings from 100 to 160 ms; the next note comes at 130, while it rings. The velocity is only on the cable in the instant a note begins (a Gate behind a pulse)
  for (now = 0; now <= 200; now += 10) {
    const high = (now >= 10 && now < 70) || (now >= 130 && now < 190);
    const buses: Record<string, Signal> = { P: [from7(60)], G: [high ? SIGNAL_MAX : 0], V: [now === 10 || now === 130 ? from7(127) : 0] };
    path.buses = Stream.from(buses);
    for (const m of path.tick(route, now)) if ((m[0] & 0xf0) === 0x90 && m[2] > 0) ons.push(m[2]);
    path.endFrame();
  }
  assert.equal(ons[0], 127, "the first note");
  assert.equal(ons.at(-1), 127, `the second note, played again after the dip: ${ons.join(" ")}`);
  assert.ok(ons.every((v) => v > 1), `no note of velocity 1: ${ons.join(" ")}`);
});
