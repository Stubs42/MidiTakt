// A Sequencer's memory slots keep its loop settings: the module's length, from, to and play, and each lane's length, loop and loop steps.
// The slot that plays plays its settings; the editor's play while it holds the playing slot; an edit off the playing slot goes into the slot it shows.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState, load, store } from "../../src/modules/turing/core.ts";
import type { SlotSettings, TuringState } from "../../src/modules/turing/core.ts";
import { turingSavedOf, turingStateOf } from "../../src/modules/turing/saved.ts";
import { checkTurings } from "../../src/ui/project.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { sameSettings, settingsInto, settingsOf } from "../../src/modules/sequencer/slotsettings.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { copySlot, pasteSlot } from "../../src/modules/turing/transfer.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;
const S = (length: number, from = 1, to = 0, lanes: SlotSettings["lanes"] = [{ length: 0, loop: 0, from: 0, to: 0, mode: 0 }, { length: 0, loop: 0, from: 0, to: 0, mode: 0 }]): SlotSettings =>
  ({ length, from, to, play: 0, lengthMode: 0, lanes });

test("a store keeps the settings with the steps; a load hands them to the editor and counts", () => {
  const st = createState(2);
  store(st, 3, 0, undefined, S(5, 2, 4));
  assert.deepEqual(st.memSettings[3], S(5, 2, 4));
  const before = st.settingsTaken ?? 0;
  load(st, 3);
  assert.deepEqual(st.editorSettings, S(5, 2, 4));
  assert.equal(st.settingsTaken, before + 1);
  load(st, 4);
  assert.equal(st.editorSettings, null, "a slot without settings: the knobs");
});

test("the settings are saved with the loops and come back", () => {
  const st = createState(2);
  store(st, 1, 0, undefined, S(7));
  const saved = turingSavedOf(st);
  assert.deepEqual(saved.memorySettings?.[1], S(7));
  assert.deepEqual(turingStateOf(saved, [0, 0]).memSettings[1], S(7));
  const checked = checkTurings({ seq: JSON.parse(JSON.stringify(saved)) });
  assert.deepEqual(checked.seq.memorySettings?.[1], S(7));
  assert.equal(turingSavedOf(createState(2)).memorySettings, undefined, "none stored: left out");
});

test("the editor's settings from a module, into a module, compared", () => {
  let c = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const id = c.modules[0].id;
  c = setKnob(setKnob(setKnob(c, id, "length", 8), id, "from", 2), id, "to", 6);
  c = setTuringTable(setTuringTable(c, id, "freeloop", 1, 1), id, "loopto", 1, 3);
  const s = settingsOf(c.modules[0]);
  assert.equal(s.length, 8);
  assert.equal(s.from, 2);
  assert.equal(s.to, 6);
  assert.deepEqual(s.lanes[1], { length: 0, loop: 1, from: 0, to: 3, mode: 0, locks: 0 });
  const back = settingsInto({ ...addModule(emptyChain(), "sequencer", 0), track: "T" }, id, s);
  assert.ok(sameSettings(settingsOf(back.modules[0]), s));
  assert.ok(!sameSettings(s, { ...s, to: 5 }));
});

/** A Sequencer with a main loop of 4 (lanes of the module's length), knobs modules for step and mem; slot 1 and slot 2 stored with their settings; `edit` changes the chain. */
function rig() {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 2; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 2);
  const [kStep, kMem, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setKnob(c, sq, "length", 4);
  // a new number on `mem` lands at the main loop's end
  c = setChoice(c, sq, "slotchange", 2);
  const st: TuringState = createState(2);
  store(st, 0, 0, undefined, S(4));
  store(st, 1, 0, undefined, S(6, 3, 5));
  st.active = 0;
  st.playing = 0;
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  let changed = 0;
  const run = (): void => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [H], [`${kMem}.${out}`]: [mem] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, settingsChanged: () => { changed++; }, setPlaying: (slot: number) => { st.playing = slot; } })) };
    sequencerNode(c, 2).eval(ctx, writeTo(() => undefined));
  };
  const view = (): SequencerViewState => runtimes.get(sq)!.view!() as SequencerViewState;
  /** The step the head is on at each of `n` steps. */
  const play = (n: number): number[] => Array.from({ length: n }, () => { run(); return view().pos; });
  return { st, sq, play, view, mem: (n: number) => { mem = n; }, edit: (f: (c: Chain, id: string) => Chain) => { c = f(c, sq); }, changed: () => changed };
}

test("the slot that plays plays its settings: a new slot lands with its own loop", () => {
  const r = rig();
  assert.deepEqual(r.play(4), [0, 1, 2, 3]);
  r.mem(2);
  // the pass ends after step 4; slot 2 lands and plays its steps 3 to 5
  assert.deepEqual(r.play(6), [2, 3, 4, 2, 3, 4]);
  assert.deepEqual([r.view().lo, r.view().hi, r.view().len], [2, 4, 6]);
});

test("follow on: the editor holds the playing slot, its edits play (and count as changed)", () => {
  const r = rig();
  r.edit((c, id) => setChoice(c, id, "follow", 1));
  r.play(2);
  r.edit((c, id) => setKnob(c, id, "to", 2));
  assert.deepEqual(r.play(3), [0, 1, 0]);
  assert.equal(r.view().changed, true, "store would keep it, revert drop it");
  assert.deepEqual(r.st.memSettings[0], S(4), "not stored by itself");
});

test("follow off: an edit of the playing slot's loop stays in the edit buffer (changed); the slot plays on as stored", () => {
  const r = rig();
  r.play(2);
  r.edit((c, id) => setKnob(c, id, "to", 2));
  assert.deepEqual(r.play(3), [2, 3, 0]);
  assert.equal(r.view().changed, true);
  assert.deepEqual(r.st.memSettings[0], S(4));
});

test("follow off: an edit while the editor shows a slot that does not play stays in the edit buffer; the playing slot plays on", () => {
  const r = rig();
  r.play(1);
  r.st.active = 1;
  r.st.editorSettings = r.st.memSettings[1];
  r.edit((c, id) => setKnob(c, id, "from", 4));
  const before = r.changed();
  assert.deepEqual(r.play(4), [1, 2, 3, 0]);
  assert.equal(r.st.memSettings[1]?.from, 3, "not written into the slot");
  assert.equal(r.changed(), before);
  assert.equal(r.view().changed, true, "red against slot 2");
});

test("a slot stored without settings plays the knobs", () => {
  const r = rig();
  r.st.memSettings[1] = null;
  r.edit((c, id) => setKnob(c, id, "length", 3));
  r.mem(2);
  r.play(4);
  assert.equal(r.view().len, 3);
});

test("copy slot and paste slot carry the settings", () => {
  const c = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const st = createState(2);
  store(st, 2, 0, undefined, S(5, 2, 3));
  const copied = copySlot(c.modules[0], turingSavedOf(st), 2);
  assert.deepEqual(copied.settings, S(5, 2, 3));
  const { tapes } = pasteSlot(c, c.modules[0].id, 7, copied);
  assert.deepEqual(tapes.find((t) => t.op === "slotSettings"), { op: "slotSettings", slot: 7, settings: S(5, 2, 3) });
});

test("clear slot: the slot is as nobody stored into it — no steps, locks, masters, cells or loop settings", async () => {
  const { clearSlot } = await import("../../src/modules/turing/transfer.ts");
  let c = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const id = c.modules[0].id;
  c = { ...c, modules: c.modules.map((m) => ({ ...m, memory: Array.from({ length: 16 }, (_x, s) => (s === 4 ? { knobs: {}, choices: {}, tables: { lead: [1] } } : null)) })) };
  const { chain, tapes } = clearSlot(c, id, 4);
  assert.equal(chain.modules[0].memory?.[4], null, "the cells go");
  const lanes = tapes.filter((t) => t.op === "slotLane");
  assert.ok(lanes.length > 0 && lanes.every((t) => t.op === "slotLane" && t.slot === 4 && t.steps === null && t.locks === null && !("master" in t)));
  assert.deepEqual(tapes.find((t) => t.op === "slotSettings"), { op: "slotSettings", slot: 4, settings: null });
});

test("a slot is marked when its loop settings differ from a fresh Sequencer's, not when they are the same", async () => {
  const { slotMarked } = await import("../../src/modules/turing/core.ts");
  const st = createState(2);
  st.defaultSettings = S(16);
  store(st, 1, 0, undefined, S(16));
  assert.equal(slotMarked(st, 1), false, "low steps, default lengths");
  store(st, 2, 0, undefined, S(5));
  assert.equal(slotMarked(st, 2), true, "another length");
  assert.equal(st.filled[2], true, "the mark the page paints");
});

// a slot's settings keep the module's `length` button and each lane's own length mode too
test("the settings keep the length button and each lane's length mode", () => {
  let c = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const id = c.modules[0].id;
  c = setTuringTable(setTuringTable(setChoice(c, id, "lengthmode", 1), id, "length", 1, 12), id, "lengthMode", 1, 1);
  const s = settingsOf(c.modules[0]);
  assert.equal(s.lengthMode, 1);
  assert.equal(s.lanes[1].mode, 1);
  const fresh = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const back = settingsInto(fresh, fresh.modules[0].id, s).modules[0];
  assert.equal(back.choices?.find((x) => x.id === "lengthmode")?.value, 1);
  assert.equal(back.tables?.lengthMode?.[1], 1);
  assert.ok(!sameSettings(s, { ...s, lengthMode: 0 }));
  assert.ok(!sameSettings(s, { ...s, lanes: s.lanes.map((l, i) => (i === 1 ? { ...l, mode: 0 } : l)) }));
  assert.ok(sameSettings(S(4), { ...S(4), lengthMode: 0 }), "settings saved before: fixed");
});

// a slot with steps but no settings (stored before slots kept them) gets the module's settings once: a later change of the editor does not spread to it
test("a slot with steps but no settings takes the module's settings at the start; a later change of the knobs does not reach it", () => {
  const r = rig();
  r.st.memSettings[1] = null;
  r.st.memory[1] = [new Array<number>(128).fill(500), new Array<number>(128).fill(0)];
  r.play(1);
  assert.equal((r.st.memSettings[1] as SlotSettings | null)?.length, 4, "the module's settings, kept");
  r.edit((c, id) => setKnob(c, id, "length", 3));
  r.mem(2);
  r.play(8);
  assert.equal(r.view().len, 4);
});

test("step locks switched on for a lane whose slot holds no master: store is offered (changed)", async () => {
  const { setStepLocks } = await import("../../src/modules/turing/ops.ts");
  const r = rig();
  r.mem(1);
  r.play(1);
  assert.equal(r.view().changed, false, "as stored");
  r.edit((c, id) => setStepLocks(c, id, 0, true));
  r.play(1);
  assert.equal(r.view().changed, true, "the slot has no master for the lane: store would keep it");
});

test("a step-lock lane stored with its master: the page compares an unlocked step with the stored master (green), changed off; a new master: red, changed", async () => {
  const { setStepLocks } = await import("../../src/modules/turing/ops.ts");
  const r = rig();
  r.mem(1);
  r.edit((c, id) => setStepLocks(c, id, 0, true, 5000));
  r.play(1);
  // the store as the page asks it: the steps (hidden 0 here), no locks, the masters' own values
  store(r.st, 0, 0, [5000, 8192], S(4));
  r.play(1);
  assert.deepEqual(r.view().stored?.[0], [5000, 5000, 5000, 5000], "the slot plays its master on the unlocked steps");
  assert.equal(r.view().changed, false);
  // (the page colours the master cell green at the stored master)
  assert.deepEqual(r.view().storedMasters, [5000, 8192]);
  r.edit((c, id) => setKnob(c, id, "master 1", 6000));
  r.play(1);
  assert.equal(r.view().changed, true);
  assert.deepEqual(r.view().stored?.[0], [5000, 5000, 5000, 5000]);
});
