import { test } from "node:test";
import assert from "node:assert/strict";
import { LoadMeter } from "../../src/engine/load.ts";

test("the load of the engine is the share of the time it worked: 100 % is all of it; work inside work counts once", () => {
  let now = 0;
  const meter = new LoadMeter(() => now);
  const work = (ms: number) => () => { now += ms; };
  meter.run(work(30));
  meter.run(() => { meter.run(work(20)); meter.track("A", 15); });
  meter.late(2);
  meter.late(7.25);
  now = 200;
  assert.deepEqual(meter.take(), { load: 25, peak: 30, late: 7.3, over4: 1, midiIn: 0, inOut: 0, tracks: [["A", 7.5]] });
  now = 300;
  assert.deepEqual(meter.take(), { load: 0, peak: 0, late: 0, over4: 0, midiIn: 0, inOut: 0, tracks: [] }, "it starts over");
  meter.run(work(100));
  assert.equal(meter.take().load, 100);
});

test("late ticks above 4 ms are counted (server processing, stage 1: the baseline)", () => {
  const meter = new LoadMeter(() => 0);
  for (const ms of [2, 4, 4.5, 60]) meter.late(ms);
  assert.equal(meter.take().over4, 2);
});

test("MIDI in to out: the worst time from a message to its first send; a message that sends nothing is counted but has no latency", () => {
  const meter = new LoadMeter(() => 0);
  meter.handled(100, true, 103.5);
  meter.handled(200, false, 0);
  const l = meter.take();
  assert.equal(l.midiIn, 2);
  assert.equal(l.inOut, 3.5);
});
