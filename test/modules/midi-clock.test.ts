// System messages, clock and transport through cables: MIDI in gives them on `system`, `clock`, `start`, `stop` and `continue`; MIDI out sends them, a port once per pass.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import type { EngineEvents } from "../../src/engine/engine.ts";
import { addModule, emptyChain, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

function rig() {
  const sent: { port: string; bytes: number[] }[] = [];
  const events: EngineEvents = { sent() {}, received() {}, learned() {}, error: (_t, e) => assert.fail(e), clock() {} };
  let now = 0;
  const engine = new Engine({ sendTo: (port, bytes) => { sent.push({ port, bytes: [...bytes] }); return true; } }, events, () => now);
  return { engine, sent, at: (ms: number) => { now = ms; } };
}

const devices = (c: Chain, of: Record<string, string>): Chain => ({ ...c, modules: c.modules.map((m) => (of[m.id] !== undefined ? { ...m, device: of[m.id] } : m)) });

/** MIDI in (KEYS) → MIDI out (SYNTH). */
const thru = (name = "T"): Chain => devices(addModule(addModule({ ...emptyChain(), track: name }, "midi-in", 0), "midi-out", 1), { "midi-in": "KEYS", "midi-out": "SYNTH" });
const system = (sent: { bytes: number[] }[]): number[][] => sent.map((x) => x.bytes).filter((b) => b[0] >= 0xf0);

test("the master clock goes through a MIDI in to MIDI out", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "T", chain: thru() }]);
  engine.midi([0xfa], 0, "KEYS");
  engine.midi([0xf8], 1, "KEYS");
  engine.midi([0xf8], 2, "KEYS");
  assert.deepEqual(sent.map((x) => [x.port, x.bytes]), [["SYNTH", [0xfa]], ["SYNTH", [0xf8]], ["SYNTH", [0xf8]]]);
  engine.midi([0xfc], 3, "KEYS");
  engine.midi([0xfb], 4, "KEYS");
  assert.deepEqual(system(sent).slice(3), [[0xfc], [0xfb]]);
});

test("a disconnected `clock` sends no ticks, transport still goes", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "T", chain: setConn(thru(), "midi-out", { slot: "clock" }, "none") }]);
  engine.midi([0xfa], 0, "KEYS");
  engine.midi([0xf8], 1, "KEYS");
  assert.deepEqual(system(sent), [[0xfa]]);
});

test("a Clock module feeds the same inputs", () => {
  const { engine, sent, at } = rig();
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "midi-out", 1);
  c = devices(setKnob(setChoice(c, "clock", "play", 1), "clock", "tempo", 120), { "midi-out": "SYNTH" });
  engine.setTracks([{ id: "T", chain: c }]);
  for (let t = 0; t <= 200; t += 10) {
    at(t);
    engine.tick(t);
  }
  const ticks = system(sent).filter((b) => b[0] === 0xf8).length;
  assert.ok(ticks >= 8 && ticks <= 11, `200 ms at 120 bpm: about 10 ticks (${ticks})`);
});

test("two MIDI outs on one device send each tick once", () => {
  const { engine, sent } = rig();
  const two = devices(addModule(thru(), "midi-out", 2), { "midi-out2": "SYNTH" });
  assert.equal(two.modules.filter((m) => m.type === "midi-out" && m.device === "SYNTH").length, 2);
  engine.setTracks([{ id: "T", chain: two }, { id: "U", chain: thru("U") }]);
  engine.midi([0xf8], 0, "KEYS");
  assert.deepEqual(system(sent), [[0xf8]], "one tick in, one tick out to SYNTH: not one per MIDI out or per Track");
  engine.midi([0xf8], 1, "KEYS");
  assert.deepEqual(system(sent), [[0xf8], [0xf8]], "and the next pass sends the next one");
});

test("song position, song select and active sensing pass on `system`; reset does not", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "T", chain: thru() }]);
  engine.midi([0xf2, 0, 0], 0, "KEYS");
  engine.midi([0xf3, 1], 1, "KEYS");
  engine.midi([0xfe], 2, "KEYS");
  engine.midi([0xff], 3, "KEYS");
  assert.deepEqual(system(sent), [[0xf2, 0, 0], [0xf3, 1], [0xfe]]);
});

test("an old project gets `system` and the clock inputs unconnected", () => {
  const c = thru();
  const added = ["system", "clock", "start", "stop", "continue", "controllers", "sysex"];
  const saved: Chain = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, inputs: m.inputs.filter((s) => !added.includes(s.name)) } : m)) };
  const out = upgradeChain(saved).modules.find((m) => m.type === "midi-out")!;
  // (sysex too: projects saved before it existed must not start forwarding SysEx)
  for (const name of ["system", "clock", "start", "stop", "continue", "sysex"]) assert.equal(out.inputs.find((s) => s.name === name)?.conn, "none", `${name} is not connected`);
  assert.equal(out.inputs.find((s) => s.name === "controllers")?.conn, "auto");
  // a new MIDI out connects them all
  for (const name of ["system", "clock", "start", "stop", "continue"]) assert.equal(c.modules[1].inputs.find((s) => s.name === name)?.conn, "auto", `a new ${name} is on auto`);
});
