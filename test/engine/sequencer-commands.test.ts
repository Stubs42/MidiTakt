// The lane store of a Sequencer: `show` loads a slot into the editor without a load counted,
// a goto or a queue reaches the runtime of the module (`nodeCommand`), and an edit is written through into the slot that plays when follow and `write through` are on; else it stays in
// the edit buffer until stored.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath, type LiveRoute } from "../../src/platform/live.ts";
import { tick } from "../modules/drive.ts";
import type { TuringCommand } from "../../src/web/turingbridge.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { laneStore, loopSaves } from "../modules/loops-of.ts";
import { setChoice } from "../../src/ui/chain.ts";

/** A Sequencer (or a Sequence) on the live path; `through`: what its write through says (on: with follow on, where it acts). */
function rig(kind: "sequencer" | "sequence" = "sequencer", through: boolean | null = false) {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), kind, 1);
  c = setConn(c, kind, { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, kind, { slot: "step" }, { module: "midi-in", out: "gate" });
  c = setKnob(c, kind, "length", 4);
  if (through !== null) c = setChoice(c, kind, "writethrough", through ? 1 : 0);
  if (through) c = setChoice(c, kind, "follow", 1);
  const route: LiveRoute = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  // (the module is made at its first evaluation)
  live.frame(route);
  const store = () => laneStore(live, kind);
  const st = () => store().state;
  return { live, route, id: kind, store, st, cmd: (cmd: TuringCommand) => live.nodeCommand(kind, { op: "own", cmd: cmd }) };
}

test("show loads a slot into the editor and does not count as a load", () => {
  const r = rig();
  r.cmd({ op: "set", lane: 0, at: 0, value: 700 });
  r.cmd({ op: "store", slot: 2 });
  // (the editor back on the slot that plays, which is empty: an edit of slot 2 would be written through into it)
  r.cmd({ op: "show", slot: 0 });
  assert.equal(r.st().lanes[0].steps[0], 0);
  const loads = r.store().loads;
  r.cmd({ op: "show", slot: 2 });
  assert.equal(r.st().lanes[0].steps[0], 700);
  assert.equal(r.st().active, 2);
  assert.equal(r.store().loads, loads, "no load counted: the node does not switch");
});

test("nodeCommand reaches the runtime of the module: a goto lands at the next step", () => {
  const r = rig();
  r.live.handle(r.route, [0x90, 64, 100]);
  for (let i = 0; i < 3; i++) tick(r.live, r.route);
  const node = (): { pos?: number; goto?: number | null } | undefined => (r.live.stageView(r.id) as { node?: { pos?: number; goto?: number | null } } | undefined)?.node;
  assert.equal(node()?.pos, 3, "the head at the last step (every frame of this rig is a step)");
  r.live.nodeCommand(r.id, { op: "goto", pos: 1 });
  tick(r.live, r.route);
  assert.deepEqual([node()?.pos, node()?.goto], [1, null], "landed on 1 (not 0, where the head goes next by itself), no goto waits");
});

test("follow off: an edit of a shown slot that does not play stays in the edit buffer", () => {
  const r = rig("sequencer", null);
  r.store().setPlaying!(0);
  r.cmd({ op: "show", slot: 3 });
  r.cmd({ op: "set", lane: 0, at: 1, value: 1234 });
  assert.equal(r.st().lanes[0].steps[1], 1234);
  assert.notEqual(r.st().memory[3]?.[0]?.[1], 1234);
});

test("write through off: an edit of the playing slot stays in the editor", () => {
  const r = rig("sequencer", false);
  r.store().setPlaying!(0);
  r.cmd({ op: "set", lane: 0, at: 1, value: 1234 });
  assert.equal(r.st().lanes[0].steps[1], 1234);
  assert.notEqual(r.st().memory[0]?.[0]?.[1], 1234);
});

test("write through on: an edit of the playing slot lands in the slot too", () => {
  const r = rig("sequencer", true);
  r.store().setPlaying!(0);
  r.cmd({ op: "set", lane: 0, at: 1, value: 1234 });
  assert.equal(r.st().memory[0]?.[0]?.[1], 1234);
});

test("write through: a recording on the playing slot with write through on lands in the slot", () => {
  const r = rig("sequencer", true);
  r.store().setPlaying!(0);
  r.live.handle(r.route, [0x90, 64, 100]);
  r.live.nodeCommand(r.id, { op: "own", cmd: { op: "hold", action: "rec", on: true } });
  for (let i = 0; i < 24; i++) tick(r.live, r.route);
  r.live.nodeCommand(r.id, { op: "own", cmd: { op: "hold", action: "rec", on: false } });
  assert.ok(r.st().lanes[0].steps.slice(0, 4).some((v) => v === 64 << 7), "recorded into the editor");
  assert.deepEqual(r.st().memory[0]?.[0]?.slice(0, 4), r.st().lanes[0].steps.slice(0, 4), "and into the slot");
});

test("a module without write through (a Sequence) never writes through", () => {
  const r = rig("sequence", null);
  r.store().setPlaying?.(0);
  r.cmd({ op: "show", slot: 3 });
  r.cmd({ op: "set", lane: 0, at: 1, value: 1234 });
  assert.notEqual(r.st().memory[3]?.[0]?.[1], 1234);
});

// the final review
test("a paste or import into the slot the editor shows lands in the slot and in the editor (review C-1)", () => {
  const r = rig();
  r.store().setPlaying!(0);
  r.cmd({ op: "show", slot: 3 });
  r.cmd({ op: "slotLane", slot: 3, lane: 0, steps: [11, 22, 33] });
  assert.deepEqual(r.st().memory[3]?.[0]?.slice(0, 3), [11, 22, 33], "the slot");
  assert.deepEqual(r.st().lanes[0].steps.slice(0, 3), [11, 22, 33], "the editor that shows it");
});

test("steps without an edit write nothing through (review I-3)", () => {
  const r = rig("sequencer", true);
  r.live.handle(r.route, [0x90, 64, 100]);
  r.cmd({ op: "show", slot: 3 });
  for (let i = 0; i < 24; i++) tick(r.live, r.route);
  assert.equal(r.st().memory[3] ?? null, null, "slot 4 was only shown");
});

test("a follow move (the node's show) counts no masters load for the page (review I-4)", () => {
  const r = rig();
  r.cmd({ op: "slotLane", slot: 2, lane: 0, steps: [1, 2], master: 9000 });
  // (the count of masters loads the page watches: it puts them into the knobs, a step of the history)
  const loads = (): number => (r.live.stageView(r.id) as { loads?: number }).loads ?? 0;
  const before = loads();
  r.store().show!(2);
  assert.deepEqual(r.st().lanes[0].steps.slice(0, 2), [1, 2], "shown");
  assert.equal(loads(), before);
});

test("a restart (a snapshot put back, the server started again) plays the slot that played, not the one the editor shows", () => {
  const r = rig();
  r.live.handle(r.route, [0x90, 64, 100]);
  r.cmd({ op: "set", lane: 0, at: 0, value: 700 });
  r.cmd({ op: "store", slot: 1 });
  for (let i = 0; i < 3; i++) tick(r.live, r.route);
  r.cmd({ op: "show", slot: 1 });
  tick(r.live, r.route);
  const node = (live: LivePath) => (live.stageView(r.id) as { node?: { playing?: number } } | undefined)?.node;
  assert.equal(node(r.live)?.playing, 0, "slot 1 is only shown");
  const snap = JSON.parse(JSON.stringify(loopSaves(r.live, [r.id])));
  const again = new LivePath();
  again.restart(r.route);
  again.load(snap);
  again.handle(r.route, [0x90, 64, 100]);
  tick(again, r.route);
  assert.equal(node(again)?.playing, 0, "slot 0 still plays");
  assert.equal(laneStore(again, r.id).state.active, 1, "the editor still shows slot 1");
});

test("a switch of the playing slot is sent on to be saved (the lanes' revision changes)", () => {
  const r = rig();
  r.live.handle(r.route, [0x90, 64, 100]);
  for (let i = 0; i < 3; i++) tick(r.live, r.route);
  // (the editor on another slot: nothing else changes with the switch)
  r.cmd({ op: "show", slot: 5 });
  tick(r.live, r.route);
  const rev = r.live.savedRevOf(r.id);
  tick(r.live, r.route);
  assert.equal(r.live.savedRevOf(r.id), rev, "playing on: nothing to save");
  r.live.nodeCommand(r.id, { op: "queue", slot: 3, at: "now" });
  tick(r.live, r.route);
  assert.ok(r.live.savedRevOf(r.id) > rev, "the switch is saved");
  assert.equal(loopSaves(r.live, [r.id])[r.id].playing, 3);
});

test("the node says whether the editor differs from the playing slot it shows: a step, a lock; store and revert make it the same", () => {
  const r = rig();
  r.live.handle(r.route, [0x90, 64, 100]);
  for (let i = 0; i < 3; i++) tick(r.live, r.route);
  const changed = (): boolean | undefined => { tick(r.live, r.route); return (r.live.stageView(r.id) as { node?: { changed?: boolean } } | undefined)?.node?.changed; };
  assert.equal(changed(), false, "nothing edited");
  r.cmd({ op: "set", lane: 0, at: 1, value: 900 });
  assert.equal(changed(), true, "a step");
  r.cmd({ op: "store", slot: 0 });
  assert.equal(changed(), false, "stored");
  r.cmd({ op: "lock", lane: 0, at: 2, on: true });
  assert.equal(changed(), true, "a lock");
  r.cmd({ op: "show", slot: 0 });
  assert.equal(changed(), false, "reverted");
  r.cmd({ op: "set", lane: 0, at: 3, value: 900 });
  r.cmd({ op: "show", slot: 4 });
  assert.equal(changed(), false, "another slot: its edits go into it, nothing to keep");
});
