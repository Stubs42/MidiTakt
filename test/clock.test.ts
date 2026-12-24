import { test } from "node:test";
import assert from "node:assert/strict";
import { clockTempo, describeClock, MidiClock } from "../src/platform/clock.ts";

/** feed `n` ticks of a clock at `bpm`, starting at time t0; returns the time after the last one */
function ticks(c: MidiClock, n: number, bpm: number, t0 = 0): number {
  const dt = 60000 / (bpm * 24);
  let t = t0;
  for (let i = 0; i < n; i++) {
    c.feed([0xf8], t);
    t += dt;
  }
  return t;
}

test("the tempo comes from the tick intervals", () => {
  const c = new MidiClock();
  assert.equal(c.bpm, null);
  ticks(c, 30, 120);
  assert.ok(Math.abs(c.bpm! - 120) < 0.01, String(c.bpm));
  ticks(c, 200, 90, 2000);
  assert.ok(Math.abs(c.bpm! - 90) < 0.5, String(c.bpm));
});

test("the shown tempo does not flicker with jitter and follows a real change", () => {
  const c = new MidiClock();
  // 120 bpm with +-1.5 ms of jitter on every tick
  const dt = 60000 / (120 * 24);
  let t = 0;
  let seed = 12345;
  const jitter = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed / 2147483648 - 0.5) * 3;
  };
  const shown = new Set<number>();
  for (let i = 0; i < 600; i++) {
    c.feed([0xf8], t + jitter());
    t += dt;
    if (i > 150) shown.add(c.displayBpm!); // after the window of four beats is full
  }
  assert.ok(shown.size <= 2, [...shown].join());
  assert.ok(Math.abs(c.displayBpm! - 120) < 0.5);
  for (let i = 0; i < 300; i++) {
    c.feed([0xf8], t);
    t += 60000 / (100 * 24);
  }
  assert.ok(Math.abs(c.displayBpm! - 100) < 0.5, String(c.displayBpm));
});

test("ticks only count while running; start begins at 0, continue goes on, stop keeps the place", () => {
  const c = new MidiClock();
  assert.deepEqual(c.feed([0xf8], 0), { kind: "tick", ticks: 0, at: 0 });
  assert.equal(c.ticks, 0); // not running: nothing counted
  assert.equal(c.feed([0xfa], 1)?.kind, "start");
  assert.equal(c.running, true);
  for (let i = 0; i < 30; i++) c.feed([0xf8], 2 + i);
  assert.equal(c.ticks, 30);
  assert.equal(c.feed([0xfc], 40)?.kind, "stop");
  assert.equal(c.running, false);
  c.feed([0xf8], 41);
  assert.equal(c.ticks, 30);
  c.feed([0xfb], 42);
  assert.equal(c.running, true);
  assert.deepEqual(c.feed([0xf8], 43), { kind: "tick", ticks: 30, at: 43 });
  assert.equal(c.ticks, 31);
});

test("the song position is counted in 16ths (6 ticks) and positions bar.beat.step from 1", () => {
  const c = new MidiClock();
  c.feed([0xf2, 16, 0], 0); // 16 sixteenths = bar 2
  assert.equal(c.ticks, 96);
  assert.deepEqual(c.position, { bar: 2, beat: 1, step: 1 });
  c.feed([0xf2, 0x7f, 0x01], 0); // 14-bit: 255
  assert.equal(c.ticks, 255 * 6);
  c.feed([0xfa], 0);
  for (let i = 0; i < 24 * 4 + 6 + 24; i++) c.feed([0xf8], i);
  assert.deepEqual(c.position, { bar: 2, beat: 2, step: 2 });
  assert.equal(c.feed([0xf2, 200, 3], 0), null); // a data byte above 127
  assert.equal(c.feed([0xf2, 5], 0), null);
  assert.equal(c.feed([0xf2, 5, 200], 0), null);
});

test("other messages are not the clock's business", () => {
  const c = new MidiClock();
  assert.equal(c.feed([0x90, 60, 100], 0), null);
  assert.equal(c.feed([0xfe], 0), null); // active sensing
  assert.equal(c.feed([], 0), null);
});

test("alive, and the text for the top bar", () => {
  const c = new MidiClock();
  assert.equal(describeClock(c, 0), "no clock");
  ticks(c, 30, 120);
  const t = 30 * (60000 / (120 * 24));
  assert.equal(c.alive(t), true);
  assert.match(describeClock(c, t), /^120\.0 bpm · stopped$/);
  c.feed([0xfa], t);
  assert.match(describeClock(c, t), /^120\.0 bpm · running$/);
  assert.equal(c.alive(t + 2000), false);
  assert.equal(describeClock(c, t + 2000), "no clock");
  c.reset();
  assert.equal(c.bpm, null);
});

test("assumeRunning: ticks before any transport message since the load mean that it is running; a stop is followed, a start runs again", () => {
  const c = new MidiClock();
  c.assumeRunning = true;
  assert.equal(c.running, false);
  c.feed([0xf8], 0);
  assert.equal(c.running, true, "the first tick after a reload: running");
  c.feed([0xfc], 10);
  assert.equal(c.running, false);
  c.feed([0xf8], 20);
  assert.equal(c.running, false, "after a real stop the ticks do not start it again");
  c.feed([0xfa], 30);
  assert.equal(c.running, true);
  // without the option nothing is assumed
  const d = new MidiClock();
  d.feed([0xf8], 0);
  assert.equal(d.running, false);
});

test("the tempo that the Clock module gives out does not fall when the clock stops and starts again: a pause is no tempo, and a new tempo is taken up only after a few ticks of the new run", async () => {
  const { ClockRuntime } = await import("../src/modules/clock/runtime.ts");
  const rt = new ClockRuntime();
  const feed = (bytes: number[], at: number): void => rt.feed(bytes, at, false);
  feed([0xfa], 0);
  let t = 0;
  for (let i = 0; i < 40; i++) {
    t += 60000 / (120 * 24);
    feed([0xf8], t);
  }
  assert.ok(Math.abs(rt.bpm - 120) < 0.5, `120 bpm: ${rt.bpm}`);
  // a stop, five seconds of nothing, a start and the first ticks: the tempo stays what it was
  feed([0xfc], t);
  t += 5000;
  feed([0xfa], t);
  for (let i = 0; i < 6; i++) {
    t += 60000 / (120 * 24);
    feed([0xf8], t);
  }
  assert.ok(Math.abs(rt.bpm - 120) < 0.5, `after a start and a few ticks the tempo is still 120: ${rt.bpm}`);
  // and a new tempo is taken up when the run has settled
  for (let i = 0; i < 110; i++) {
    t += 60000 / (90 * 24);
    feed([0xf8], t);
  }
  assert.ok(Math.abs(rt.bpm - 90) < 1, `then 90: ${rt.bpm}`);
});

test("ticks after a pause without a start (the clock was gone) do not make the pause a tempo either", () => {
  const c = new MidiClock();
  let t = ticks(c, 40, 120);
  t += 4000;
  c.feed([0xf8], t);
  assert.equal(c.settledBpm, null, "a tempo is measured again before it is given out");
  t = ticks(c, 20, 120, t);
  assert.ok(Math.abs(c.settledBpm! - 120) < 8, `the pause is not an interval: ${c.settledBpm}`);
});

test("the tempo of a MIDI clock as the header shows it: none without a clock, the bpm while it comes", () => {
  const c = new MidiClock();
  assert.equal(clockTempo(c, 0), null);
  ticks(c, 30, 120);
  const t = 30 * (60000 / (120 * 24));
  assert.equal(clockTempo(c, t), "120.0");
  assert.equal(clockTempo(c, t + 2000), null);
});
