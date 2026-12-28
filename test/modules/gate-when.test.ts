import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, resolve, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { tick, stepped } from "./drive.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { onBuses } from "../buses.ts";

/** A Turing module (lane 1: the gate lane, lane 2: the pitch lane), a Gate on its step with `in` from the lane 1, a Sample & Hold on the gate, and a MIDI out. The loops are as many steps as `lane1` says (16 here). */
function build(over: (c: ReturnType<typeof emptyChain>) => ReturnType<typeof emptyChain> = (c) => c) {
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "turing", 0), "gate", 1), "samplehold", 2), "midi-out", 3);
  const g = c.modules[1].id;
  const sh = c.modules[2].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, sh, { slot: "in" }, { module: "turing", out: "cv 2" });
  c = setConn(c, sh, { slot: "trigger" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: sh, out: "out" });
  c = setKnob(setKnob(setKnob(c, "turing", "lock", 127), g, "threshold", 64), g, "length", 30);
  return { c: over(c), g };
}

/** The messages of `ticks` clock ticks (24 to a quarter note, 120 bpm), with the loops set by `tape`. */
function play(c: ReturnType<typeof emptyChain>, ticks: number, tape: (live: LivePath, route: NonNullable<ReturnType<typeof liveRouteOf>>) => void): number[][] {
  const route = liveRouteOf(c)!;
  let now = 1000;
  const live = new LivePath(() => now);
  live.update(route);
  live.frame(route);
  live.endFrame();
  live.restart(route);
  tape(live, route);
  const msgs: number[][] = [];
  for (let i = 0; i < ticks; i++) {
    now += 60000 / 120 / 24;
    msgs.push(...tick(live, route, now));
  }
  return msgs;
}
const noteOns = (m: number[][]): number[][] => m.filter((x) => (x[0] & 0xf0) === 0x90 && x[2] > 0);

test("gate: one high step of the lane in 16: one gate per bar, and a Sample & Hold on the gate samples once per bar", () => {
  const { c } = build();
  const msgs = play(c, 3 * 96, (live, route) => {
    // lane 1: the first step of the bar is high, the others are low; lane 2: a different pitch value on every step
    live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 16383 } });
    for (let i = 0; i < 16; i++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: i, value: 4000 + 700 * i } });
  });
  const ons = noteOns(msgs);
  assert.equal(ons.length, 3, "one note in each of the three bars");
  assert.equal(new Set(ons.map((m) => m[1])).size, 1, "the pitch is the one of the first step every time: it was taken once per bar");
});

test("gate: the threshold is an inverse threshold: 0 opens nothing, 1 only the top value, 127 every value above 0", () => {
  const ons = (threshold: number, value: number): number => {
    const { c } = build((x) => setKnob(x, "gate", "threshold", threshold));
    return noteOns(play(c, 96, (live, route) => {
      for (let i = 0; i < 16; i++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: i === 0 ? 16383 : value } });
    })).length;
  };
  assert.equal(ons(0, 0), 0, "0: nothing");
  assert.equal(ons(1, 0), 1, "1: only the top (the high step)");
  assert.equal(ons(64, 8000), 1, "64: a value of 62 does not pass (62 + 64 < 127), the top does");
  assert.equal(ons(64, 8320), 16, "64: a value of 65 passes");
  assert.equal(ons(127, 0), 1, "127: every value above 0, a 0 is no gate whatever the threshold (only the high first step)");
  assert.equal(ons(127, 1), 16, "127: every value above 0");
});

test("gate: a trigger while the gate is open makes another gate (a note of its own), not a longer one", () => {
  // every step passes (threshold 0), the gate is longer than a step (500 ms, a step is 125 ms): each trigger ends the gate and starts the next
  let { c } = build();
  c = setKnob(setKnob(c, "gate", "threshold", 127), "gate", "length", 500);
  const msgs = play(c, 96, (live, route) => {
    for (let i = 0; i < 16; i++) {
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: 16383 } });
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: i, value: 8000 } });
    }
  });
  const ons = noteOns(msgs);
  const offs = msgs.filter((m) => (m[0] & 0xf0) === 0x80 || ((m[0] & 0xf0) === 0x90 && m[2] === 0));
  assert.ok(ons.length >= 14 && ons.length <= 16, `a note for each step: ${ons.length}`);
  assert.ok(offs.length >= ons.length - 1, `and a note-off before each new note: ${offs.length}`);
});

test("gate: long gates prolong: a trigger while the gate is open keeps it open, one note for the run of triggers", () => {
  let { c } = build();
  c = setChoice(setKnob(setKnob(c, "gate", "threshold", 127), "gate", "length", 500), "gate", "long", 1);
  const msgs = play(c, 96, (live, route) => {
    for (let i = 0; i < 16; i++) {
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: 16383 } });
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: i, value: 8000 } });
    }
  });
  assert.equal(noteOns(msgs).length, 1, "the gate never closes: one note");
});

test("gate: long gates ignore: a trigger while the gate is open is left out, the gate keeps its own length", () => {
  // a gate of 500 ms on steps of 125 ms: the triggers of the 3 steps inside it do nothing, the next gate opens at the first trigger after it closed
  let { c } = build();
  c = setChoice(setKnob(setKnob(c, "gate", "threshold", 127), "gate", "length", 500), "gate", "long", 2);
  const msgs = play(c, 96, (live, route) => {
    for (let i = 0; i < 16; i++) {
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: 16383 } });
      live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at: i, value: 8000 } });
    }
  });
  const ons = noteOns(msgs).length;
  assert.ok(ons >= 3 && ons <= 4, `one note for every fourth step or so (not 16 as retrigger, not 1 as prolong): ${ons}`);
});

test("gate: the length is in ms, never under the minimum; with bpm it is in 1/512 quarter notes", async () => {
  const { gateLengthMs } = await import("../../src/modules/gate/live.ts");
  assert.equal(gateLengthMs(null, 5), 20, "the minimum of the build");
  assert.equal(gateLengthMs(null, 700), 700);
  assert.equal(gateLengthMs(120, 512), 500, "a quarter note at 120 bpm");
  assert.equal(gateLengthMs(120, 128), 125, "a sixteenth");
  assert.equal(gateLengthMs(60, 128), 250);
  assert.equal(gateLengthMs(120, 1), (20 * 60000) / (512 * 120), "20/512 of a quarter note is the minimum");
});

test("Gate Heat uses drum-lane velocity scaling and honors the probability endpoints", () => {
  let c = addModule({ ...emptyChain(), published: ["Lane", "Trigger"] }, "gate", 0);
  c = setConn(c, "gate", { slot: "in" }, { bus: "Lane" });
  c = setConn(c, "gate", { slot: "trigger" }, { bus: "Trigger" });
  c = setChoice(c, "gate", "heat", 1);
  assert.equal(c.modules[0].knobs[0].label, "heat");
  const input = [0, 32 * 128, 64 * 128, 127 * 128];
  for (const heat of [0, 127]) {
    const path = new LivePath();
    const route = liveRouteOf(setKnob(c, "gate", "threshold", heat));
    path.buses = Stream.from({ Lane: input, Trigger: [0] });
    path.frame(route);
    onBuses(path).publish(handleOf("Trigger"), [16383]);
    path.frame(route);
    const out = path.liveContext().stream?.record()!;
    assert.deepEqual(out["gate.gate"], [0, heat ? 16383 : 0, 16383, 16383]);
    // sampled where a gate rose: a missed hit has none
    assert.deepEqual(out["gate.velocity"], [0, heat ? 65 * 128 : 0, 128, 127 * 128]);
  }
  const path = new LivePath();
  onBuses(path).publish(handleOf("Lane"), [123, 8201]);
  path.frame(liveRouteOf(setChoice(c, "gate", "heat", 0)));
  assert.deepEqual(path.liveContext().stream?.read(handleOf("gate.velocity")), [0, 0], "no gate has risen yet");
});

test("a missed Heat hit without a trigger is not redrawn while the voice stays high", () => {
  let c = addModule({ ...emptyChain(), published: ["Lane"] }, "gate", 0);
  c = setConn(c, "gate", { slot: "in" }, { bus: "Lane" });
  c = setKnob(setChoice(c, "gate", "heat", 1), "gate", "threshold", 0);
  const path = new LivePath();
  const frame = (value: number) => {
    onBuses(path).publish(handleOf("Lane"), [value]);
    path.frame(liveRouteOf(c));
    return path.liveContext().stream?.read(handleOf("gate.gate"));
  };
  frame(0);
  assert.deepEqual(frame(32 * 128), [0]);
  c = setKnob(c, "gate", "threshold", 127);
  assert.deepEqual(frame(32 * 128), [0]);
  frame(0);
  assert.deepEqual(frame(32 * 128), [16383]);
});

test("old Gate patches keep their auto velocity source when upgraded", () => {
  let c = emptyChain();
  for (const [at, type] of ["midi-in", "gate", "midi-out"].entries()) c = addModule(c, type, at);
  const legacy = { ...c, modules: c.modules.map((m) => m.type === "gate" ? { ...m, outputs: ["gate"] } : m) };
  const upgraded = upgradeChain(legacy);
  const velocity = upgraded.modules[2].inputs.find((slot) => slot.name === "velocity")!;
  assert.deepEqual(resolve(upgraded, 2, "velocity", velocity.conn), { module: "midi-in", out: "velocity" });
  assert.ok(upgraded.modules[1].outputs.includes("velocity"));
});

test("the same Gate Heat seed repeats its hit decision per voice", () => {
  let chain = addModule({ ...emptyChain(), published: ["Lane", "Seed", "Trigger"] }, "gate", 0);
  chain = setConn(chain, "gate", { slot: "in" }, { bus: "Lane" });
  chain = setConn(chain, "gate", { slot: "seed" }, { bus: "Seed" });
  chain = setConn(chain, "gate", { slot: "trigger" }, { bus: "Trigger" });
  const route = liveRouteOf(setChoice(chain, "gate", "heat", 1));
  const playSeed = (seed: number) => {
    const path = new LivePath();
    path.buses = Stream.from({ Lane: [32 * 128, 32 * 128], Seed: [seed], Trigger: [0] });
    path.frame(route);
    onBuses(path).publish(handleOf("Trigger"), [16383]);
    path.frame(route);
    return path.liveContext().stream?.read(handleOf("gate.gate"));
  };
  const seeds = Array.from({ length: 16 }, (_, i) => i);
  const decisions = seeds.map(playSeed);
  assert.ok(decisions.some((gates) => gates?.includes(0)));
  assert.ok(decisions.some((gates) => gates?.includes(16383)));
  assert.deepEqual(seeds.map(playSeed), decisions);
});

test("Gate velocity is sampled when the gate rises and held", () => {
  let c = addModule({ ...emptyChain(), published: ["Lane", "Trigger"] }, "gate", 0);
  c = setConn(c, "gate", { slot: "in" }, { bus: "Lane" });
  c = setConn(c, "gate", { slot: "trigger" }, { bus: "Trigger" });
  c = setKnob(c, "gate", "threshold", 127);
  const path = new LivePath();
  const route = liveRouteOf(c);
  const run = (lane: number, trigger: number) => {
    path.buses = Stream.from({ Lane: [lane], Trigger: [trigger] });
    path.frame(route);
    const v = path.liveContext().stream!.read(handleOf("gate.velocity"));
    path.endFrame();
    return v;
  };
  run(0, 0);
  assert.deepEqual(run(12000, 16383), [12000], "taken at the rise");
  assert.deepEqual(run(0, 0), [12000], "held when the input drops");
  assert.deepEqual(run(9000, 0), [12000], "and when it changes without a new gate");
});
