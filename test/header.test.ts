// The header in one line: the tempo with its transport as a sign and a colour, the engine's load short or in full.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clockBadge, loadLabel, midiLabel } from "../src/ui/header.ts";

test("the tempo of the clock: ▶ running, ■ stopped; a clock that sends nothing; no Clock module, nothing", () => {
  assert.deepEqual(clockBadge({ tempo: "120.0", running: true }), { text: "▶ 120.0", state: "running" });
  assert.deepEqual(clockBadge({ tempo: "98.5", running: false }), { text: "■ 98.5", state: "stopped" });
  assert.deepEqual(clockBadge({ tempo: "…", running: false }), { text: "■ …", state: "stopped" });
  assert.deepEqual(clockBadge({ tempo: null, running: false }), { text: "no clock", state: "none" });
  assert.equal(clockBadge(null), null);
});

test("the load of the engine: short as cpu when the header is collapsed, in full when it is expanded", () => {
  const l = { load: 2.4, peak: 1.04, late: 10 };
  assert.equal(loadLabel(l, true), "cpu 2 %");
  assert.equal(loadLabel(l, false), "engine 2 % · peak 1.0 ms · late 10.0 ms");
});

test("the MIDI button: the ports when connected, its trouble in full or, collapsed, short", () => {
  assert.equal(midiLabel({ state: "ok", ins: 2, outs: 3 }, false), "MIDI ✓ 2 in · 3 out");
  assert.equal(midiLabel({ state: "error", ins: 0, outs: 0 }, false), "MIDI: not connected (click to retry)");
  assert.equal(midiLabel({ state: "error", ins: 0, outs: 0 }, true), "MIDI ✗");
  assert.equal(midiLabel({ state: "connecting", ins: 0, outs: 0 }, false), "MIDI: connecting…");
  assert.equal(midiLabel({ state: "connecting", ins: 0, outs: 0 }, true), "MIDI …");
  assert.equal(midiLabel({ state: "none", ins: 0, outs: 0 }, false), "MIDI: no engine");
  assert.equal(midiLabel({ state: "none", ins: 0, outs: 0 }, true), "no engine");
});
