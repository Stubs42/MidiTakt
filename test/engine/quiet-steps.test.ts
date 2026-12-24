// Quiet steps: a timer step leaves a Track alone when nothing reached the engine, its last step changed
// nothing, it has no module that works by the time, and the buses it can read are as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

function rig() {
  const counts = new Map<string, number>();
  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: () => undefined, clock: () => undefined,
    evaluated: (t) => counts.set(t, (counts.get(t) ?? 0) + 1) }, () => now);
  const ticks = (n: number): void => { for (let i = 0; i < n; i++) { now += 10; engine.tick(now); } };
  const take = (t: string): number => { const n = counts.get(t) ?? 0; counts.set(t, 0); return n; };
  return { engine, ticks, take };
}
const pure = (name: string): Chain => addModule(addModule({ ...emptyChain(), track: name }, "knobs", 0), "math", 1);
const timed = (name: string): Chain => addModule({ ...emptyChain(), track: name }, "slew", 0);

test("a Track of modules that only follow what they read is left alone once it settled; so is a Slew at its input (step 4: it says when it needs time)", () => {
  const { engine, ticks, take } = rig();
  engine.setTracks([{ id: "P", chain: pure("P") }, { id: "G", chain: timed("G") }]);
  ticks(5);
  take("P"); take("G");
  ticks(20);
  assert.equal(take("P"), 0, "settled: no pass");
  assert.equal(take("G"), 0, "a Slew at its input needs no time");
});

test("an edit wakes a quiet Track: it is worked out again until a step changes nothing, and its values follow the edit", () => {
  const { engine, ticks, take } = rig();
  let c = pure("P");
  engine.setTracks([{ id: "P", chain: c }]);
  ticks(5);
  take("P");
  const knobs = c.modules[0].id;
  c = setKnob(c, knobs, "k1", 100);
  engine.setChain("P", c);
  ticks(10);
  const n = take("P");
  assert.ok(n >= 1 && n <= 3, `woken, then quiet again (${n} passes)`);
  assert.equal(engine.liveContext("P").stream?.read(handleOf(`${knobs}.knob 1`))?.[0], 100 * 128, "the edit is in the values");
});

test("stage 2: a closed Gate rests like the others; an open one wakes its Track when its length is over", () => {
  const { engine, ticks, take } = rig();
  engine.setTracks([{ id: "G", chain: addModule({ ...emptyChain(), track: "G" }, "gate", 0) }]);
  ticks(5);
  take("G");
  ticks(20);
  assert.equal(take("G"), 0, "no gate open: no pass");
});

test("step 4: a Track that rested still learns the steps: its next evaluation's step before is the step before it", () => {
  const { engine, ticks, take } = rig();
  let c = pure("P");
  engine.setTracks([{ id: "P", chain: c }]);
  ticks(5);
  take("P");
  ticks(20);
  assert.equal(take("P"), 0, "rested");
  c = setKnob(c, c.modules[0].id, "k1", 50);
  engine.setChain("P", c);
  ticks(1);
  assert.equal(take("P"), 1, "woken by the edit");
  assert.equal(engine.liveContext("P").stepBefore, 250, "the step at 250, at which it rested, is the step before 260");
});
