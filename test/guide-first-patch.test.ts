import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../src/ui/strip.ts";
import { setTuringTable } from "../src/modules/turing/ops.ts";
import type { Chain } from "../src/ui/strip.ts";

// The first patch of the docs (docs/user/start/first-patch.md), step by step as the page says: a Clock (internal, run on), a Turing whose step is the Clock's clock with div 6 (1/16), lane 1 the
// pitch between C3 and C5 (note format), lane 2 the gate (gated), a MIDI out with pitch on cv 1 and gate on cv 2. It must send notes.
export function firstPatch(): Chain {
  let c: Chain = addModule(addModule(addModule(emptyChain(), "clock", 0), "turing", 1), "midi-out", 2);
  c = setChoice(c, "clock", "play", 1);
  c = setKnob(setConn(c, "turing", { slot: "step" }, { module: "clock", out: "clock" }), "turing", "div", 6);
  // lane 1 in note format, from C3 (48) to C5 (72); lane 2 gated
  c = setTuringTable(setTuringTable(setTuringTable(c, "turing", "fmt", 0, 2), "turing", "low", 0, 48 * 128), "turing", "high", 0, 72 * 128);
  c = setTuringTable(c, "turing", "gated", 1, 1);
  c = setConn(setConn(c, "midi-out", { slot: "pitch" }, { module: "turing", out: "cv 1" }), "midi-out", { slot: "gate" }, { module: "turing", out: "cv 2" });
  return { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
}

test("the first patch of the docs plays notes on MIDI out (randomize the loop, run the clock two bars)", () => {
  const c = firstPatch();
  let now = 0;
  const lp = new LivePath(() => now);
  const route = liveRouteOf(c)!;
  lp.frame(route);
  // the docs say: press randomize, so the loop has values in its ranges at once
  lp.nodeCommand("turing", { op: "own", cmd: { op: "randomize", lane: 0 } });
  lp.nodeCommand("turing", { op: "own", cmd: { op: "randomize", lane: 1 } });
  const sent: number[][] = [];
  for (let i = 0; i < 400; i++) {
    now += 10;
    sent.push(...lp.tick(route, now));
    lp.endFrame();
  }
  const notes = sent.filter((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0);
  assert.ok(notes.length >= 4, `${notes.length} note-ons: ${JSON.stringify(sent.slice(0, 6))}`);
  assert.ok(notes.every((m) => m[1] >= 48 && m[1] <= 72), `notes between C3 and C5: ${notes.map((m) => m[1]).join(" ")}`);
});
