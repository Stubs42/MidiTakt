// A Mix channel's voice index can be set, as a Sequencer lane's: a Kick on voice 1 and Hats on voice 3 without a channel for voice 2. The channel takes along its two
// buttons (with their cables), its fader and its pan (values and cables), its name, its colour, what each memory slot holds for it and its mute and solo as they sound; an index another
// channel holds is swapped with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { addVoice, hueOf, levelOf, nameOfVoice, orderOf, panOf, renameVoice, setMixVoice, setVoiceHue, slotOf, storeSlot, voiceCountOf } from "../../src/modules/mix/ops.ts";
import { MIX_LEVEL_DEF } from "../../src/modules/mix/core.ts";
import type { MixViewState } from "../../src/modules/mix/live.ts";
import { handleOf } from "../../src/engine/stream.ts";

function rig() {
  let c = emptyChain();
  c = addModule(c, "keys", 0);
  c = addModule({ ...c, track: "T" }, "mix", 1);
  const [keys, mix] = c.modules.map((m) => m.id);
  c = setKnob(c, mix, "id", 4242);
  c = addVoice(c, mix);
  return { c, keys, mix };
}
const mod = (c: Chain, id: string) => c.modules.find((m) => m.id === id)!;
const H = 16383;

test("a channel moves to a free voice index: its knobs, buttons, name, colour and memory go along; voice 2 is a gap", () => {
  let { c, keys, mix } = rig();
  c = setKnob(setKnob(c, mix, "level 2", 40), mix, "pan 2", 20);
  c = renameVoice(c, mix, 1, "Hats");
  c = setVoiceHue(c, mix, 1, 200);
  c = setConn(c, mix, { slot: "mute 2" }, { module: keys, out: "gate" });
  c = storeSlot(c, mix, 3, { mute: [false, true], solo: [false, false] }, [MIX_LEVEL_DEF, 40], [64, 20], true);
  c = setMixVoice(c, mix, 1, 2);
  const m = mod(c, mix);
  assert.deepEqual(orderOf(m), [0, 2]);
  assert.equal(voiceCountOf(m), 3);
  assert.equal(levelOf(m, 2), 40);
  assert.equal(panOf(m, 2), 20);
  assert.equal(m.knobs.some((k) => k.id === "level 2"), false, "no fader for the gap");
  assert.equal(nameOfVoice(m, 2), "Hats");
  assert.equal(nameOfVoice(m, 1), "");
  assert.equal(hueOf(m, 2), 200);
  assert.equal(m.inputs.find((s) => s.name === "mute 3")?.conn && typeof m.inputs.find((s) => s.name === "mute 3")?.conn === "object", true, "the cable went along");
  assert.equal(m.inputs.some((s) => s.name === "mute 2"), false);
  const slot = slotOf(m, 3);
  assert.deepEqual(slot.mute, [false, false, true]);
  assert.equal(slot.levels[2], 40);
  assert.equal(slot.levels[1], MIX_LEVEL_DEF, "the gap holds the defaults");
});

test("a channel set to the index of another channel swaps the two", () => {
  let { c, mix } = rig();
  c = addVoice(c, mix);
  c = setKnob(c, mix, "level 1", 10);
  c = setKnob(c, mix, "level 3", 30);
  c = renameVoice(renameVoice(c, mix, 0, "Kick"), mix, 2, "Hats");
  c = setMixVoice(c, mix, 0, 2);
  const m = mod(c, mix);
  assert.equal(levelOf(m, 2), 10);
  assert.equal(levelOf(m, 0), 30);
  assert.equal(nameOfVoice(m, 2), "Kick");
  assert.equal(nameOfVoice(m, 0), "Hats");
  assert.deepEqual([...orderOf(m)].sort(), [0, 1, 2]);
  assert.deepEqual(orderOf(m), [2, 1, 0], "the columns stay where they stand on screen, their numbers change");
});

test("the mute a channel has as it sounds goes along with it to its new voice (the gates list)", () => {
  let { c, keys, mix } = rig();
  const lp = new LivePath();
  const frame = (ch: Chain) => lp.frame(liveRouteOf(ch));
  c = setKey(c, keys, "held", 60, 0);
  frame(c);
  lp.nodeCommand(mix, { op: "own", cmd: { op: "press", voice: 1, which: "mute" } });
  lp.nodeCommand(mix, { op: "own", cmd: { op: "sync" } });
  frame(c);
  const gates = () => [...(lp.liveContext().stream?.read(handleOf(`${mix}.gates`)) ?? [])];
  assert.deepEqual(gates(), [H, 0]);
  c = setMixVoice(c, mix, 1, 3);
  frame(c);
  assert.deepEqual(gates(), [H, 0, 0, 0], "voice 4 muted (the gaps are closed, as a removed channel's voice)");
  assert.deepEqual((lp.stageView(mix) as MixViewState).mute, [false, false, false, true]);
  // and back (an undo is the chain before): the mute follows again
  c = setMixVoice(c, mix, 3, 1);
  frame(c);
  assert.deepEqual(gates().slice(0, 2), [H, 0]);
});

test("a voice past 16 or a channel that is not there changes nothing", () => {
  const { c, mix } = rig();
  assert.equal(setMixVoice(c, mix, 1, 16), c);
  assert.equal(setMixVoice(c, mix, 5, 2), c);
  const v = setChoice(c, mix, "volume", 1);
  assert.equal(setMixVoice(v, mix, 1, 1), v, "its own index");
});
