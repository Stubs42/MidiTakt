// TickTime (sync counts ticks): the musical time of a module from the ticks of its clock input, in ticks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TickTime } from "../src/platform/ticktime.ts";

/** ticks every `gap` ms from `from`, one look at each tick */
const feed = (t: TickTime, from: number, gap: number, n: number): number => {
  for (let i = 0; i < n; i++) t.look(1, from + i * gap);
  return from + (n - 1) * gap;
};

test("TickTime counts the ticks: its time is the count at a tick", () => {
  const t = new TickTime();
  assert.equal(t.time, 0);
  t.look(0, 0);
  assert.equal(t.time, 0, "no tick yet");
  feed(t, 10, 20, 5);
  assert.equal(t.time, 5);
  t.look(3, 120);
  assert.equal(t.time, 8, "three ticks in one look");
});

test("TickTime between ticks moves by the measured gap but stops short of the next tick", () => {
  const t = new TickTime();
  const last = feed(t, 0, 20, 4);
  t.look(0, last + 10);
  assert.ok(Math.abs(t.time - 4.5) < 1e-9, `half a gap (${t.time})`);
  t.look(0, last + 50);
  assert.ok(t.time < 5 && t.time > 4.99, `never past the next tick (${t.time})`);
  t.look(1, last + 60);
  assert.equal(t.time, 5, "the tick puts it on the count");
});

test("TickTime: the clock stops, time stands; it starts again, time goes on from there", () => {
  const t = new TickTime();
  const last = feed(t, 0, 20, 10);
  t.look(0, last + 5000);
  const stood = t.time;
  assert.ok(stood < 11 && stood >= 10);
  t.look(0, last + 9000);
  assert.equal(t.time, stood, "stands");
  t.look(1, last + 10000);
  assert.equal(t.time, 11, "the next tick");
});

test("TickTime: at uneven gaps the count stays exact", () => {
  const t = new TickTime();
  let now = 0;
  for (let i = 1; i <= 384; i++) {
    now += i % 3 === 0 ? 31 : 12;
    t.look(1, now);
    t.look(0, now + 5);
  }
  t.look(0, now + 6);
  assert.ok(t.time >= 384 && t.time < 385);
});

test("TickTime plays out: no tick for 1.5 gaps, its time goes on at the last gap; when ticks come again it never steps back", () => {
  const t = new TickTime();
  t.playOut = true;
  const last = feed(t, 0, 20, 10);
  t.look(0, last + 25);
  assert.ok(t.time < 11, "within 1.5 gaps it waits for the tick");
  t.look(0, last + 100);
  assert.ok(Math.abs(t.time - 15) < 1e-9, `plays on: 100 ms at 20 a tick (${t.time})`);
  t.look(1, last + 120);
  assert.ok(t.time >= 15, `no step back (${t.time})`);
  const after = t.time;
  t.look(1, last + 140);
  assert.ok(Math.abs(t.time - (after + 1)) < 1e-9, "locked to the ticks again");
});

test("TickTime gives the tempo from the gap", () => {
  const t = new TickTime();
  assert.equal(t.tempo, null);
  feed(t, 0, 2500 / 120, 10);
  assert.ok(Math.abs((t.tempo ?? 0) - 120) < 1e-6);
  t.clear();
  assert.equal(t.tempo, null);
  assert.equal(t.time, 0);
});

test("TickTime plays out also when no tick ever came: on the timer at 120 bpm from its first look; a first tick does not step it back", () => {
  const t = new TickTime();
  t.playOut = true;
  t.look(0, 1000);
  t.look(0, 1500);
  assert.ok(Math.abs(t.time - 24) < 1e-9, `half a second at 120 bpm: a quarter note (${t.time})`);
  t.look(1, 1510);
  assert.ok(t.time >= 24, `no step back (${t.time})`);
  const plain = new TickTime();
  plain.look(0, 1000);
  plain.look(0, 1500);
  assert.equal(plain.time, 0, "without play out the time waits for the ticks");
});

test("TickTime take and start: the ticks since the last take; an event less than half a tick after a tick starts on it", () => {
  const t = new TickTime();
  const last = feed(t, 0, 20, 10);
  assert.equal(t.take(), 0, "the first take");
  t.look(0, last + 4);
  assert.ok(Math.abs(t.take() - 0.2) < 1e-9, "a fifth of a gap");
  assert.ok(Math.abs(t.start() - 0.2) < 1e-9, "an event 4 ms after its tick: it started on the tick, 0.2 in");
  t.look(0, last + 14);
  assert.ok(Math.abs(t.start() - 0) < 1e-9, "14 ms after it (more than half a tick): it starts here");
});

test("the time at the first tick after a play out is the same however often it looked before", () => {
  const often = new TickTime();
  often.playOut = true;
  const seldom = new TickTime();
  seldom.playOut = true;
  for (let t = 0; t < 100; t += 10) often.look(0, t);
  seldom.look(0, 0);
  often.look(1, 100);
  seldom.look(1, 100);
  assert.equal(seldom.time, often.time);
});
