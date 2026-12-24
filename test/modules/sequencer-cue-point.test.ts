// The switch's cue point: one cue point `{ rose, left }` for a sync, the `cue steps` grid and the `left` input;
// a legato switch plays the lead only on lanes it lands on their first step, and no tail; a cue restart of the playing slot restarts it; a newer slot takes over a lead that plays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CUE_LEGATO, CUE_RESTART, PLAY_NOW, newSwitch, request, stepEdges, type LaneEdges, type EdgeStep } from "../../src/modules/sequencer/core.ts";

const SPAN = 16;
const lane = (over: Partial<LaneEdges> = {}): LaneEdges => ({ lead: [], tail: [], leadLen: 0, tailLen: 0, takeLead: true, takeTail: true, low: 0, ...over });
const book = (slots: Record<number, LaneEdges[]>) => (slot: number): LaneEdges[] => slots[slot] ?? [lane(), lane()];
/** a step of the head with a cue point every 4 advances */
const step = (n: number, over: Partial<EdgeStep> = {}): EdgeStep => ({ index: n % SPAN, span: SPAN, moved: true, passStart: n % SPAN === 0, reset: false, jumped: false, jumpedToStart: false,
  wholeRange: true, cue: { rose: n % 4 === 0, left: 4 - (n % 4) }, ...over });

test("cue legato: a lane that lands off its first step plays no lead; a lane that lands on it does", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 101], leadLen: 2 }), lane({ lead: [200, 201], leadLen: 2 })] });
  const cells: (number | null)[][] = [];
  for (let n = 0; n <= 4; n++) {
    // (as in the node: a request comes after the head's move)
    cells.push(stepEdges(s, step(n, { landsOnFirst: [false, true] }), e).cells);
    if (n === 1) request(s, 2, CUE_LEGATO, "mem");
  }
  assert.deepEqual(cells.map((c) => c[0]), [null, null, null, null, null], "lane 1 lands elsewhere: no lead");
  assert.deepEqual(cells.map((c) => c[1]), [null, null, 200, 201, null], "lane 2 lands on its first step: its lead");
  assert.equal(s.playing, 2);
  assert.equal(s.tailFrom, null, "legato: no tail");
});

test("cue restart of the playing slot at a cue point restarts it there", () => {
  const s = newSwitch(1);
  stepEdges(s, step(1), book({}));
  assert.equal(request(s, 1, CUE_RESTART, "mem"), "pending");
  const r: boolean[] = [];
  for (let n = 2; n <= 4; n++) { stepEdges(s, step(n), book({})); r.push(s.restart); }
  assert.deepEqual(r, [false, false, true]);
  assert.equal(s.playing, 1);
});

test("cue legato or play now of the playing slot does nothing", () => {
  const s = newSwitch(1);
  stepEdges(s, step(1), book({}));
  assert.equal(request(s, 1, CUE_LEGATO, "mem"), "ignored");
  assert.equal(request(s, 1, PLAY_NOW, "mem"), "ignored");
  assert.equal(s.pending, null);
});

test("a cue restart of the playing slot at the loop end (no cue point) does nothing", () => {
  const s = newSwitch(1);
  stepEdges(s, step(1, { cue: undefined }), book({}));
  assert.equal(request(s, 1, CUE_RESTART, "mem"), "ignored");
});

test("a newer slot takes over a lead that plays, at the same point of the countdown", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 101, 102], leadLen: 3 })], 3: [lane({ lead: [300, 301, 302], leadLen: 3 })] });
  const cells: (number | null)[] = [];
  for (let n = 0; n <= 4; n++) {
    cells.push(stepEdges(s, step(n), e).cells[0]);
    // (asked on the step the cue rose it would land at once: asked one later)
    if (n === 1) request(s, 2, CUE_RESTART, "mem");
    if (n === 2) request(s, 3, CUE_RESTART, "mem");
  }
  assert.deepEqual(cells, [null, null, 101, 302, null], "slot 2's lead at left 2, slot 3's at left 1");
  assert.equal(s.playing, 3);
});

test("a cue asked when fewer advances are left than the lead: its last cells play", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 101, 102], leadLen: 3 })] });
  const cells: (number | null)[] = [];
  for (let n = 0; n <= 4; n++) {
    cells.push(stepEdges(s, step(n), e).cells[0]);
    if (n === 1) request(s, 2, CUE_RESTART, "mem");
  }
  assert.deepEqual(cells, [null, null, 101, 102, null]);
});

test("the page cueing the playing slot (a load) takes the waiting one back, also at a cue point (review)", () => {
  const s = newSwitch(1);
  stepEdges(s, step(1), book({}));
  request(s, 2, CUE_RESTART, "load");
  assert.equal(s.pending, 2);
  assert.equal(request(s, 1, CUE_RESTART, "load"), "ignored");
  assert.equal(s.pending, null);
});

test("a newer cue legato that takes over a lead drops it on the lanes it does not land on their first step (review)", () => {
  const s = newSwitch(0);
  const e = book({ 2: [lane({ lead: [100, 101, 102], leadLen: 3 }), lane({ lead: [200, 201, 202], leadLen: 3 })], 3: [lane({ lead: [300, 301, 302], leadLen: 3 }), lane({ lead: [400, 401, 402], leadLen: 3 })] });
  const cells: (number | null)[][] = [];
  for (let n = 0; n <= 3; n++) {
    cells.push(stepEdges(s, step(n, { landsOnFirst: [false, true] }), e).cells);
    if (n === 1) request(s, 2, CUE_RESTART, "mem");
    if (n === 2) request(s, 3, CUE_LEGATO, "mem");
  }
  assert.deepEqual(cells.map((c) => c[0]), [null, null, 101, null], "lane 1: slot 3 lands it elsewhere, its lead stops");
  assert.deepEqual(cells.map((c) => c[1]), [null, null, 201, 402], "lane 2 lands on its first step: slot 3's lead takes over");
});

test("a cue restart of the playing slot while another slot's lead plays: that lead stops (review)", () => {
  const s = newSwitch(1);
  const e = book({ 2: [lane({ lead: [100, 101, 102], leadLen: 3 })] });
  const cells: (number | null)[] = [];
  for (let n = 0; n <= 3; n++) {
    cells.push(stepEdges(s, step(n), e).cells[0]);
    if (n === 1) request(s, 2, CUE_RESTART, "mem");
    if (n === 2) request(s, 1, CUE_RESTART, "mem");
  }
  assert.deepEqual(cells, [null, null, 101, null]);
});
