// Slot switching: play now (legato, at once), cue restart and cue legato at the cue point. The cue point is the
// loop end or a sync input; a sync is an event, its next rise is expected as many advances after the last as between the two before (the lead plays before it). A pass of 8 advances.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CUE_LEGATO, CUE_RESTART, PLAY_NOW, newSwitch, request, stepEdges, type LaneEdges, type EdgeStep, type SwitchState } from "../../src/modules/sequencer/core.ts";

const SPAN = 8;
const lane = (over: Partial<LaneEdges> = {}): LaneEdges => ({ lead: [], tail: [], leadLen: 0, tailLen: 0, takeLead: true, takeTail: true, low: 0, ...over });
const book = (slots: Record<number, LaneEdges[]>) => (slot: number): LaneEdges[] => slots[slot] ?? [lane()];
/** a step of the head with the sync of period 4 (rises on the advances 0, 4, 8, …: `left` advances until the next) */
const step = (n: number, over: Partial<EdgeStep> = {}): EdgeStep => ({ index: n % SPAN, span: SPAN, moved: true, passStart: n % SPAN === 0, reset: false, jumped: false, jumpedToStart: false,
  wholeRange: true, cue: { rose: n % 4 === 0, left: 4 - (n % 4) }, ...over });

function run(s: SwitchState, e: (slot: number) => LaneEdges[], from: number, to: number, before?: (n: number) => void) {
  const out: { landed: number | null; cells: (number | null)[]; restart: boolean }[] = [];
  for (let n = from; n <= to; n++) {
    before?.(n);
    const r = stepEdges(s, step(n), e);
    out.push({ ...r, restart: s.restart });
  }
  return out;
}

test("the operations keep the numbers of a saved project: ignore 0, play now 1 (immediate), cue restart 2 (loop end), cue legato 3", () => {
  assert.deepEqual([PLAY_NOW, CUE_RESTART, CUE_LEGATO], [1, 2, 3]);
});

test("cue restart at a sync: the slot is pending until the sync rises, then lands with a restart", () => {
  const s = newSwitch(0);
  const r = run(s, book({}), 0, 8, (n) => { if (n === 2) assert.equal(request(s, 2, CUE_RESTART, "mem"), "pending"); });
  assert.deepEqual(r.map((x) => x.landed), [null, null, null, null, 2, null, null, null, null], "the sync at advance 4, not the loop end");
  assert.equal(r[4].restart, true);
  assert.equal(s.playing, 2);
});

test("cue legato at a sync: lands at the sync without a restart", () => {
  const s = newSwitch(0);
  const r = run(s, book({}), 0, 5, (n) => { if (n === 2) request(s, 2, CUE_LEGATO, "mem"); });
  assert.equal(r[4].landed, 2);
  assert.equal(r[4].restart, false);
});

test("a loop end is no cue point while the cue point is a sync", () => {
  const s = newSwitch(0);
  const landed: (number | null)[] = [];
  for (let n = 0; n <= 10; n++) {
    if (n === 2) request(s, 2, CUE_RESTART, "mem");
    landed.push(stepEdges(s, step(n, { cue: { rose: n === 0 || n === 10, left: 10 - n } }), book({})).landed);
  }
  assert.equal(landed.indexOf(2), 10, "not at the loop end (advance 8): at the sync");
});

test("a cue asked on the step the sync rose lands at once, with a restart", () => {
  const s = newSwitch(0);
  run(s, book({}), 0, 4);
  assert.equal(request(s, 2, CUE_RESTART, "mem"), "now");
  assert.equal(s.restart, true);
});

test("play now is legato: at once, no restart", () => {
  const s = newSwitch(0);
  run(s, book({}), 0, 1);
  assert.equal(request(s, 2, PLAY_NOW, "mem"), "now");
  assert.equal(s.restart, false);
});

test("the lead of the cued slot plays over the last advances before the sync", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 200], leadLen: 2 })] });
  const r = run(s, e, 0, 4, (n) => { if (n === 2) request(s, 2, CUE_RESTART, "mem"); });
  assert.deepEqual(r.map((x) => x.cells[0]), [null, null, 100, 200, null]);
});

test("a sync that is not known yet (no period): no lead, the switch still lands", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 200], leadLen: 2 })] });
  const cells: (number | null)[] = [];
  for (let n = 0; n <= 4; n++) {
    if (n === 2) request(s, 2, CUE_RESTART, "mem");
    cells.push(stepEdges(s, step(n, { cue: { rose: n === 4, left: null } }), e).cells[0]);
  }
  assert.deepEqual(cells, [null, null, null, null, null]);
  assert.equal(s.playing, 2);
});

// the node: `cue at` sync 1, a sync every 4 steps of the head; a loop of 8
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

function node(change: number) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 3; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 3);
  const [kStep, kMem, kSync, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kSync, out });
  c = setKnob(c, sq, "length", 8);
  c = setChoice(setChoice(c, sq, "slotchange", change), sq, "cueat", 2);
  const st = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  let n = 0;
  const run = (): number => {
    // (the sync rises with the head's steps 0, 4, 8, …: high on those, low between)
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [16383], [`${kMem}.${out}`]: [mem], [`${kSync}.${out}`]: [n % 4 === 0 ? 16383 : 0] };
    n++;
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 3).eval(ctx, writeTo(() => undefined));
    return (runtimes.get(sq)!.view!() as SequencerViewState).pos;
  };
  return { run, mem: (k: number) => { mem = k; }, st };
}

test("the node: cue restart lands on the sync's rise and the head starts the slot on its first step", () => {
  const r = node(CUE_RESTART);
  const pos: number[] = [];
  for (let k = 0; k < 14; k++) {
    if (k === 10) r.mem(2);
    pos.push(r.run());
  }
  // (the sync rises at the steps 0, 4, 8, 12; asked at 10, the slot lands at 12 on its first step)
  assert.deepEqual(pos.slice(8), [0, 1, 2, 3, 0, 1]);
  assert.equal(r.st.playing, 1);
});

test("the node: cue legato lands on the sync's rise; the head plays on", () => {
  const r = node(CUE_LEGATO);
  const pos: number[] = [];
  for (let k = 0; k < 16; k++) {
    if (k === 2) r.mem(2);
    pos.push(r.run());
  }
  assert.deepEqual(pos.slice(0, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(r.st.playing, 1);
});
