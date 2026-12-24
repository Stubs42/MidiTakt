import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, resetKnob, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { addVoice, hueOf, levelOf, levelsOf, moveVoice, nameOfVoice, orderOf, panOf, pansOf, removeVoice, renameVoice, setVoiceHue, slotFilled, slotOf, storeSlot, voiceCountOf, volumeOn } from "../../src/modules/mix/ops.ts";
import { gateOf, gatesOf, levelOfSignal, MIX_LEVEL_DEF, MIX_PAN_DEF, MIX_PAN_MAX, MIX_SLOTS, panOfSignal, panText, signalOfLevel, signalOfPan, slotData } from "../../src/modules/mix/core.ts";
import type { MixViewState } from "../../src/modules/mix/live.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A rig: a Keys that makes the sync events, a Math that makes a value, and a Mix with three channels. */
function rig() {
  let c = emptyChain();
  c = addModule(c, "keys", 0);
  c = addModule(c, "math", 1);
  c = addModule({ ...c, track: "T" }, "mix", 2);
  const [keys, math, mix] = c.modules.map((m) => m.id);
  c = setChoice(c, math, "operation", 0);
  c = setKnob(c, math, "b", 0);
  // (a new module gets a random id, which is part of a draw: it is fixed here so that two rigs draw alike)
  c = setKnob(c, mix, "id", 4242);
  c = addVoice(c, mix);
  c = addVoice(c, mix);
  const lp = new LivePath();
  return { c, lp, ids: { keys, math, mix } };
}

const frame = (lp: LivePath, c: Chain): void => {
  lp.frame(liveRouteOf(c));
};
const state = (lp: LivePath, id: string): MixViewState => lp.stageView(id) as MixViewState;
const list = (lp: LivePath, id: string, out: string): readonly number[] => lp.liveContext().stream?.read(handleOf(`${id}.${out}`)) ?? [];
const moduleOf = (c: Chain, id: string) => c.modules.find((m) => m.id === id)!;

/** A key of the source goes down (a rise) and comes up again: two evaluations. */
function pulse(lp: LivePath, c: Chain, keys: string, note = 60): Chain {
  let next = setKey(c, keys, "held", note, 100);
  frame(lp, next);
  next = setKey(next, keys, "held", note, 0);
  frame(lp, next);
  return next;
}

test("mix: a store keeps the bank — and the faders and pans while `volume` is on; a load is armed like a press and lands on the sync", () => {
  let { c, lp, ids } = rig();
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "mute" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  c = setKnob(c, ids.mix, "level 1", 40);
  c = setKnob(c, ids.mix, "pan 1", 20);
  frame(lp, c);
  const st = state(lp, ids.mix);
  const m0 = moduleOf(c, ids.mix);
  const levels = orderOf(m0).map((v) => levelOf(m0, v));
  const pans = orderOf(m0).map((v) => panOf(m0, v));
  assert.equal(volumeOn(m0), false, "the memory reads the faders only while its `volume` toggle is on (off: a new module's)");
  // volume off: the two buttons alone go into the slot, and the faders it held (none yet) stay as they are
  c = storeSlot(c, ids.mix, 3, { mute: st.mute, solo: st.solo }, levels, pans);
  assert.deepEqual(slotOf(moduleOf(c, ids.mix), 3)!.mute, [false, true, false], "the mute of voice 2 is in the slot");
  assert.equal(slotOf(moduleOf(c, ids.mix), 3)!.levels[0], MIX_LEVEL_DEF, "volume off: the store leaves the faders of the slot alone (unity)");
  // volume on: the fader and the pan of each channel are in the snapshot
  c = setChoice(c, ids.mix, "volume", 1);
  c = storeSlot(c, ids.mix, 3, { mute: st.mute, solo: st.solo }, levels, pans, true);
  const slot = slotOf(moduleOf(c, ids.mix), 3)!;
  assert.equal(slot.levels[0], 40, "volume on: the store keeps the fader of voice 1");
  assert.deepEqual(slot.pans, [20, MIX_PAN_DEF, MIX_PAN_DEF], "…and its pan (the others at the centre)");
  // the hand moves everything away; a load arms the slot — the bank and the faders wait for the sync, as a press does
  c = setKnob(c, ids.mix, "level 1", 100);
  c = setKnob(c, ids.mix, "pan 1", 100);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "mute" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 3 } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383], "a load only arms: the channel is still heard");
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 1, 0], "the mute of the slot is pending, as a press that will land it");
  assert.deepEqual(state(lp, ids.mix).took, [], "…and the faders are not written before the sync");
  assert.deepEqual(state(lp, ids.mix).ghost?.mute, [false, true, false], "the ghost of the selected slot is what it holds");
  assert.equal(state(lp, ids.mix).ghost?.pans[0], 20, "the ghost holds the pans too");
  // the sync event lands the buttons and the faders of the slot together
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 0, 16383], "the sync landed the mute of the slot");
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 0], "and the armed press was let go");
  assert.deepEqual(state(lp, ids.mix).took.filter((t) => t.voice === 0), [{ voice: 0, level: 40, pan: 20 }], "the fader and the pan of voice 1 landed with it (the page writes them into the chain)");
  // a slot of an older project (stored before there were pans) reads as the centre
  assert.deepEqual(slotData([], [], [], [], 2).pans, [MIX_PAN_DEF, MIX_PAN_DEF], "a slot without pans holds the centre");
  assert.deepEqual(slotOf(moduleOf(c, ids.mix), 4), slotData([], [], [], [], 3), "an unstored slot contains the initialized bank");
});

test("mix: with `volume` off a load leaves the hand where it is, and a store of the buttons keeps what the slot holds of the faders", () => {
  let { c, lp, ids } = rig();
  c = setKnob(c, ids.mix, "level 1", 30);
  c = storeSlot(c, ids.mix, 2, { mute: [true], solo: [] }, [30, 50, 60], [10, 64, 120], true);
  frame(lp, c);
  // volume off: a store of the buttons alone keeps the faders the slot held
  c = setChoice(c, ids.mix, "volume", 0);
  c = storeSlot(c, ids.mix, 2, { mute: [false], solo: [] }, [100, 100, 100], [64, 64, 64]);
  const slot = slotOf(moduleOf(c, ids.mix), 2)!;
  assert.deepEqual(slot.levels, [30, 50, 60], "the faders of the slot are what they were");
  assert.deepEqual(slot.pans, [10, 64, 120], "…and its pans");
  assert.deepEqual(slot.mute, [false, false, false], "the buttons are the ones that were stored");
  // a load with volume off arms the buttons alone: the faders are not touched at all
  c = setKnob(c, ids.mix, "level 1", 90);
  c = setKnob(c, ids.mix, "pan 1", 0);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 2 } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).took, [], "volume off: the load wrote no fader");
  assert.equal(levelOf(moduleOf(c, ids.mix), 0), 90, "the hand is where it was");
  // with volume on the same load lands the faders with the buttons
  c = setChoice(c, ids.mix, "volume", 1);
  c = setKnob(c, ids.mix, "level 1", 30);
  c = setKnob(c, ids.mix, "pan 1", 10);
  frame(lp, c);
  c = storeSlot(c, ids.mix, 2, { mute: [true], solo: [] }, levelsOf(moduleOf(c, ids.mix)), pansOf(moduleOf(c, ids.mix)), true);
  c = setKnob(c, ids.mix, "level 1", 90);
  c = setKnob(c, ids.mix, "pan 1", 120);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 2 } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).took.filter((t) => t.voice === 0), [{ voice: 0, level: 30, pan: 10 }], "volume on: the faders of the slot land on the sync");
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 0], "the mute landed too");
});

test("mix: a store keeps the fader of each voice, also when its column stands somewhere else", () => {
  let { c, ids } = rig();
  c = setChoice(c, ids.mix, "volume", 1);
  c = setKnob(c, ids.mix, "level 1", 10);
  c = setKnob(c, ids.mix, "level 2", 60);
  c = setKnob(c, ids.mix, "level 3", 110);
  c = setKnob(c, ids.mix, "pan 2", 100);
  // the last column goes to the front: the display order is not the order of the voices any more
  c = moveVoice(c, ids.mix, 2, 0);
  assert.deepEqual(orderOf(moduleOf(c, ids.mix)), [2, 0, 1], "the display reads 3 1 2");
  assert.deepEqual(levelsOf(moduleOf(c, ids.mix)), [10, 60, 110], "the levels a store keeps are by voice (the columns' order is the display's alone)");
  assert.deepEqual(pansOf(moduleOf(c, ids.mix)), [MIX_PAN_DEF, 100, MIX_PAN_DEF], "…and so are the pans");
  c = storeSlot(c, ids.mix, 5, { mute: [], solo: [] }, levelsOf(moduleOf(c, ids.mix)), pansOf(moduleOf(c, ids.mix)), true);
  assert.deepEqual(slotOf(moduleOf(c, ids.mix), 5)!.levels, [10, 60, 110], "the slot holds the fader of each voice where it belongs");
  assert.equal(slotOf(moduleOf(c, ids.mix), 5)!.pans[1], 100);
});

test("mix: a rail is a knob — a double click gives the value of the slot first and the rail's own default second", () => {
  let { c, ids } = rig();
  const level = (v: number) => levelOf(moduleOf(c, ids.mix), v);
  const pan = (v: number) => panOf(moduleOf(c, ids.mix), v);
  c = setChoice(c, ids.mix, "volume", 1);
  c = storeSlot(c, ids.mix, 2, { mute: [], solo: [] }, [40, 50, 60], [20, 64, 90], true);
  // (the first tap of the double click puts the rail where it was tapped: the default that comes is the one after the value the hand left)
  c = setKnob(c, ids.mix, "level 1", 80);
  c = resetKnob(c, ids.mix, "level 1", undefined, 1000, [40, MIX_LEVEL_DEF], 80);
  assert.equal(level(0), 40, "the first double click: the fader the selected slot holds");
  c = resetKnob(c, ids.mix, "level 1", undefined, 1300, [40, MIX_LEVEL_DEF], 40);
  assert.equal(level(0), MIX_LEVEL_DEF, "quickly again: unity, the rail's own default");
  c = setKnob(c, ids.mix, "pan 1", 90);
  c = resetKnob(c, ids.mix, "pan 1", undefined, 2000, [20, MIX_PAN_DEF], 90);
  assert.equal(pan(0), 20, "the pan of the slot first…");
  c = resetKnob(c, ids.mix, "pan 1", undefined, 2300, [20, MIX_PAN_DEF], 20);
  assert.equal(pan(0), MIX_PAN_DEF, "…and the centre second");
  // without a slot that holds faders (volume off, or an empty slot) the rail's own default alone is left
  c = setKnob(c, ids.mix, "level 1", 70);
  c = resetKnob(c, ids.mix, "level 1", undefined, 9000);
  assert.equal(level(0), MIX_LEVEL_DEF, "a double click without the memory: unity");
  c = setKnob(c, ids.mix, "pan 1", 1);
  c = resetKnob(c, ids.mix, "pan 1", undefined, 9300);
  assert.equal(pan(0), MIX_PAN_DEF, "…and the centre");
});

test("mix: a pan reads as its sides on the rail's tip (`100:0` at the left, `50:50` in the middle)", () => {
  assert.equal(panText(0), "100:0");
  assert.equal(panText(64), "50:50", "the centre, as the pan knob's default says it");
  assert.equal(panText(MIX_PAN_MAX), "0:100");
  assert.equal(panText(-5), "100:0", "beyond an end: that end");
  assert.equal(panText(500), "0:100");
});

test("mix: a saved project brings back the memory slots, the names, the colours and the choices", () => {
  let { c, ids } = rig();
  c = storeSlot(c, ids.mix, 2, { mute: [true], solo: [] }, [40, 50, 60], [10, 64, 120], true);
  c = renameVoice(c, ids.mix, 0, "Kick");
  c = setVoiceHue(c, ids.mix, 1, 110);
  c = setChoice(c, ids.mix, "hold", 1);
  c = setChoice(c, ids.mix, "volume", 1);
  // what a file holds is plain JSON: the upgrade is what reads a module back
  const again = upgradeChain(JSON.parse(JSON.stringify(c)) as Chain);
  const m = again.modules.find((x) => x.id === ids.mix)!;
  assert.equal(slotOf(m, 2)?.levels[1], 50, "the slot that was stored comes back (the template's slots are all empty)");
  assert.deepEqual(slotOf(m, 2)?.pans, [10, 64, 120], "…with its pans");
  assert.equal(nameOfVoice(m, 0), "Kick", "the name of a channel comes back");
  assert.equal(hueOf(m, 1), 110, "…and its colour");
  assert.equal(m.choices?.find((x) => x.id === "hold")?.value, 1, "the choices keep the value they were saved with");
  assert.equal(volumeOn(m), true, "…and the memory keeps reading the faders");
  assert.equal(m.memory?.length, MIX_SLOTS, "the memory keeps its 16 slots");
});

test("mix: `mute all`, `unmute all` and `clear solo` arm every channel, and land on the sync as a press does", () => {
  const { c, lp, ids } = rig();
  const route = liveRouteOf(c);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "muteAll" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 1, 1], "mute all arms every channel");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [0, 0, 0], "…and the sync landed them together");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "solo" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "gates")[1], 16383, "one solo: only its channel is heard");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "clearSolo" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedSolo, [0, -1, 0], "clear solo arms the solo off (only the one that is on)");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).solo, [false, false, false], "every solo is off");
  assert.deepEqual(list(lp, ids.mix, "gates"), [0, 0, 0], "the mutes are still on");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "unmuteAll" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383], "unmute all: every channel is heard again");
});

test("mix: the number on `mem` selects a slot, and with `on slot change` = load it arms it", () => {
  let { c, lp, ids } = rig();
  c = storeSlot(c, ids.mix, 4, { mute: [true], solo: [] }, [], []);
  c = setChoice(c, ids.mix, "memchange", 1);
  c = setConn(c, ids.mix, { slot: "mem" }, { module: ids.math, out: "r1" });
  c = setKnob(c, ids.math, "a", 5);
  frame(lp, c);
  assert.equal(state(lp, ids.mix).slot, 4, "the first number only selects");
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383], "nothing is loaded by it");
  c = setKnob(c, ids.math, "a", 6);
  frame(lp, c);
  c = setKnob(c, ids.math, "a", 5);
  frame(lp, c);
  assert.equal(state(lp, ids.mix).slot, 4, "the number selected slot 5 again");
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 0, 0], "the change armed the slot's mute, as a press would");
  assert.equal(list(lp, ids.mix, "gates")[0], 16383, "…and it waits for the sync event");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "gates")[0], 0, "the sync landed it");
});

test("mix: with `Load on slot change` on, a click on a memory slot loads it (no `load` press, no `load` cable)", () => {
  let { c, lp, ids } = rig();
  c = storeSlot(c, ids.mix, 4, { mute: [true], solo: [] }, [], []);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "select", slot: 4 } });
  frame(lp, c);
  assert.equal(state(lp, ids.mix).slot, 4, "the click selects the slot");
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 0], "with the switch off a click only selects");
  c = setChoice(c, ids.mix, "memchange", 1);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "select", slot: 4 } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 0, 0], "with it on the click arms the slot, as the `load` button does (a click is deliberate, so even the first one)");
  assert.equal(list(lp, ids.mix, "gates")[0], 16383, "…and it waits for the sync event");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "gates")[0], 0, "the sync landed it");
  // An unstored slot arms the initialized bank.
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "select", slot: 7 } });
  frame(lp, c);
  assert.equal(state(lp, ids.mix).slot, 7, "an empty slot is selected");
  assert.deepEqual(state(lp, ids.mix).armedMute, [-1, 0, 0], "the empty slot arms the unmute");
});

test("mix: with `hold` on a load waits for the `Sync` button (the sync events do not land it)", () => {
  let { c, lp, ids } = rig();
  c = storeSlot(c, ids.mix, 1, { mute: [true], solo: [] }, [], []);
  c = setChoice(c, ids.mix, "hold", 1);
  c = setConn(c, ids.mix, { slot: "sync 1" }, { module: ids.keys, out: "gate" });
  c = setKnob(c, ids.mix, "sync", 1);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 1 } });
  c = pulse(lp, c, ids.keys);
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 0, 0], "hold on: the sync event did not land the load (it is armed, steady)");
  assert.equal(list(lp, ids.mix, "gates")[0], 16383, "…so the channel is still heard");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "gates")[0], 0, "the `Sync` button landed it");
});

test("mix: a reference list writes the channel of its voice (a second Mix takes its mutes and its levels from the first)", () => {
  let c = emptyChain();
  c = addModule({ ...c, track: "T" }, "mix", 0);
  c = addModule({ ...c, track: "T" }, "mix", 1);
  const [a, b] = c.modules.map((m) => m.id);
  c = addVoice(c, b);
  c = addVoice(c, b);
  c = setConn(c, b, { slot: "mutes" }, { module: a, out: "mutes" });
  c = setConn(c, b, { slot: "volumes" }, { module: a, out: "volumes" });
  const lp = new LivePath();
  // (a command goes to a Mix that runs: it was evaluated once)
  frame(lp, c);
  lp.nodeCommand(a, { op: "own", cmd: { op: "press", voice: 0, which: "mute" } });
  lp.nodeCommand(a, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(state(lp, b).mute, [true, false, false], "the mute of the first Mix wrote the mute of the second");
  assert.equal(list(lp, b, "gates")[0], 0);
  assert.equal(list(lp, b, "mutes")[0], 16383);
  // the levels: voice 0 follows the first Mix; past the end of its list nothing is written at all
  c = setKnob(c, a, "level 1", 20);
  frame(lp, c);
  assert.deepEqual(state(lp, b).took, [{ voice: 0, level: 20 }], "the level came over the cable (14 bit), to be written into the fader");
  assert.equal(state(lp, b).levels[1], 100, "past the end of the list: no write, the fader keeps what the hand left");
});

test("mix: the gate of a channel is `soloed or (not muted and no solo on)` — a solo beats a mute", () => {
  assert.equal(gateOf(false, false, false), true, "nothing pressed: heard");
  assert.equal(gateOf(true, false, false), false, "muted: not heard");
  assert.equal(gateOf(false, false, true), false, "another channel is soloed: not heard");
  assert.equal(gateOf(true, true, true), true, "muted and soloed: the solo wins");
  assert.deepEqual(gatesOf({ mute: [false, true, true], solo: [false, false, true] }, 3), [0, 0, 16383], "with a solo on, only the soloed channels are heard");
});

test("mix: a level travels as every list does (14 bit, 128 a step), and 0 inside a list is a real 0", () => {
  assert.equal(signalOfLevel(0), 0);
  assert.equal(levelOfSignal(0), 0);
  assert.equal(levelOfSignal(signalOfLevel(20)), 20);
  assert.equal(levelOfSignal(1), 0, "below a step: 0 (a real 0 on a cable)");
});

test("mix: the fifth list is the pan of each channel — 64 in the middle, 14 bit on the cable", () => {
  let { c, lp, ids } = rig();
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "pans"), [signalOfPan(64), signalOfPan(64), signalOfPan(64)], "nothing moved: every channel in the middle");
  c = setKnob(c, ids.mix, "pan 1", 0);
  c = setKnob(c, ids.mix, "pan 2", MIX_PAN_MAX);
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "pans"), [0, signalOfPan(MIX_PAN_MAX), signalOfPan(MIX_PAN_DEF)], "left, right, and the centre");
  assert.deepEqual(state(lp, ids.mix).pans, [0, MIX_PAN_MAX, MIX_PAN_DEF], "the page sees the pans as its knobs stand");
  // a pan reads as a level does: the same step, and a pan on a cable comes back as it was sent
  assert.equal(panOfSignal(signalOfPan(96)), 96);
  assert.equal(signalOfPan(64), 8256, "the centre at 64 goes out as 8256 (128.9 a step, as a level does), and comes back as 64");
  // a cable on a pan knob moves the list too (a Turing lane or a Random): a knob is offset, so a cable at the bottom leaves the knob at its own value (64)
  c = setConn(c, ids.mix, { knob: "pan 3" }, { module: ids.math, out: "r1" });
  c = setKnob(c, ids.math, "a", 0);
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "pans")[2], signalOfPan(64), "the cable at the bottom: the knob's own value");
  c = setKnob(c, ids.math, "a", 16383);
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "pans")[2], signalOfPan(MIX_PAN_MAX), "the cable at the top takes it to the right (never past it)");
});

test("mix: a channel may wear a colour of its own (`tables.hue`), and a voice that goes takes it with it", () => {
  let { c, ids } = rig();
  assert.equal(hueOf(moduleOf(c, ids.mix), 1), -1, "a channel without a colour wears the colour of the module");
  c = setVoiceHue(c, ids.mix, 1, 215);
  assert.equal(hueOf(moduleOf(c, ids.mix), 1), 215);
  assert.equal(hueOf(moduleOf(c, ids.mix), 0), -1, "the other channels keep theirs (none)");
  assert.deepEqual(moduleOf(c, ids.mix).tables?.hue, [-1, 215, -1], "the colours follow the voices");
  // the memory never holds a colour: a store and a load leave it as it is
  const stored = storeSlot(c, ids.mix, 0, { mute: [], solo: [] }, [], []);
  assert.equal(hueOf(moduleOf(stored, ids.mix), 1), 215, "a store keeps the colour");
  // a column that moves takes its colour along (the colour is by voice, the order is the display's alone)
  c = moveVoice(c, ids.mix, 1, 0);
  assert.equal(hueOf(moduleOf(c, ids.mix), 1), 215, "the voice keeps its colour wherever its column is dragged");
  // a removed channel loses it, and the index comes back without one
  c = removeVoice(c, ids.mix, 1);
  assert.equal(hueOf(moduleOf(c, ids.mix), 1), -1, "the removed channel's colour is gone");
  c = addVoice(c, ids.mix);
  assert.equal(hueOf(moduleOf(c, ids.mix), 1), -1, "a reused index starts without a colour");
  assert.equal(hueOf(moduleOf(setVoiceHue(c, ids.mix, 0, 400), ids.mix), 0), 40, "a hue beyond the circle comes back into it");
});

test("mix: a channel keeps its voice index — a removed voice frees it and the lists stay as long as they were", () => {
  let { c, ids } = rig();
  assert.deepEqual(orderOf(moduleOf(c, ids.mix)), [0, 1, 2]);
  assert.equal(voiceCountOf(moduleOf(c, ids.mix)), 3);
  c = removeVoice(c, ids.mix, 1);
  assert.deepEqual(orderOf(moduleOf(c, ids.mix)), [0, 2], "the column is gone");
  assert.equal(voiceCountOf(moduleOf(c, ids.mix)), 3, "the lists stay as long as they were (nothing shifts)");
  assert.equal(moduleOf(c, ids.mix).names?.[1] ?? "", "", "the removed channel's name is gone");
  c = addVoice(c, ids.mix);
  assert.deepEqual(orderOf(moduleOf(c, ids.mix)), [0, 2, 1], "the free index comes back, at the end of the display");
  assert.equal(levelOf(moduleOf(c, ids.mix), 1), 100, "a reused index starts from the default level");
});

test("mix: a column moves in the display only (`tables.order`), never an output index", () => {
  let { c, ids } = rig();
  c = moveVoice(c, ids.mix, 2, 0);
  const m = moduleOf(c, ids.mix);
  assert.deepEqual(orderOf(m), [2, 0, 1], "the display reads 3 1 2");
  assert.equal(voiceCountOf(m), 3, "the voices are what they were");
  assert.ok(m.inputs.some((s) => s.name === "mute 3") && m.knobs.some((k) => k.id === "level 3"), "the slots keep their voice index");
});

test("mix: a press arms, `Sync` lands it, and a solo beats a mute", () => {
  const { c, lp, ids } = rig();
  const route = liveRouteOf(c);
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383], "nothing pressed: every channel is heard");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "mute" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 1, 0], "the mute is armed, it has not landed");
  assert.equal(list(lp, ids.mix, "gates")[1], 16383, "…so the channel is still heard");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 0, 16383], "the sync landed it");
  assert.deepEqual(list(lp, ids.mix, "mutes"), [0, 16383, 0], "`mutes` says the mute is pressed");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "solo" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [0, 16383, 0], "with a solo on, only the soloed channel is heard (the muted one too: the solo wins)");
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "solo" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "mute" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383], "both let go: heard again");
});

test("mix: only the selected `sync n` lands a press, while `hold` lets only the `Sync` button land it", () => {
  let { c, lp, ids } = rig();
  c = setConn(c, ids.mix, { slot: "sync 1" }, { module: ids.keys, out: "gate" });
  c = setKnob(c, ids.mix, "sync", 2);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 0, which: "mute" } });
  c = pulse(lp, c, ids.keys);
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 0, 0], "the knob says `sync 2`: the rise on `sync 1` landed nothing");
  assert.equal(list(lp, ids.mix, "gates")[0], 16383, "…so the channel is still heard");
  // the knob moves to `sync 1` (a cable or a click): the next rise of that cable lands what is armed
  c = setKnob(c, ids.mix, "sync", 1);
  frame(lp, c);
  c = pulse(lp, c, ids.keys);
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 0], "the selected sync rose: it landed");
  assert.equal(list(lp, ids.mix, "gates")[0], 0);
  // hold on: the six inputs are ignored, the manual sync still lands
  c = setChoice(c, ids.mix, "hold", 1);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 2, which: "mute" } });
  c = pulse(lp, c, ids.keys);
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 1], "hold on: the sync event did nothing");
  assert.equal(state(lp, ids.mix).hold, true);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "gates")[2], 0, "Sync landed it");
  assert.equal(state(lp, ids.mix).hold, true, "hold is still on");
  // a second press before it lands presses the other value (the blinking stops and nothing changes)
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 2, which: "mute" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 2, which: "mute" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedMute, [0, 0, 0], "pressed twice: back to what it shows");
  assert.equal(list(lp, ids.mix, "gates")[2], 0, "the mute stays as it was");
});

test("Mix applies sync levels and pans in the same pass and retains writes until the chain catches up", () => {
  let { c, lp, ids } = rig();
  c = setConn(c, ids.mix, { slot: "sync 1" }, { module: ids.keys, out: "gate" });
  c = setChoice(c, ids.mix, "volume", 1);
  c = storeSlot(c, ids.mix, 0, { mute: [true], solo: [] }, [40, 100, 100], [20, 64, 64], true);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 0 } });
  frame(lp, c);
  assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(100));
  const high = setKey(c, ids.keys, "held", 60, 100);
  frame(lp, high);
  assert.equal(list(lp, ids.mix, "gates")[0], 0);
  assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(40));
  assert.equal(list(lp, ids.mix, "pans")[0], signalOfPan(20));
  for (let i = 0; i < 4; i++) frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).took.find((w) => w.voice === 0), { voice: 0, level: 40, pan: 20 });
  c = setKnob(setKnob(c, ids.mix, "level 1", 40), ids.mix, "pan 1", 20);
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).took, []);
  frame(lp, setKnob(c, ids.mix, "level 1", 55));
  assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(55));
});

test("Mix ignores removed voices in its solo bank and resets their controls on reuse", () => {
  let { c, lp, ids } = rig();
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "solo" } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  c = removeVoice(c, ids.mix, 1);
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 0, 16383]);
  assert.equal(list(lp, ids.mix, "volumes")[1], 0);
  assert.equal(list(lp, ids.mix, "pans")[1], 0);
  assert.equal(list(lp, ids.mix, "solos")[1], 0);
  frame(lp, addVoice(c, ids.mix));
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383]);
  assert.equal(list(lp, ids.mix, "volumes")[1], signalOfLevel(100));
});

test("a rise on a Mix channel cable arms its button once and Sync commits it", () => {
  let { c, lp, ids } = rig();
  c = setConn(setConn(c, ids.mix, { slot: "mute 1" }, { module: ids.keys, out: "gate" }), ids.mix, { slot: "solo 2" }, { module: ids.keys, out: "gate" });
  frame(lp, c);
  c = setKey(c, ids.keys, "held", 60, 100);
  frame(lp, c);
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).armedMute, [1, 0, 0]);
  assert.deepEqual(state(lp, ids.mix).armedSolo, [0, 1, 0]);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383]);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(list(lp, ids.mix, "gates"), [0, 16383, 0]);
});

test("a newer volume-off load replaces pending levels and pans from an older load", () => {
  let { c, lp, ids } = rig();
  c = setChoice(c, ids.mix, "volume", 1);
  c = storeSlot(c, ids.mix, 0, { mute: [true], solo: [] }, [40, 50, 60], [10, 20, 30], true);
  c = storeSlot(c, ids.mix, 1, { mute: [false, true], solo: [] }, [60, 70, 80], [30, 40, 50], true);
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 0 } });
  c = setChoice(c, ids.mix, "volume", 0);
  // (the Mix reads its settings when it is evaluated: the choice was changed)
  frame(lp, c);
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 1 } });
  lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).took, []);
  assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 0, 16383]);
  assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(100));
});

test("Mix stores defaults as empty, while volume-off stores preserve a slot’s levels and pans", () => {
  let { c, ids } = rig();
  const bank = { mute: [], solo: [] };
  c = storeSlot(c, ids.mix, 3, bank, [85], [34], true);
  c = storeSlot(c, ids.mix, 3, bank, [], [], false);
  assert.equal(slotFilled(moduleOf(c, ids.mix), 3), true);
  c = storeSlot(c, ids.mix, 3, bank, [], [], true);
  assert.equal(slotFilled(moduleOf(c, ids.mix), 3), false);
  assert.equal(moduleOf(c, ids.mix).memory?.[3], null);
});

test("Mix loads an unstored slot at sync and honors the volume switch", () => {
  for (const volume of [0, 1]) {
    let { c, lp, ids } = rig();
    c = setChoice(setKnob(setKnob(c, ids.mix, "level 1", 30), ids.mix, "pan 1", 20), ids.mix, "volume", volume);
    frame(lp, c);
    lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 0, which: "mute" } });
    lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "press", voice: 1, which: "solo" } });
    lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
    lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "load", slot: 15 } });
    frame(lp, c);
    assert.equal(state(lp, ids.mix).filled[15], false);
    assert.deepEqual(state(lp, ids.mix).armedMute, [-1, 0, 0]);
    assert.deepEqual(state(lp, ids.mix).armedSolo, [0, -1, 0]);
    assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(30));
    lp.nodeCommand(ids.mix, { op: "own", cmd: { op: "sync" } });
    frame(lp, c);
    assert.deepEqual(list(lp, ids.mix, "gates"), [16383, 16383, 16383]);
    assert.equal(list(lp, ids.mix, "volumes")[0], signalOfLevel(volume ? 100 : 30));
    assert.equal(list(lp, ids.mix, "pans")[0], signalOfPan(volume ? 64 : 20));
  }
});

test("Mix normalizes legacy stored defaults to empty when loading a project", () => {
  let { c, lp, ids } = rig();
  const saved = c.modules.find((m) => m.id === ids.mix)!;
  saved.memory = [
    { knobs: {}, choices: {}, tables: { mute: [0], solo: [0], levels: [100], pans: [64] } },
    { knobs: {}, choices: {}, tables: { mute: [1] } },
  ];
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.equal(moduleOf(c, ids.mix).memory?.[0], null);
  assert.equal(slotFilled(moduleOf(c, ids.mix), 1), true);
  frame(lp, c);
  assert.deepEqual(state(lp, ids.mix).filled.slice(0, 2), [false, true]);
  assert.deepEqual(state(lp, ids.mix).ghost, slotData([], [], [], [], 3));
});

test("copy slot and paste slot of a Mix: the slot into another slot or another Mix; a default slot pasted empties it", async () => {
  const { copyMixSlot, pasteMixSlot } = await import("../../src/modules/mix/ops.ts");
  let c: Chain = addModule(addModule({ ...emptyChain(), track: "T" }, "mix", 0), "mix", 1);
  const [a, b] = c.modules.map((m) => m.id);
  const voices = voiceCountOf(c.modules[0]);
  const mute = Array.from({ length: voices }, (_x, i) => i === 1);
  const solo = Array.from({ length: voices }, () => false);
  c = storeSlot(c, a, 2, { mute, solo }, levelsOf(c.modules[0]), pansOf(c.modules[0]));
  const copied = copyMixSlot(c.modules[0], 2);
  c = pasteMixSlot(c, a, 5, copied);
  assert.deepEqual(slotOf(c.modules[0], 5), slotOf(c.modules[0], 2), "into another slot");
  c = pasteMixSlot(c, b, 0, copied);
  assert.deepEqual(slotOf(c.modules[1], 0).mute, slotOf(c.modules[0], 2).mute, "into another Mix");
  c = pasteMixSlot(c, a, 2, copyMixSlot(c.modules[0], 7));
  assert.equal(slotFilled(c.modules[0], 2), false, "an empty slot pasted: empty");
});
