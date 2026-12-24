// The Sequencer's tape apart from its edit buffer: follow off edits offline (not heard, not written into the slot), follow on edits the tape
// (heard at once; write through also into the slot), a store into the slot that plays is heard when it is cued again, a rise on `load` lands at once with a reset.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState, load, store } from "../../src/modules/turing/core.ts";
import type { TuringState } from "../../src/modules/turing/core.ts";
import { sequencerNode, SequencerRuntime } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;

/** A Sequencer of length 4 clocked by a knob on `step`, with a knob on `load`; slot 1 stored with 1 2 3 4, slot 2 with 5 6 7 8; slot 1 plays and is in the editor. */
function rig(choices: Record<string, number> = {}) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 4; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 4);
  const [kStep, kLoad, kMem, kReset, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(setConn(c, sq, { slot: "step" }, { module: kStep, out }), sq, { slot: "load" }, { module: kLoad, out });
  c = setConn(c, sq, { slot: "reset" }, { module: kReset, out });
  c = setKnob(c, sq, "length", 4);
  for (const [id, v] of Object.entries(choices)) c = setChoice(c, sq, id, v);
  const st: TuringState = createState(2);
  st.lanes[0].steps = [5, 6, 7, 8, ...st.lanes[0].steps.slice(4)];
  store(st, 1, 0);
  st.lanes[0].steps = [1, 2, 3, 4, ...st.lanes[0].steps.slice(4)];
  store(st, 0, 0);
  st.playing = 0;
  const runtimes = new Map<string, StageRuntime>();
  let chain = c;
  let mem: number | null = null;
  let outs: Record<string, readonly number[]> = {};
  const tick = (opts: { step?: boolean; load?: boolean; reset?: boolean } = {}): SequencerViewState => {
    let cc = chain;
    if (mem !== null) cc = setConn(cc, sq, { slot: "mem" }, { module: kMem, out });
    const ctx: LiveContext = { stream: Stream.from({ [`${kStep}.${out}`]: [opts.step === false ? 0 : H], [`${kLoad}.${out}`]: [opts.load ? H : 0], [`${kMem}.${out}`]: [mem ?? 0], [`${kReset}.${out}`]: [opts.reset ? H : 0] }),
      runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; }, show: (s: number) => { load(st, s); } })) };
    outs = {};
    sequencerNode(cc, 4).eval(ctx, writeTo((o, v) => { outs[o] = [...v]; }));
    return runtimes.get(sq)!.view!() as SequencerViewState;
  };
  const rt = (): SequencerRuntime => runtimes.get(sq) as SequencerRuntime;
  return { st, tick, rt, landed: (): boolean => (outs["landed"]?.[0] ?? 0) > 0, setChoice: (id: string, v: number) => { chain = setChoice(chain, sq, id, v); }, setKnob: (id: string, v: number) => { chain = setKnob(chain, sq, id, v); }, setMem: (v: number) => { mem = v; } };
}

test("follow off: an edit of the slot that plays stays in the edit buffer, the head plays the slot as stored", () => {
  const r = rig();
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  const v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 2, 3, 4]);
  assert.equal(v.changed, true, "the edit is red");
  assert.deepEqual(r.st.memory[0]?.[0].slice(0, 4), [1, 2, 3, 4], "not written into the slot");
});

test("follow off: a store into the slot that plays does not touch the tape; it plays when the slot is cued again", () => {
  const r = rig();
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  store(r.st, 0, 0);
  let v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 2, 3, 4]);
  assert.equal(v.changed, false, "green after the store");
  r.rt().command({ op: "queue", slot: 0, at: "now" });
  v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 9, 3, 4]);
});

test("follow off: the edit buffer on another slot is compared with that slot; edits there are not written into it", () => {
  const r = rig();
  r.tick();
  load(r.st, 1);
  r.st.lanes[0].steps[0] = 1;
  const v = r.tick();
  assert.equal(v.changed, true);
  assert.deepEqual(v.stored?.[0].slice(0, 4), [5, 6, 7, 8]);
  assert.deepEqual(r.st.memory[1]?.[0].slice(0, 4), [5, 6, 7, 8]);
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 2, 3, 4], "slot 1 plays on");
});

test("follow on: an edit plays at once and is red; write through off keeps it out of the slot", () => {
  const r = rig({ follow: 1 });
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  const v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 9, 3, 4]);
  assert.equal(v.changed, true);
  assert.deepEqual(r.st.memory[0]?.[0].slice(0, 4), [1, 2, 3, 4]);
});

test("follow on to off: the tape plays the edits on until the next cue; the edit buffer keeps them red", () => {
  const r = rig({ follow: 1 });
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  r.tick();
  r.setChoice("follow", 0);
  const v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 9, 3, 4]);
  assert.equal(v.changed, true);
});

test("follow off to on: the editor shows the tape (what plays), not the slot as stored", () => {
  const r = rig();
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  store(r.st, 0, 0);
  r.tick();
  r.setChoice("follow", 1);
  const v = r.tick();
  assert.deepEqual(r.st.lanes[0].steps.slice(0, 4), [1, 2, 3, 4]);
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 2, 3, 4]);
});

test("a rise on load lands the slot on mem at once and keeps the head's place (a reset is the reset input's), whatever slot change says", () => {
  const r = rig({ slotchange: 2 });
  r.setMem(2);
  r.tick();
  r.tick();
  let v = r.tick();
  assert.equal(v.playing, 0);
  const pos = v.pos;
  assert.notEqual(pos, 0);
  v = r.tick({ step: false, load: true });
  assert.equal(v.playing, 1);
  assert.equal(v.pos, pos);
});

// the final review
test("follow on, an edit, then follow off and another slot shown before the next evaluation (a click): the tape keeps the edits", () => {
  const r = rig({ follow: 1 });
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  r.tick();
  r.setChoice("follow", 0);
  load(r.st, 1);
  const v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 9, 3, 4]);
});

test("follow on: the slot that plays cued again drops the temporary edits (the slot as stored)", () => {
  const r = rig({ follow: 1 });
  r.tick();
  r.st.lanes[0].steps[1] = 9;
  r.tick();
  r.rt().command({ op: "queue", slot: 0, at: "now" });
  const v = r.tick();
  assert.deepEqual(v.tapes[0].slice(0, 4), [1, 2, 3, 4]);
  assert.deepEqual(r.st.lanes[0].steps.slice(0, 4), [1, 2, 3, 4], "the editor shows it");
});

test("follow off: a slot nobody stored into plays the loop it had when it landed, not the editor's knobs", () => {
  const r = rig();
  r.st.playing = 2;
  r.st.active = 1;
  r.tick();
  const before = r.tick().len;
  assert.equal(before, 4);
  r.setKnob("length", 2);
  r.tick();
  assert.equal(r.tick().len, before);
});

// `landed`: an event when a slot lands, the slot that plays again too, and on a reset; a Change on `mem` misses a slot landing again
test("landed: an event when another slot lands, when the playing slot lands again, and on a reset; none otherwise", () => {
  const r = rig();
  r.tick();
  r.tick();
  assert.equal(r.landed(), false, "nothing lands");
  r.rt().command({ op: "queue", slot: 1, at: "now" });
  r.tick();
  assert.equal(r.landed(), true, "slot 2 landed");
  r.tick();
  assert.equal(r.landed(), false, "once");
  r.rt().command({ op: "queue", slot: 1, at: "now" });
  r.tick();
  assert.equal(r.landed(), true, "the slot that plays landed again");
  r.tick();
  r.tick({ step: false, reset: true });
  assert.equal(r.landed(), true, "a reset");
  r.tick();
  assert.equal(r.landed(), false);
});

test("landed: a slot cued for the loop end fires when it lands, not when it is cued", () => {
  const r = rig();
  r.tick();
  r.rt().command({ op: "queue", slot: 1, at: "loopEnd" });
  const fired: boolean[] = [];
  for (let k = 0; k < 4; k++) { const v = r.tick(); fired.push(r.landed() && v.playing === 1); }
  assert.deepEqual(fired.filter((x) => x).length, 1);
  assert.equal(r.landed(), true, "on the pass's first step");
});

test("landed: a Sequencer saved before it has the output after a load", () => {
  const old = JSON.parse(JSON.stringify(addModule({ ...emptyChain(), track: "T" }, "sequencer", 0)));
  old.modules[0].outputs = old.modules[0].outputs.filter((o: string) => o !== "landed");
  assert.ok(upgradeChain(old).modules[0].outputs.includes("landed"));
});

test("follow and write through on: the view is told the edits are in the slot (all green), off: not", () => {
  const on = rig({ follow: 1, writethrough: 1 });
  on.tick();
  on.st.lanes[0].steps[1] = 9;
  const v = on.tick();
  assert.equal(v.stored, null);
  assert.equal(v.through, true);
  const off = rig({ follow: 1 });
  off.tick();
  assert.equal(off.tick().through, false);
});
