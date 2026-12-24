// The Cerberus' `pre` output (as the Drums one): for each voice the random decision of the heat at its latest gate rise: 127 the gate passed the draw, 0 it was swallowed by it,
// 64 no draw (the heat stage off at 100 % without an input, or the gate swallowed before, by the pool or the threshold).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

const H = 16383;
const HALF = 8192;

function rig(heat: number, over: (c: Chain, k: string) => Chain = (c) => c) {
  let c = addModule({ ...addModule(emptyChain(), "keys", 0), track: "T" }, "cerberus", 1);
  const [src, k] = c.modules.map((m) => m.id);
  c = setConn(c, k, { slot: "gate" }, { module: src, out: "gate" });
  c = setConn(c, k, { slot: "pitch" }, { module: src, out: "pitch" });
  c = over(setKnob(setKnob(c, k, "id", 4242), k, "heat", heat), k);
  const lp = new LivePath();
  /** a key goes down: the pre of the Cerberus at that moment, and while the key is held */
  const press = (): { at: readonly number[]; held: readonly number[] } => {
    c = setKey(c, src, "held", 60, 100);
    lp.frame(liveRouteOf(c));
    const at = lp.liveContext().stream?.read(handleOf(`${k}.pre`)) ?? [];
    lp.frame(liveRouteOf(c));
    const held = lp.liveContext().stream?.read(handleOf(`${k}.pre`)) ?? [];
    c = setKey(c, src, "held", 60, 0);
    lp.frame(liveRouteOf(c));
    return { at, held };
  };
  return { press, cerberus: () => c.modules[1] };
}

test("Cerberus has a pre output", () => {
  assert.ok(rig(100).cerberus().outputs.includes("pre"));
});

test("Cerberus pre: the heat's draw passed 127, swallowed 0; the heat stage off 64", () => {
  // a heat of 50 %: some gates pass, some are swallowed, each pre says which
  const r = rig(50);
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) {
    const { at, held } = r.press();
    assert.ok(at[0] === H || at[0] === 0, `a draw: ${at[0]}`);
    assert.deepEqual(held, at, "kept while the gate is up");
    seen.add(at[0]);
  }
  assert.deepEqual([...seen].sort(), [0, H]);
  assert.deepEqual(rig(0).press().at, [0], "0 %: swallowed by the heat");
  assert.deepEqual(rig(100).press().at, [HALF], "100 % without an input: no heat stage");
});

test("Cerberus pre: a gate swallowed by the threshold before the heat is no random decision", () => {
  const r = rig(50, (c, k) => setConn(setKnob(c, k, "threshold", 0), k, { slot: "value" }, { module: c.modules[0].id, out: "velocity" }));
  assert.deepEqual(r.press().at, [HALF]);
});
