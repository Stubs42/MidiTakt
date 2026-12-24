// Random as a normal module (stage 3 part A): it steps, pulses and starts over at its place in the strip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomNode } from "../../src/modules/random/live.ts";
import { addModule, emptyChain, setConn, setKnob, liveRouteOf } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { LivePath } from "../../src/platform/live.ts";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { writeTo } from "../write.ts";

/** A Random with a fixed seed whose `step` is the bus Step; a run of evaluations with one runtime store, as the live path keeps it. */
function runner() {
  let c = { ...addModule(emptyChain(), "random", 0), published: ["Step"] };
  const id = c.modules[0].id;
  c = setKnob(setKnob(c, id, "seed", 5), id, "cycle", 1);
  c = setConn(c, id, { slot: "step" }, { bus: "Step" });
  const node = randomNode(c, 0);
  const runtimes = new Map<string, StageRuntime>();
  const step = (events: number): Record<string, number[]> => {
    const out: Record<string, number[]> = {};
    const ctx: LiveContext = { buses: Stream.from({ Step: Array<number>(events).fill(SIGNAL_MAX) }), runtime: <T extends StageRuntime>(rid: string, make: () => T): T => {
      let rt = runtimes.get(rid) as T | undefined;
      if (!rt) runtimes.set(rid, (rt = make()));
      return rt;
    } };
    node.eval(ctx, writeTo((name, v) => { out[name] = [...v]; }));
    return out;
  };
  return { step, start: () => runtimes.get(id)!.reset!() };
}

test("Random: the start of the sequencer begins it again from its first value (Review Focus 2)", () => {
  const r = runner();
  const first = r.step(0);
  assert.equal(first.count[0], 1);
  for (let i = 0; i < 9; i++) r.step(4);
  const later = r.step(4);
  assert.notDeepEqual([later.value[0], later.count[0]], [first.value[0], first.count[0]], "it moved on");
  r.start();
  const again = r.step(0);
  assert.equal(again.count[0], 1, "the first cycle of the loop again");
});

test("Random: `cycle` is high in the step a cycle begins and not in the next (Review Focus 3, the module's part)", () => {
  const r = runner();
  r.step(0);
  let seen = 0;
  for (let i = 0; i < 12; i++) {
    const o = r.step(1);
    if (o.cycle) {
      seen++;
      assert.deepEqual(o.cycle, [SIGNAL_MAX]);
      assert.equal(r.step(0).cycle, undefined, "gone in the step after");
    }
  }
  assert.ok(seen > 0, "cycles began");
});

test("Random: the page's view of it comes from its own runtime and shows the value it writes (Review Focus 5)", () => {
  const c = setKnob(addModule(addModule(emptyChain(), "random", 0), "midi-out", 1), "random", "seed", 5);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  lp.frame(route, 0);
  const view = lp.stageView("random") as { value: number } | undefined;
  assert.ok(view, "a view");
  assert.equal(view.value, lp.liveContext().stream!.read(handleOf("random.value"))?.[0]);
});
