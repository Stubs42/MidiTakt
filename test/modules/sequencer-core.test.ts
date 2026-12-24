// The Sequencer's slot switch, lead and tail (pure). A pass of 8 advances, one lane unless named, low 0.

import { test } from "node:test";
import assert from "node:assert/strict";
import { IGNORE, IMMEDIATE, LOOP_END, loadNow, newSwitch, request, stepEdges, moveSwitch, edgeCells, restartSwitch, mergeCell, type LaneEdges, type EdgeStep, type SwitchState } from "../../src/modules/sequencer/core.ts";

const SPAN = 8;
const lane = (over: Partial<LaneEdges> = {}): LaneEdges => ({ lead: [], tail: [], leadLen: 0, tailLen: 0, takeLead: true, takeTail: true, low: 0, ...over });
/** slot → lanes; a slot not named has empty lanes */
const book = (slots: Record<number, LaneEdges[]>, lanes = 1) => (slot: number): LaneEdges[] => slots[slot] ?? Array.from({ length: lanes }, () => lane());

const step = (index: number, over: Partial<EdgeStep> = {}): EdgeStep => ({ index, span: SPAN, moved: true, passStart: index === 0, reset: false, jumped: false, jumpedToStart: false, wholeRange: true, ...over });

/** Play the steps of a pass from index `from` to `to` (inclusive), giving the cells of each step; `before(i)` runs before step i. */
function run(s: SwitchState, edges: (slot: number) => LaneEdges[], from: number, to: number, before?: (i: number) => void, over: Partial<EdgeStep> = {}) {
  const out: { landed: number | null; cells: (number | null)[] }[] = [];
  for (let i = from; i <= to; i++) {
    before?.(i);
    out.push(stepEdges(s, step(i % SPAN, over), edges));
  }
  return out;
}

test("loop end: a pending slot lands at the pass start", () => {
  const s = newSwitch(0);
  const e = book({});
  run(s, e, 0, 2);
  assert.equal(request(s, 3, LOOP_END, "mem"), "pending");
  const r = run(s, e, 3, 8);
  assert.equal(r.at(-1)!.landed, 3);
  assert.equal(s.playing, 3);
  assert.equal(r.slice(0, -1).every((x) => x.landed === null), true);
});

test("ignore: mem only names the slot, a load lands at the loop end", () => {
  const s = newSwitch(0);
  const e = book({});
  run(s, e, 0, 1);
  assert.equal(request(s, 2, IGNORE, "mem"), "ignored");
  assert.equal(s.pending, null);
  assert.equal(request(s, 2, IGNORE, "load"), "pending");
  assert.equal(run(s, e, 2, 8).at(-1)!.landed, 2);
});

test("immediate: lands now, no lead and no tail", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 600], tailLen: 2 })], 1: [lane({ lead: [700], leadLen: 1 })] });
  run(s, e, 0, 3);
  assert.equal(request(s, 1, IMMEDIATE, "mem"), "now");
  assert.equal(s.playing, 1);
  const r = run(s, e, 4, 9);
  assert.deepEqual(r.map((x) => x.cells[0]), [null, null, null, null, null, null]);
});

test("a tail of 2 plays over the first two steps of the new slot; low cells let the loop through", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 0, 900], tailLen: 2 })] });
  run(s, e, 0, 7, (i) => { if (i === 2) request(s, 1, LOOP_END, "mem"); });
  const r = run(s, e, 8, 11);
  assert.deepEqual(r.map((x) => x.cells[0]), [500, null, null, null], "the cell past tailLen does not play");
});

test("no tail when the new slot's lane has take tail off", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })], 1: [lane({ takeTail: false })] });
  run(s, e, 0, 7, (i) => { if (i === 3) request(s, 1, LOOP_END, "mem"); });
  assert.equal(run(s, e, 8, 8)[0].cells[0], null);
});

test("no tail after a jump into the pass", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 2);
  stepEdges(s, step(0, { jumped: true, passStart: false }), e);
  request(s, 1, LOOP_END, "mem");
  const r = run(s, e, 1, 8);
  assert.equal(r.at(-1)!.landed, 1);
  assert.equal(r.at(-1)!.cells[0], null);
});

test("a lead of 3 plays over the last three advances when the slot was pending before them", () => {
  const s = newSwitch(0);
  const e = book({ 1: [lane({ lead: [100, 0, 300], leadLen: 3 })] });
  const r = run(s, e, 0, 8, (i) => { if (i === 2) request(s, 1, LOOP_END, "mem"); });
  assert.deepEqual(r.map((x) => x.cells[0]), [null, null, null, null, null, 100, null, 300, null]);
});

test("a slot pending inside the lead window: no lead for that lane, a lane with lead 1 still plays it", () => {
  const s = newSwitch(0);
  const e = book({ 1: [lane({ lead: [100, 200, 300], leadLen: 3 }), lane({ lead: [800], leadLen: 1 })] }, 2);
  const r = run(s, e, 0, 8, (i) => { if (i === 6) request(s, 1, LOOP_END, "mem"); });
  assert.deepEqual(r.map((x) => x.cells[0]), [null, null, null, null, null, null, null, null, null]);
  assert.deepEqual(r.map((x) => x.cells[1]), [null, null, null, null, null, null, null, 800, null]);
  assert.equal(r.at(-1)!.landed, 1, "the switch still lands");
});

test("no lead when the playing slot's lane has take lead off", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ takeLead: false })], 1: [lane({ lead: [100], leadLen: 1 })] });
  const r = run(s, e, 0, 7, (i) => { if (i === 3) request(s, 1, LOOP_END, "mem"); });
  assert.equal(r[7].cells[0], null);
});

test("a lead stops when the pending slot changes", () => {
  const s = newSwitch(0);
  const e = book({ 1: [lane({ lead: [100, 200, 300], leadLen: 3 })], 2: [lane({ lead: [111, 222, 333], leadLen: 3 })] });
  const r = run(s, e, 0, 8, (i) => { if (i === 2) request(s, 1, LOOP_END, "mem"); if (i === 6) request(s, 2, LOOP_END, "mem"); });
  assert.deepEqual(r.slice(5).map((x) => x.cells[0]), [100, null, null, null]);
  assert.equal(r.at(-1)!.landed, 2);
});

test("short pass: where the next lead meets the last tail, the lead wins", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [10, 20, 30, 40, 50, 60, 70, 80], tailLen: 8 })], 2: [lane({ lead: [1, 2, 3], leadLen: 3 })] });
  run(s, e, 0, 7, (i) => { if (i === 3) request(s, 1, LOOP_END, "mem"); });
  const r = run(s, e, 8, 15, (i) => { if (i === 10) request(s, 2, LOOP_END, "mem"); });
  assert.deepEqual(r.map((x) => x.cells[0]), [10, 20, 30, 40, 50, 1, 2, 3]);
});

test("no lead and no tail when the range is not the whole sequence", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })], 1: [lane({ lead: [100], leadLen: 1 })] });
  const r = run(s, e, 0, 8, (i) => { if (i === 3) request(s, 1, LOOP_END, "mem"); }, { wholeRange: false });
  assert.deepEqual(r.map((x) => x.cells[0]), new Array(9).fill(null));
  assert.equal(r.at(-1)!.landed, 1);
});

test("a request of the playing slot is no switch, and takes back a pending one", () => {
  const s = newSwitch(0);
  run(s, book({}), 0, 1);
  assert.equal(request(s, 0, LOOP_END, "mem"), "ignored");
  request(s, 2, LOOP_END, "mem");
  assert.equal(request(s, 0, LOOP_END, "mem"), "ignored");
  assert.equal(s.pending, null);
});

test("a switch just after the 1 (before the first advance of the pass) lands at once, with the tail of the pass that ended", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 600], tailLen: 2 })] });
  run(s, e, 0, 8);
  assert.equal(request(s, 1, LOOP_END, "mem"), "now");
  assert.equal(s.playing, 1);
  assert.equal(stepEdges(s, step(0, { moved: false, passStart: false }), e).cells[0], 500, "the cell of the step that is on");
  assert.equal(run(s, e, 9, 9)[0].cells[0], 600);
});

test("after a reset: no tail, and the pass from the start is whole", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 3);
  stepEdges(s, step(0, { reset: true }), e);
  run(s, e, 1, 7, (i) => { if (i === 2) request(s, 1, LOOP_END, "mem"); });
  assert.equal(run(s, e, 8, 8)[0].cells[0], 500, "the first whole pass after a reset pushes its tail");
});

test("mergeCell: a cell wins, null lets the loop through", () => {
  assert.equal(mergeCell(42, null), 42);
  assert.equal(mergeCell(42, 7), 7);
});

test("a lead as long as the pass plays its last cells that fit (review I-2)", () => {
  const s = newSwitch(0);
  const e = book({ 1: [lane({ lead: [11, 12, 13, 14, 15, 16, 17, 18], leadLen: 8 })] });
  run(s, e, 0, 0);
  // (as the node does it: the head moves onto the second step, then the request, then the cells)
  moveSwitch(s, step(1));
  assert.equal(request(s, 1, LOOP_END, "mem"), "pending");
  const first = edgeCells(s, step(1), e).cells[0];
  const r = run(s, e, 2, 7);
  assert.deepEqual([first, ...r.map((x) => x.cells[0])], [12, 13, 14, 15, 16, 17, 18]);
});

test("a request after the head moved onto the 1 lands on the 1 with the tail, also in immediate (review I-1)", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 7);
  moveSwitch(s, step(0));
  assert.equal(request(s, 1, IMMEDIATE, "mem"), "now");
  assert.deepEqual(edgeCells(s, step(0), e).cells, [500]);
});

test("a request after the head left the 1 waits for the loop end (review I-1)", () => {
  const s = newSwitch(0);
  const e = book({});
  run(s, e, 0, 0);
  moveSwitch(s, step(1));
  assert.equal(request(s, 1, LOOP_END, "mem"), "pending");
});

test("a restart of the transport drops a tail and a lead that were going on (review I-3)", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 600], tailLen: 2 })] });
  run(s, e, 0, 6);
  request(s, 1, LOOP_END, "mem");
  run(s, e, 7, 8);
  assert.equal(s.tailFrom, 0);
  restartSwitch(s);
  assert.equal(s.playing, 1, "the slot that plays stays");
  assert.deepEqual(stepEdges(s, step(0, { moved: false, passStart: false }), e).cells, [null]);
});

// a song step sends `reset` and `load` together: the slot it leaves played its pass from the start, so its tail plays as at a loop end
const resetStep = (over: Partial<EdgeStep> = {}): EdgeStep => step(0, { reset: true, passStart: false, ...over });
const songStep = (s: SwitchState, e: (slot: number) => LaneEdges[], slot: number, over: Partial<EdgeStep> = {}) => {
  moveSwitch(s, resetStep(over));
  loadNow(s, slot);
  return edgeCells(s, resetStep(over), e).cells[0];
};

test("reset and load together after a whole pass: the tail of the slot it leaves plays", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 600], tailLen: 2 })] });
  run(s, e, 0, 7);
  assert.equal(songStep(s, e, 1), 500);
  assert.equal(s.playing, 1);
  assert.equal(run(s, e, 1, 1)[0].cells[0], 600);
});

test("reset and load together mid-pass: the pass was played from its start, its tail plays (as at a cue point)", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 4);
  assert.equal(songStep(s, e, 1), 500);
});

test("reset and load on a 1 that began a step before (the loop end came first): the tail stays", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 600], tailLen: 2 })] });
  run(s, e, 0, 8);
  // (the reset comes without a step: the head is on the 1 already)
  assert.equal(songStep(s, e, 1, { moved: false }), 500);
});

test("reset and load after a jump: the pass was not whole, no tail", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 2);
  stepEdges(s, step(5, { jumped: true }), e);
  run(s, e, 6, 7);
  assert.equal(songStep(s, e, 1), null);
});

test("a reset lands a pending slot with the tail of the slot it leaves", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 5, (i) => { if (i === 2) request(s, 1, LOOP_END, "mem"); });
  const r = stepEdges(s, resetStep(), e);
  assert.equal(r.landed, 1);
  assert.equal(r.cells[0], 500);
});

test("a transport start, then reset and load at once: nothing played before, no tail", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  run(s, e, 0, 7);
  restartSwitch(s);
  assert.equal(songStep(s, e, 1, { moved: false }), null);
});

test("with a countdown cue point the tail plays once: not again at the next pass of the new slot", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500], tailLen: 1 })] });
  // (slot 1 pending, lands when the countdown runs out at the pass start; then a pass of 8 with a countdown that does not run out)
  const cue = (rose: boolean, left: number) => ({ cue: { rose, left } });
  run(s, e, 0, 7);
  request(s, 1, LOOP_END, "mem");
  const landing = stepEdges(s, step(0, cue(true, 0)), e);
  assert.equal(landing.cells[0], 500, "the tail on the first step after the switch");
  request(s, 0, LOOP_END, "mem");
  const r = Array.from({ length: 9 }, (_x, k) => stepEdges(s, step((k + 1) % SPAN, cue(false, 20 - k)), e).cells[0]);
  assert.equal(r[7], null, "the next pass's first step: no tail");
  assert.ok(r.every((c) => c === null), JSON.stringify(r));
});

test("the cell a lane is on: the lead's while it plays (empty cells too), the tail's after the switch, none in the loop", () => {
  const s = newSwitch(0);
  const e = book({ 0: [lane({ tail: [500, 0], tailLen: 2 })], 1: [lane({ lead: [0, 700], leadLen: 2 })] });
  run(s, e, 0, 2);
  request(s, 1, LOOP_END, "mem");
  const at = Array.from({ length: 8 }, (_x, k) => { const ev = step((k + 3) % SPAN); moveSwitch(s, ev); return edgeCells(s, ev, e).at[0]; });
  assert.deepEqual(at.slice(0, 3), [null, null, null], "steps 4..6: the loop");
  assert.deepEqual(at.slice(3, 5), [{ edge: "lead", slot: 1, k: 0 }, { edge: "lead", slot: 1, k: 1 }], "the lead of slot 2 over the last two steps");
  assert.deepEqual(at.slice(5, 7), [{ edge: "tail", slot: 0, k: 0 }, { edge: "tail", slot: 0, k: 1 }], "the tail of slot 1 after the switch");
  assert.equal(at[7], null);
});
