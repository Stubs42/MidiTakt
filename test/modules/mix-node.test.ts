// The Mix as a node (stage 3 part B): its bank, its memory and its commands are its runtime; the page reads it from its view and sends its commands through `nodeCommand`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import type { NodeCommand } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { addVoice, storeSlot } from "../../src/modules/mix/ops.ts";
import type { MixCommand, MixViewState } from "../../src/modules/mix/live.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** Keys (its gate on `sync 1`) → Mix with three channels. */
function rig(): { c: Chain; keys: string; mix: string } {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "keys", 0), "mix", 1);
  const [keys, mix] = c.modules.map((m) => m.id);
  c = setKnob(c, mix, "id", 4242);
  c = addVoice(addVoice(c, mix), mix);
  c = setConn(c, mix, { slot: "sync 1" }, { module: keys, out: "gate" });
  return { c, keys, mix };
}

const mixCmd = (cmd: MixCommand): NodeCommand => ({ op: "own", cmd });
const view = (lp: LivePath, id: string): MixViewState => lp.stageView(id) as MixViewState;
const gates = (lp: LivePath, id: string): number[] => [...(lp.liveContext().stream?.read(handleOf(`${id}.gates`)) ?? [])];

test("a Mix is a node", () => {
  const { c, mix } = rig();
  const route = liveRouteOf(c)!;
  assert.ok(route.nodes?.some((n) => n.id === mix));
  assert.equal((route as { mixes?: unknown }).mixes, undefined);
});

test("a press lands on `sync 1` in the pass of its rise", () => {
  const { c, keys, mix } = rig();
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  lp.nodeCommand(mix, mixCmd({ op: "press", voice: 1, which: "mute" }));
  lp.frame(liveRouteOf(c));
  assert.deepEqual(view(lp, mix).armedMute, [0, 1, 0], "armed, not landed");
  assert.deepEqual(gates(lp, mix), [16383, 16383, 16383]);
  lp.frame(liveRouteOf(setKey(c, keys, "held", 60, 100)));
  assert.deepEqual(view(lp, mix).mute, [false, true, false]);
  assert.deepEqual(gates(lp, mix), [16383, 0, 16383], "the gate is off in the same pass");
});

test("a load arms the slot, the sync lands it, `took` has its levels", () => {
  let { c, mix } = rig();
  c = setChoice(c, mix, "volume", 1);
  c = storeSlot(c, mix, 2, { mute: [false, false, true], solo: [] }, [10, 20, 30], [64, 64, 64], true);
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  lp.nodeCommand(mix, mixCmd({ op: "load", slot: 2 }));
  lp.frame(liveRouteOf(c));
  assert.deepEqual(view(lp, mix).armedMute, [0, 0, 1]);
  assert.equal(view(lp, mix).slot, 2);
  lp.nodeCommand(mix, mixCmd({ op: "sync" }));
  lp.frame(liveRouteOf(c));
  assert.deepEqual(view(lp, mix).mute, [false, false, true]);
  assert.deepEqual(view(lp, mix).took.map((w) => w.level), [10, 20, 30]);
});

test("the bank comes back from saves, before and after the first evaluation", () => {
  const { c, mix } = rig();
  const route = liveRouteOf(c);
  const data = { bank: { mute: [true, false, false], solo: [false, false, true] }, selected: 5 };
  const lp = new LivePath();
  lp.load({ [mix]: data });
  assert.deepEqual(lp.saves([mix]), { [mix]: data }, "kept until it is made");
  lp.frame(route);
  assert.deepEqual(view(lp, mix).mute, [true, false, false]);
  assert.equal(view(lp, mix).slot, 5);
  assert.deepEqual(lp.saves([mix]), { [mix]: data });
  const again = new LivePath();
  again.frame(route);
  again.load({ [mix]: data });
  again.frame(route);
  assert.deepEqual(view(again, mix).solo, [false, false, true], "given to a Mix that runs");
  assert.deepEqual(gates(again, mix), [0, 0, 16383]);
});

test("two evaluations in one pass commit once", () => {
  const { c, keys, mix } = rig();
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  lp.nodeCommand(mix, mixCmd({ op: "press", voice: 0, which: "mute" }));
  const before = lp.keptRev;
  const down = liveRouteOf(setKey(c, keys, "held", 60, 100));
  lp.frame(down);
  lp.frame(down);
  assert.equal(lp.keptRev, before + 1);
  assert.deepEqual(view(lp, mix).mute, [true, false, false]);
});
