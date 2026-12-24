// PASSES step 4: a module that works by the time says through its runtime's `dueAfter` when it next needs an evaluation; its Track rests in between and wakes at that moment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { addCcIn, setCcRowSpacing, setCcRowSync, setCcSpacing } from "../../src/modules/midi-out/ops.ts";
import type { ClockView } from "../../src/modules/clock/runtime.ts";
import type { FaderState } from "../../src/modules/fader/runtime.ts";
import type { FuncgenViewState } from "../../src/modules/funcgen/live.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { MIN_GATE_MS } from "../../src/platform/build.ts";
import { HeadRuntime } from "../../src/modules/head/live.ts";
import { HarmonyRuntime } from "../../src/modules/harmony/live.ts";
import { ProgressRuntime } from "../../src/modules/progress/live.ts";
import { IntegraRuntime } from "../../src/modules/integra/live.ts";
import type { PinControl } from "../../src/modules/integra/pins.ts";
import { CHORD_WINDOW_MS } from "../../src/modules/helpers.ts";

function rig() {
  const counts = new Map<string, number>();
  let now = 0;
  /** the steps of the timer: every 10 ms, whatever came in between */
  let grid = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: (_t, m) => assert.fail(m), clock: () => undefined,
    evaluated: (t) => counts.set(t, (counts.get(t) ?? 0) + 1) }, () => now);
  /** the timer steps up to `until` (every 10 ms); `each` sees each step after it ran */
  const ticksTo = (until: number, each?: (t: number) => void): void => { while (grid + 10 <= until) { now = grid += 10; engine.tick(now); each?.(now); } };
  const take = (t: string): number => { const n = counts.get(t) ?? 0; counts.set(t, 0); return n; };
  const send = (at: number, bytes: number[]): void => { now = at; engine.midi(bytes, at, "DEV"); };
  return { engine, ticksTo, take, send };
}
const onDevice = (c: Chain, id: string): Chain => ({ ...c, modules: c.modules.map((m) => (m.id === id ? { ...m, device: "DEV" } : m)) });

test("step 4: an Arp's Track rests while its note sounds and its gate falls at the first step at or after its end", () => {
  const { engine, ticksTo, take, send } = rig();
  let c = addModule(addModule({ ...emptyChain(), track: "A" }, "midi-in", 0), "arp", 1);
  c = setConn(onDevice(c, "midi-in"), "arp", { slot: "step" }, { module: "midi-in", out: "clock" });
  engine.setTracks([{ id: "A", chain: c }]);
  ticksTo(50);
  send(55, [0x90, 60, 100]);
  send(57, [0xf8]);
  take("A");
  // the first step of an Arp has no measured step: 125 ms, of which glen 64/127
  const end = 57 + Math.max(MIN_GATE_MS, (64 / 127) * 125);
  const gate = (): number => engine.liveContext("A").stream?.read(handleOf("arp.gate"))?.[0] ?? -1;
  const fell: number[] = [];
  ticksTo(200, (t) => { if (gate() === 0 && fell.length === 0) fell.push(t); });
  assert.equal(fell[0], Math.ceil(end / 10) * 10, "the gate falls at the first step at or after its end");
  assert.ok(take("A") <= 6, "rests while the note sounds and after it");
});

test("step 4: a Track with an Osc is worked out every step (a scope draws the time)", () => {
  const { engine, ticksTo, take } = rig();
  engine.setTracks([{ id: "O", chain: addModule({ ...emptyChain(), track: "O" }, "osc", 0) }]);
  ticksTo(50);
  take("O");
  ticksTo(250);
  assert.equal(take("O"), 20);
});

test("step 4: a Head waits for the end of a gated lane's dip", () => {
  const rt = new HeadRuntime();
  assert.equal(rt.dueAfter(0), undefined, "nothing waits");
  rt.player.dipUntil[1] = 16;
  rt.player.dipUntil[2] = 14;
  assert.equal(rt.dueAfter(15), 16, "the dip that is not over");
  assert.equal(rt.dueAfter(16), undefined, "over");
});

test("step 4: a Harmony waits for a chord on an input to stay for its window", () => {
  const rt = new HarmonyRuntime();
  assert.equal(rt.dueAfter(0), undefined);
  rt.raw.control = "60,64,67";
  rt.at.control = 15;
  assert.equal(rt.dueAfter(15), 15 + CHORD_WINDOW_MS);
  rt.taken.control = "60,64,67";
  assert.equal(rt.dueAfter(15), undefined, "taken");
});

test("step 4: a Progress waits for a change to be still before it plans again", () => {
  const rt = new ProgressRuntime();
  assert.equal(rt.dueAfter(0), undefined);
  rt.played.planFrom = "a";
  rt.played.pendingFrom = "b";
  rt.played.pendingSince = 15;
  assert.equal(rt.dueAfter(15), 135, "PLAN_SETTLE_MS later");
  rt.played.planFrom = "b";
  assert.equal(rt.dueAfter(15), undefined, "planned");
});

test("step 4: an Integra waits for a pin value its 20 ms spacing held back", () => {
  const rt = new IntegraRuntime();
  let value = 1;
  const pin: PinControl = { id: "p", read: () => value, write: (v) => [0xf0, v, 0xf7] };
  const ctx = (now: number) => ({ now });
  rt.pinMessage([pin], ctx(0), false);
  value = 2;
  assert.ok(rt.pinMessage([pin], ctx(5), false), "sent");
  assert.equal(rt.dueAfter(5), undefined, "nothing held back");
  value = 3;
  assert.equal(rt.pinMessage([pin], ctx(12), false), undefined, "held back");
  assert.equal(rt.dueAfter(12), 25, "its turn");
  assert.ok(rt.pinMessage([pin], ctx(25), false), "sent at its turn");
  assert.equal(rt.dueAfter(25), undefined);
});

test("step 4: a device Clock that stops sending says no clock after 600 ms, though its Track rests", () => {
  const { engine, ticksTo, take, send } = rig();
  engine.setTracks([{ id: "C", chain: onDevice(addModule({ ...emptyChain(), track: "C" }, "clock", 0), "clock") }]);
  ticksTo(10);
  send(12, [0xf8]);
  ticksTo(20);
  send(22, [0xf8]);
  ticksTo(30);
  send(32, [0xf8]);
  take("C");
  const text = (): string => (engine.stageView("C", "clock") as ClockView).text;
  ticksTo(620);
  assert.notEqual(text(), "no clock", "alive until 600 ms after its last tick");
  ticksTo(640);
  assert.equal(text(), "no clock");
  assert.ok(take("C") <= 6, "rests in between");
});


test("step 4: a Fader toggled after a long rest moves one step's time in its first step", () => {
  const { engine, ticksTo, take } = rig();
  engine.setTracks([{ id: "F", chain: addModule({ ...emptyChain(), track: "F" }, "fader", 0) }]);
  ticksTo(50);
  take("F");
  ticksTo(5000);
  assert.equal(take("F"), 0, "at rest: no pass");
  engine.press("F", "fader");
  ticksTo(5010);
  const level = (engine.stageView("F", "fader") as FaderState).level;
  // in: 4 quarter notes at 120 bpm, 2000 ms for the whole way
  assert.ok(Math.abs(level - 10 / 2000) < 1e-9, `one step of 10 ms (${level})`);
  ticksTo(5100);
  assert.ok(Math.abs((engine.stageView("F", "fader") as FaderState).level - 100 / 2000) < 1e-9, "and on, step by step");
});

/** The positions an internal Clock gives at the steps after it started, counted as at every step: the ticks of 10 ms at a time (24 to a quarter note). */
const ticksAt = (bpm: number, steps: number): number[] => {
  let fraction = 0;
  let ticks = 0;
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    fraction += (10 * bpm * 24) / 60000;
    const whole = Math.floor(fraction);
    fraction -= whole;
    ticks += whole;
    out.push(ticks);
  }
  return out;
};

test("step 4: an internal Clock at 31 bpm started after a rest ticks at the same steps as before, and its Track rests between ticks", () => {
  const { engine, ticksTo, take } = rig();
  let c = setKnob(addModule({ ...emptyChain(), track: "C" }, "clock", 0), "clock", "tempo", 31);
  engine.setTracks([{ id: "C", chain: c }]);
  ticksTo(50);
  take("C");
  ticksTo(3000);
  assert.equal(take("C"), 0, "stopped: no pass");
  c = setChoice(c, "clock", "play", 1);
  engine.setChain("C", c);
  // (the step of the change starts it; the steps after it count)
  ticksTo(3010);
  const position = (): number => engine.liveContext("C").stream?.read(handleOf("clock.position"))?.[0] ?? -1;
  const seen: number[] = [];
  ticksTo(4500, () => seen.push(position()));
  assert.deepEqual(seen, ticksAt(31, seen.length + 1).slice(1), "every tick at its step");
  assert.ok(take("C") < seen.length / 2, "rests between ticks");
});

test("step 4: a Slew in rate mode that rested starts its move by one step", () => {
  const { engine, ticksTo, take } = rig();
  let c = addModule(addModule({ ...emptyChain(), track: "S" }, "knobs", 0), "slew", 1);
  c = setConn(c, "slew", { slot: "in" }, { module: c.modules[0].id, out: "knob 1" });
  c = setKnob(setChoice(c, "slew", "mode", 1), "slew", "slew", 10);
  engine.setTracks([{ id: "S", chain: c }]);
  ticksTo(50);
  take("S");
  ticksTo(3000);
  assert.equal(take("S"), 0, "at its input: no pass");
  engine.setChain("S", setKnob(c, c.modules[0].id, "k1", 100));
  ticksTo(3010);
  const out = (): number => engine.liveContext("S").stream?.read(handleOf("slew.out"))?.[0] ?? -1;
  // 10 seven-bit steps a second: 1.28 a ms, 12.8 a step
  assert.equal(out(), 13, "one step of its rate");
  ticksTo(3020);
  assert.equal(out(), 26);
});

test("step 4: a Funcgen started by a key after a rest starts from the beginning of its curve", () => {
  const { engine, ticksTo, take, send } = rig();
  const c = onDevice(addModule(addModule({ ...emptyChain(), track: "G" }, "midi-in", 0), "funcgen", 1), "midi-in");
  engine.setTracks([{ id: "G", chain: c }]);
  ticksTo(50);
  take("G");
  ticksTo(3000);
  assert.equal(take("G"), 0, "its curve rests at its end: no pass");
  send(3005, [0x90, 60, 100]);
  ticksTo(3010);
  const v = engine.stageView("G", "funcgen") as FuncgenViewState;
  assert.ok(!v.done && v.pos < 0.01, `at its start (${v.pos})`);
});

test("step 4: an Echo's Track rests until a note comes, and its first echo comes at the same step", () => {
  const { engine, ticksTo, take, send } = rig();
  // (in ms: no clock; on auto it would count the ticks of the MIDI in)
  const c = setConn(onDevice(addModule(addModule({ ...emptyChain(), track: "E" }, "midi-in", 0), "echo", 1), "midi-in"), "echo", { slot: "clock" }, "none");
  engine.setTracks([{ id: "E", chain: c }]);
  ticksTo(50);
  take("E");
  ticksTo(3000);
  assert.equal(take("E"), 0, "nothing kept: no pass");
  send(3005, [0x90, 60, 100]);
  send(3030, [0x80, 60, 0]);
  // the echoes are the voices after the one that comes in
  const echo = (): boolean => (engine.liveContext("E").stream?.read(handleOf("echo.gate")) ?? []).slice(1).some((g) => g > 0);
  const first: number[] = [];
  ticksTo(3400, (t) => { if (echo() && first.length === 0) first.push(t); });
  assert.equal(first[0], 3240, "at the step it came before (every step evaluated)");
});

/** The positions of an internal Clock at the steps after it started, from the exact time of each tick (a tick on a step is on that step); `tempo(i)`: the bpm of step i. */
const exactTicks = (tempo: (i: number) => number, steps: number): number[] => {
  let beats = 0;
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    beats += (10 * tempo(i) * 24) / 60000;
    out.push(Math.floor(beats + 1e-9));
  }
  return out;
};

test("step 4: an internal Clock at 34.5 bpm gives a tick that falls on a step at that step, not one later", () => {
  const { engine, ticksTo } = rig();
  const c = setChoice(setKnob(addModule({ ...emptyChain(), track: "C" }, "clock", 0), "clock", "tempo", 34.5), "clock", "play", 1);
  engine.setTracks([{ id: "C", chain: c }]);
  // (the first step starts it; the steps after it count)
  ticksTo(10);
  const seen: number[] = [];
  ticksTo(10100, () => seen.push(engine.liveContext("C").stream?.read(handleOf("clock.position"))?.[0] ?? -1));
  const want = exactTicks(() => 34.5, seen.length);
  const late = seen.findIndex((x, i) => x !== want[i]);
  assert.equal(late, -1, `step ${(late + 2) * 10}: ${seen[late]} ticks, ${want[late]} wanted`);
});

test("step 4: an internal Clock whose tempo jumps while it rests between ticks counts the rest at the old tempo (no burst of ticks)", () => {
  const { engine, ticksTo } = rig();
  let c = setChoice(setKnob(addModule({ ...emptyChain(), track: "C" }, "clock", 0), "clock", "tempo", 20), "clock", "play", 1);
  engine.setTracks([{ id: "C", chain: c }]);
  ticksTo(10);
  const seen: number[] = [];
  const position = (): number => engine.liveContext("C").stream?.read(handleOf("clock.position"))?.[0] ?? -1;
  ticksTo(1120, () => seen.push(position()));
  c = setKnob(c, "clock", "tempo", 300);
  engine.setChain("C", c);
  ticksTo(1300, () => seen.push(position()));
  // the steps up to 1120 at 20 bpm, from 1130 on at 300
  const want = exactTicks((i) => ((i + 2) * 10 <= 1120 ? 20 : 300), seen.length);
  assert.deepEqual(seen.slice(100), want.slice(100));
});

test("step 4: a CC value MIDI out held back by its 40 ms spacing goes out though its Track rests", () => {
  const sent: number[][] = [];
  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: (_t, _p, bytes) => { sent.push(bytes); }, received: () => undefined, learned: () => undefined, error: (_t, m) => assert.fail(m), clock: () => undefined }, () => now);
  const ticksTo = (until: number): void => { while (now + 10 <= until) { now += 10; engine.tick(now); } };
  let c = addModule(addModule({ ...emptyChain(), track: "K" }, "knobs", 0), "midi-out", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "OUT" } : m)) };
  c = addCcIn(c, "midi-out");
  c = setConn(c, "midi-out", { slot: "cc0" }, { module: c.modules[0].id, out: "knob 1" });
  engine.setTracks([{ id: "K", chain: c }]);
  ticksTo(50);
  engine.setChain("K", setKnob(c, c.modules[0].id, "k1", 10));
  ticksTo(60);
  engine.setChain("K", setKnob(c, c.modules[0].id, "k1", 20));
  ticksTo(70);
  sent.length = 0;
  ticksTo(400);
  assert.deepEqual(sent.filter((b) => (b[0] & 0xf0) === 0xb0 && b[1] === 0).map((b) => b[2]), [20], "the last value, once its turn came");
});

/** MIDI in (device DEV, its velocity on CC row 0 of MIDI out) → MIDI out (OUT, its own clock not forwarded); `sync`: the MIDI in's clock on MIDI out's sync; what is sent, with its time. */
function ccRig(sync: boolean, over: (c: Chain) => Chain = (c) => c, source = "velocity") {
  const sent: { at: number; bytes: number[] }[] = [];
  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: (_t, _p, bytes) => { sent.push({ at: now, bytes }); }, received: () => undefined, learned: () => undefined, error: (_t, m) => assert.fail(m), clock: () => undefined }, () => now);
  const ticksTo = (until: number): void => { while (now + 10 <= until) { now += 10; engine.tick(now); } };
  const send = (at: number, bytes: number[]): void => { now = at; engine.midi(bytes, at, "DEV"); };
  let c = addModule(addModule({ ...emptyChain(), track: "K" }, "midi-in", 0), "midi-out", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "OUT" } : m.type === "midi-in" ? { ...m, device: "DEV" } : m)) };
  c = addCcIn(c, "midi-out");
  c = setConn(setConn(c, "midi-out", { slot: "cc0" }, { module: "midi-in", out: source }), "midi-out", { slot: "clock" }, "none");
  if (sync) c = setConn(c, "midi-out", { slot: "sync" }, { module: "midi-in", out: "clock" });
  c = over(c);
  engine.setTracks([{ id: "K", chain: c }]);
  return { engine, sent, ticksTo, send };
}
/** The mod wheel of MIDI in on CC row 0: values that change without a note. */
const wheel = (sync: boolean, over?: (c: Chain) => Chain) => ccRig(sync, over, "modwheel");
const turn = (r: ReturnType<typeof ccRig>, at: number, v: number): void => r.send(at, [0xb0, 1, v]);
const ccs = (sent: { at: number; bytes: number[] }[]): { at: number; v: number }[] => sent.filter((x) => (x.bytes[0] & 0xf0) === 0xb0 && x.bytes[1] === 0).map((x) => ({ at: x.at, v: x.bytes[2] }));

test("a CC row's value and a note of the same pass: the CC goes out first", () => {
  const r = ccRig(false);
  r.ticksTo(50);
  r.sent.length = 0;
  r.send(55, [0x90, 60, 90]);
  const kinds = r.sent.map((x) => x.bytes[0] & 0xf0).filter((s) => s === 0xb0 || s === 0x90);
  assert.deepEqual(kinds, [0xb0, 0x90], "the velocity on CC 0 before the note-on");
});

test("a CC value held back by the spacing goes out at the next tick on sync", () => {
  const r = wheel(true);
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 60, 20);
  r.ticksTo(60);
  r.send(65, [0xf8]);
  r.ticksTo(200);
  assert.deepEqual(ccs(r.sent).filter((x) => x.at >= 51), [{ at: 51, v: 10 }, { at: 65, v: 20 }], "the held value at the tick, not at its turn (91)");
});

test("sync forwards no clock to the device", () => {
  const r = ccRig(true);
  r.ticksTo(50);
  for (let i = 0; i < 4; i++) r.send(51 + i * 20, [0xf8]);
  r.ticksTo(200);
  assert.equal(r.sent.filter((x) => x.bytes[0] === 0xf8).length, 0);
});

test("without sync the spacing works as before: the held value goes out at its turn", () => {
  const r = wheel(false);
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 60, 20);
  r.ticksTo(60);
  r.send(65, [0xf8]);
  r.ticksTo(200);
  assert.deepEqual(ccs(r.sent).filter((x) => x.at >= 51), [{ at: 51, v: 10 }, { at: 95, v: 20 }], "at the first step of the timer after its turn (91): the steps are at 75, 85, 95");
});



test("a CC row follows the spacing of its MIDI out: at 10 ms a held value goes out at the first step 10 ms after the last", () => {
  const r = wheel(false, (c) => setCcSpacing(c, "midi-out", 10));
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 55, 20);
  r.ticksTo(100);
  assert.deepEqual(ccs(r.sent).filter((x) => x.at >= 51), [{ at: 51, v: 10 }, { at: 65, v: 20 }], "its turn at 61: the first timer step after it (65)");
});

test("a CC row's own spacing beats its MIDI out's: 0 sends every change at once; unset follows the MIDI out's", () => {
  const r = wheel(false, (c) => setCcRowSpacing(setCcSpacing(c, "midi-out", 500), "midi-out", "cc0", 0));
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 52, 20);
  assert.deepEqual(ccs(r.sent).map((x) => x.v), [10, 20]);
  let c = addCcIn(addModule({ ...emptyChain(), track: "K" }, "midi-out", 0), "midi-out");
  c = setCcRowSpacing(c, "midi-out", "cc0", 0);
  assert.equal(c.modules[0].inputs.find((x) => x.cc === 0)?.spacing, 0);
  c = setCcRowSpacing(c, "midi-out", "cc0", undefined);
  assert.equal(c.modules[0].inputs.find((x) => x.cc === 0)?.spacing, undefined, "back to the MIDI out's");
});

test("a CC value held back by the spacing goes out right before a note-on of its MIDI out", () => {
  const r = wheel(false);
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 55, 20);
  r.send(60, [0x90, 61, 100]);
  const at60 = r.sent.filter((x) => x.at === 60 && ((x.bytes[0] & 0xf0) === 0x90 || ((x.bytes[0] & 0xf0) === 0xb0 && x.bytes[1] === 0))).map((x) => x.bytes[0] & 0xf0);
  assert.deepEqual(at60, [0xb0, 0x90], "the held value on CC 0 goes out before the note-on at 60");
  r.ticksTo(200);
  assert.deepEqual(ccs(r.sent).filter((x) => x.at >= 51), [{ at: 51, v: 10 }, { at: 60, v: 20 }]);
});

test("a CC row with sync off waits for its turn though sync has an event", () => {
  const r = wheel(true, (c) => setCcRowSync(c, "midi-out", "cc0", false));
  r.ticksTo(50);
  turn(r, 51, 10);
  turn(r, 55, 20);
  r.ticksTo(60);
  r.send(65, [0xf8]);
  r.ticksTo(200);
  assert.deepEqual(ccs(r.sent).filter((x) => x.at >= 51), [{ at: 51, v: 10 }, { at: 95, v: 20 }], "at its turn (91), not at the tick (65)");
});
