import { triggerOf } from "../../src/modules/trigger.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { driveTo, stepped, tick } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { addLane, fromDisplay, laneCountOf, removeLane, setTuringName, setTuringTable, toDisplay } from "../../src/modules/turing/ops.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { loopSaves, loopView, turingOf } from "./loops-of.ts";

const strip = () => addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "midi-out", 2);
const ticks = (live: LivePath, route: ReturnType<typeof liveRouteOf>, n: number): void => {
  for (let i = 0; i < n; i++) tick(live, route);
};

/** The first lane is high on every step (a Gate opens on a value above 0). */
const fillHigh = (live: LivePath, route: NonNullable<ReturnType<typeof liveRouteOf>>): void => {
  for (let i = 0; i < 16; i++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: 16383 } });
};

test("lanes are added with the + slot and removed in the menu: slots and outputs follow, the rest moves up, connections follow their lane", () => {
  let c = strip();
  const m = () => c.modules[1];
  assert.deepEqual(m().outputs, ["step", "reset", "landed", "group 0", "mem", "cv 1", "cv 2", "tape 1", "tape 2"]);
  assert.deepEqual(m().inputs.map((i) => i.name), ["step", "reset", "pos", "set pos", "mem", "recall", "load", "sync 1", "sync 2", "sync 3", "sync 4", "in 1", "in 2"]);
  c = addLane(addLane(c, "turing"), "turing");
  assert.deepEqual(m().outputs, ["step", "reset", "landed", "group 0", "mem", "cv 1", "cv 2", "cv 3", "cv 4", "tape 1", "tape 2", "tape 3", "tape 4"]);
  assert.equal(turingOf(c).lanes, 4);
  // names and lengths, and a Gate on cv 3 and one on cv 2
  c = setTuringName(setTuringName(c, "turing", 2, "BASS"), "turing", 1, "LEAD");
  c = setTuringTable(c, "turing", "length", 2, 7);
  c = addModule(addModule(c, "gate", 2), "gate", 3);
  const [g1, g2] = [c.modules[2].id, c.modules[3].id];
  c = setConn(c, g1, { slot: "in" }, { module: "turing", out: "cv 3" });
  c = setConn(c, g2, { slot: "in" }, { module: "turing", out: "cv 2" });
  c = removeLane(c, "turing", 1);
  assert.deepEqual(m().outputs, ["step", "reset", "landed", "group 0", "mem", "cv 1", "cv 3", "cv 4", "tape 1", "tape 3", "tape 4"]);
  assert.deepEqual(m().inputs.map((i) => i.name), ["step", "reset", "pos", "set pos", "mem", "recall", "load", "sync 1", "sync 2", "sync 3", "sync 4", "in 1", "in 3", "in 4"]);
  assert.equal(m().names![1], "BASS", "the lanes after it move up");
  assert.equal(m().tables!.length[1], 7);
  const gin = (id: string) => c.modules.find((x) => x.id === id)!.inputs.find((i) => i.name === "in")!.conn as { out?: string } | string;
  assert.deepEqual(gin(g1), { module: "turing", out: "cv 3" }, "the connection follows its lane");
  assert.equal(gin(g2), "none", "the connection to the removed lane is dropped");
  // the last lane stays
  let one = strip();
  one = removeLane(one, "turing", 0);
  one = removeLane(one, "turing", 0);
  assert.equal(laneCountOf(one.modules[1]), 1);
  // a saved strip comes back with the lanes it had
  const again = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(again.modules[1].outputs, ["step", "reset", "landed", "group 0", "mem", "cv 1", "cv 3", "cv 4", "tape 1", "tape 3", "tape 4"]);
  assert.equal(turingOf(again).lanes, 3);
});

test("it steps with the MIDI clock: a step every `speed` sixteenth notes (6 ticks each), the values are readable as cv", () => {
  let c = setKnob(strip(), "turing", "lock", 0);
  c = setKnob(c, "turing", "lock", 0);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  const id = c.modules[1].id;
  // the first step happens at once, the next after 6 ticks
  ticks(live, route, 1);
  const first = live.liveContext().stream?.read(handleOf(`${id}.cv 1`));
  assert.ok(first && first.length === 1);
  const seen = new Set<number>();
  for (let s = 0; s < 12; s++) {
    ticks(live, route, 6);
    seen.add(live.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0]);
  }
  assert.ok(seen.size > 4, "full mutation changes the values");
  // locked lanes keep their values (a chain is immutable: a setting is changed by making another chain, which has a route of its own)
  const k = setTuringTable(c, "turing", "lock", 0, 1);
  const r2 = liveRouteOf(k)!;
  const l2 = new LivePath();
  l2.restart(r2);
  ticks(l2, r2, 1);
  const v0 = l2.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0];
  for (let s = 0; s < 8; s++) {
    ticks(l2, r2, 6);
    assert.equal(l2.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0], v0);
  }
});

test("a restart puts the heads back but the evolution is free: two runs differ", () => {
  let c = setKnob(setKnob(strip(), "turing", "lock", 0), "turing", "lanes", 4);
  const route = liveRouteOf(c)!;
  const id = c.modules[1].id;
  const run = (): number[] => {
    const live = new LivePath();
    live.restart(route);
    const out: number[] = [];
    for (let s = 0; s < 10; s++) {
      ticks(live, route, 6);
      out.push(live.liveContext().stream!.read(handleOf(`${id}.cv 2`))![0]);
    }
    return out;
  };
  assert.notDeepEqual(run(), run());
});

test("commands: set a step, store and recall a memory slot, shift, and a snapshot brings the loops back", () => {
  const c = setKnob(strip(), "turing", "lanes", 1);
  const route = liveRouteOf(c)!;
  const id = c.modules[1].id;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  for (let i = 0; i < 4; i++) live.nodeCommand(id, { op: "own", cmd: { op: "set", lane: 0, at: i, value: (i + 1) * 100 } });
  live.nodeCommand(id, { op: "own", cmd: { op: "store", slot: 3 } });
  live.nodeCommand(id, { op: "own", cmd: { op: "shift", direction: 1 } });
  assert.equal(loopView(live, id)!.lanes[0].steps[0], 0, "the loop is 16 long: the last step (0) came to the front");
  const snap = loopSaves(live, [id]);
  const again = new LivePath();
  again.load(JSON.parse(JSON.stringify(snap)));
  // (a module is made at its first evaluation)
  again.frame(route);
  assert.deepEqual(loopView(again, id)!.lanes[0].steps.slice(0, 5), [0, 100, 200, 300, 400]);
  assert.equal(loopView(again, id)!.active, 3);
  assert.equal(loopView(again, id)!.filled[3], true);
});

test("a Gate with a trigger makes or prolongs a gate when the value is below the threshold", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "gate", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[2].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setKnob(c, "turing", "lock", 127);
  const gateOf = (live: LivePath): number => live.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? -1;
  // a loop of zeros is below the default threshold: a gate of 125 ms (6 ticks at 120 bpm), the next step is 6 ticks later
  c = setKnob(c, g, "length", 125);
  let live = new LivePath();
  let route = liveRouteOf(c)!;
  assert.ok(triggerOf(c, c.modules.findIndex((m) => m.id === g), "trigger"));
  live.frame(route);
  live.endFrame();
  live.restart(route);
  fillHigh(live, route);
  ticks(live, route, 1);
  assert.equal(gateOf(live), 16383);
  ticks(live, route, 4);
  assert.equal(gateOf(live), 16383);
  // a gate of 1/16 ends at the 6th tick and the next step (tick 7) opens it again
  c = setKnob(c, g, "length", 250);
  route = liveRouteOf(c)!;
  live = new LivePath();
  live.frame(route);
  live.endFrame();
  live.restart(route);
  fillHigh(live, route);
  ticks(live, route, 1 + 5);
  assert.equal(gateOf(live), 16383, "2/16 is longer than the step: it stays open");
  // a threshold of 0 never opens
  c = setKnob(c, g, "threshold", 0);
  route = liveRouteOf(c)!;
  live = new LivePath();
  live.restart(route);
  fillHigh(live, route);
  ticks(live, route, 20);
  assert.equal(gateOf(live), 0);
});

test("a Gate without a trigger makes a gate at the rise of its input (from not passing to passing)", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "gate", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 64); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[2].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127);
  const route = liveRouteOf(c)!;
  assert.equal(triggerOf(c, c.modules.findIndex((m) => m.id === g), "trigger"), null);
  const live = new LivePath();
  live.restart(route);
  const seen: number[] = [];
  for (let i = 0; i < 400; i++) {
    tick(live, route);
    seen.push(live.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? 0);
  }
  assert.ok(seen.includes(16383) && seen.includes(0), "gates come and go with the changing values");
  // a threshold of 0 lets no change through
  const none = liveRouteOf(setKnob(c, g, "threshold", 0))!;
  const l3 = new LivePath();
  l3.restart(none);
  for (let i = 0; i < 60; i++) {
    tick(l3, none);
    assert.equal(l3.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? 0, 0);
  }
  // a constant input never makes a gate
  const quiet = setKnob(c, "turing", "lock", 127);
  const r2 = liveRouteOf(quiet)!;
  const l2 = new LivePath();
  l2.restart(r2);
  for (let i = 0; i < 40; i++) {
    tick(l2, r2);
    assert.equal(l2.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? 0, 0);
  }
});

test("a Track without a MIDI out runs its Turing and Gate modules (a Track that only makes values for the others)", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  c = setKnob(c, "turing", "lock", 0);
  const route = liveRouteOf(c)!;
  assert.ok(route, "there is a route");
  assert.equal(route.nodes!.filter((n) => n.id === "turing").length, 1);
  assert.equal(route.nodes!.filter((n) => c.modules.some((m) => m.type === "gate" && m.id === n.id)).length, 1);
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  assert.ok(loopView(live, "turing"), "the module runs");
  assert.ok(live.liveContext().stream!.read(handleOf("turing.cv 1")));
});

test("without a clock the sequencers stand still, the timer does not move them; they run with the ticks of a clock; a gate that is open still ends", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setKnob(c, "turing", "lock", 0);
  c = setKnob(c, "gate", "length", 100); // shorter than a step
  const route = liveRouteOf(c)!;
  const run = (withClock: boolean): { steps: number; gate: number } => {
    const live = new LivePath();
    live.restart(route);
    live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 0 } });
    for (let t = 0; t <= 4000; t += 25) {
      driveTo(live, route, t, 120);
      if (withClock && t % 100 === 0) for (let i = 0; i < 5; i++) tick(live, route, t);
    }
    return { steps: loopView(live, "turing")?.rev ?? 0, gate: live.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? 0 };
  };
  const still = run(false);
  const going = run(true);
  assert.equal(still.gate, 0, "nothing opened, nothing stays open");
  assert.ok(going.steps > still.steps, "with the ticks of a clock the Turing module steps; the timer alone does not move it");
});

test("the view gives each lane the steps of the source (the active memory slot) to compare the tape with; none without a slot", () => {
  const c = strip();
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  assert.ok(loopView(live, "turing")!.lanes[0].ref!.every((x) => x === 0), "a slot nobody stored into holds zeros");
  assert.equal(loopView(live, "turing")!.filled[4], false);
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 123 } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 4 } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 999 } });
  const v = loopView(live, "turing")!;
  assert.equal(v.lanes[0].ref![1], 123);
  assert.equal(v.filled[4], true, "a slot with a step that is not 0 is marked");
  live.nodeCommand("turing", { op: "own", cmd: { op: "clear" } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 4 } });
  assert.equal(loopView(live, "turing")!.filled[4], false, "after a clear and a store the mark is gone");
  assert.equal(v.lanes[0].steps[1], 999, "the tape differs from the source at that step");
  assert.equal(v.lanes[0].ref!.length, v.lanes[0].length);
});

test("a saved Turing module that has no output types gets them back on load: the step output is an event, the cvs are values; the Gate output is a gate", () => {
  let c = addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const old = JSON.parse(JSON.stringify(c));
  delete old.modules[0].outTypes;
  delete old.modules[1].outTypes;
  const again = upgradeChain(old);
  assert.equal(again.modules[0].outTypes?.step, "event");
  assert.equal(again.modules[1].outTypes?.gate, "gate");
});

test("notes of modules: MIDI out's gate from a Gate module and its pitch from a Turing cv play notes: the rise of the gate is a note-on with the pitch of that moment, the fall its note-off", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "midi-out", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  c = { ...c, modules: c.modules.slice(0, 3) };
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "turing", out: "cv 2" });
  // the second lane always draws the middle value; the gate opens at every step (threshold 100 %) for a sixteenth
  c = setTuringTable(setTuringTable(c, "turing", "low", 1, 8192), "turing", "high", 1, 8192);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127), g, "threshold", 127), "turing", "div", 2);
  c = setConn(c, "midi-out", { slot: "velocity" }, "none"); // use the MIDI out default velocity
  const route = liveRouteOf(c)!;
  assert.ok(route.notes, "MIDI out plays the cables of the Gate module and the Turing");
  const live = new LivePath();
  live.restart(route);
  const sent: number[][] = [];
  for (let i = 0; i < 26; i++) sent.push(...driveTo(live, route, (i + 1) * (500 / 24)));
  // the first step: a note-on of 64 (8192 / 16383 of 127); the gate lasts a sixteenth (6 ticks), the steps are an eighth (12 ticks) apart
  assert.deepEqual(sent[0], [0x90, 64, 100]);
  assert.ok(sent.some((m) => m[0] === 0x80 && m[1] === 64), "the gate fell: a note-off");
  assert.ok(sent.filter((m) => m[0] === 0x90).length >= 2, "the next step plays again");
});

test("the note modules of notes that modules make know the note while it sounds and let go when the gate falls (a Quantizer shows it)", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "quantizer", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "quantizer", { slot: "pitch" }, { module: "turing", out: "cv 2" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "quantizer", out: "pitch" });
  c = setTuringTable(setTuringTable(c, "turing", "low", 1, 8192), "turing", "high", 1, 8192);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127), g, "threshold", 127), "turing", "div", 2);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.frame(route);
  live.endFrame();
  live.restart(route);
  tick(live, route);
  const held = live.stageView("quantizer") as { in: number; out: number }[] | undefined;
  assert.ok(held && held.length === 1 && held[0].in === 64, "the note is in the display while it sounds");
  for (let i = 1; i <= 8; i++) driveTo(live, route, i * (500 / 24));
  assert.equal((live.stageView("quantizer") as unknown[]).length, 0, "and gone when the gate fell");
});

test("the way a lane writes its low and high (14 bit, 7 bit, pitch) is only a display: the values and the notes do not change", () => {
  let c = setTuringTable(setTuringTable(strip(), "turing", "low", 0, 5000), "turing", "high", 0, 12000);
  const before = JSON.stringify([c.modules[1].tables!.low, c.modules[1].tables!.high]);
  for (const f of [1, 2, 0]) {
    c = setTuringTable(c, "turing", "fmt", 0, f);
    assert.equal(JSON.stringify([c.modules[1].tables!.low, c.modules[1].tables!.high]), before, `format ${f}`);
  }
  assert.equal(turingOf(c).low[0], 5000);
  // a number of the display and the value it makes come back as the same number
  for (const f of [1, 2]) for (let n = 0; n <= 127; n++) assert.equal(toDisplay(f, fromDisplay(f, n)), n);
  assert.equal(fromDisplay(0, 1234), 1234);
});

test("a lane with the length 0 (main) follows the length knob of the module, a lane with a length of its own does not", () => {
  let c = setKnob(setTuringTable(strip(), "turing", "length", 1, 5), "turing", "length", 8);
  const route = liveRouteOf(c)!;
  assert.deepEqual(turingOf(c).length({} as never), [8, 5]);
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  assert.deepEqual(loopView(live, "turing")!.lanes.map((l) => l.length), [8, 5]);
  // the knob turned: the main lanes follow at once
  c = setKnob(c, "turing", "length", 12);
  const r2 = liveRouteOf(c)!;
  ticks(live, r2, 1);
  assert.deepEqual(loopView(live, "turing")!.lanes.map((l) => l.length), [12, 5]);
  // a new module has all lanes on main with 16 steps
  assert.deepEqual(turingOf(strip()).length({} as never), [16, 16]);
});

test("with a low value above 0 a clear makes every step low, a slot nobody stored into holds low too, and the mark of a slot says a step is not low", () => {
  let c = setTuringTable(setTuringTable(strip(), "turing", "low", 0, 1000), "turing", "low", 1, 1000);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  assert.equal(loopView(live, "turing")!.filled[6], false, "a slot nobody stored into is not marked");
  live.nodeCommand("turing", { op: "own", cmd: { op: "load", slot: 6 } });
  assert.deepEqual(loopView(live, "turing")!.lanes[0].steps.slice(0, 3), [1000, 1000, 1000], "it holds the low value");
  assert.ok(loopView(live, "turing")!.lanes[0].ref!.every((x) => x === 1000));
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 4000 } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 6 } });
  assert.equal(loopView(live, "turing")!.filled[6], true);
  live.nodeCommand("turing", { op: "own", cmd: { op: "clear" } });
  assert.equal(loopView(live, "turing")!.lanes[0].steps[2], 1000);
  live.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 6 } });
  assert.equal(loopView(live, "turing")!.filled[6], false, "a clear and a store: no mark, whatever the low value is");
  void c;
});

test("Sample & Hold: it takes the value of its input at the trigger (the step of a Turing module, or the rise of a gate) and holds it; without a trigger it follows", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "samplehold", 2);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: "turing", out: "step" });
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", 127), "turing", "div", 4);
  const route = liveRouteOf(c)!;
  assert.equal(route.nodes!.filter((n) => n.id === "samplehold").length, 1, "a normal module (stage 3 part A)");
  assert.deepEqual(triggerOf(c, 2, "trigger"), { key: "turing.step" });
  const live = new LivePath();
  live.restart(route);
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 1000 } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 2000 } });
  const held = (): number => live.liveContext().stream!.read(handleOf("samplehold.out"))?.[0] ?? -1;
  const cv = (): number => live.liveContext().stream!.read(handleOf("turing.cv 1"))?.[0] ?? -1;
  ticks(live, route, 1);
  assert.equal(held(), 1000, "taken at the first step");
  // the tape changes under the head: the output does not follow it
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 5555 } });
  // (an edit reaches the outputs at the next evaluation, the next step of the timer)
  live.frame(route);
  assert.equal(cv(), 5555);
  assert.equal(held(), 1000, "held");
  ticks(live, route, 25);
  assert.equal(held(), 2000, "taken again at the next step (the head is on step 1)");
  // the trigger is the rise of a gate
  let d = setConn(c, "samplehold", { slot: "trigger" }, { module: g, out: "gate" });
  const r2 = liveRouteOf(d)!;
  assert.deepEqual(triggerOf(d, 2, "trigger"), { key: `${g}.gate` });
  const l2 = new LivePath();
  l2.restart(r2);
  l2.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 777 } });
  ticks(l2, r2, 1);
  assert.equal(l2.liveContext().stream!.read(handleOf("samplehold.out"))?.[0], 777, "taken when the gate rose");
  // without a trigger it follows the input
  d = setConn(c, "samplehold", { slot: "trigger" }, "none");
  const r3 = liveRouteOf(d)!;
  const l3 = new LivePath();
  l3.restart(r3);
  ticks(l3, r3, 1);
  l3.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 4242 } });
  ticks(l3, r3, 1);
  assert.equal(l3.liveContext().stream!.read(handleOf("samplehold.out"))?.[0], 4242);
});

test("notes with a Sample & Hold on the pitch: the pitch does not change while the gate is high, whatever the tape does", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "samplehold", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 2" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "samplehold", out: "out" });
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", 127), g, "length", 375), "turing", "div", 16);
  c = setConn(c, "midi-out", { slot: "velocity" }, "none"); // use the MIDI out default velocity
  const route = liveRouteOf(c)!;
  assert.ok(route.notes);
  const live = new LivePath();
  live.restart(route);
  fillHigh(live, route);
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: 0, value: 8192 } });
  const sent: number[][] = [];
  let ticksSoFar = 0;
  driveTo(live, route, 0); // the time starts
  const run = (n: number): void => { for (let i = 0; i < n; i++) sent.push(...driveTo(live, route, ++ticksSoFar * (500 / 24))); };
  run(1);
  assert.deepEqual(sent, [[0x90, 64, 100]]);
  // the tape changes while the gate is high (a gate of 3/4 of a quarter note): the pitch stays
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: 0, value: 16000 } });
  run(10);
  assert.equal(sent.length, 1, "no second note on");
  run(10);
  assert.deepEqual(sent[1], [0x80, 64, 0], "the note ends with the pitch it began with");
});

test("a Sample & Hold whose input is the output of a Quantizer takes the pitch the Quantizer makes of the value, as a 7 bit pitch, and the notes play that pitch", () => {
  let c = addModule(addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "quantizer", 2), "samplehold", 3), "midi-out", 4);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "quantizer", { slot: "pitch" }, { module: "turing", out: "cv 2" });
  c = setConn(c, "samplehold", { slot: "in" }, { module: "quantizer", out: "pitch" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "samplehold", out: "out" });
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", 127), g, "length", 375), "turing", "div", 16);
  c = setConn(c, "midi-out", { slot: "velocity" }, "none"); // use the MIDI out default velocity
  const route = liveRouteOf(c)!;
  assert.ok(route.nodes!.some((n) => n.id === "quantizer"), "the Quantizer works on the value before the S&H");
  const live = new LivePath();
  live.update(route);
  live.frame(route);
  live.endFrame();
  live.restart(route);
  fillHigh(live, route);
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: 0, value: 8192 } });
  const sent: number[][] = [];
  for (let i = 0; i < 4; i++) sent.push(...tick(live, route));
  assert.deepEqual(sent[0], [0x90, 64, 100]);
  const held = live.liveContext().stream!.read(handleOf("samplehold.out"))!;
  assert.deepEqual(held, [8192], "a pitch of 64 on the 14 bit scale");
  // the Quantizer shows the note it worked on
  assert.equal((live.stageView("quantizer") as unknown[]).length, 1);
});

test("the gate length is in milliseconds, whatever the tempo: a short gate ends within the timer's step, 14 bit values are possible", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "midi-out", 2);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[1].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "turing", out: "cv 2" });
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", 127), "turing", "div", 16);
  const knob = () => c.modules[1].knobs.find((k) => k.id === "length")!;
  assert.equal(knob().unit, "ms");
  assert.equal(knob().max, 16383, "14 bit");
  assert.equal(knob().value, 128, "the default");
  for (const ms of [30, 55, 400]) {
    const route = liveRouteOf(setKnob(c, g, "length", ms))!;
    let now = 1000;
    const live = new LivePath(() => now);
    live.update(route);
    live.frame(route);
    live.endFrame();
    live.restart(route);
  fillHigh(live, route);
    const times: { on?: number; off?: number } = {};
    // the clock ticks every 20.8 ms (120 bpm), the timer looks every 10 ms
    const start = now;
    let nextTick = now;
    for (let t = start; t < start + 800; t += 1) {
      now = t;
      const out: number[][] = [];
      if (t >= nextTick) {
        out.push(...tick(live, route, now));
        nextTick += 60000 / 120 / 24;
      }
      if (t % 10 === 0) out.push(...driveTo(live, route, now, 120));
      for (const m of out) {
        if ((m[0] & 0xf0) === 0x90 && times.on === undefined) times.on = t;
        if ((m[0] & 0xf0) === 0x80 && times.off === undefined) times.off = t;
      }
    }
    assert.ok(times.on !== undefined && times.off !== undefined, `${ms} ms: a note`);
    const len = times.off! - times.on!;
    assert.ok(len >= ms && len <= ms + 10, `${ms} ms gate: the note lasted ${len} ms`);
  }
});

test("the pitch of MIDI in goes into a lane through `in 1`: source input, lock 0, random 0 copies the played notes into the tape", () => {
  let c = setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "length", 4), "turing", "div", 1);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  const id = c.modules[1].id;
  const cv = () => live.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0];
  live.handle(route, [0x90, 64, 100]);
  ticks(live, route, 7);
  assert.equal(cv(), 64 * 128, "the held note is the value of the lane");
  live.handle(route, [0x80, 64, 0]);
  live.handle(route, [0x90, 67, 100]);
  ticks(live, route, 6);
  assert.equal(cv(), 67 * 128);
});

test("a pitch that comes from a Turing cv replaces the pitch of the keys, the keys still give the gate (through a Quantizer too)", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "quantizer", 2), "midi-out", 3);
  c = setConn(c, "quantizer", { slot: "pitch" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "quantizer", out: "pitch" });
  c = setTuringTable(setTuringTable(c, "turing", "low", 0, 8192), "turing", "high", 0, 8192);
  c = setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  const sent = live.handle(route, [0x90, 70, 100]);
  assert.deepEqual(sent[0], [0x90, 64, 100], "the key 70 plays the 64 the Turing made");
});

test("a Sample & Hold whose trigger is the gate of MIDI in takes the value of the Turing on every key down and holds it", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "samplehold", 2), "midi-out", 3);
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: "midi-in", out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "samplehold", out: "out" });
  c = setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  const out = () => live.liveContext().stream!.read(handleOf(`${c.modules[2].id}.out`))![0];
  const cv = () => live.liveContext().stream!.read(handleOf(`${c.modules[1].id}.cv 1`))![0];
  live.handle(route, [0x90, 70, 100]);
  ticks(live, route, 1);
  assert.equal(out(), cv(), "the key took the value (the Turing is before the S&H in the strip: it has stepped in this evaluation already)");
  const held = out();
  ticks(live, route, 6 * 12);
  assert.equal(out(), held, "held while the Turing moves on");
  live.handle(route, [0x80, 70, 0]);
  ticks(live, route, 1);
  live.handle(route, [0x90, 71, 100]);
  ticks(live, route, 1);
  assert.equal(out(), cv(), "the next key takes the value of that moment");
});

test("every kind of trigger works for every listener: a Sample & Hold takes its value on the rise of a published cable", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "samplehold", 2), "midi-out", 3);
  c = { ...c, published: ["beat"] };
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { bus: "beat" });
  c = setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 127);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  ticks(live, route, 1);
  const out = () => live.liveContext().stream!.read(handleOf(`${c.modules[2].id}.out`))![0];
  const cv = () => live.liveContext().stream!.read(handleOf(`${c.modules[1].id}.cv 1`))![0];
  const held = out();
  ticks(live, route, 6 * 12);
  assert.equal(out(), held, "no rise, no new value");
  live.buses = Stream.from({ beat: [16383] });
  ticks(live, route, 1);
  assert.equal(out(), cv(), "the rise took the value the Turing has in this evaluation");
});

test("the delay of a Turing module: a step that reads the input waits after its tick, so a note that arrives a little late is recorded in the step of the tick; a step that reads nothing is not held back", () => {
  let c = setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "length", 4), "turing", "div", 1);
  c = setKnob(c, "turing", "delay", 20);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const id = c.modules[1].id;
  const cv = () => live.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0];
  const stepTicks = (): void => { for (let i = 0; i < 6; i++) tick(live, route, t); };
  live.handle(route, [0x90, 60, 100]);
  stepTicks(); // the first step happens at once
  t = 500;
  stepTicks(); // a step that reads the input: it waits 20 ms
  assert.equal(cv(), 60 * 128, "the old note is still the value of the step");
  t = 515;
  live.handle(route, [0x80, 60, 0]);
  live.handle(route, [0x90, 64, 100]); // the note arrives 15 ms after the tick: the step does not wait for the rest of its time
  assert.equal(cv(), 64 * 128, "the step read the late note as soon as it arrived");
  // a step whose note does not come happens when its time is up, with what the input has then
  t = 1000;
  stepTicks();
  assert.equal(cv(), 64 * 128);
  t = 1019;
  live.frame(route);
  t = 1020;
  live.frame(route);
  assert.equal(cv(), 64 * 128, "no new note: the step read the input as it was");
  // without a delay the step reads the input at the tick: the late note is for the next step
  c = setKnob(c, "turing", "delay", 0);
  t = 1000;
  const live2 = new LivePath(() => t);
  const route2 = liveRouteOf(c)!;
  live2.restart(route2);
  live2.handle(route2, [0x90, 60, 100]);
  for (let i = 0; i < 6; i++) tick(live2, route2, t);
  t = 1500;
  for (let i = 0; i < 6; i++) tick(live2, route2, t);
  t = 1515;
  live2.handle(route2, [0x80, 60, 0]);
  live2.handle(route2, [0x90, 64, 100]);
  live2.frame(route2);
  assert.equal(live2.liveContext().stream!.read(handleOf(`${id}.cv 1`))![0], 60 * 128, "the late note is not in this step");
});

test("a Sample & Hold that the same note triggers sees the pitch the Turing module recorded for it: the step does not wait for its time when the note has arrived", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "samplehold", 2), "midi-out", 3);
  c = setConn(c, "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: "midi-in", out: "gate" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "div", 1), "turing", "delay", 50);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.handle(route, [0x90, 60, 100]);
  live.handle(route, [0x80, 60, 0]);
  for (let i = 0; i < 6; i++) tick(live, route, t);
  t = 500;
  for (let i = 0; i < 6; i++) tick(live, route, t); // the clock ticks: the step waits for the note (50 ms at most)
  t = 520;
  live.handle(route, [0x90, 64, 100]); // the note, 20 ms after the tick, triggers the S&H
  assert.equal(live.liveContext().stream!.read(handleOf("samplehold.out"))![0], 64 * 128);
});

test("the `step` output of a Turing module comes when its step has happened (after the delay and the input): a Sample & Hold triggered by it takes the value of that step", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "samplehold", 2), "midi-out", 3);
  c = setConn(c, "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: "turing", out: "step" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "div", 1), "turing", "delay", 50);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const out = () => live.liveContext().stream!.read(handleOf("samplehold.out"))![0];
  live.handle(route, [0x90, 60, 100]);
  live.handle(route, [0x80, 60, 0]);
  for (let i = 0; i < 6; i++) tick(live, route, t);
  t = 500;
  for (let i = 0; i < 6; i++) tick(live, route, t); // the step waits for the note
  assert.equal(out(), 60 * 128, "the step has not happened: the Sample & Hold holds the old value");
  t = 520;
  live.handle(route, [0x90, 64, 100]); // the note arrives: the step happens, its pulse takes the value
  assert.equal(out(), 64 * 128);
});

test("the step that waits for the input is not ended by the end of the note before: the note-off that comes after the tick is no arrival, the gate of the new note is recorded", () => {
  let c = addModule(addModule(strip(), "midi-out", 3), "midi-out", 4);
  c = { ...c, modules: c.modules.slice(0, 3) };
  c = setConn(setConn(c, "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" }), "turing", { slot: "in 2" }, { module: "midi-in", out: "gate" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 0), "turing", "balance", 0), "turing", "div", 1), "turing", "delay", 40);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const id = c.modules[1].id;
  const lane = (n: number) => live.liveContext().stream!.read(handleOf(`${id}.cv ${n}`))![0];
  live.handle(route, [0x90, 60, 100]); // the note before is still on at the tick
  for (let i = 0; i < 6; i++) tick(live, route, t);
  t = 500;
  for (let i = 0; i < 6; i++) tick(live, route, t); // the step waits for the input
  t = 505;
  live.handle(route, [0x80, 60, 0]); // the end of the note before: no arrival
  t = 520;
  live.handle(route, [0x90, 64, 100]); // the new note
  assert.equal(lane(1), 64 * 128);
  assert.equal(lane(2), 16383, "its gate is recorded");
});

test("a gated lane: a step with a high value pulls the output low for a millisecond before the value, so two high steps in a row are two gates; a low step stays low; a lane that is not gated holds its value", () => {
  let c = setKnob(setKnob(strip(), "turing", "lock", 127), "turing", "length", 4);
  c = setTuringTable(c, "turing", "gated", 0, 1);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const id = c.modules[1].id;
  for (let k = 0; k < 4; k++) for (const lane of [0, 1]) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane, at: k, value: k === 2 ? 0 : 16383 } });
  const cv = (n: number) => live.liveContext().stream!.read(handleOf(`${id}.cv ${n}`))![0];
  const step = (): void => { for (let i = 0; i < 6; i++) tick(live, route, t); };
  t = 0;
  step();
  const seen: number[] = [];
  for (let s = 1; s <= 4; s++) {
    t = s * 500;
    step();
    seen.push(cv(1), cv(2)); // right after the step
    t += 1;
    live.frame(route);
    seen.push(cv(1), cv(2)); // a millisecond later
  }
  // the steps are 1, 2, 3, 0 of a loop of 4: high, low, high, high. For each step: lane 1 (gated) and lane 2 right after the step, and a millisecond later
  assert.deepEqual(seen, [
    0, 16383, 16383, 16383, // step 1: the gated lane dips, the other holds; then both high
    0, 0, 0, 0, // step 2: low stays low
    0, 16383, 16383, 16383, // step 3
    0, 16383, 16383, 16383, // step 0: the gate of the step before is over, this is a new one
  ]);
});

test("with the input as source a step is marked when it is visited: green if it equals the input, red if not, and keeps its mark until it is visited again", () => {
  const build = (lock: number, balance: number) => {
    let c = setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
    c = setChoice(c, "turing", "source", 1);
    return setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", lock), "turing", "balance", balance), "turing", "length", 4), "turing", "div", 1);
  };
  for (const [lock, balance, expected] of [[0, 0, 1], [127, 0, 0], [0, 127, 0]] as const) {
    const route = liveRouteOf(build(lock, balance))!;
    const live = new LivePath();
    live.restart(route);
    live.handle(route, [0x90, 64, 100]);
    for (let i = 0; i < 6; i++) tick(live, route); // the first step
    for (let i = 0; i < 6; i++) tick(live, route); // the next one
    const view = loopView(live, "turing")!;
    const marks = view.lanes[0].marks!;
    assert.ok(marks, "the lane has marks while the input is its source");
    assert.equal(marks[view.lanes[0].head], expected, lock === 127 ? "locked: the tape (0) is not the note" : balance === 127 ? "a random value is not the note" : "recorded: equal to the input");
    assert.ok(marks.some((m) => m === -1), "steps that were not visited have no mark");
    // a step that is set by hand is not known any more
    live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: view.lanes[0].head, value: 100 } });
    assert.equal(loopView(live, "turing")!.lanes[0].marks![view.lanes[0].head], -1);
  }
});

test("a step that does not read the input (locked) is marked when the note has arrived: the tape is played at once, its colour compares it with the note that comes a little later", () => {
  let c = setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 127), "turing", "balance", 0), "turing", "length", 4), "turing", "div", 1), "turing", "delay", 40);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  for (let k = 0; k < 4; k++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: k, value: 64 * 128 } });
  live.handle(route, [0x90, 60, 100]);
  live.handle(route, [0x80, 60, 0]);
  for (let i = 0; i < 6; i++) tick(live, route, t);
  t = 500;
  for (let i = 0; i < 6; i++) tick(live, route, t); // a step: the tape is played at once
  const head = loopView(live, "turing")!.lanes[0].head;
  assert.equal(loopView(live, "turing")!.lanes[0].marks![head], -1, "not marked yet: the note has not arrived");
  t = 520;
  live.handle(route, [0x90, 64, 100]); // the note arrives: it equals the tape
  assert.equal(loopView(live, "turing")!.lanes[0].marks![head], 1);
});

test("recording: the lanes that are selected for edit take the input at every step (0 % lock, 0 % random, the input as source) whatever the knobs say; the other lanes keep their settings", () => {
  let c = setConn(setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" }), "turing", { slot: "in 2" }, { module: "midi-in", out: "pitch" });
  // the source is the memory, the lanes are locked (lock 100 %), lane 2 is not selected for edit
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4), "turing", "div", 1);
  c = setTuringTable(c, "turing", "edit", 1, 0);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  live.handle(route, [0x90, 64, 100]);
  for (let i = 0; i < 6; i++) tick(live, route);
  const id = c.modules[1].id;
  const lane = (n: number) => live.liveContext().stream!.read(handleOf(`${id}.cv ${n}`))![0];
  assert.notEqual(lane(1), 64 * 128, "not recording: the lane is locked");
  live.nodeCommand("turing", { op: "own", cmd: { op: "hold", action: "rec", on: true } });
  for (let i = 0; i < 6; i++) tick(live, route);
  assert.equal(lane(1), 64 * 128, "recording: the edit lane takes the input");
  assert.notEqual(lane(2), 64 * 128, "the lane that is not selected for edit keeps its settings (locked)");
  live.nodeCommand("turing", { op: "own", cmd: { op: "hold", action: "rec", on: false } });
  live.handle(route, [0x80, 64, 0]);
  live.handle(route, [0x90, 70, 100]);
  for (let i = 0; i < 6; i++) tick(live, route);
  assert.notEqual(lane(1), 70 * 128, "the lane is locked again: the new note is not taken");
});

test("recording by hand: a note in the first half of a step is written into that step at once (the last one wins); a note in the second half belongs to the next step, also when it is over before the tick", () => {
  let c = setConn(setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" }), "turing", { slot: "in 2" }, { module: "midi-in", out: "gate" });
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4), "turing", "div", 1);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const dt = 125 / 6; // a tick at 120 bpm; a step is 6 ticks, 125 ms
  let n = 0;
  let stepTick = -1;
  const next = (): void => {
    t = n * dt;
    tick(live, route, t);
    if ((live.liveContext().stream!.read(handleOf("turing.step")) ?? []).length > 0) stepTick = n;
    n++;
  };
  const until = (ms: number): void => { while (n * dt <= ms) next(); t = ms; };
  const lanes = () => loopView(live, "turing")!.lanes;
  const cv = (k: number) => live.liveContext().stream!.read(handleOf(`turing.cv ${k}`))![0];
  live.nodeCommand("turing", { op: "own", cmd: { op: "hold", action: "rec", on: true } });
  while (n < 30) next(); // the clock runs, the module hears the tempo
  while (stepTick < n - 1 || n < 31) next();
  const b = stepTick; // the tick of a step
  const head = lanes()[0].head;
  until(b * dt + 20); // 20 ms after the tick: the first half
  live.handle(route, [0x90, 64, 100]);
  assert.equal(cv(1), 64 * 128, "written into the step that has just begun");
  assert.equal(cv(2), 16383);
  until(b * dt + 30);
  live.handle(route, [0x80, 64, 0]);
  assert.equal(cv(2), 16383, "the end of the note is not written");
  until(b * dt + 40);
  live.handle(route, [0x90, 67, 100]); // another note in the same step: the last one wins
  assert.equal(cv(1), 67 * 128);
  live.handle(route, [0x80, 67, 0]);
  until((b + 6) * dt); // the next step
  assert.equal(stepTick, b + 6);
  const head2 = lanes()[0].head;
  assert.notEqual(head2, head);
  const before = lanes()[0].steps[head2];
  until((b + 6) * dt + 90); // 90 ms after the tick: the second half, the next step is nearer
  live.handle(route, [0x90, 70, 100]);
  until((b + 6) * dt + 100);
  live.handle(route, [0x80, 70, 0]); // over before the tick
  assert.equal(lanes()[0].steps[head2], before, "not written into the step that is nearly over");
  until((b + 12) * dt); // the next step takes the note that came early
  assert.equal(stepTick, b + 12);
  assert.notEqual(lanes()[0].head, head2);
  assert.equal(cv(1), 70 * 128, "its pitch");
  assert.equal(cv(2), 16383, "and its gate, though the note was over at the tick");
});

test("what the page shows of a Turing module is built once after a change and kept until the next one: a step, a command, a mark that comes late", () => {
  let c = setConn(strip(), "turing", { slot: "in 1" }, { module: "midi-in", out: "pitch" });
  c = setChoice(c, "turing", "source", 1);
  c = setKnob(setKnob(setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4), "turing", "div", 1), "turing", "delay", 40);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.handle(route, [0x90, 60, 100]);
  live.handle(route, [0x80, 60, 0]);
  for (let i = 0; i < 6; i++) tick(live, route, t);
  const a = loopView(live, "turing")!;
  assert.equal(loopView(live, "turing"), a, "nothing changed: the same view, nothing built");
  t = 5;
  live.frame(route);
  assert.equal(loopView(live, "turing"), a, "an evaluation without a change builds nothing");
  t = 500;
  for (let i = 0; i < 6; i++) tick(live, route, t); // a step
  const b = loopView(live, "turing")!;
  assert.notEqual(b, a);
  assert.notEqual(b.vrev, a.vrev);
  assert.equal(loopView(live, "turing"), b);
  t = 520;
  live.handle(route, [0x90, 64, 100]); // the note arrives: the mark of the step comes late
  const d = loopView(live, "turing")!;
  assert.notEqual(d, b, "the late mark is a change");
  live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 77 } });
  assert.notEqual(loopView(live, "turing"), d, "a command is a change");
});

test("loading: a Turing module that has no ticks does not step and a gate that is high with the loops as they were saved is no note until it has been low once", () => {
  for (const gated of [0, 1]) {
    let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "samplehold", 1), "midi-out", 2), "midi-out", 3);
    c = { ...c, modules: c.modules.slice(0, 3) };
    c = setConn(setConn(c, "samplehold", { slot: "in" }, { module: "turing", out: "cv 1" }), "samplehold", { slot: "trigger" }, { module: "turing", out: "step" });
    c = setConn(setConn(c, "midi-out", { slot: "gate" }, { module: "turing", out: "cv 2" }), "midi-out", { slot: "pitch" }, { module: "samplehold", out: "out" });
    if (gated) c = setTuringTable(c, "turing", "gated", 1, 1);
    const route = liveRouteOf(c)!;
    const live = new LivePath();
    // the loops as saved: a gate that is high at the head
    live.load({ turing: { lanes: [[8000, 8000, 8000, 8000], [16383, 16383, 16383, 16383]], memory: new Array(16).fill(null), active: 0 } });
    const sent: number[][] = [];
    for (let i = 0; i < 6; i++) sent.push(...live.tick(route, 1000 + i * 10));
    assert.deepEqual(sent.filter((m) => (m[0] & 0xf0) === 0x90), [], `nothing sounds when the page is loaded (gated ${gated})`);
    assert.equal(loopView(live, "turing")!.lanes[0].head, 0, "and nothing stepped");
  }
});

test("every lane has a tape output: its loop as a list (the first `length` steps), the same list while it does not change, a new one when it does", () => {
  let c = setKnob(setKnob(strip(), "turing", "lock", 0), "turing", "length", 8);
  c = setKnob(c, "turing", "balance", 127);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  const id = c.modules[1].id;
  const tape = (n = 1): readonly number[] => live.liveContext().stream!.read(handleOf(`${id}.tape ${n}`))!;
  ticks(live, route, 1);
  assert.equal(tape().length, 8, "the length of the lane: 8 steps");
  assert.equal(tape(2).length, 8);
  // the list is the loop: steps 0 .. length-1 as they are
  const before = tape();
  assert.strictEqual(live.liveContext().stream!.read(handleOf(`${id}.tape 1`)), before, "the same list again while the loop stays");
  // lock 0: every step is replaced: the tape changes as the head goes round
  const seen = new Set<string>();
  for (let s = 0; s < 20; s++) {
    ticks(live, route, 6);
    seen.add(tape().join(","));
  }
  assert.ok(seen.size > 3, "the tape follows the mutation");
  assert.ok(tape().every((v) => v >= 0 && v <= 16383));
  // a lane with a length of its own
  c = setTuringTable(c, "turing", "length", 1, 5);
  const route2 = liveRouteOf(c)!;
  live.restart(route2);
  ticks(live, route2, 1);
  assert.equal(live.liveContext().stream!.read(handleOf(`${id}.tape 1`))!.length, 8);
  assert.equal(live.liveContext().stream!.read(handleOf(`${id}.tape 2`))!.length, 5, "the second lane is 5 steps long");
});

test("an event that is high when a module looks at it for the first time (the page was loaded) is no rise: no gate, no note from the very first step", () => {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "gate", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[2].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setKnob(c, "turing", "lock", 127);
  c = setKnob(c, g, "length", 125);
  const gateOf = (live: LivePath): number => live.liveContext().stream!.read(handleOf(`${g}.gate`))?.[0] ?? -1;
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  fillHigh(live, route);
  ticks(live, route, 1);
  assert.equal(gateOf(live), 0, "the first step is seen as the starting point, not as a trigger");
  ticks(live, route, 7);
  assert.equal(gateOf(live), 16383, "the next step is a trigger like any other");
});

test("memory from outside: `mem` selects a slot, `load` and `recall` act on it, `on slot change` recalls or loads when the number changes", () => {
  // two Math modules make numbers (a x b): the first is the number on `mem`, the second is a rise on `load`
  const build = (slotNumber: number, loadRise: boolean, change: number) => {
    let c = addModule(addModule(addModule(stepped(emptyChain()), "math", 0), "math", 1), "turing", 2);
    const [m0, m1, t] = c.modules.map((m) => m.id);
    c = setKnob(setKnob(c, m0, "a", slotNumber), m0, "b", 1);
    c = setKnob(setKnob(c, m1, "a", loadRise ? 12000 : 0), m1, "b", 1);
    c = setConn(setConn(c, t, { slot: "mem" }, { module: m0, out: "r1" }), t, { slot: "load" }, { module: m1, out: "r1" });
    c = setChoice(c, t, "memchange", change);
    return { c, t, m0, m1 };
  };
  const first = build(2, false, 0);
  const live = new LivePath();
  let route = liveRouteOf(first.c)!;
  live.restart(route);
  tick(live, route);
  // slot 2 holds a loop, the tape is another
  live.nodeCommand(first.t, { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 500 } });
  live.nodeCommand(first.t, { op: "own", cmd: { op: "store", slot: 1 } });
  live.nodeCommand(first.t, { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 900 } });
  tick(live, route);
  assert.equal(loopView(live, first.t)!.selected, 1, "the number 2 on `mem` selects the slot 2 (index 1)");
  assert.equal(loopView(live, first.t)!.lanes[0].steps[0], 900, "selecting changes no tape");
  // a rise on `load` loads the selected slot
  route = liveRouteOf(build(2, true, 0).c)!;
  tick(live, route);
  assert.equal(loopView(live, first.t)!.lanes[0].steps[0], 500, "a rise on `load` copies the selected slot into the tape");
  // the number changes: `on slot change` = load loads the new slot at once; = none only selects
  live.nodeCommand(first.t, { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 777 } });
  route = liveRouteOf(build(3, false, 0).c)!;
  tick(live, route);
  assert.equal(loopView(live, first.t)!.selected, 2);
  assert.equal(loopView(live, first.t)!.lanes[0].steps[0], 777, "with `none` a change of the number only selects");
  live.nodeCommand(first.t, { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 321 } });
  live.nodeCommand(first.t, { op: "own", cmd: { op: "store", slot: 3 } });
  live.nodeCommand(first.t, { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 888 } });
  route = liveRouteOf(build(4, false, 2).c)!;
  tick(live, route);
  assert.equal(loopView(live, first.t)!.lanes[0].steps[0], 321, "with `load` a change of the number loads the new slot");
  route = liveRouteOf(build(1, false, 1).c)!;
  tick(live, route);
  assert.equal(loopView(live, first.t)!.active, 0, "with `recall` a change of the number recalls the new slot (it becomes the source)");
  // a click on the page selects for the events too
  live.nodeCommand(first.t, { op: "own", cmd: { op: "select", slot: 7 } });
  assert.equal(loopView(live, first.t)!.selected, 7);
});

test("removing a lane recomputes the memory marker against the surviving lane's low value", () => {
  let chain = setTuringTable(strip(), "turing", "low", 0, 111);
  chain = setTuringTable(chain, "turing", "low", 1, 222);
  const live = new LivePath();
  const route = liveRouteOf(chain)!;
  live.restart(route);
  live.frame(route);
  live.nodeCommand("turing", { op: "own", cmd: { op: "clear" } });
  live.nodeCommand("turing", { op: "own", cmd: { op: "store", slot: 0 } });
  assert.equal(loopView(live, "turing")!.filled[0], false);
  live.nodeCommand("turing", { op: "own", cmd: { op: "removeLane", lane: 0 } });
  assert.equal(loopView(live, "turing")!.filled[0], false);
});

test("a gate dip follows the surviving Turing lane when a preceding lane is removed", () => {
  let chain = setKnob(strip(), "turing", "lock", 127);
  chain = setTuringTable(chain, "turing", "gated", 1, 1);
  let now = 0;
  const live = new LivePath(() => now);
  const route = liveRouteOf(chain)!;
  live.restart(route);
  for (let at = 0; at < 16; at++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at, value: 16383 } });
  for (const time of [0, 500]) {
    now = time;
    for (let i = 0; i < 6; i++) tick(live, route, now);
  }
  assert.equal(live.liveContext().stream!.read(handleOf("turing.cv 2"))![0], 0);
  live.nodeCommand("turing", { op: "own", cmd: { op: "removeLane", lane: 0 } });
  const reduced = liveRouteOf(removeLane(chain, "turing", 0))!;
  live.frame(reduced);
  assert.equal(live.liveContext().stream!.read(handleOf("turing.cv 2"))![0], 0);
  now++;
  live.frame(reduced);
  assert.equal(live.liveContext().stream!.read(handleOf("turing.cv 2"))![0], 16383);
});

test("inserting and deleting a lane step move its value and lock together", async () => {
  // (the edit itself; the page sends it as an edit of the clipboard, editClipboard)
  const { editStep } = await import("../../src/modules/turing/core.ts");
  const full = (v: number[]) => [...v, ...new Array(128 - v.length).fill(0)];
  const tape = { steps: full([10, 20, 30, 40, 50, 60]), locks: full([0, 1, 0, 0, 0, 1]) };
  editStep(tape, { at: 1, length: 4, action: "insert" }, 0);
  assert.deepEqual(tape.steps.slice(0, 6), [10, 10, 20, 30, 40, 60]);
  assert.deepEqual(tape.locks.slice(0, 6), [0, 0, 1, 0, 0, 1]);
  editStep(tape, { at: 1, length: 5, action: "delete" }, 0);
  assert.deepEqual(tape.steps.slice(0, 6), [10, 20, 30, 40, 0, 60]);
  assert.deepEqual(tape.locks.slice(0, 6), [0, 1, 0, 0, 0, 1]);
  const before = { steps: tape.steps.slice(), locks: tape.locks.slice() };
  assert.equal(editStep(tape, { at: 0, length: 1, action: "delete" }, 0), null, "the last step is not deleted");
  assert.equal(editStep(tape, { at: 127, length: 128, action: "insert" }, 0), null, "a full lane takes no more");
  assert.deepEqual(tape, before);
});

test("insert after the last step appends a copy of it to a lane that grows; a lane of fixed length has no room after its last step", async () => {
  const { editStep, clipboardEditLength, editLaneClipboard } = await import("../../src/modules/turing/core.ts");
  const full = (v: number[]) => [...v, ...new Array(128 - v.length).fill(0)];
  const tape = { steps: full([10, 20, 30, 40]), locks: full([0, 0, 0, 1]) };
  assert.equal(editStep(tape, { at: 4, length: 4, action: "insert" }, 0), 5);
  assert.deepEqual(tape.steps.slice(0, 5), [10, 20, 30, 40, 40]);
  assert.deepEqual(tape.locks.slice(0, 5), [0, 0, 0, 1, 1]);
  assert.equal(clipboardEditLength(5, false, { kind: "insert", at: 5, from: 4 }), 6, "a growing lane: after its last step");
  assert.equal(clipboardEditLength(5, true, { kind: "insert", at: 5, from: 4 }), null, "a fixed lane: no room after its last step");
  assert.equal(clipboardEditLength(5, false, { kind: "insert", at: 6, from: 4 }), null, "not past the end");
  const t2 = { steps: full([1, 2, 3]) };
  assert.equal(editLaneClipboard(t2, 3, false, { kind: "insert", at: 3, from: 2 }, 0), 4);
  assert.deepEqual(t2.steps.slice(0, 4), [1, 2, 3, 3]);
  assert.equal(editStep({ steps: full([1, 2, 3]) }, { at: 3, length: 3, action: "insert", fixed: true }, 0), null);
});
