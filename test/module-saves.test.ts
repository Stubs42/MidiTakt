// Module saves: what a module keeps over a reload goes through save and load of its runtime; the engine passes it on by module id.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../src/engine/engine.ts";
import { from7 } from "../src/platform/signal.ts";
import { addCcIn, addModule, emptyChain, setChoice, setConn, setKnob } from "../src/ui/strip.ts";
import type { Chain } from "../src/modules/types.ts";
import { handleOf } from "../src/engine/stream.ts";

/** Track T: a Math whose r1 is `a`, and an S&H that takes it; its trigger listens to a bus nobody sends on, so it holds the first value it took. */
const track = (a: number): Chain => {
  let c: Chain = addModule(addModule({ ...emptyChain(), track: "T", published: ["Trig"], publishedTypes: { Trig: "event" } }, "math", 0), "samplehold", 1);
  c = setChoice(setKnob(setKnob(c, "math", "a", from7(a)), "math", "b", 0), "math", "operation", 0);
  c = setConn(c, "samplehold", { slot: "in" }, { module: "math", out: "r1" });
  return setConn(c, "samplehold", { slot: "trigger" }, { bus: "Trig" });
};

const engineFor = (): Engine => new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); } });

const held = (e: Engine): number[] | undefined => e.liveContext("T").stream!.read(handleOf("samplehold.out"))?.map((v) => v >> 7);

const run = (e: Engine): void => {
  e.tick(10);
  e.tick(20);
};

test("an S&H holds its output over a reload: its data goes out with saves() and comes back with the Track", () => {
  const before = engineFor();
  before.addTrack({ id: "T", chain: track(9) }, 0);
  run(before);
  assert.deepEqual(held(before), [9]);
  const data = before.saves("T");
  assert.ok(data.samplehold, "the S&H saves something");
  const after = engineFor();
  after.addTrack({ id: "T", chain: track(40), saves: JSON.parse(JSON.stringify(data)) }, 0);
  run(after);
  assert.deepEqual(held(after), [9], "the value it held, not its input now");
  const fresh = engineFor();
  fresh.addTrack({ id: "T", chain: track(40) }, 0);
  run(fresh);
  assert.deepEqual(held(fresh), [40], "without data it takes its input at once");
});

test("data for a module that is not there, or that is not valid, is ignored: the module starts as new", () => {
  const e = engineFor();
  e.addTrack({ id: "T", chain: track(40), saves: { nosuch: 1, samplehold: { held: "x" } } }, 0);
  run(e);
  assert.deepEqual(held(e), [40]);
  e.load("T", { samplehold: null, other: { held: [1] } });
  run(e);
  assert.deepEqual(held(e), [40]);
});

test("load() hands data to a module that already runs", () => {
  const e = engineFor();
  e.addTrack({ id: "T", chain: track(40) }, 0);
  run(e);
  e.load("T", { samplehold: { held: [from7(5)] } });
  run(e);
  assert.deepEqual(held(e), [5]);
});

test("a Track built again under its name keeps what its modules saved", () => {
  const e = engineFor();
  e.addTrack({ id: "T", chain: track(9) }, 0);
  run(e);
  e.resetTrack({ id: "T", chain: track(40) });
  run(e);
  assert.deepEqual(held(e), [9], "resetTrack without saves carries the data over");
  e.setTracks([{ id: "T", chain: track(50) }]);
  run(e);
  assert.deepEqual(held(e), [9], "setTracks without saves carries the data over");
  e.setTracks([{ id: "T", chain: track(60), saves: {} }]);
  run(e);
  assert.deepEqual(held(e), [60], "a Track given saves (a file) starts with them only");
});

test("forgetting a module drops the data waiting for it", () => {
  const e = engineFor();
  e.addTrack({ id: "T", chain: track(40), saves: { samplehold: { held: [from7(5)] } } }, 0);
  e.forgetModule("T", "samplehold");
  run(e);
  assert.deepEqual(held(e), [40]);
});

/** Track K: MIDI in, a Sequence, a Fader, a Mix, MIDI out: the kinds whose data the live path keeps itself until stage 3 parts B and D. */
const kinds = (): Chain => ["midi-in", "sequence", "fader", "mix", "midi-out"].reduce<Chain>((c, type, at) => addModule(c, type, at), { ...emptyChain(), track: "K" });

test("a Fader, a Mix, a Sequence and the CC values of MIDI in come back from saves() through load()", () => {
  const c = kinds();
  const [inId, seq, fader, mix] = c.modules.map((m) => m.id);
  const lanes = [[100, 200, 300, ...new Array<number>(125).fill(0)], new Array<number>(128).fill(0)];
  const data = {
    [inId]: { ccs: { "20": 100 } },
    [seq]: { lanes, memory: new Array(16).fill(null), active: 0 },
    [fader]: { level: 0.5, target: 1 },
    [mix]: { bank: { mute: [true, false], solo: [false, true] }, selected: 2 },
  };
  const e = engineFor();
  e.addTrack({ id: "K", chain: c, saves: data }, 0);
  assert.deepEqual(e.saves("K")[inId], { ccs: { "20": 100 } }, "the CC value is back");
  assert.deepEqual((e.saves("K")[seq] as { lanes: number[][] }).lanes[0].slice(0, 3), [100, 200, 300], "the loop is back");
  assert.equal((e.saves("K")[mix] as { selected: number }).selected, 2, "the bank's slot is back");
  const out = JSON.parse(JSON.stringify(e.saves("K")));
  assert.deepEqual(out[inId], { ccs: { "20": 100 } });
  assert.deepEqual(out[seq].lanes[0].slice(0, 3), [100, 200, 300]);
  assert.deepEqual(out[fader], { level: 0.5, target: 1 });
  assert.equal(out[mix].selected, 2);
  assert.equal(out[mix].bank.mute[0], true);
  const again = engineFor();
  again.addTrack({ id: "K", chain: c, saves: out }, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(again.saves("K"))), out, "what comes back saves the same");
});

test("a Track given `keep` keeps what its modules have; a Track the engine does not have takes the data it is given", () => {
  const e = engineFor();
  e.addTrack({ id: "T", chain: track(9) }, 0);
  run(e);
  e.setTracks([{ id: "T", chain: track(40), saves: { samplehold: { held: [from7(60)] } }, keep: true }]);
  run(e);
  assert.deepEqual(held(e), [9], "the engine's value, not the text's (the server's project adopted while it plays)");
  const fresh = engineFor();
  fresh.setTracks([{ id: "T", chain: track(40), saves: { samplehold: { held: [from7(60)] } }, keep: true }]);
  run(fresh);
  assert.deepEqual(held(fresh), [60], "a server that just started takes the data of its project");
});

test("a CC value that comes in counts as a change of what the Track keeps: the page saves it", () => {
  const c0 = addModule(addModule({ ...emptyChain(), track: "C" }, "midi-in", 0), "midi-out", 1);
  const c = { ...c0, modules: c0.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  const e = engineFor();
  e.addTrack({ id: "C", chain: c }, 0);
  const before = e.keptRev("C");
  e.midi([0xb0, 7, 100], 1, "KEYS");
  const after = e.keptRev("C");
  assert.ok(after > before, "a new value counts");
  e.midi([0xb0, 7, 100], 2, "KEYS");
  assert.equal(e.keptRev("C"), after, "the same value again changes nothing");
});

test("after a reload the S&H sends the value it held to a MIDI out CC, not its input now: a bidirectional controller gets back in step", () => {
  const sent: number[][] = [];
  let now = 0;
  const make = (): Engine => new Engine({ sendTo: () => true }, { sent: (_t, _p, bytes) => { sent.push(bytes); }, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); } }, () => now);
  const withCc = (a: number): Chain => {
    let c = addModule(track(a), "midi-out", 2);
    c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "OUT" } : m)) };
    return setConn(addCcIn(c, "midi-out"), "midi-out", { slot: "cc0" }, { module: "samplehold", out: "out" });
  };
  const ccs = (): number[][] => sent.filter((b) => (b[0] & 0xf0) === 0xb0 && b[1] === 0);
  const before = make();
  before.addTrack({ id: "T", chain: withCc(9) }, 0);
  for (let i = 0; i < 10; i++) before.tick((now += 10));
  assert.deepEqual(ccs(), [[0xb0, 0, 9]]);
  const data = JSON.parse(JSON.stringify(before.saves("T")));
  sent.length = 0;
  now = 0;
  const after = make();
  after.addTrack({ id: "T", chain: withCc(40), saves: data }, 0);
  for (let i = 0; i < 10; i++) after.tick((now += 10));
  assert.deepEqual(ccs(), [[0xb0, 0, 9]]);
});
