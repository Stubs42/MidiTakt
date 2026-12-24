// A Sequencer slot keeps whether each lane has step locks: a load puts it into the lane, a slot nobody stored into has none, and a slot that plays plays with its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState, load, sameSettings, store } from "../../src/modules/turing/core.ts";
import type { SlotSettings, TuringState } from "../../src/modules/turing/core.ts";
import { settingsInto, settingsOf } from "../../src/modules/sequencer/slotsettings.ts";
import { setStepLocks, setTuringTable } from "../../src/modules/turing/ops.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;
const S = (locks: number[]): SlotSettings => ({ length: 4, from: 1, to: 0, play: 0, lengthMode: 0, lanes: locks.map((l) => ({ length: 0, loop: 0, from: 0, to: 0, mode: 0, locks: l })) });

test("the settings keep each lane's step locks; a load puts them in (off: auto lock off too)", () => {
  let c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const id = c.modules[0].id;
  c = setTuringTable(setStepLocks(c, id, 0, true, 100), id, "autolock", 0, 1);
  assert.equal(settingsOf(c.modules[0]).lanes[0].locks, 1);
  assert.equal(settingsOf(c.modules[0]).lanes[1].locks, 0);
  const off = settingsInto(c, id, S([0, 1]));
  assert.equal(off.modules[0].tables?.steplocks?.[0], 0);
  assert.equal(off.modules[0].tables?.autolock?.[0], 0);
  assert.equal(off.modules[0].tables?.steplocks?.[1], 1);
  // (settings stored by an older version know no locks: the lane keeps its own)
  const old = S([0, 0]);
  old.lanes.forEach((l) => { delete l.locks; });
  assert.equal(settingsInto(c, id, old).modules[0].tables?.steplocks?.[0], 1);
});

test("settings that differ only in a lane's step locks are not the same; one side without them is", () => {
  assert.equal(sameSettings(S([1, 0]), S([0, 0])), false);
  const old = S([0, 0]);
  old.lanes.forEach((l) => { delete l.locks; });
  assert.equal(sameSettings(S([1, 0]), old), true);
});

test("a load of a slot nobody stored into says so (the page switches the lanes' step locks off); a stored slot does not", () => {
  const st = createState(2);
  // (the node sets a fresh Sequencer's settings: a slot whose settings differ holds something)
  st.defaultSettings = S([0, 0]);
  store(st, 1, 0, undefined, S([1, 0]));
  load(st, 2);
  assert.equal(st.takenEmpty, true);
  load(st, 1);
  assert.equal(st.takenEmpty, false);
});

test("a load of a slot stored with nothing in it (only low steps, fresh settings) is empty too: no step locks", () => {
  const st = createState(2);
  st.defaultSettings = S([0, 0]);
  store(st, 3, 0, undefined, S([0, 0]));
  assert.equal(st.filled[3], false);
  load(st, 3);
  assert.equal(st.takenEmpty, true);
});

test("a slot that plays (not the editor's) plays with its own step locks: stored without, its steps as they are", () => {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 2; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 2);
  const [kStep, kMem, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(setConn(c, sq, { slot: "step" }, { module: kStep, out }), sq, { slot: "mem" }, { module: kMem, out });
  c = setChoice(setKnob(c, sq, "length", 4), sq, "slotchange", 1);
  c = setStepLocks(c, sq, 0, true, 5000);
  const st: TuringState = createState(2);
  st.lanes[0].steps = [7, 7, 7, 7, ...st.lanes[0].steps.slice(4)];
  store(st, 0, 0, [5000, 8192], S([1, 0]));
  st.lanes[0].steps = [1, 2, 3, 4, ...st.lanes[0].steps.slice(4)];
  store(st, 1, 0, [5000, 8192], S([0, 0]));
  st.lanes[0].steps = [7, 7, 7, 7, ...st.lanes[0].steps.slice(4)];
  st.active = 0;
  st.playing = 0;
  const runtimes = new Map<string, StageRuntime>();
  let view: SequencerViewState | undefined;
  for (const mem of [1, 2, 2]) {
    const ctx: LiveContext = { stream: Stream.from({ [`${kStep}.${out}`]: [H], [`${kMem}.${out}`]: [mem] }), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 2).eval(ctx, writeTo(() => undefined));
    view = runtimes.get(sq)!.view!() as SequencerViewState;
  }
  assert.equal(view?.playing, 1);
  assert.equal(st.active, 0, "the editor stays on slot 1 (follow off)");
  assert.deepEqual(view?.tapes[0].slice(0, 4), [1, 2, 3, 4]);
});

test("a project keeps a slot's step locks (a file without them loads without them)", async () => {
  const { turingSavedOf } = await import("../../src/modules/turing/saved.ts");
  const { checkTurings } = await import("../../src/ui/project.ts");
  const st = createState(2);
  store(st, 1, 0, undefined, S([1, 0]));
  const back = checkTurings({ seq: JSON.parse(JSON.stringify(turingSavedOf(st))) });
  assert.deepEqual(back.seq?.memorySettings?.[1]?.lanes.map((l) => l.locks), [1, 0]);
});
