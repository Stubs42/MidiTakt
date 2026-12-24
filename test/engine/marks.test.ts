// PASSES step 5, stage 2: a pass runs only the modules a change reaches; across Tracks a change of a published value reaches its readers below (and above, late, one pass later).

import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/engine.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { from7 } from "../../src/platform/signal.ts";
import { addPublishRow, publishedNames, publishedTypes, publisherInfo, setChoice, setConn, setKnob, setPublishLate } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";
import { makeTrack, mathOf, publisher, reader } from "../published.ts";

const engineFor = (sent: [string, number[]][] = []): Engine => new Engine({ sendTo: (port, bytes) => { sent.push([port, [...bytes]]); return true; } },
  { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); } });

const r1 = (e: Engine, track: string): number[] | undefined => e.liveContext(track).stream!.read(handleOf("math.r1"))?.map((v) => v >> 7);

/** a Track that publishes `x` from the modulation wheel of its MIDI in (port KEYS) */
function wheel(name: string): Chain {
  let c = makeTrack(name, "midi-in", "publish");
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  const p = addPublishRow(c, "publish", { module: "midi-in", out: "modwheel" });
  return { ...p, modules: p.modules.map((m) => (m.type !== "publish" ? m : { ...m, inputs: m.inputs.map((s) => ({ ...s, publishAs: "x" })) })) };
}

test("a Track whose published value changes runs its readers below, nothing else", () => {
  const a = wheel("A");
  const b = reader("B", [a]);
  const c = mathOf(makeTrack("C", "math"), 5);
  const engine = engineFor();
  for (const chain of [a, b, c]) engine.addTrack({ id: chain.track, chain }, 10);
  for (let t = 10; t <= 50; t += 10) engine.tick(t);
  const before = engine.moduleRuns().runs;
  engine.midi([0xb0, 1, 64], 55, "KEYS");
  assert.deepEqual(r1(engine, "B"), [64], "B follows in the same pass");
  assert.deepEqual(r1(engine, "C"), [5]);
  // A's MIDI in (its publish row is no module that runs) and B's Math; C's Math does not run
  assert.equal(engine.moduleRuns().runs - before, 2);
});

test("a late event reaches the reader above once and then goes low", () => {
  let source = makeTrack("Controller", "midi-in", "publish");
  source = { ...source, modules: source.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  source = addPublishRow(source, "publish", { module: "midi-in", out: "program change" });
  source = setPublishLate(source, "publish", "s1", true);
  const [bus] = publishedNames(source);
  const receiver = (name: string, late: boolean): Chain => {
    let c = makeTrack(name, "math", "midi-out");
    c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: name } : m)) };
    c = setChoice(setKnob(setKnob(c, "math", "a", from7(9)), "math", "b", 0), "math", "operation", 0);
    c = setConn(c, "midi-out", { slot: "program" }, { module: "math", out: "r1" });
    c = { ...c, ...(late ? { laterPublished: publisherInfo(source) } : { published: publishedNames(source), publishedTypes: publishedTypes(source) }) };
    return setConn(c, "midi-out", { slot: "program change" }, late ? { bus, late: true } : { bus });
  };
  const sent: [string, number[]][] = [];
  const engine = engineFor(sent);
  for (const chain of [receiver("Above", true), source, receiver("Below", false)]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.midi([0xc0, 7], 1, "KEYS");
  assert.deepEqual(sent, [["Below", [0xc0, 9]]]);
  engine.tick(3);
  assert.deepEqual(sent.slice(1), [["Above", [0xc0, 9]]], "the reader above gets it in the next pass");
  engine.midi([0xb0, 1, 3], 4, "KEYS");
  engine.midi([0xb0, 1, 4], 5, "KEYS");
  engine.tick(6);
  assert.equal(sent.length, 2, "and then nothing more");
});

test("a knob turned on the page runs the Track and its readers", () => {
  const a = publisher("A", 9);
  const b = reader("B", [a]);
  const engine = engineFor();
  for (const chain of [a, b]) engine.addTrack({ id: chain.track, chain }, 10);
  for (let t = 10; t <= 40; t += 10) engine.tick(t);
  assert.deepEqual(r1(engine, "B"), [9]);
  engine.setChain("A", mathOf(a, 30));
  engine.tick(50);
  assert.deepEqual(r1(engine, "B"), [30]);
});

test("a resting project runs no module", () => {
  const a = publisher("A", 9);
  const b = reader("B", [a]);
  const engine = engineFor();
  for (const chain of [a, b]) engine.addTrack({ id: chain.track, chain }, 10);
  for (let t = 10; t <= 40; t += 10) engine.tick(t);
  const before = engine.moduleRuns();
  engine.tick(50);
  engine.tick(60);
  const after = engine.moduleRuns();
  assert.equal(after.runs, before.runs);
  // (no pass runs: the 10 ms check finds nothing to do, PASSES step 5, stage 3)
  assert.equal(after.seen, before.seen, "the modules were not even looked at");
});

test("what ran between two timer steps (a press, an edit, a message) is shown at the next one, once", () => {
  const a = publisher("A", 9);
  const shown: string[] = [];
  const engine = new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); }, evaluated: (t) => shown.push(t) });
  engine.addTrack({ id: "A", chain: a }, 0);
  for (let t = 10; t <= 40; t += 10) engine.tick(t);
  shown.length = 0;
  engine.tick(50);
  assert.deepEqual(shown, [], "nothing ran: nothing to show");
  // (a press that changes no value: a Fader at its top held open, its button lights)
  engine.press("A", "math");
  engine.tick(60);
  assert.deepEqual(shown, ["A"], "the press ran the module at once; the step after shows it");
  engine.tick(70);
  assert.deepEqual(shown, ["A"]);
});

test("a controller cabled to an Integra pin sends its value at the next timer step", async () => {
  const { pinParameter } = await import("../../src/modules/integra/pins.ts");
  let c = makeTrack("I", "midi-in", "integra", "midi-out");
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  c = pinParameter(c, "integra", "P1 Level", { id: "p1", device: 17, address: [0x18, 0, 0x20, 0x10], bias: 0 }, 0, 127, 0);
  c = setConn(c, "integra", { knob: "p1" }, { module: "midi-in", out: "modwheel" });
  c = setConn(c, "midi-out", { slot: "sysex" }, { module: "integra", out: "sysex" });
  const sent: [string, number[]][] = [];
  let now = 0;
  const engine = new Engine({ sendTo: (port, bytes) => { sent.push([port, [...bytes]]); return true; } },
    { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); } }, () => now);
  engine.addTrack({ id: "I", chain: c }, 0);
  for (; now <= 100; now += 10) engine.tick(now);
  const sysex = (): number[][] => sent.filter(([p, b]) => p === "SYNTH" && b[0] === 0xf0).map(([, b]) => b);
  const before = sysex().length;
  for (const v of [80, 127, 114]) {
    engine.midi([0xb0, 1, v], now + 5, "KEYS");
    for (const end = now + 100; now <= end; now += 10) engine.tick(now);
  }
  assert.deepEqual(sysex().slice(before).map((b) => b.at(-3)), [80, 127, 114]);
});
