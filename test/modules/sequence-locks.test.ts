import { test } from "node:test";
import { handleOf } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { setScale } from "../../src/ui/chain.ts";
import { addLane, laneMiddle, moveLane, removeLane, setStepLocks, setTuringTable, stepsAverage } from "../../src/modules/turing/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { liveRouteOf } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { STEPS_MAX, createState, load, store } from "../../src/modules/turing/core.ts";
import { checkTurings } from "../../src/ui/project.ts";
import { parseLane, serializeLane } from "../../src/modules/turing/files.ts";
import { tick } from "./drive.ts";
import { loopView, loopSaves } from "./loops-of.ts";

const seq = (c: Chain) => c.modules.find((m) => m.type === "sequence")!;
const masters = (c: Chain) => seq(c).knobs.filter((k) => k.id.startsWith("master ")).map((k) => k.id);
const knob = (c: Chain, id: string) => seq(c).knobs.find((k) => k.id === id)!;

test("sequence locks: a new Sequence has master 1 and 2, + adds master 3; a Turing has none", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  assert.deepEqual(masters(c), ["master 1", "master 2"]);
  assert.deepEqual([knob(c, "master 1").min, knob(c, "master 1").max, knob(c, "master 1").connectable], [0, 16383, true]);
  c = addLane(c, seq(c).id);
  assert.deepEqual(masters(c), ["master 1", "master 2", "master 3"]);
  const t = addModule(emptyChain(), "turing", 0).modules[0];
  assert.equal(t.knobs.some((k) => k.id.startsWith("master ")), false);
  assert.equal(addLane({ ...emptyChain(), modules: [t] }, t.id).modules[0].knobs.some((k) => k.id.startsWith("master ")), false);
});

test("sequence locks: a removed lane takes its master away, the surviving masters keep their names, values, cables and scales", () => {
  let c = addModule(addModule(emptyChain(), "fader", 0), "sequence", 1);
  const id = seq(c).id;
  c = addLane(c, id);
  c = setKnob(c, id, "master 2", 1000);
  c = setConn(c, id, { knob: "master 2" }, { module: c.modules[0].id, out: c.modules[0].outputs[0] });
  c = setScale(c, id, "master 2", -0.5);
  c = setKnob(c, id, "master 3", 3000);
  c = removeLane(c, id, 0);
  assert.deepEqual(masters(c), ["master 2", "master 3"]);
  assert.equal(knob(c, "master 2").value, 1000);
  assert.deepEqual(knob(c, "master 2").conn, { module: c.modules[0].id, out: c.modules[0].outputs[0] });
  assert.equal(knob(c, "master 2").scale, -0.5);
  assert.equal(knob(c, "master 3").value, 3000);
});

test("sequence locks: a moved lane takes its master along", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  c = addLane(c, id);
  c = setKnob(c, id, "master 1", 111);
  c = setKnob(c, id, "master 3", 333);
  c = moveLane(c, id, 0, 2);
  assert.deepEqual([knob(c, "master 1").value, knob(c, "master 3").value], [111, 333]);
  assert.equal(knob(c, "master 2").value, 8192);
  assert.deepEqual(seq(c).outputs.filter((out) => out.startsWith("tape ")), ["tape 2", "tape 3", "tape 1"]);
});

test("sequence locks: enable step locks sets the master to the middle of the lane's range", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  c = setTuringTable(c, id, "low", 1, 1000);
  c = setTuringTable(c, id, "high", 1, 3000);
  assert.equal(laneMiddle(seq(c), 1), 2000);
  c = setStepLocks(c, id, 1, true);
  assert.equal(seq(c).tables?.steplocks?.[1], 1);
  assert.equal(knob(c, "master 2").value, 2000);
  c = setStepLocks(c, id, 1, false);
  assert.equal(seq(c).tables?.steplocks?.[1], 0);
  assert.equal(seq(c).tables?.autolock?.[1], 0);
});

test("sequence locks: enable step locks sets the master to the average of the lane's steps (nothing jumps on a lane of one value)", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  assert.equal(stepsAverage([512]), 512);
  assert.equal(stepsAverage([100, 200, 400]), 233);
  assert.equal(stepsAverage([]), null, "no steps: the middle of the range stays");
  c = setStepLocks(c, id, 1, true, stepsAverage([512]) ?? undefined);
  assert.equal(knob(c, "master 2").value, 512);
  // (without steps: the middle of the range, as before)
  c = setStepLocks(setStepLocks(c, id, 1, false), id, 1, true);
  assert.equal(knob(c, "master 2").value, laneMiddle(seq(c), 1));
});

test("sequence locks: a saved Sequence without masters gets one per lane on upgrade; saved masters keep their settings", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  c = addLane(addLane(c, id), id);
  c = setKnob(c, id, "master 4", 4444);
  const old = { ...c, modules: c.modules.map((m) => ({ ...m, knobs: m.knobs.filter((k) => !k.id.startsWith("master ") || k.id === "master 4") })) };
  const up = upgradeChain(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(masters(up), ["master 1", "master 2", "master 3", "master 4"]);
  assert.equal(knob(up, "master 4").value, 4444);
});

const locksOf = (on: number[]): number[] => Array.from({ length: STEPS_MAX }, (_x, k) => (on.includes(k) ? 1 : 0));

test("sequence locks, engine: store keeps steps, locks and the masters given per slot; load brings them back and reports the masters", () => {
  const st = createState(2);
  st.lanes[0].steps[0] = 100;
  st.lanes[0].locks = locksOf([0, 3]);
  store(st, 2, 0, [5000, 6000]);
  st.lanes[0].steps[0] = 0;
  const clearLane = (l: { locks?: number[] }): void => { l.locks = undefined; };
  clearLane(st.lanes[0]);
  load(st, 2, 0);
  assert.equal(st.lanes[0].steps[0], 100);
  assert.deepEqual(st.lanes[0].locks?.slice(0, 4), [1, 0, 0, 1]);
  assert.equal(st.lanes[1].locks?.some((x) => x > 0) ?? false, false);
  assert.deepEqual(st.loadedMasters, [5000, 6000]);
  // a slot stored without masters (a Turing) and one nobody stored into: no masters to load
  store(st, 3, 0);
  load(st, 3, 0);
  assert.equal(st.loadedMasters, null);
});

test("sequence locks, engine: the snapshot carries the locks, the slot locks and masters; removing and moving a lane carries them in the lanes and every slot", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  c = addLane(c, id);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.frame(route);
  const lanes = [0, 1, 2].map((i) => new Array<number>(STEPS_MAX).fill(i * 10));
  live.load({ [id]: { lanes, memory: [null, lanes.map((l) => l.slice())], active: 0, locks: [locksOf([0]), locksOf([1]), locksOf([2])], memoryLocks: [null, [locksOf([5]), locksOf([6]), locksOf([7])]], memoryMasters: [null, [100, 200, 300]] } });
  let snap = loopSaves(live, [id])[id];
  assert.deepEqual(snap.locks?.map((l) => l.indexOf(1)), [0, 1, 2]);
  assert.deepEqual(snap.memoryLocks?.[1]?.map((l) => l.indexOf(1)), [5, 6, 7]);
  assert.deepEqual(snap.memoryMasters?.[1], [100, 200, 300]);
  live.nodeCommand(id, { op: "own", cmd: { op: "moveLane", from: 0, to: 2 } });
  snap = loopSaves(live, [id])[id];
  assert.deepEqual(snap.locks?.map((l) => l.indexOf(1)), [1, 2, 0]);
  assert.deepEqual(snap.memoryLocks?.[1]?.map((l) => l.indexOf(1)), [6, 7, 5]);
  assert.deepEqual(snap.memoryMasters?.[1], [200, 300, 100]);
  live.nodeCommand(id, { op: "own", cmd: { op: "removeLane", lane: 0 } });
  snap = loopSaves(live, [id])[id];
  assert.deepEqual(snap.locks?.map((l) => l.indexOf(1)), [2, 0]);
  assert.deepEqual(snap.memoryLocks?.[1]?.map((l) => l.indexOf(1)), [7, 5]);
  assert.deepEqual(snap.memoryMasters?.[1], [300, 100]);
});

test("sequence locks: a snapshot without locks has none of the new fields; a project without them loads unlocked", () => {
  const c = addModule(emptyChain(), "sequence", 0);
  const id = seq(c).id;
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.frame(route);
  const snap = loopSaves(live, [id])[id];
  assert.deepEqual(Object.keys(snap).sort(), ["active", "lanes", "memory"]);
  const checked = checkTurings({ [id]: snap })[id];
  assert.equal(checked.locks, undefined);
});

test("sequence locks: checkTurings keeps locks, slot locks and masters, and a Sequence of 12 lanes (not only 8)", () => {
  const lanes = Array.from({ length: 12 }, () => new Array<number>(STEPS_MAX).fill(7));
  const v = checkTurings({ s: { lanes, memory: [lanes], active: 0, locks: lanes.map(() => locksOf([1])), memoryLocks: [lanes.map(() => locksOf([2]))], memoryMasters: [lanes.map(() => 42)] } }).s;
  assert.ok(v, "12 lanes are kept");
  assert.equal(v.lanes.length, 12);
  assert.equal(v.memory[0]?.length, 12);
  assert.deepEqual(v.locks?.[11].slice(0, 3), [0, 1, 0]);
  assert.deepEqual(v.memoryLocks?.[0]?.[11].slice(0, 3), [0, 0, 1]);
  assert.equal(v.memoryMasters?.[0]?.[11], 42);
});

test("sequence locks: a lane file carries the lane's locks, its master, and per slot its locks and master; an old file has none", () => {
  const text = serializeLane({ name: "x", settings: {}, tape: [1, 2, 3], memory: [[4, 5], null], locks: [1, 0, 1], master: 9000, memoryLocks: [[0, 1], null], memoryMasters: [123, null] });
  const back = parseLane(text);
  assert.ok(typeof back !== "string");
  assert.deepEqual(back.locks, [1, 0, 1]);
  assert.equal(back.master, 9000);
  assert.deepEqual(back.memoryLocks?.slice(0, 2), [[0, 1], null]);
  assert.deepEqual(back.memoryMasters?.slice(0, 2), [123, null]);
  const old = parseLane(serializeLane({ name: "y", settings: {}, tape: [1], memory: [] }));
  assert.ok(typeof old !== "string");
  assert.equal(old.locks, undefined);
  assert.equal(old.master, undefined);
});

// a Sequence of length 4 whose lane 1 has step locks on and its master at 1000 (lane 2 as it was); optionally a Knobs module before it and more settings
function locked(more: (c: Chain) => Chain = (c) => c): { c: Chain; live: LivePath; route: ReturnType<typeof liveRouteOf>; v: () => Record<string, number[]>; view: () => any } {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "sequence", 1);
  c = setKnob(c, "sequence", "length", 4);
  c = setStepLocks(c, "sequence", 0, true);
  c = setKnob(c, "sequence", "master 1", 1000);
  c = more(c);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  live.frame(route);
  return { c, live, route, v: () => live.liveContext().stream?.record()! as Record<string, number[]>, view: () => loopView(live, "sequence") as any };
}

test("sequence locks, live: unlocked steps play the master, a locked step its own value (tape, all and a group); step locks off: the tape as it is", () => {
  const { live, route, v } = locked();
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 1, on: true } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 5555 } });
  [7, 8, 9, 10].forEach((value, at) => live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 1, at, value } }));
  tick(live, route);
  assert.deepEqual(v()["sequence.tape 1"], [1000, 5555, 1000, 1000]);
  assert.deepEqual(v()["sequence.tape 2"], [7, 8, 9, 10], "a lane without step locks");
  assert.deepEqual(v()["sequence.group 0"], [1000, 5555, 1000, 1000, 7, 8, 9, 10]);
});

test("sequence locks, live: a cable on the master drives the unlocked steps; the view says the master as the tape plays it", () => {
  const { live, route, v, view } = locked((c) => setConn(setKnob(c, "knobs", "k1", 100), "sequence", { knob: "master 1" }, { module: "knobs", out: "knob 1" }));
  tick(live, route);
  const m = view().masters[0];
  assert.notEqual(m, 1000, "the cable moves it");
  assert.deepEqual(v()["sequence.tape 1"], [m, m, m, m]);
});

test("sequence locks, live: lock takes the master's value; unlock plays the master again and keeps the hidden value; clear all locks unlocks the lane", () => {
  const { live, route, v } = locked();
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: true } });
  assert.equal(loopSaves(live, ["sequence"]).sequence.lanes[0][2], 1000, "locking writes the master into the step");
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 3333 } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: false } });
  tick(live, route);
  assert.deepEqual(v()["sequence.tape 1"], [1000, 1000, 1000, 1000]);
  assert.equal(loopSaves(live, ["sequence"]).sequence.lanes[0][2], 3333, "the hidden value stays");
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 0, on: true } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 3, on: true } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "clearLocks", lane: 0 } });
  assert.equal(loopSaves(live, ["sequence"]).sequence.locks, undefined, "no step locked any more");
});

test("sequence locks, live: with auto lock off a set on an unlocked step changes nothing; with auto lock on it sets and locks the step", () => {
  const off = locked();
  off.live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 4444 } });
  assert.equal(loopSaves(off.live, ["sequence"]).sequence.lanes[0][1], 0);
  const on = locked((c) => setTuringTable(c, "sequence", "autolock", 0, 1));
  on.live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 4444 } });
  tick(on.live, on.route);
  assert.deepEqual(on.v()["sequence.tape 1"], [1000, 4444, 1000, 1000]);
});

test("sequence locks, live: randomize with auto lock off changes only the locked steps; with auto lock on it locks the steps it acts on", () => {
  const off = locked((c) => setTuringTable(c, "sequence", "edit", 1, 0));
  off.live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 2, on: true } });
  off.live.nodeCommand("sequence", { op: "own", cmd: { op: "randomize" } });
  const snap = loopSaves(off.live, ["sequence"]).sequence;
  assert.deepEqual([snap.lanes[0][0], snap.lanes[0][1], snap.lanes[0][3]], [0, 0, 0], "unlocked steps untouched");
  assert.deepEqual(snap.locks?.[0].slice(0, 4), [0, 0, 1, 0]);
  const on = locked((c) => setTuringTable(setTuringTable(c, "sequence", "edit", 1, 0), "sequence", "autolock", 0, 1));
  on.live.nodeCommand("sequence", { op: "own", cmd: { op: "randomize", steps: [0, 3] } });
  assert.deepEqual(loopSaves(on.live, ["sequence"]).sequence.locks?.[0].slice(0, 4), [1, 0, 0, 1]);
});

test("sequence locks, live: recording locks what it writes", () => {
  const { live, route, v } = locked((c) => {
    let d = addModule(c, "midi-in", 0);
    d = setConn(d, "sequence", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
    d = setConn(d, "sequence", { slot: "step" }, { module: "midi-in", out: "gate" });
    return setTuringTable(d, "sequence", "edit", 1, 0);
  });
  live.handle(route, [0x90, 64, 100]);
  live.nodeCommand("sequence", { op: "own", cmd: { op: "hold", action: "rec", on: true } });
  for (let i = 0; i < 24; i++) tick(live, route);
  live.nodeCommand("sequence", { op: "own", cmd: { op: "hold", action: "rec", on: false } });
  assert.deepEqual(v()["sequence.tape 1"], [64 << 7, 64 << 7, 64 << 7, 64 << 7], "every recorded step is locked and plays its note");
  assert.deepEqual(loopSaves(live, ["sequence"]).sequence.locks?.[0].slice(0, 4), [1, 1, 1, 1]);
});

test("sequence locks, live: store keeps the masters' own values, not what a cable makes of them; a load by mem reports them once and plays them at once", () => {
  const { c, live, route, v, view } = locked((d) => setConn(setKnob(d, "knobs", "k1", 100), "sequence", { knob: "master 1" }, { module: "knobs", out: "knob 1" }));
  live.nodeCommand("sequence", { op: "own", cmd: { op: "store", slot: 3 } });
  assert.equal(loopSaves(live, ["sequence"]).sequence.memoryMasters?.[3]?.[0], 1000);
  // the slot is stored, the master turned by hand to 2000 and the cable taken away; mem 4 loads it: 1000 plays at once, before the page puts it into the knob
  let d = setConn(setKnob(c, "sequence", "master 1", 2000), "sequence", { knob: "master 1" }, "none");
  d = addModule(d, "math", 0);
  const mth = d.modules[0].id;
  d = setConn(setKnob(setKnob(d, mth, "a", 1), mth, "b", 1), "sequence", { slot: "mem" }, { module: mth, out: "r1" });
  const r2 = liveRouteOf(d)!;
  tick(live, r2);
  const loads = view().loads;
  d = setKnob(d, mth, "a", 4);
  const r3 = liveRouteOf(d)!;
  tick(live, r3);
  assert.equal(view().loads, loads + 1, "one load");
  assert.deepEqual(view().loadedMasters?.slice(0, 1), [1000]);
  assert.deepEqual(v()["sequence.tape 1"], [1000, 1000, 1000, 1000], "the slot's master plays at once");
  tick(live, r3);
  assert.equal(view().loads, loads + 1, "no second load while mem stays");
  void route;
});

test("sequence locks, live: a tape with step locks is the same list while nothing in it changes", () => {
  const { live, route, v } = locked();
  tick(live, route);
  const tape = () => live.liveContext().stream!.read(handleOf("sequence.tape 1"));
  const first = tape();
  tick(live, route);
  assert.equal(tape(), first);
});

test("sequence locks: step locks and auto lock survive saving and loading (the tables a Sequence is upgraded to)", () => {
  let c = addModule(emptyChain(), "sequence", 0);
  c = setStepLocks(c, "sequence", 1, true);
  c = setTuringTable(c, "sequence", "autolock", 1, 1);
  const up = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(seq(up).tables?.steplocks?.slice(0, 2), [0, 1]);
  assert.deepEqual(seq(up).tables?.autolock?.slice(0, 2), [0, 1]);
});

test("a lane scaled to its range shows a value outside it as past (drawn red at the edge); a lane over the whole range never does", async () => {
  const { pastShown } = await import("../../src/modules/turing/ops.ts");
  let c = addModule(emptyChain(), "sequence", 0);
  c = setTuringTable(setTuringTable(c, "sequence", "low", 0, 1000), "sequence", "high", 0, 3000);
  assert.deepEqual([999, 1000, 3000, 3001].map((v) => pastShown(seq(c), 0, v)), [true, false, false, true]);
  c = setTuringTable(c, "sequence", "fit", 0, 2);
  assert.deepEqual([0, 999, 16383].map((v) => pastShown(seq(c), 0, v)), [false, false, false], "the whole range: nothing is past it");
});

test("sequence locks: shift, reverse and shuffle move all the steps with their locks, also with auto lock off; ramp follows the lock rule", () => {
  const { live, route } = locked((c) => setTuringTable(c, "sequence", "edit", 1, 0));
  live.nodeCommand("sequence", { op: "own", cmd: { op: "lock", lane: 0, at: 1, on: true } });
  live.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 5555 } });
  const snap = () => loopSaves(live, ["sequence"]).sequence;
  live.nodeCommand("sequence", { op: "own", cmd: { op: "shift", direction: 1 } });
  assert.deepEqual(snap().lanes[0].slice(0, 4), [0, 0, 5555, 0], "the locked step moved one on");
  assert.deepEqual(snap().locks?.[0].slice(0, 4), [0, 0, 1, 0], "and its lock with it");
  live.nodeCommand("sequence", { op: "own", cmd: { op: "reverse" } });
  assert.deepEqual(snap().locks?.[0].slice(0, 4), [0, 1, 0, 0]);
  assert.equal(snap().lanes[0][1], 5555);
  live.nodeCommand("sequence", { op: "own", cmd: { op: "shuffle" } });
  const lanes = snap().lanes[0].slice(0, 4);
  const locks = snap().locks?.[0].slice(0, 4) ?? [];
  assert.equal(locks.filter((x) => x === 1).length, 1, "one lock after a shuffle");
  assert.equal(lanes[locks.indexOf(1)], 5555, "on the step that kept its value");
  // ramp writes values: with auto lock off only the locked step changes
  live.nodeCommand("sequence", { op: "own", cmd: { op: "ramp", lane: 0, kind: "up" } });
  const after = snap().lanes[0].slice(0, 4);
  assert.deepEqual(after.filter((_v, k) => locks[k] !== 1), lanes.filter((_v, k) => locks[k] !== 1), "unlocked steps untouched by a ramp");
});
