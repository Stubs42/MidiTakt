// The `left` and `next` inputs: a song Sequencer's `next 0`
// drives a drum Sequencer's `next`, its `left` the drum's `left`, its `group 0` the drum's `mem`; the drum's switch lands when the song steps, its lead before, its tail after.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_LEGATO, CUE_RESTART, IGNORE } from "../../src/modules/sequencer/core.ts";
import { setEdgeCell, setEdgeLength } from "../../src/modules/sequencer/edges.ts";

type Got = Record<string, readonly number[]>;

/** A Sequencer of `len` steps whose inputs `step`, `next`, `left` (and `mem` when given) come from knobs; `slots` the values of lane 1 per slot (index), lane 2 empty. */
function seq(len: number, slots: number[][], set: (c: Chain, sq: string) => Chain = (c) => c) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 5; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 5);
  const [kStep, kNext, kLeft, kMem, kLoad, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "next" }, { module: kNext, out });
  c = setConn(c, sq, { slot: "left" }, { module: kLeft, out });
  c = setKnob(c, sq, "length", len);
  c = set(c, sq);
  const st = createState(2);
  st.lanes[0].steps = slots[0].slice();
  slots.forEach((v, k) => { st.memory[k] = [v.slice(), []]; st.filled[k] = true; });
  const runtimes = new Map<string, StageRuntime>();
  const run = (inp: { next?: number | null; mem?: number; left?: number | null; step?: boolean; load?: boolean }): { got: Got; pos: number; playing: number; lands: number } => {
    const values: Got = { [`${kStep}.${out}`]: inp.step === false ? [] : [16383], ...(inp.next === null ? {} : { [`${kNext}.${out}`]: [inp.next ?? 1] }), ...(inp.left === null ? {} : { [`${kLeft}.${out}`]: [inp.left ?? 0] }), ...(inp.mem === undefined ? {} : { [`${kMem}.${out}`]: [inp.mem] }), ...(inp.load === undefined ? {} : { [`${kLoad}.${out}`]: [inp.load ? 16383 : 0] }) };
    const got: Got = {};
    let chain = inp.left === null ? setConn(c, sq, { slot: "left" }, "none") : c;
    if (inp.next === null) chain = setConn(chain, sq, { slot: "next" }, "none");
    if (inp.mem !== undefined) chain = setConn(chain, sq, { slot: "mem" }, { module: kMem, out });
    if (inp.load !== undefined) chain = setConn(chain, sq, { slot: "load" }, { module: kLoad, out });
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(chain, 5).eval(ctx, writeTo((o, v) => { got[o] = [...v]; }));
    return { got, pos: (runtimes.get(sq)!.view!() as SequencerViewState).pos, playing: st.playing ?? 0, lands: (runtimes.get(sq) as unknown as { sw: { lands?: number } }).sw.lands ?? 0 };
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command, set: (f: (c: Chain, sq: string) => Chain) => { c = f(c, sq); } };
}

/** The song: 4 steps naming the drum slots 1, 2, 3, 1 (one lane), `div` song events per step. The drum: 8 steps, slot k plays 100·(k+1) + step; slot 2 has a lead of 2 and a tail. */
function songAndDrum(div: number, drumSet: (c: Chain, sq: string) => Chain = (c) => c, drumDiv = 1) {
  const song = seq(4, [[1, 2, 3, 1]], (c, sq) => setKnob(c, sq, "div", div));
  const drum = seq(8, [0, 1, 2].map((k) => Array.from({ length: 8 }, (_x, s) => 100 * (k + 1) + s)), (c, sq) => {
    let d = setChoice(c, sq, "slotchange", CUE_RESTART);
    if (drumDiv > 1) d = setKnob(d, sq, "div", drumDiv);
    d = setEdgeLength(setEdgeLength(d, sq, 0, "lead", 2), sq, 0, "tail", 1);
    d = setEdgeCell(setEdgeCell(d, sq, 0, "lead", 0, 51, 1), sq, 0, "lead", 1, 52, 1);
    d = setEdgeCell(d, sq, 0, "tail", 0, 61, 0);
    return drumSet(d, sq);
  });
  const tick = () => {
    const s = song.run({ left: null, next: null });
    return { song: s, drum: drum.run({ next: s.got["next 0"][0], mem: s.got["group 0"][0], left: s.got["left"][0] }) };
  };
  return { tick, song, drum };
}

test("song div 4 drives drum next: the drum switches on the event the song advances", () => {
  const r = songAndDrum(4);
  const t = Array.from({ length: 13 }, () => r.tick());
  // (the song steps at the events 0, 4, 8, 12 onto its steps 1, 2, 3, 4: slots 1, 2, 3, 1; the drum follows on the same events)
  const songStep = t.map((x) => x.song.pos);
  const drumSlot = t.map((x) => x.drum.playing);
  for (let k = 1; k < 13; k++) if (songStep[k] !== songStep[k - 1]) assert.equal(drumSlot[k], [0, 1, 2, 0][songStep[k]], `event ${k}: the drum lands with the song`);
  assert.deepEqual(drumSlot.slice(3, 6), [0, 1, 1]);
});

test("the lead plays when left comes down to its length; the tail of the old slot after the switch", () => {
  const r = songAndDrum(4);
  const lane1 = Array.from({ length: 6 }, () => r.tick().drum.got["group 0"][0]);
  // (events 2, 3: left 2, 1: slot 2's lead 51, 52; event 4: slot 2's step 1 — the tail of slot 1 has an empty first cell... slot 1's tail cell 61 sits on the new pass's first step)
  assert.deepEqual(lane1.slice(2, 4), [51, 52]);
  assert.equal(lane1[4], 61, "the tail of slot 1 on the first step after the switch");
  assert.equal(lane1[5], 201);
});

test("left 0 with a next change: the switch lands at once, no lead", () => {
  const r = seq(8, [[10, 11, 12, 13, 14, 15, 16, 17], [20, 21, 22, 23, 24, 25, 26, 27]], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 0 });
  r.run({ next: 1, left: 0 });
  const x = r.run({ next: 2, left: 0 });
  assert.equal(x.playing, 1);
  assert.deepEqual(x.got["group 0"], [20, 0], "restart: slot 2's first step at once");
});

test("0 < left < lead: the last left cells of the lead play", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => {
    let d = setChoice(c, sq, "slotchange", CUE_RESTART);
    d = setEdgeLength(d, sq, 0, "lead", 3);
    for (let k = 0; k < 3; k++) d = setEdgeCell(d, sq, 0, "lead", k, 51 + k, 1);
    return d;
  });
  r.run({ next: 1, left: 1 });
  const a = r.run({ next: 2, left: 2 });
  const b = r.run({ next: 2, left: 1 });
  const c = r.run({ next: 2, left: 3 });
  assert.deepEqual([a.got["group 0"][0], b.got["group 0"][0], c.got["group 0"][0]], [52, 53, 20]);
  assert.equal(c.playing, 1);
});

test("slot change ignore ignores a next change with left", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", IGNORE));
  r.run({ next: 1, left: 2 });
  r.run({ next: 2, left: 2 });
  r.run({ next: 2, left: 1 });
  assert.equal(r.run({ next: 2, left: 4 }).playing, 0);
});

test("a right-click cue with left patched uses cue at (the loop end)", () => {
  const r = seq(4, [Array(4).fill(10), Array(4).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 3 });
  r.command({ op: "queue", slot: 1, at: "loopEnd" });
  const p = [2, 1, 4, 3, 2].map((l) => r.run({ next: 1, left: l }).playing);
  // (the left values jump up at the second evaluation: no switch there; the loop end after step 4)
  assert.deepEqual(p, [0, 0, 0, 1, 1]);
});

test("next naming the slot that plays: nothing switches, the pattern runs on (a pattern longer than the song step is not cut)", () => {
  const r = seq(8, [Array.from({ length: 8 }, (_x, k) => 10 + k)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  const pos = [4, 3, 2, 1, 4, 3].map((l) => r.run({ next: 1, left: l }).pos);
  assert.deepEqual(pos, [0, 1, 2, 3, 4, 5]);
});

test("next back to the slot that plays takes the armed switch back: no switch, the pattern runs on", () => {
  const r = seq(8, [Array.from({ length: 8 }, (_x, k) => 10 + k), Array.from({ length: 8 }, (_x, k) => 20 + k)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 4 });
  r.run({ next: 2, left: 3 });
  r.run({ next: 1, left: 2 });
  r.run({ next: 1, left: 1 });
  const b = r.run({ next: 1, left: 4 });
  assert.equal(b.playing, 0);
  assert.equal(b.pos, 4);
});

test("with next patched, mem naming another slot lands it at once (a song's goto or start)", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20), Array(8).fill(30)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  // (the first number on mem names what plays now: slot 3 at once)
  assert.equal(r.run({ next: 1, mem: 3, left: 4 }).playing, 2);
  assert.equal(r.run({ next: 1, mem: 3, left: 3 }).playing, 2, "next 1 is armed, not played");
  assert.equal(r.run({ next: 1, mem: 2, left: 2 }).playing, 1, "mem 2: at once");
});

test("the song stepping: the slot next armed lands once, mem naming it then changes nothing more", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, mem: 1, left: 2 });
  r.run({ next: 2, mem: 1, left: 1 });
  const before = r.run({ next: 2, mem: 1, left: 1, step: false }).lands;
  const x = r.run({ next: 1, mem: 2, left: 2 });
  assert.equal(x.playing, 1);
  assert.equal(x.lands, before + 1, "one landing");
  assert.equal(x.pos, 0);
});

test("slot change ignore ignores mem with next patched too", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", IGNORE));
  r.run({ next: 1, mem: 1, left: 2 });
  assert.equal(r.run({ next: 1, mem: 2, left: 1 }).playing, 0);
});

test("left without next: a mem change is no countdown, it waits for cue at (the loop end)", () => {
  const r = seq(4, [Array(4).fill(10), Array(4).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  const p = [[1, 4], [2, 3], [2, 2], [2, 1], [2, 4], [2, 3]].map(([m, l]) => r.run({ next: null, mem: m, left: l }).playing);
  // (left runs out at the 5th evaluation; the loop end comes after step 4: the 5th evaluation is step 1 of the next pass)
  assert.deepEqual(p, [0, 0, 0, 0, 1, 1]);
});

test("drum div 2 on the song's clock: left counts song events, the lead takes the drum's steps (left 4 is 2 drum steps)", () => {
  const r = seq(16, [Array(16).fill(10), Array(16).fill(20)], (c, sq) => {
    let d = setKnob(setChoice(c, sq, "slotchange", CUE_RESTART), sq, "div", 2);
    d = setEdgeLength(d, sq, 0, "lead", 2);
    return setEdgeCell(setEdgeCell(d, sq, 0, "lead", 0, 51, 1), sq, 0, "lead", 1, 52, 1);
  });
  r.run({ next: 1, left: 9 });
  const got: Record<number, number> = {};
  for (let l = 8; l >= 1; l--) got[l] = r.run({ next: 2, left: l }).got["group 0"][0];
  const landed = r.run({ next: 2, left: 8 });
  assert.equal(got[5], 10, "3 drum steps left: no lead yet");
  assert.equal(got[3], 51, "2 drum steps left");
  assert.equal(got[1], 52, "1 drum step left");
  assert.equal(landed.playing, 1);
});

test("an evaluation without a step event (a gated lane's dip, a knob) does not land an armed switch (review)", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 4 });
  r.run({ next: 2, left: 3 });
  assert.equal(r.run({ next: 2, left: 3, step: false }).playing, 0, "no step: nothing ran out");
  assert.equal(r.run({ next: 2, left: 2 }).playing, 0);
  assert.equal(r.run({ next: 2, left: 1 }).playing, 0);
  assert.equal(r.run({ next: 2, left: 4 }).playing, 1, "the song stepped");
});

test("a frozen song (left held above 1) does not land the drum's switch (review)", () => {
  const r = seq(8, [Array(8).fill(10), Array(8).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 4 });
  r.run({ next: 2, left: 3 });
  assert.deepEqual([r.run({ next: 2, left: 3 }).playing, r.run({ next: 2, left: 3 }).playing], [0, 0]);
});

test("left corrected between step events (a song whose step length comes by a late cable) does not land the armed switch", () => {
  const r = seq(16, [Array(16).fill(10), Array(16).fill(20)], (c, sq) => setChoice(c, sq, "slotchange", CUE_RESTART));
  r.run({ next: 1, left: 2 });
  r.run({ next: 2, left: 1 });
  // (the song steps: slot 2 lands, next names slot 1; left reads 16 first, then 48 without a step event)
  assert.equal(r.run({ next: 1, left: 16 }).playing, 1, "slot 2 lands with the song's step");
  r.run({ next: 1, left: 48, step: false });
  const x = r.run({ next: 1, left: 47 });
  assert.equal(x.playing, 1, "47 after 48: the song did not step, slot 1 stays armed");
});

test("next changing with slot change ignore does not take the tail from a load in the same step", () => {
  const r = seq(4, [[10, 11, 12, 13], [20, 21, 22, 23]], (c, sq) => setEdgeCell(setEdgeLength(setChoice(c, sq, "slotchange", IGNORE), sq, 0, "tail", 1), sq, 0, "tail", 0, 61, 1));
  // (slot 2 plays a whole pass; the song steps: load lands slot 1 from mem, next names 2 again)
  r.run({ next: 1, mem: 2, left: 4, load: true });
  for (const l of [3, 2, 1, 4, 3, 2, 1]) r.run({ next: 1, mem: 2, left: l, load: false });
  const x = r.run({ next: 2, mem: 1, left: 4, load: true });
  assert.equal(x.playing, 0);
  assert.equal(x.got["group 0"][0], 61, "slot 2's tail on the first step of slot 1");
});
