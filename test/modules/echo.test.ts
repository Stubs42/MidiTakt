import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { addLane } from "../../src/modules/turing/ops.ts";
import { NO_LISTS, delayTicks, echoFactor, echoPan, echoShape, echoVelocity, falloffShape, panFactor, panOffset, planEcho, repetitionsOf } from "../../src/modules/echo/core.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("the velocity curve of the echoes is that of the velocity curve of Drums: 0 straight, +100 % flat at the top with a drop at the right edge, -100 % an immediate drop", () => {
  assert.equal(falloffShape(0, 0), 1, "from the top left ...");
  assert.equal(falloffShape(0, 1), 0, "... to the bottom right");
  assert.equal(falloffShape(0, 0.5), 0.5);
  assert.equal(falloffShape(1, 0.5), 1, "+100 %: a line at the top");
  assert.equal(falloffShape(1, 0.99), 1);
  assert.equal(falloffShape(1, 1), 0, "and the drop at the right edge");
  assert.equal(falloffShape(-1, 0), 1, "-100 %: the drop is at the left edge");
  assert.equal(falloffShape(-1, 0.01), 0);
  assert.ok(falloffShape(0.5, 0.5) > 0.5, "bent up");
  assert.ok(falloffShape(-0.5, 0.5) < 0.5, "bent down");
  assert.ok(Math.abs(falloffShape(-0.5, 0.5) - 0.25) < 1e-9, "the exponent is that of the velocity curve: 1 / (1 + u)");
});

test("the shape the echoes lie on: the last echo is at the right edge, where the drop of +100 % belongs to the repetition after it", () => {
  assert.equal(echoShape(1, 0.5), 1, "inside: as the curve");
  assert.equal(echoShape(1, 1), 1, "+100 % at the last echo: the drop is after it, so it keeps everything");
  assert.equal(echoShape(0, 1), 0, "0 %: the straight line ends at 0");
  assert.equal(echoShape(-1, 1), 0, "-100 %: the immediate drop leaves nothing");
});

test("the velocity of an echo: the falloff is the velocity of the last echo, spread over the echoes; 0 is no echo", () => {
  assert.equal(echoFactor(1, 3, 0, 0), 1, "no falloff: as loud as the note");
  assert.ok(Math.abs(echoFactor(2, 3, 1, 0) - 1 / 3) < 1e-9, "100 %, straight, 3 echoes: each a third lower (2/3 at the second)");
  assert.equal(echoFactor(3, 3, 1, 0), 0, "and the last at 0: it is not played");
  assert.equal(echoFactor(1, 1, 1, 0), 0, "one echo at 100 %: it has no velocity at all (not the 50 % of before)");
  assert.equal(echoFactor(1, 1, 0.5, 0), 0.5, "half the falloff: half the velocity");
  assert.equal(echoVelocity(100, 1, 2, 1, 0), 50, "the first of 2 echoes at half ...");
  assert.equal(echoVelocity(100, 2, 2, 1, 0), 0, "... and the last at nothing");
  assert.equal(echoVelocity(100, 1, 3, 1, -1), 0, "-100 % curve and 100 % falloff: nothing is heard");
  assert.equal(echoVelocity(100, 1, 3, 1, 1), 100, "+100 %: every echo is as loud as the note");
  assert.equal(echoVelocity(100, 1, 3, 0.5, -1), 50, "-100 % and 50 %: every echo at half (the falloff is how low it gets)");
  assert.equal(echoVelocity(100, 2, 3, 0, -1), 100, "no falloff: no fall, whatever the curve");
  assert.equal(echoVelocity(1, 2, 3, 1, 0), 0, "rounds to 0: not played");
});

test("the pan curve is the velocity curve: how much of the pan is left along the repetitions", () => {
  const pan = (curve: number, k: number): number => planEcho({ ...base, count: 3, pan: 1, side: 0, panCurve: curve }, NO_LISTS, () => 0).offsets[k - 1];
  assert.deepEqual([1, 2, 3].map((k) => pan(1, k)), [-63, 63, -63], "+100 %: every echo has the whole pan, alternating");
  assert.deepEqual([1, 2, 3].map((k) => pan(0, k)), [-42, 21, 0], "0 %: a straight fall: 2/3, 1/3 and then the centre of the note");
  assert.deepEqual([1, 2, 3].map((k) => pan(-1, k)), [0, 0, 0].map((x) => x - 0), "-100 %: nothing is left");
});

test("the pan of an echo: none at 0, alternating from the side of the first, or at random; added to the pan of the note", () => {
  assert.equal(panOffset(0, 1, 0, 1, () => 0.9), 0, "no pan");
  assert.equal(panOffset(0, 1, 1, 1, () => 0), -63, "left first");
  assert.equal(panOffset(0, 2, 1, 1, () => 0), 63);
  assert.equal(panOffset(1, 1, 1, 1, () => 0), 63, "right first");
  assert.equal(panOffset(1, 2, 1, 1, () => 0), -63);
  assert.equal(panOffset(0, 1, 0.5, 1, () => 0), -32);
  assert.equal(panOffset(0, 1, 1, 0.5, () => 0), -32, "the pan curve takes part of it");
  assert.equal(panOffset(2, 1, 1, 1, () => 0), -63, "random: the draw 0 is the far left");
  assert.equal(panOffset(2, 1, 1, 1, () => 0.5), 0);
  assert.equal(panOffset(2, 1, 0.5, 1, () => 1), 32);
  assert.equal(echoPan(64, -63), 1);
  assert.equal(echoPan(100, 63), 127, "inside 0..127");
  assert.equal(echoPan(10, -63), 0);
});

const base = { velocity: 100, count: 3, gap: 6, falloff: 0.5, curve: 0, pan: 0, side: 0, panCurve: 0, panShape: 0, ticksPerUnit: 6, delayMin: 1, delayMax: 64 };

test("the plan of the echoes of a note: the knobs alone give equal distances, the lists replace their part", () => {
  const knobs = planEcho(base, NO_LISTS, () => 0.5);
  assert.deepEqual(knobs.starts, [6, 12, 18]);
  assert.equal(knobs.end, 24, "one more gap: the repetition after the last");
  assert.deepEqual(knobs.offsets, [0, 0, 0]);
  // delays: the distances between the taps, as values of the knob (1 .. 64 sixteenths); all the same: an ordinary delay
  const unit = (n: number): number => Math.round(((n - 1) / 63) * 16383);
  assert.equal(delayTicks(unit(1), base), 6);
  assert.equal(delayTicks(unit(4), base), 24);
  assert.deepEqual(planEcho({ ...base, count: 3 }, { ...NO_LISTS, delays: [unit(2), unit(2), unit(2)] }, () => 0).starts, [12, 24, 36]);
  const multi = planEcho({ ...base, count: 3 }, { ...NO_LISTS, delays: [unit(1), unit(3), unit(2)] }, () => 0);
  assert.deepEqual(multi.starts, [6, 24, 36], "the distances add up");
  assert.equal(multi.end, 48, "and the display ends one more gap after the last tap");
  // 32nd notes: a value of the knob is 3 ticks
  assert.equal(delayTicks(unit(1), { ...base, ticksPerUnit: 3 }), 3);
  // velocities: a share of the velocity of the note; 0 is a rest
  const v = planEcho({ ...base, count: 3 }, { ...NO_LISTS, velocities: [16383, 0, 8192] }, () => 0);
  assert.deepEqual(v.velocities, [100, 0, 50]);
  // the last element repeats when a list is shorter
  assert.deepEqual(planEcho({ ...base, count: 3 }, { ...NO_LISTS, velocities: [16383, 8192] }, () => 0).velocities, [100, 50, 50]);
  // pans: around the centre, the middle of the range is no move
  const p = planEcho({ ...base, count: 3 }, { ...NO_LISTS, pans: [0, 8256, 16383] }, () => 0);
  assert.deepEqual(p.offsets, [-64, 0, 63]);
});

test("the number of echoes: the longest list that is connected, else the knob; never more than the limit", () => {
  assert.equal(repetitionsOf(3, NO_LISTS, 15), 3);
  assert.equal(repetitionsOf(3, { ...NO_LISTS, velocities: [1, 2, 3, 4, 5] }, 15), 5);
  assert.equal(repetitionsOf(3, { velocities: [1, 2], pans: [1, 2, 3, 4], delays: [] }, 15), 4);
  assert.equal(repetitionsOf(3, { ...NO_LISTS, delays: new Array(20).fill(1) }, 15), 15);
});

/** A Clock (a device), MIDI in with one voice, the Echo module (2 echoes a sixteenth apart, the falloff at its default of half — so every echo is still heard), MIDI out. */
function build(over: (c: Chain) => Chain = (c) => c) {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "midi-in", 1), "echo", 2), "midi-out", 3);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  // (the Echo counts the ticks of the Clock: on auto it would find the nearer clock of the MIDI in)
  c = setConn(c, "echo", { slot: "clock" }, { module: "clock", out: "clock" });
  // (a fixed salt: a new module gets a random one)
  c = setKnob(setKnob(setKnob(setKnob(c, "echo", "count", 2), "echo", "time", 1), "echo", "falloff", 64), "echo", "id", 500);
  c = over(c);
  let t = 0;
  // the time of the page is the time of the clock messages
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      lp.input(route, [0xf8], "DEV", t);
      t += 21;
      sent.push(...lp.frame(route));
      lp.endFrame();
    }
  };
  // the start of the clock: its ticks count from here
  lp.input(route, [0xfa], "DEV", t);
  t += 21;
  lp.frame(route);
  lp.endFrame();
  const sent: number[][] = [];
  const out = (name: string): readonly number[] => lp.liveContext().stream!.read(handleOf(`echo.${name}`)) ?? [];
  const high = (): number[] => out("gate").map((g) => (g >= 8192 ? 1 : 0));
  const note = (on: boolean, velocity = 100): void => void sent.push(...lp.handle(route, on ? [0x90, 60, velocity] : [0x80, 60, 0]));
  return { lp, route, tick, out, high, note, sent };
}

const to7 = (v: number): number => v >> 7;
const from7 = (v: number): number => Math.round((v * 16383) / 127);

test("an echo is a delayed copy of the note: it starts a step later and ends a step after the note ends; the voices that come in keep their place", () => {
  const h = build();
  h.note(true);
  assert.deepEqual(h.high(), [1, 0, 0], "the note first, the echoes follow in rounds");
  h.tick(4);
  h.note(false);
  assert.deepEqual(h.high(), [0, 0, 0], "the note ends after 4 ticks");
  h.tick(1);
  assert.deepEqual(h.high(), [0, 0, 0], "5 ticks: not yet a sixteenth");
  h.tick(1);
  assert.deepEqual(h.high(), [0, 1, 0], "6 ticks: the first echo");
  h.tick(3);
  assert.deepEqual(h.high(), [0, 1, 0], "9 ticks: it is as long as the note (4 ticks: 6 to 10)");
  h.tick(1);
  assert.deepEqual(h.high(), [0, 0, 0], "10 ticks: it has ended");
  h.tick(2);
  assert.deepEqual(h.high(), [0, 0, 1], "12 ticks: the second echo");
  h.tick(4);
  assert.deepEqual(h.high(), [0, 0, 0]);
});

test("the velocity and the pitch of the echoes follow the note and the falloff", () => {
  const h = build();
  h.note(true);
  h.tick(12);
  assert.deepEqual(h.out("velocity").map(to7), [100, 75, 50], "straight, the falloff at half: three quarters at the first echo, half at the last");
  assert.deepEqual(h.out("pitch").map(to7), [60, 60, 60]);
  // 100 %: the last of the echoes is at 0 and is not played (it was 1/3 of the velocity before the falloff was spread over the echoes themselves)
  const last = build((c) => setKnob(c, "echo", "falloff", 127));
  last.note(true);
  last.tick(4);
  last.note(false);
  last.tick(2);
  assert.deepEqual(last.high(), [0, 1, 0], "a falloff of 100 %: the first echo has half the velocity ...");
  last.tick(6);
  assert.deepEqual(last.high(), [0, 0, 0], "... and the last has none");
});

test("an echo with no velocity is not played", () => {
  const h = build();
  h.note(true, 1);
  h.tick(12);
  assert.deepEqual(h.high(), [1, 1, 0], "velocity 1: the second echo rounds to 0");
});

/** The Echo with a Turing module in front of it: lane 1 is the pan that comes in, lane 2 the seed. `side`: 0 left first, 1 right first, 2 random; `pan` 0..127. */
function withTuring(pan: number, side: number, curve = 100) {
  return build((c) => {
    let d = addModule(c, "turing", 1);
    d = addLane(d, "turing");
    d = setConn(setConn(d, "echo", { slot: "pan" }, { module: "turing", out: "cv 1" }), "echo", { slot: "seed" }, { module: "turing", out: "cv 2" });
    return setChoice(setKnob(setKnob(setKnob(d, "turing", "lock", 127), "echo", "pan", pan), "echo", "pancurve", curve), "echo", "panside", side);
  });
}
/** Every step of a lane of the Turing module is this value (the module steps with the clock). */
const fill = (h: ReturnType<typeof withTuring>, lane: number, value: number): void => {
  for (let at = 0; at < 16; at++) h.lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane, at, value } });
};

test("the pan that comes in is the centre: the pan out is that pan plus the pan of the echo", () => {
  const off = withTuring(0, 0);
  fill(off, 0, from7(32));
  off.note(true);
  off.tick(12);
  assert.deepEqual(off.out("pan").map(to7), [32, 32, 32], "no pan: the echoes keep the pan that came in");
  const pp = withTuring(127, 0);
  fill(pp, 0, from7(32));
  pp.note(true);
  pp.tick(12);
  assert.deepEqual(pp.out("pan").map(to7), [32, 0, 95], "from 32: the first echo left (stops at 0), the second right by 63");
  const right = withTuring(127, 1);
  fill(right, 0, from7(64));
  right.note(true);
  right.tick(12);
  assert.deepEqual(right.out("pan").map(to7), [64, 127, 1], "the first echo to the right");
});

test("the pan curve: at 0 % the pan falls straight along the repetitions, as the velocity does", () => {
  const h = withTuring(127, 0, 0);
  fill(h, 0, from7(64));
  h.note(true);
  h.tick(12);
  assert.deepEqual(h.out("pan").map(to7), [64, 32, 64], "the first echo half the pan to the left, the last at the centre of the note (2 echoes: half of the pan for each step)");
});

test("random pan: the same seed gives the same pans for the same echoes, another seed other ones", () => {
  const pans = (seed: number): number[] => {
    const h = withTuring(127, 2);
    fill(h, 0, from7(64));
    fill(h, 1, seed);
    h.note(true);
    h.tick(12);
    return h.out("pan").map(to7);
  };
  assert.deepEqual(pans(1234), pans(1234));
  assert.notDeepEqual(pans(1234), pans(4321));
  assert.equal(pans(1234)[0], 64, "the note itself is not moved");
});

test("without ticks the echoes wait", () => {
  const h = build();
  h.note(true);
  assert.deepEqual(h.high(), [1, 0, 0]);
});

/** The Echo with a Turing module in front of it whose three lanes (3 steps long) are the lists: `delays`, `velocities` and `pans`. */
function withLists(delays: number[], velocities: number[], pans: number[]) {
  const h = build((c) => {
    let d = addModule(c, "turing", 1);
    d = addLane(addLane(d, "turing"), "turing");
    d = setConn(setConn(setConn(d, "echo", { slot: "delays" }, { module: "turing", out: "tape 1" }), "echo", { slot: "velocities" }, { module: "turing", out: "tape 2" }), "echo", { slot: "pans" }, { module: "turing", out: "tape 3" });
    return setChoice(setKnob(setKnob(d, "turing", "lock", 127), "turing", "length", 3), "echo", "multitap", 1);
  });
  [delays, velocities, pans].forEach((list, lane) => list.forEach((value, at) => h.lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane, at, value } })));
  return h;
}

test("lists make the pattern: the longest says how many echoes, the delays are the distances, a velocity of 0 is a rest, the pans are around the centre", () => {
  const unit = (n: number): number => Math.round(((n - 1) / 63) * 16383);
  const h = withLists([unit(1), unit(3), unit(2)], [16383, 0, 8192], [0, 8256, 16383]);
  h.note(true);
  h.tick(3);
  h.note(false);
  assert.deepEqual(h.high(), [0, 0, 0, 0], "the note and three echoes: the lists have three elements");
  h.tick(3);
  assert.deepEqual(h.high(), [0, 1, 0, 0], "the first distance is one sixteenth (6 ticks)");
  h.tick(18);
  assert.deepEqual(h.high(), [0, 0, 0, 0], "the second echo is a rest: it does not play (at 24 ticks)");
  h.tick(12);
  assert.deepEqual(h.high(), [0, 0, 0, 1], "the third comes 2 sixteenths after the second: 36 ticks");
  assert.equal(to7(h.out("velocity")[3]), 50, "half of the velocity of the note");
  assert.deepEqual(h.out("pan").map(to7), [64, 0, 64, 127], "the pans around the centre: far left, none, far right");
});

test("a delay list with equal values is an ordinary delay", () => {
  const unit = (n: number): number => Math.round(((n - 1) / 63) * 16383);
  const h = withLists([unit(2), unit(2), unit(2)], [16383, 16383, 16383], [8256, 8256, 8256]);
  h.note(true);
  h.tick(3);
  h.note(false);
  h.tick(9);
  assert.deepEqual(h.high(), [0, 1, 0, 0], "12 ticks");
  h.tick(12);
  assert.deepEqual(h.high(), [0, 0, 1, 0], "24 ticks");
  h.tick(12);
  assert.deepEqual(h.high(), [0, 0, 0, 1], "36 ticks");
});

test("long notes: whenever a gate is to rise while the gate of the same pitch is high (the note that came in or an echo that rings), retrigger, prolong, no echo or skip", () => {
  // note on at 0, off at 8 ticks, three echoes 6 ticks apart: the echoes would sound 6..14, 12..20 and 18..26
  const at = (mode: number): number[][] => {
    const h = build((c) => setChoice(setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1), "echo", "overlap", mode));
    const seen: number[][] = [];
    h.note(true);
    for (let t = 1; t <= 28; t++) {
      if (t === 9) h.note(false);
      h.tick(1);
      seen.push(h.high());
    }
    return seen;
  };
  const row = (seen: number[][], tick: number): number[] => seen[tick - 1];
  const skip = at(3);
  assert.deepEqual(row(skip, 7), [1, 0, 0, 0], "skip: the first echo is due while the note is still on: left out");
  assert.deepEqual(row(skip, 13), [0, 0, 1, 0], "the second comes after the note has ended: it plays (12..20)");
  assert.deepEqual(row(skip, 19), [0, 0, 1, 0], "the third is due while the second sounds: left out");
  assert.deepEqual(row(skip, 21), [0, 0, 0, 0], "so a note a little longer than the time gets every second echo");
  const prolong = at(1);
  assert.deepEqual(row(prolong, 7), [1, 0, 0, 0], "prolong: the echoes run into the note");
  assert.deepEqual(row(prolong, 20), [1, 0, 0, 0], "the note on the output goes on after it ended on the input (8)");
  assert.deepEqual(row(prolong, 25), [1, 0, 0, 0], "until the end of the last echo (26)");
  assert.deepEqual(row(prolong, 27), [0, 0, 0, 0]);
  const retrigger = at(0);
  assert.deepEqual(row(retrigger, 7), [1, 1, 0, 0], "retrigger: the echo plays while the note is on, and is cut where the next begins");
  assert.deepEqual(row(retrigger, 13), [0, 0, 1, 0]);
  assert.deepEqual(row(retrigger, 19), [0, 0, 0, 1]);
  const none = at(2);
  assert.ok(none.every((r) => r.slice(1).every((x) => x === 0)), "no echo: a note that is still on when its first echo is due has none");
  // a short note: the same in every mode
  for (const mode of [0, 1, 2, 3]) {
    const h = build((c) => setChoice(setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1), "echo", "overlap", mode));
    h.note(true);
    h.tick(2);
    h.note(false);
    h.tick(4);
    assert.deepEqual(h.high().slice(1), [1, 0, 0], `a short note, mode ${mode}`);
  }
});

test("long notes: a note that comes in while an echo of the same pitch rings, and an echo that is due while a note of that pitch is on", () => {
  // note A 0..5: echoes 6..11 and 12..17; note B on at 7, held: its input sounds from 7
  const run = (mode: number): { at7: number[]; at8: number[]; at12: number[] } => {
    const h = build((c) => setChoice(setKnob(setKnob(c, "echo", "count", 2), "echo", "time", 1), "echo", "overlap", mode));
    h.note(true);
    h.tick(5);
    h.note(false);
    h.tick(2);
    h.note(true);
    const at7 = h.high();
    h.tick(1);
    const at8 = h.high();
    h.tick(4);
    return { at7, at8, at12: h.high() };
  };
  const retrigger = run(0);
  // a note that comes in is always played: MIDI out plays a pitch as one note, so every voice of the pitch goes low for one evaluation first
  assert.deepEqual(retrigger.at7, [0, 0, 0], "retrigger: the note that comes in comes after a dip (the echo that rings is cut)");
  assert.deepEqual(retrigger.at8, [1, 0, 0], "and the echo that rang is cut by the new note");
  // the second echo of note A is due while note B, a younger one, is on: it gives way
  assert.deepEqual(retrigger.at12, [1, 0, 0], "an echo of an older note does not cut a younger note");
  const skip = run(3);
  assert.deepEqual(skip.at7, [0, 0, 0], "skip: the note that comes in is played as well (the pitch goes low for one evaluation)");
  assert.deepEqual(skip.at8, [1, 1, 0], "and the echo that rings goes on");
  assert.equal(skip.at12[2], 0, "the echo that is due while the note sounds is left out");
});

test("a note that comes in while an echo of its pitch rings is heard: the pitch goes low for one evaluation and the note comes with its own velocity", () => {
  // note A 0..3, two echoes 6 ticks apart: the second one rings from 12 to 15
  const h = build((c) => setKnob(c, "echo", "count", 2));
  h.note(true);
  h.tick(3);
  h.note(false);
  h.tick(9);
  assert.deepEqual(h.high(), [0, 0, 1], "the second echo rings");
  const before = h.sent.length;
  h.note(true, 90);
  h.tick(2);
  const messages = h.sent.slice(before).map((m) => ((m[0] & 0xf0) === 0x90 ? `on ${m[2]}` : (m[0] & 0xf0) === 0x80 ? "off" : "other"));
  assert.deepEqual(messages, ["off", "on 90"], "the echo ends, and the note that came in is played, as loud as it came in");
});

test("the velocity of a pitch is that of the youngest onset: an echo never takes the velocity of the note that came in", () => {
  // the second note comes at 12, exactly when the second echo of the first one is due
  const h = build((c) => setKnob(c, "echo", "count", 2));
  h.note(true);
  h.tick(3);
  h.note(false);
  h.tick(9);
  const before = h.sent.length;
  h.note(true, 90);
  h.tick(2);
  const ons = h.sent.slice(before).filter((m) => (m[0] & 0xf0) === 0x90).map((m) => m[2]);
  assert.deepEqual(ons, [90], "the note's velocity, not the lower one of the echo that was due with it");
});

test("every note of a key that comes again is heard, with its own velocity, however many echoes ring on its pitch (eight)", () => {
  const h = build((c) => setKnob(c, "echo", "count", 8));
  // eighth notes of one key, eight echoes a sixteenth apart: the echoes of the notes before ring through the next ones
  const press = (velocity: number): number[] => {
    const before = h.sent.length;
    h.note(true, velocity);
    h.tick(4);
    h.note(false);
    h.tick(8);
    return h.sent.slice(before).filter((m) => (m[0] & 0xf0) === 0x90).map((m) => m[2]);
  };
  assert.deepEqual(press(100).slice(0, 1), [100], "the first note");
  assert.deepEqual(press(90).slice(0, 1), [90], "the second, though echoes of the first ring");
  assert.deepEqual(press(80).slice(0, 1), [80], "the third, though echoes of both ring");
});

test("the pan of a pitch is that of the youngest onset too: an echo does not move the note that comes in", () => {
  const h = build((c) => setChoice(setKnob(setConn(c, "midi-out", { slot: "pan" }, { module: "echo", out: "pan" }), "echo", "pan", 127), "echo", "panside", 0));
  h.note(true);
  h.tick(3);
  h.note(false);
  h.tick(4);
  // (the first echo rings from 6 to 9, to the left of the centre; the note itself is in the middle)
  assert.deepEqual(h.high(), [0, 1, 0], "the first echo rings");
  const before = h.sent.length;
  h.note(true);
  h.tick(2);
  const sent = h.sent.slice(before).map((m) => ((m[0] & 0xf0) === 0xb0 && m[1] === 10 ? `pan ${m[2]}` : (m[0] & 0xf0) === 0x90 ? "on" : (m[0] & 0xf0) === 0x80 ? "off" : "other"));
  assert.deepEqual(sent, ["off", "pan 64", "on"], "the note that came in takes the pitch back to its own pan (the centre)");
});

test("the lists are only read while the multitap slots are on", () => {
  const off = build((c) => {
    let d = addModule(c, "turing", 1);
    d = addLane(d, "turing");
    d = setConn(d, "echo", { slot: "velocities" }, { module: "turing", out: "tape 1" });
    return setKnob(d, "turing", "length", 5);
  });
  off.note(true);
  assert.deepEqual(off.high(), [1, 0, 0], "the knob count of 2 echoes, not the 5 of the list");
});

test("without a cable on clock the echoes run on the time of the Track, and notes that wait do not pile up", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1), "midi-out", 2);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  // (no clock cable: on auto it would find the clock of the MIDI in)
  c = setConn(c, "echo", { slot: "clock" }, "none");
  // (without a clock cable the time is in ms: 125 ms is a sixteenth note at 120 bpm)
  c = setKnob(setKnob(setKnob(c, "echo", "count", 2), "echo", "ms", 125), "echo", "falloff", 127);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const high = (): number[] => (lp.liveContext().stream!.read(handleOf("echo.gate")) ?? []).map((g) => (g >= 8192 ? 1 : 0));
  // (the timer has run before the first key)
  lp.frame(route);
  lp.handle(route, [0x90, 60, 100]);
  assert.deepEqual(high(), [1, 0, 0]);
  t = 60;
  lp.frame(route);
  assert.deepEqual(high(), [1, 0, 0], "60 ms: a sixteenth at 120 bpm is 125 ms");
  t = 130;
  lp.frame(route);
  assert.deepEqual(high(), [0, 0, 0], "130 ms: the first echo is due while the note is on: the pitch is low for this evaluation (MIDI out plays a pitch as one note)");
  t = 140;
  lp.frame(route);
  assert.deepEqual(high(), [1, 1, 0], "and the echo follows");
  // a great many notes: the time goes on, nothing piles up (the work stays small and the notes still come out)
  const started = performance.now();
  for (let i = 0; i < 400; i++) {
    t += 20;
    lp.handle(route, [0x80, 60, 0]);
    t += 5;
    lp.handle(route, [0x90, 60 + (i % 5), 100]);
    lp.frame(route);
  }
  assert.ok(performance.now() - started < 3000, "400 notes in well under 3 seconds");
});

test("MIDI out sends the pan of a voice as CC 10 before its note-on: the notes and the echoes each with their pan", () => {
  const h = build((c) => setChoice(setKnob(setConn(c, "midi-out", { slot: "pan" }, { module: "echo", out: "pan" }), "echo", "pan", 127), "echo", "panside", 0));
  h.note(true);
  // (one evaluation more: an echo that starts while the pitch rings begins after a dip)
  h.tick(13);
  const cc = h.sent.filter((m) => (m[0] & 0xf0) === 0xb0 && m[1] === 10).map((m) => m[2]);
  assert.deepEqual(cc, [64, 1, 127], "the note at the centre, the first echo left, the second right");
  // the pan comes before the note-on that it belongs to
  const order = h.sent.filter((m) => ((m[0] & 0xf0) === 0xb0 && m[1] === 10) || (m[0] & 0xf0) === 0x90).map((m) => ((m[0] & 0xf0) === 0xb0 ? `pan ${m[2]}` : "on"));
  assert.deepEqual(order, ["pan 64", "on", "pan 1", "on", "pan 127", "on"]);
});

test("MIDI out sends no pan while its input is not connected", () => {
  const h = build();
  h.note(true);
  h.tick(12);
  assert.equal(h.sent.some((m) => (m[0] & 0xf0) === 0xb0 && m[1] === 10), false);
});

test("accel: each gap is 0.7 times the one before for each 100 % (a bouncing ball), longer below 0, equal at 0", () => {
  const starts = (accel: number): number[] => planEcho({ ...base, count: 4, gap: 24, accel }, NO_LISTS, () => 0).starts;
  assert.deepEqual(starts(0), [24, 48, 72, 96], "equal gaps");
  assert.deepEqual(starts(1), [24, 24 + 17, 24 + 17 + 12, 24 + 17 + 12 + 8], "24, 17, 12, 8");
  const slow = starts(-1);
  assert.ok(slow[1] - slow[0] > 24 && slow[3] - slow[2] > slow[2] - slow[1], "slower and slower");
  assert.equal(planEcho({ ...base, count: 8, gap: 2, accel: 1 }, NO_LISTS, () => 0).starts.every((s, i, a) => i === 0 || s - a[i - 1] >= 1), true, "never less than a tick");
});

test("count 0 switches the echoes off: the notes pass through and nothing is repeated", () => {
  const h = build((c) => setKnob(c, "echo", "count", 0));
  h.note(true);
  h.tick(12);
  assert.equal(h.sent.filter((m) => (m[0] & 0xf0) === 0x90).length, 1, "only the note itself");
  assert.equal(planEcho({ ...base, count: 0 }, NO_LISTS, () => 0).starts.length, 0);
});

test("the display sees every note that comes in, also a short one that is over before the page looks: the onsets are counted", () => {
  const h = build((c) => setKnob(c, "echo", "count", 0));
  const onsets = (): number[] => ((h.lp.stageView("echo") as { onsets: number[] } | undefined)?.onsets ?? []).slice();
  h.tick(2);
  const before = onsets()[0] ?? 0;
  for (let k = 0; k < 3; k++) {
    h.note(true);
    h.tick(1);
    h.note(false);
    h.tick(1);
  }
  assert.equal((onsets()[0] ?? 0) - before, 3, "three notes, three onsets, whatever the page does in between");
});

test("a knob makes no sound by itself: echoes that were taken away by turning the count down do not come back when it is turned up again", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "midi-in", 1), "echo", 2), "midi-out", 3);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  // (the Echo counts the ticks of the Clock: on auto it would find the nearer clock of the MIDI in)
  c = setConn(c, "echo", { slot: "clock" }, { module: "clock", out: "clock" });
  let t = 0;
  const lp = new LivePath(() => t);
  let route = liveRouteOf(setKnob(c, "echo", "count", 3))!;
  const sent: number[][] = [];
  const run = (n: number): void => {
    for (let i = 0; i < n; i++) {
      lp.input(route, [0xf8], "DEV", t);
      t += 21;
      sent.push(...lp.frame(route));
      lp.endFrame();
    }
  };
  const count = (n: number): void => {
    route = liveRouteOf(setKnob(c, "echo", "count", n))!;
  };
  count(3);
  lp.input(route, [0xfa], "DEV", t);
  run(5);
  sent.push(...lp.handle(route, [0x90, 60, 100]));
  run(3);
  sent.push(...lp.handle(route, [0x80, 60, 0]));
  run(2);
  count(0);
  run(4);
  const before = sent.length;
  count(1);
  run(40);
  assert.deepEqual(sent.slice(before), [], "nothing is sent: the first echo of that note was taken away when the count went down");
});

test("the display is told when the note and each of its echoes begin: the note first, then echo 1, 2, 3 in turn, each once, and an echo that is left out by the long notes rule is no event", () => {
  const h = build((c) => setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1));
  const view = (): { onsets: number[]; onsetAt: number[] } => h.lp.stageView("echo") as { onsets: number[]; onsetAt: number[] };
  h.tick(2);
  h.note(true);
  h.tick(1);
  assert.deepEqual(view().onsets.slice(0, 4), [1], "only the note so far");
  const order: number[] = [];
  let seen = view().onsets.slice();
  for (let i = 0; i < 80; i++) {
    h.tick(1);
    const now = view().onsets;
    now.forEach((c, k) => {
      if (c > (seen[k] ?? 0)) order.push(k);
    });
    seen = now.slice();
  }
  assert.deepEqual(order, [1, 2, 3], "the echoes one after the other");
  assert.deepEqual(view().onsets.slice(0, 4), [1, 1, 1, 1], "each began once");
  assert.ok(view().onsetAt[1] < view().onsetAt[2] && view().onsetAt[2] < view().onsetAt[3], "in the order of the lines, top to bottom");
});

test("the echoes keep time by the timer of the page, not by the ticks of the clock: they play out when the clock has stopped", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "midi-in", 1), "echo", 2), "midi-out", 3);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  // (the Echo counts the ticks of the Clock: on auto it would find the nearer clock of the MIDI in)
  c = setConn(c, "echo", { slot: "clock" }, { module: "clock", out: "clock" });
  c = setKnob(setKnob(setKnob(c, "echo", "count", 2), "echo", "time", 1), "echo", "falloff", 0);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const sent: number[][] = [];
  // the clock runs for a while (the tempo is known), then it stops: no more ticks, the time goes on
  lp.input(route, [0xfa], "DEV", t);
  for (let i = 0; i < 30; i++) {
    lp.input(route, [0xf8], "DEV", t);
    t += 21;
    lp.frame(route);
    lp.endFrame();
  }
  sent.push(...lp.handle(route, [0x90, 60, 100]));
  for (let i = 0; i < 4; i++) {
    t += 21;
    sent.push(...lp.frame(route));
    lp.endFrame();
  }
  sent.push(...lp.handle(route, [0x80, 60, 0]));
  for (let i = 0; i < 40; i++) {
    t += 21;
    sent.push(...lp.frame(route));
    lp.endFrame();
  }
  const noteOns = sent.filter((m) => (m[0] & 0xf0) === 0x90).length;
  assert.equal(noteOns, 3, "the note and its two echoes, with no clock tick after the note");
});

test("a gate that is high when the module looks for the first time (the page was loaded) is no note that came in: it has no echoes, and no flash", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1), "midi-out", 2);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  // (no clock cable: on auto it would find the clock of the MIDI in)
  c = setConn(c, "echo", { slot: "clock" }, "none");
  c = setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const sent: number[][] = [];
  // the key is down before the first evaluation
  sent.push(...lp.handle(route, [0x90, 60, 100]));
  for (let i = 0; i < 100; i++) {
    t += 21;
    sent.push(...lp.frame(route));
  }
  assert.equal(sent.filter((m) => (m[0] & 0xf0) === 0x90).length, 1, "the note itself, no echo of it");
  assert.deepEqual((lp.stageView("echo") as { onsets: number[] }).onsets, [], "and nothing flashes");
});

test("without a clock cable the time of the echoes is in ms (the knob ms), with one in 1/16 notes (the knob time)", () => {
  const plan = (ms: number) => {
    let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1), "midi-out", 2);
    c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
    // (no clock cable: on auto it would find the clock of the MIDI in)
    c = setConn(c, "echo", { slot: "clock" }, "none");
    c = setKnob(setKnob(c, "echo", "count", 1), "echo", "ms", ms);
    let t = 0;
    const lp = new LivePath(() => t);
    const route = liveRouteOf(c)!;
    lp.frame(route);
    lp.handle(route, [0x90, 60, 100]);
    const on: number[] = [];
    for (let i = 0; i < 400; i++) {
      t += 5;
      if (lp.frame(route).some((m) => (m[0] & 0xf0) === 0x90)) on.push(t);
    }
    return on[0];
  };
  const a = plan(100);
  const b = plan(40);
  assert.ok(Math.abs(a - 100) < 25, `100 ms: the echo came after ${a} ms`);
  assert.ok(Math.abs(b - 40) < 25 && b < a, `40 ms: after ${b} ms`);
});

test("MIDI out never starts a note that is on and every note-on gets its note-off, whatever the rule of the long notes: the note and its echoes of one pitch", () => {
  for (const mode of [0, 1, 2, 3]) {
    const h = build((c) => setChoice(setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1), "echo", "overlap", mode));
    h.note(true);
    h.tick(30);
    h.note(false);
    h.tick(60);
    const on = new Set<string>();
    let ons = 0;
    let offs = 0;
    for (const m of h.sent) {
      const key = `${m[0] & 0x0f}:${m[1]}`;
      if ((m[0] & 0xf0) === 0x90 && m[2] > 0) {
        assert.equal(on.has(key), false, `mode ${mode}: note-on of a note that is on (${key})`);
        on.add(key);
        ons++;
      } else if ((m[0] & 0xf0) === 0x80 || (m[0] & 0xf0) === 0x90) {
        assert.equal(on.has(key), true, `mode ${mode}: note-off of a note that is not on (${key})`);
        on.delete(key);
        offs++;
      }
    }
    assert.equal(on.size, 0, `mode ${mode}: no note is left on`);
    assert.equal(ons, offs, `mode ${mode}: as many note-offs as note-ons`);
    assert.ok(ons >= 1, `mode ${mode}: something sounded`);
  }
});

test("echoes that are on their way follow the time knob: turned shorter they come sooner, turned longer later (a slow echo can be sped up while it runs)", () => {
  const run = (change: number | null): number[] => {
    let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1), "midi-out", 2);
    c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
    // (no clock cable: on auto it would find the clock of the MIDI in)
    c = setConn(c, "echo", { slot: "clock" }, "none");
    c = setKnob(setKnob(c, "echo", "count", 3), "echo", "ms", 400);
    let t = 0;
    const lp = new LivePath(() => t);
    let route = liveRouteOf(c)!;
    lp.frame(route);
    lp.handle(route, [0x90, 60, 100]);
    const on: number[] = [];
    for (let i = 0; i < 600; i++) {
      t += 5;
      if (change !== null && t === 100) {
        c = setKnob(c, "echo", "ms", change);
        route = liveRouteOf(c)!;
      }
      if (lp.frame(route).some((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0)) on.push(t);
    }
    return on;
  };
  const plain = run(null);
  const faster = run(50);
  const slower = run(800);
  assert.ok(Math.abs(plain[0] - 400) < 30, `unchanged: the first echo at 400 ms (${plain[0]})`);
  assert.ok(faster[0] < 160, `turned to 50 ms after 100 ms: the first echo comes at once (${faster[0]})`);
  assert.ok(faster[1] - faster[0] < 90, "and the next ones follow quickly");
  assert.ok(slower[0] > 700, `turned to 800 ms: the first echo is later (${slower[0]})`);
});

test("a list of delays follows the knob that is there: in 1/16 notes with a clock cable, in ms without one (the range of the ms knob, a logarithmic turn)", () => {
  const ms = { ticksPerUnit: 1, delayMin: 50, delayMax: 4000, delayLog: true };
  assert.equal(delayTicks(0, ms), 50, "the lowest value is the shortest time");
  assert.equal(delayTicks(16383, ms), 4000, "the highest the longest");
  assert.ok(Math.abs(delayTicks(8192, ms) - 447) <= 2, `the middle is the middle of the knob: ${delayTicks(8192, ms)}`);
  const steps = { ticksPerUnit: 125 / 4, delayMin: 1, delayMax: 64 };
  assert.ok(Math.abs(delayTicks(0, steps) - 125 / 4) < 1e-9, "with a clock the value 0 is one step of the time knob");
});

test("a chord gets as many echoes as the knob count says, whatever its size (the voices of the echoes are shared); the display shows them all", () => {
  const h = build((c) => setKnob(setKnob({ ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 4 } : x)) } : m)) }, "echo", "count", 8), "echo", "falloff", 0));
  const chord = [60, 64, 67, 71];
  for (const p of chord) h.sent.push(...h.lp.handle(h.route, [0x90, p, 100]));
  h.tick(2);
  for (const p of chord) h.sent.push(...h.lp.handle(h.route, [0x80, p, 0]));
  h.tick(70);
  const ons = (p: number): number => h.sent.filter((m) => (m[0] & 0xf0) === 0x90 && m[1] === p && m[2] > 0).length;
  assert.deepEqual(chord.map(ons), [9, 9, 9, 9], "each note and its eight echoes");
  const shown = h.lp.stageView("echo") as { starts: number[] };
  assert.equal(shown.starts.length, 8, "the display shows the eight echoes");
});

test("more echoes than voices at once: the lists stay within 16 voices, and an echo that begins takes the voice of the oldest one that plays", () => {
  const h = build((c) => setKnob(setKnob({ ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 8 } : x)) } : m)) }, "echo", "count", 8), "echo", "falloff", 0));
  const chord = [60, 62, 64, 65, 67, 69, 71, 72];
  for (const p of chord) h.sent.push(...h.lp.handle(h.route, [0x90, p, 100]));
  // held for 40 ticks: echoes of a step (6 ticks) as long as the note overlap a lot
  let most = 0;
  for (let t = 0; t < 40; t++) {
    h.tick(1);
    most = Math.max(most, h.out("gate").length);
  }
  for (const p of chord) h.sent.push(...h.lp.handle(h.route, [0x80, p, 0]));
  h.tick(80);
  assert.ok(most <= 16, `the lists: ${most} voices`);
  const ons = (p: number): number => h.sent.filter((m) => (m[0] & 0xf0) === 0x90 && m[1] === p && m[2] > 0).length;
  assert.ok(chord.every((p) => ons(p) >= 8), `each note is heard again and again: ${chord.map(ons).join(",")}`);
});

test("retrigger by age: a note is always played (age 0); an echo plays when the pitch is free, over an older one, or as the next repetition of what sounds", async () => {
  const { resolveEchoes } = await import("../../src/modules/echo/core.ts");
  const note = (id: number, on: number, off: number, starts: number[]) => ({ id, pitch: 60, on, off, starts, velocities: starts.map(() => 80) });
  const played = (r: ReturnType<typeof resolveEchoes>, id: number): boolean[] => r.echoes.get(id)!.map((w) => w !== null);
  // a held note B from 1000 to 1600: no echo of another note cuts it, not even a first one, at the same moment or later
  const b = note(2, 1000, 1600, []);
  for (const due of [1000, 1004, 1200]) assert.deepEqual(played(resolveEchoes(0, [note(1, 0, 20, [due]), b]), 1), [false], `due at ${due}`);
  // an echo that rings when a note comes in is cut by it
  const cut = resolveEchoes(0, [note(1, 0, 100, [980]), b]);
  assert.equal(cut.echoes.get(1)![0]!.to, 1000);
  // the own echoes of a long note: each is the next repetition of what sounds
  assert.deepEqual(played(resolveEchoes(0, [note(1, 0, 2000, [300, 600, 900])]), 1), [true, true, true]);
  // a younger echo cuts an older one; an older one leaves a younger one alone; the next repetition is looked at anew
  const r = resolveEchoes(0, [note(1, 0, 100, [400, 700, 900]), note(2, 200, 300, [450])]);
  assert.deepEqual(played(r, 2), [true], "age 1 at 650: the pitch is free again");
  assert.deepEqual(played(r, 1), [true, false, true], "age 2 at 700 falls on the younger age 1 and is left out, age 3 at 900 plays");
  // the same age of another note leaves what sounds
  assert.deepEqual(played(resolveEchoes(0, [note(1, 0, 400, [1000]), note(2, 200, 600, [1000])]), 2), [false]);
});
