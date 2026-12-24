import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, renameInput, renameOutput, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addRepeatPair } from "../../src/modules/repeat/ops.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";

// The Repeat in the live path: through a MIDI out without a trigger, and on the steps of a trigger.

/** MIDI in → a Repeat with the buses pitch, gate and velocity (500 ms) → MIDI out; the timer steps every 10 ms. */
function notesRig() {
  let c = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "repeat", 1), "midi-out", 2);
  const id = c.modules[1].id;
  c = addRepeatPair(addRepeatPair(c, id), id);
  ["pitch", "gate", "velocity"].forEach((name, i) => {
    c = renameOutput(renameInput(c, id, `in ${i + 1}`, name), id, `out ${i + 1}`, name);
    c = setConn(c, id, { slot: `in ${i + 1}` }, "auto");
  });
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  let now = 0;
  const lp = new LivePath(() => now);
  const route = liveRouteOf(c)!;
  const sent: { at: number; msg: number[] }[] = [];
  const keep = (at: number, out: number[][]) => {
    for (const msg of out) if ((msg[0] & 0xe0) === 0x80) sent.push({ at, msg });
  };
  return {
    id,
    /** let the time run to `to` (ms) */
    run(to: number) {
      while (now < to) {
        now += 10;
        keep(now, lp.tick(route, now));
        lp.endFrame();
      }
    },
    key(note: number, vel: number) {
      keep(now, lp.handle(route, [vel > 0 ? 0x90 : 0x80, note, vel]));
      lp.endFrame();
    },
    hold(on: boolean) {
      lp.hold(id, on);
      keep(now, lp.frame(route, now));
      lp.endFrame();
    },
    /** the note-ons of a pitch from `from` on */
    ons(note: number, from = 0) {
      return sent.filter((s) => s.at >= from && (s.msg[0] & 0xf0) === 0x90 && s.msg[2] > 0 && s.msg[1] === note).map((s) => s.at);
    },
  };
}

test("a note shorter than the window plays again at every round of a press, and letting go brings the live input back", () => {
  const r = notesRig();
  r.run(100);
  r.key(60, 100);
  r.run(200);
  r.key(60, 0);
  r.run(400);
  assert.deepEqual(r.ons(60), [100], "idle the module is a cable: the note as it is");
  r.hold(true);
  r.run(1650);
  // the window is 500 ms before the press at 400: the note began 300 ms before it, so it plays 200 ms into every round
  const again = r.ons(60, 401);
  assert.equal(again.length, 3, `${again}`);
  assert.ok(Math.abs(again[0] - 600) <= 10 && Math.abs(again[1] - 1100) <= 10 && Math.abs(again[2] - 1600) <= 10, `${again}`);
  r.hold(false);
  r.key(64, 90);
  r.run(1700);
  assert.equal(r.ons(64).length, 1, "let go: the live key plays");
});

test("a note held across the wrap stays one note: the loop retriggers nothing", () => {
  const r = notesRig();
  r.run(50);
  r.key(62, 100);
  r.run(700);
  r.hold(true);
  r.run(2000);
  assert.deepEqual(r.ons(62).length, 1, "the key that is held is high in the whole window: no new note at a wrap");
});

/** Two Knobs: the first is the value of the pair, the second turns at every step and a Change makes the trigger of it. */
function stepsRig() {
  let c = addModule(addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "knobs", 0), "knobs", 1), "change", 2), "repeat", 3);
  const [value, beat, change, rep] = c.modules.map((m) => m.id);
  c = setConn(c, change, { slot: "in" }, { module: beat, out: "knob 1" });
  c = setConn(c, rep, { slot: "in 1" }, { module: value, out: "knob 1" });
  c = setConn(c, rep, { slot: "trigger" }, { module: change, out: "change" });
  let now = 0;
  const lp = new LivePath(() => now);
  let n = 0;
  const out = (): number => lp.liveContext().stream?.read(handleOf(`${rep}.out 1`))?.[0] ?? -1;
  const evaluate = () => {
    lp.frame(liveRouteOf(c)!, now);
    const v = out();
    lp.endFrame();
    return v;
  };
  evaluate();
  return {
    rep,
    /** the next step at `at` (ms): the value knob at `v`, a trigger */
    step(at: number, v: number): number {
      now = at;
      n++;
      c = setKnob(setKnob(c, value, "k1", v), beat, "k1", n % 2 === 0 ? 10 : 20);
      return evaluate();
    },
    /** an evaluation at `at` without a step (the value knob may move) */
    at(at: number, v?: number): number {
      now = at;
      if (v !== undefined) c = setKnob(c, value, "k1", v);
      return evaluate();
    },
    hold(on: boolean): number {
      lp.hold(rep, on);
      return evaluate();
    },
    /** the button goes down in the evaluation that the trigger of the next step comes in (a cable on the button, or a hand exactly on time) */
    holdWithStep(at: number, v: number): number {
      lp.hold(rep, true);
      return this.step(at, v);
    },
  };
}

test("with a trigger the loop follows the steps: a press up to half a step late belongs to the step that has been, which went out live: the loop comes in at the next trigger with its second step", () => {
  const r = stepsRig();
  // the steps 1 .. 8, 100 ms apart: the value knob is 10 × the step (on a 7 bit knob: a value of 14 bit)
  const seen: number[] = [];
  for (let s = 1; s <= 8; s++) seen[s] = r.step(s * 100, s * 10);
  assert.notEqual(r.at(820, 99), seen[8], "idle the module is a cable: the knob that moved, at once");
  // 20 ms after the trigger of step 8: the press belongs to it; the window is the 4 steps before it (4 .. 7). Step 8 went out live: it stays, nothing is played late
  assert.equal(r.at(820), r.hold(true), "the rest of the step that was sent stays live");
  assert.notEqual(r.at(830), seen[4], "not the first step of the loop, late");
  assert.equal(r.step(900, 110), seen[5], "the next trigger plays the second step of the loop: the rounds are counted from step 8");
  assert.equal(r.at(950, 120), seen[5], "between two triggers the step stays (also while the knob turns)");
  assert.equal(r.step(1000, 130), seen[6]);
  assert.equal(r.step(1100, 140), seen[7]);
  assert.equal(r.step(1200, 150), seen[4], "the wrap: the round begins again");
  r.hold(false);
  assert.notEqual(r.at(1210, 3), seen[4], "let go: the live value again");
});

test("with a trigger a press more than half a step late waits for the next trigger, and the loop starts on it", () => {
  const r = stepsRig();
  const seen: number[] = [];
  for (let s = 1; s <= 8; s++) seen[s] = r.step(s * 100, s * 10);
  r.at(870);
  const live = r.hold(true);
  assert.equal(live, seen[8], "70 ms late of a 100 ms step: the live input until the next trigger");
  seen[9] = -1;
  assert.equal(r.step(900, 90), seen[5], "the next trigger is step 9: the loop is the steps 5 .. 8");
  assert.equal(r.step(1000, 100), seen[6]);
});

test("the button held on the page reaches the Repeat through the engine (a Fader's gate still gets its own hold)", async () => {
  const { Engine } = await import("../../src/engine/engine.ts");
  let now = 0;
  const quiet = { sent: () => {}, received: () => {}, learned: () => {}, error: () => {}, clock: () => {} };
  const engine = new Engine({ sendTo: () => true }, quiet, () => now);
  const c = addModule(addModule({ ...emptyChain(), track: "R" }, "repeat", 0), "fader", 1);
  const [rep, fader] = c.modules.map((m) => m.id);
  engine.setTracks([{ id: "R", chain: c }]);
  now = 10;
  engine.tick(10);
  const lit = () => (engine.stageView("R", rep) as { gate: boolean }).gate;
  assert.equal(lit(), false);
  engine.hold("R", rep, true);
  assert.equal(lit(), true, "held: the repeat is on, at once");
  engine.hold("R", rep, false);
  assert.equal(lit(), false, "let go");
  const gateOf = () => (engine.stageView("R", fader) as { gate: boolean } | undefined)?.gate;
  assert.equal(gateOf(), false);
  engine.hold("R", fader, true);
  assert.equal(gateOf(), true, "the Fader's gate is held as before");
});

test("a press in the evaluation of the trigger itself plays the first step of the loop at once: nothing of that step went out yet", () => {
  const r = stepsRig();
  const seen: number[] = [];
  for (let s = 1; s <= 8; s++) seen[s] = r.step(s * 100, s * 10);
  assert.equal(r.holdWithStep(900, 90), seen[5], "step 9 plays the first step of the window 5 .. 8");
  assert.equal(r.step(1000, 100), seen[6]);
});

test("the button is high while any of its sources holds it: the hand and a Crossfader are sources of their own, one that lets go does not release the other", () => {
  const c = addModule(emptyChain(), "repeat", 0);
  const id = c.modules[0].id;
  const lp = new LivePath(() => 0);
  // a Crossfader presses it before the module was first evaluated (a project that is loaded): the runtime takes it when it is made
  lp.hold(id, true, "cross A");
  const route = liveRouteOf(c)!;
  lp.frame(route);
  const lit = () => (lp.stageView(id) as { gate: boolean }).gate;
  assert.equal(lit(), true);
  lp.hold(id, true, "hand");
  lp.hold(id, false, "cross A");
  lp.frame(route);
  assert.equal(lit(), true, "the hand still holds it");
  lp.hold(id, false, "hand");
  lp.frame(route);
  assert.equal(lit(), false, "no source: low");
  lp.hold(id, false, "hand");
  lp.frame(route);
  assert.equal(lit(), false, "a release that holds nothing changes nothing");
});

test("a Repeat keeps the longest window it could play, so a time that grows at the very press still finds what came before", async () => {
  const { repeatNode } = await import("../../src/modules/repeat/live.ts");
  const { BPM_MAX } = await import("../../src/modules/clock/runtime.ts");
  // a Repeat with the tempo and the time on buses (the time a switch gives: short while idle, long at the press, as a beat-repeat selector)
  let c: Chain = { ...addModule({ ...emptyChain(), track: "T" }, "repeat", 0), published: ["bpm", "time", "hold", "pitch"] };
  const id = c.modules[0].id;
  c = setConn(c, id, { slot: "in 1" }, { bus: "pitch" });
  c = setConn(c, id, { slot: "bpm" }, { bus: "bpm" });
  c = setConn(c, id, { slot: "repeat" }, { bus: "hold" });
  c = setConn(c, id, { knob: "time" }, { bus: "time" });
  c = setKnob(c, id, "time", 1);
  const node = repeatNode(c, 0);
  const rts = new Map<string, unknown>();
  const heard: number[] = [];
  const PRESS = 3000;
  // 120 bpm: a sixteenth is 125 ms; the pitch climbs every 125 ms; the time is 1/16 until the press, 16/16 (a bar) from it on
  for (let t = 0; t <= 5000; t += 10) {
    const ctx = {
      now: t,
      own: {},
      stream: new Stream(),
      runtime: (k: string, make: () => unknown) => (rts.get(k) ?? (rts.set(k, make()), rts.get(k))),
      buses: Stream.from({ bpm: [Math.round((120 / BPM_MAX) * 16383)], time: [(t >= PRESS ? 16 : 1) << 7], hold: [t >= PRESS ? 16383 : 0], pitch: [(40 + Math.floor(t / 125)) << 7] }),
    };
    node.eval(ctx as never, writeTo((out, sig) => {
      if (out === "out 1" && t >= PRESS) heard.push((sig[0] ?? 0) >> 7);
    }));
  }
  // the loop is the bar before the press (16 sixteenths: 1000 .. 3000 ms, the pitches 48 .. 63; the tempo comes as 14 bit, so the window may begin a hair before 1000: 47), round for round
  const distinct = [...new Set(heard)].sort((a, b) => a - b);
  for (let p = 48; p <= 63; p++) assert.ok(distinct.includes(p), `the loop holds the whole bar before the press (${p} missing), heard ${distinct.join(" ")}`);
  assert.ok(distinct[0] >= 47, `nothing from before the bar, heard ${distinct.join(" ")}`);
});
