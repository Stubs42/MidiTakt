import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, MidiMonitor, ms } from "../src/platform/monitor.ts";

test("messages are classified, the clock is its own kind", () => {
  assert.equal(kindOf([0xf8]), "clock");
  assert.equal(kindOf([0xfa]), "transport");
  assert.equal(kindOf([0xfc]), "transport");
  assert.equal(kindOf([0x90, 60, 100]), "note");
  assert.equal(kindOf([0x81, 60, 0]), "note");
  assert.equal(kindOf([0xb0, 7, 100]), "cc");
  assert.equal(kindOf([0xe0, 0, 64]), "other");
});

test("times are written with a decimal below 10 ms", () => {
  assert.equal(ms(3.24), "3.2 ms");
  assert.equal(ms(0.04), "0.0 ms");
  assert.equal(ms(12.4), "12 ms");
});

test("it records what comes in and goes out, with the time and the port", () => {
  const m = new MidiMonitor();
  const a = m.record("in", 1000.5, "Synth In", [0x90, 60, 100]);
  const b = m.record("out", 1002, "Synth Out", [0x90, 62, 100]);
  assert.deepEqual([a.dir, a.port, a.kind, a.t], ["in", "Synth In", "note", 1000.5]);
  assert.equal(b.dir, "out");
  assert.match(a.text, /note on 60/);
  assert.equal(m.entries.length, 2);
  assert.ok(b.id > a.id);
});

test("a note that comes in after the chord says how long the chord was earlier; the notes of the chord's own channel say nothing", () => {
  const m = new MidiMonitor();
  // the chord of the Scale Track on channel 16: three notes, the last one at 1000
  m.record("in", 998, "Synth", [0x9f, 60, 100]);
  m.markChord(998, "Synth", 16, "Scale", ["C4"]);
  const own = m.record("in", 1000, "Synth", [0x9f, 64, 100]);
  m.markChord(1000, "Synth", 16, "Scale", ["C4", "E4"]);
  assert.equal(own.info, "", "a note of the chord's own channel");
  // a note on channel 2, 3.5 ms after the chord
  const n = m.record("in", 1003.5, "Synth", [0x91, 66, 100]);
  assert.equal(n.info, "chord 3.5 ms earlier");
  // a note off or a controller carries no timing note
  assert.equal(m.record("in", 1010, "Synth", [0x81, 66, 0]).info, "");
});

test("a chord that comes in after a note of another channel is marked: that note was quantized with the old scale", () => {
  const m = new MidiMonitor();
  m.markChord(500, "Synth", 16, "Scale", ["C4"]);
  m.record("in", 1000, "Synth", [0x91, 66, 100]);
  const late = m.markChord(1002, "Synth", 16, "Scale", ["D4"]);
  assert.match(late.info, /a note came in 2\.0 ms BEFORE this chord/);
  // a note a second earlier is not related
  const m2 = new MidiMonitor();
  m2.record("in", 1000, "Synth", [0x91, 66, 100]);
  assert.equal(m2.markChord(2500, "Synth", 16, "Scale", ["D4"]).info, "");
});

test("only the newest entries are kept, and clear forgets the chord", () => {
  const m = new MidiMonitor();
  m.max = 5;
  for (let i = 0; i < 12; i++) m.record("in", i, "P", [0xb0, 1, i]);
  assert.equal(m.entries.length, 5);
  assert.equal(m.entries[0].t, 7);
  m.markChord(100, "P", 16, "S", ["C4"]);
  m.clear();
  assert.equal(m.entries.length, 0);
  assert.equal(m.record("in", 200, "P", [0x91, 60, 100]).info, "");
});
