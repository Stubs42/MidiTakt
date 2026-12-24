import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addConcatInput } from "../../src/modules/concat/ops.ts";
import { lowest, lowestVoice } from "../../src/modules/bass/live.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { handleOf } from "../../src/engine/stream.ts";

const H = SIGNAL_MAX;

test("bass: the lowest pitch, of all voices without a gate, of those with a high gate with one", () => {
  assert.equal(lowest([7680, 6400, 8960], null), 6400);
  assert.equal(lowest([7680, 6400, 8960], [H, 0, H]), 7680, "the low voice is not held: the next one");
  assert.equal(lowest([7680, 6400, 8960], [0, 0, 0]), null);
  assert.equal(lowest([7680, 6400], [H]), 6400, "a shorter gate list repeats its last value");
  assert.equal(lowest([], null), null);
  assert.equal(lowestVoice([7680, 6400, 8960], [H, 0, H]), 0, "the voice, for its velocity");
  assert.equal(lowestVoice([7680, 6400, 8960], null), 1);
});

test("bass: the pairs pitch and gate, renamable", () => {
  const m = addModule(emptyChain(), "bass", 0).modules[0];
  assert.deepEqual(m.inputs.map((s) => [s.name, s.conn]), [["pitch", "auto"], ["gate", "auto"], ["velocity", "auto"]]);
  assert.deepEqual(m.outputs, ["pitch", "gate", "velocity"]);
});

/** Three Math modules make three numbers (a × 1); a Concat joins them into a list. */
function listOf(c: Chain, at: number, values: number[]): { c: Chain; id: string } {
  for (let i = 0; i < values.length; i++) c = addModule(c, "math", at + i);
  c = addModule(c, "concat", at + values.length);
  const ids = c.modules.slice(at, at + values.length + 1).map((m) => m.id);
  const cat = ids[values.length];
  for (let i = 2; i < values.length; i++) c = addConcatInput(c, cat);
  values.forEach((v, i) => {
    c = setKnob(setKnob(c, ids[i], "a", v), ids[i], "b", 1);
    c = setConn(c, cat, { slot: `in ${i + 1}` }, { module: ids[i], out: "r1" });
  });
  return { c, id: cat };
}

test("bass: in the live path, with a gate and without one; no gate high: the gate is low and the pitch stays", () => {
  let c = emptyChain();
  const p = listOf(c, 0, [60, 48, 67]);
  const g = listOf(p.c, 4, [0, H, H]);
  const v = listOf(g.c, 8, [100, 90, 80]);
  c = addModule(v.c, "bass", 12);
  const bass = c.modules[12].id;
  c = setConn(c, bass, { slot: "pitch" }, { module: p.id, out: "out" });
  c = setConn(c, bass, { slot: "velocity" }, { module: v.id, out: "out" });
  const run = (ch: Chain) => {
    const live = new LivePath();
    const route = liveRouteOf(ch)!;
    live.restart(route);
    live.frame(route);
    return live;
  };
  // no gate cable (auto finds no gate on the left): one pitch, the lowest of all, and no gate
  let live = run(setConn(c, bass, { slot: "gate" }, "none"));
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${bass}.pitch`)), [48]);
  assert.equal(live.liveContext().stream?.read(handleOf(`${bass}.gate`)), undefined);
  // with the gate: 60 is not held, the lowest held is 48
  c = setConn(c, bass, { slot: "gate" }, { module: g.id, out: "out" });
  live = run(c);
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${bass}.pitch`)), [48]);
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${bass}.gate`)), [H]);
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${bass}.velocity`)), [90], "the velocity of the voice 48");
  // the voice 48 lets go: 67
  const ids = c.modules.slice(4, 7).map((m) => m.id);
  c = setKnob(c, ids[1], "a", 0);
  live = run(c);
  assert.deepEqual(live.liveContext().stream?.read(handleOf(`${bass}.pitch`)), [67]);
  // none held: the gate is low, and the pitch stays where it was (in one run of the live path)
  const route1 = liveRouteOf(c)!;
  const l2 = new LivePath();
  l2.restart(route1);
  l2.frame(route1);
  const c2 = setKnob(c, ids[2], "a", 0);
  const route2 = liveRouteOf(c2)!;
  l2.restart(route2);
  l2.frame(route2);
  assert.deepEqual(l2.liveContext().stream?.read(handleOf(`${bass}.gate`)), [0]);
  assert.deepEqual(l2.liveContext().stream?.read(handleOf(`${bass}.pitch`)), [67]);
  assert.deepEqual(l2.liveContext().stream?.read(handleOf(`${bass}.velocity`)), [80], "and its velocity stays too");
});
