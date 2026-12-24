import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import type { Signal } from "../../src/platform/signal.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

test("a loop in ms plays every change in every round, also one that lasted a single evaluation, and asks to be woken for each", () => {
  let c: Chain = { ...emptyChain(), published: ["In", "Hold"] };
  c = addModule(c, "repeat", 0);
  c = setConn(c, "repeat", { slot: "in 1" }, { bus: "In" });
  c = setConn(c, "repeat", { slot: "repeat" }, { bus: "Hold" });
  c = setKnob(c, "repeat", "ms", 200);
  let now = 0;
  const path = new LivePath(() => now);
  const route = liveRouteOf(c)!;
  const run = (t: number, v: number, held: boolean): number => {
    now = t;
    path.buses = Stream.from({ In: [v], Hold: held ? [16383] : [] });
    path.tick(route, t);
    const out = path.liveContext().stream!.read(handleOf("repeat.out 1"))![0];
    path.endFrame();
    return out;
  };
  // 1000 from 0; a dip of one evaluation at 100 (a few ms), 1000 again at 101
  for (let t = 0; t < 200; t += 10) run(t, 1000, false);
  run(200, 1000, false);
  run(300, 0, false);
  run(301, 1000, false);
  run(399, 1000, false);
  // the press: the last 200 ms. The evaluations of the playback are late and uneven
  run(400, 1000, true);
  const seen: number[] = [];
  let t = 400;
  for (let i = 0; i < 200 && t < 1400; i++) {
    const due = path.nextDeadline(route)!;
    assert.ok(due !== undefined, "it asks to be woken");
    // sometimes woken on time, sometimes well after, never exactly the same twice
    t = Math.max(t + 1, due + (i % 3) * 7);
    seen.push(run(t, 5555, true));
  }
  assert.equal(seen.filter((v) => v === 0).length, 5, `the dip is in each of the five rounds: ${seen.join(" ")}`);
  assert.ok(!seen.includes(5555), "the input is not what plays");
});
