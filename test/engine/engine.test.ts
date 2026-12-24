import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import type { EngineEvents } from "../../src/engine/engine.ts";
import { addModule, addPublishRow, emptyChain, renamePublishRow, setConn, setKnob, wiringOf } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import type { BusView } from "../../src/engine/buses.ts";

/** An engine that records what it sends and what it tells. */
function rig(evaluated?: EngineEvents["evaluated"]) {
  const sent: { port: string; bytes: number[] }[] = [];
  const told: string[] = [];
  const events: EngineEvents = {
    sent: (_t, port, bytes, ok, _why, quiet) => { if (quiet) told.push(`quiet ${bytes.join(",")}`); void ok; void port; },
    received: (t) => told.push(`in ${t}`),
    learned: (n) => told.push(`learned ${n}`),
    error: (_t, text) => told.push(`error ${text}`),
    clock: () => told.push("clock"),
    evaluated,
  };
  let now = 0;
  const engine = new Engine({ sendTo: (port, bytes) => { sent.push({ port, bytes }); return true; } }, events, () => now);
  return { engine, sent, told, at: (ms: number) => { now = ms; } };
}

/** MIDI in (KEYS, channel 1) straight into MIDI out (SYNTH, channel 1). */
function thru(name: string): Chain {
  const c = addModule(addModule({ ...emptyChain(), track: name }, "midi-in", 0), "midi-out", 1);
  return { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
}

test("the engine plays a note through a Track and ends it; a note-off for a note that never went out is not sent", () => {
  const { engine, sent, told } = rig();
  engine.setTracks([{ id: "A", chain: thru("A") }]);
  engine.midi([0x90, 60, 100], 0, "KEYS");
  engine.midi([0x80, 60, 0], 1, "KEYS");
  assert.deepEqual(sent.map((x) => [x.port, x.bytes]), [["SYNTH", [0x90, 60, 100]], ["SYNTH", [0x80, 60, 0]]]);
  assert.ok(told.includes("in A"));
  // another port: not the Track's business
  engine.midi([0x90, 61, 100], 2, "OTHER");
  assert.equal(sent.length, 2);
});

test("a learn is answered by the MIDI in of its Track and the message is not played", () => {
  const { engine, sent, told } = rig();
  engine.setTracks([{ id: "A", chain: thru("A") }]);
  engine.learn("A", "cc");
  engine.midi([0x90, 60, 100], 0, "KEYS");
  assert.equal(sent.length, 1, "a note does not answer a learn of a controller: it is played");
  engine.midi([0xb0, 74, 10], 1, "KEYS");
  assert.ok(told.includes("learned 74"));
  assert.equal(sent.length, 1, "the controller that answered is not played");
  engine.midi([0xb0, 74, 11], 2, "KEYS");
  assert.equal(sent.length, 2, "after the answer the controllers are played again");
});

test("the panic ends every pitch with its own note-off (synths that ignore all notes off, AUv3 in AUM) and sends all notes off and all sound off, once for each output and channel", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "A", chain: thru("A") }, { id: "B", chain: thru("B") }]);
  engine.midi([0x90, 60, 100], 0, "KEYS");
  sent.length = 0;
  engine.panic();
  const offs = sent.filter((x) => x.bytes[0] === 0x80).map((x) => x.bytes[1]);
  const ccs = sent.filter((x) => x.bytes[0] === 0xb0).map((x) => x.bytes[1]);
  assert.deepEqual([...offs].sort((a, b) => a - b), Array.from({ length: 128 }, (_, n) => n), "both Tracks play on SYNTH channel 1: each pitch is ended once, C4 too");
  assert.deepEqual(ccs, [123, 120], "the same device and channel: once");
});

test("a Track that is removed ends its notes; tracks can be reordered (by id)", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "A", chain: thru("A") }]);
  engine.midi([0x90, 64, 90], 0, "KEYS");
  engine.addTrack({ id: "B", chain: thru("B") }, 0);
  engine.setOrder(["A", "B"]);
  sent.length = 0;
  engine.removeTrack("A");
  assert.deepEqual(sent.map((x) => x.bytes), [[0x80, 64, 0]]);
  assert.equal(engine.sentCount("B"), 0);
});

test("what the engine reports of every module kind can be sent to the page (structured clone: no functions)", async () => {
  const { MODULE_KINDS } = await import("../../src/modules/registry.ts");
  const { engine, at } = rig();
  let c: Chain = { ...emptyChain(), track: "All" };
  for (const k of MODULE_KINDS) c = addModule(c, k.type, c.modules.length);
  engine.setTracks([{ id: "All", chain: c }]);
  for (let i = 1; i <= 20; i++) {
    at(i * 10);
    engine.tick(i * 10);
  }
  for (const m of c.modules) assert.doesNotThrow(() => structuredClone(engine.stageView("All", m.id)), `the view of ${m.type}`);
  // (the reader of the published names is a view into the Tracks, like the runtime a function of the engine: the host sends what it reads as a record, below)
  const { runtime: _r, buses: _b, ...ctx } = engine.liveContext("All");
  void _r;
  void _b;
  assert.doesNotThrow(() => structuredClone(ctx), "the live context without its runtime function and its reader of the published names");
  assert.doesNotThrow(() => structuredClone(engine.saves("All")));
});

test("what the engine reports is plain data (JSON could carry it, a socket to a server as well as a frame): no Map, Set, typed array, NaN or Infinity", async () => {
  const { MODULE_KINDS } = await import("../../src/modules/registry.ts");
  const { engine, at } = rig();
  let c: Chain = { ...emptyChain(), track: "All" };
  for (const k of MODULE_KINDS) c = addModule(c, k.type, c.modules.length);
  engine.setTracks([{ id: "All", chain: c }]);
  for (let i = 1; i <= 20; i++) {
    at(i * 10);
    engine.tick(i * 10);
  }
  const bad: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === "number" && !Number.isFinite(v)) bad.push(`${path}: ${v}`);
    else if (v instanceof Map || v instanceof Set || ArrayBuffer.isView(v)) bad.push(`${path}: ${Object.prototype.toString.call(v)}`);
    else if (typeof v === "function") bad.push(`${path}: a function`);
    // an object of a class loses its methods on the way (a clock whose alive() the page would call): only plain objects and arrays
    else if (v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) bad.push(`${path}: an object of the class ${(v as object).constructor?.name}`);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  for (const m of c.modules) walk(engine.stageView("All", m.id), m.type);
  // (the values travel as the record of the stream: what the page is sent; the stream itself stays in the engine)
  const { runtime: _r, stream, buses, ...ctx } = engine.liveContext("All");
  void _r;
  walk(ctx, "ctx");
  walk(stream?.record(), "ctx.stream");
  walk((buses as BusView | undefined)?.record(wiringOf(c).liveKeys().buses), "ctx.buses");
  walk(engine.saves("All"), "saves");
  assert.deepEqual(bad, []);
  // the clock as the page shows it (the view of the Clock module): the same after a JSON round trip
  const clock = engine.stageView("All", c.modules.find((m) => m.type === "clock")!.id) as { text: string } | undefined;
  assert.ok(clock && typeof clock.text === "string");
  assert.deepEqual(JSON.parse(JSON.stringify(clock)), clock);
});

test("editing Delay at a step's deadline leaves it queued for the Tracks that read the step bus", () => {
  const received: number[] = [];
  const { engine, at } = rig((name) => {
    if (name === "Reader") received.push(engine.liveContext(name).stream?.read(handleOf("div.clk"))?.length ?? 0);
  });
  let clock = { ...emptyChain(), track: "Clock" };
  for (const [i, type] of ["clock", "div", "delay", "publish"].entries()) clock = addModule(clock, type, i);
  clock = { ...clock, modules: clock.modules.map((m) => m.id === "clock" ? { ...m, device: "DEV" } : m) };
  clock = setConn(clock, "div", { slot: "clk" }, { module: "clock", out: "clock" });
  clock = setConn(clock, "delay", { slot: "in 1" }, { module: "div", out: "clk" });
  clock = setKnob(clock, "delay", "delay", 127);
  clock = addPublishRow(clock, "publish", { module: "delay", out: "out 1" });
  clock = renamePublishRow(clock, "publish", "s1", "step");
  let reader = addModule({ ...emptyChain(), track: "Reader", published: ["step"] }, "div", 0);
  reader = setConn(reader, "div", { slot: "clk" }, { bus: "step" });
  engine.setTracks([{ id: "Clock", chain: clock }, { id: "Reader", chain: reader }]);

  engine.midi([0xfa], 0, "DEV");
  at(20);
  engine.midi([0xf8], 20, "DEV");
  at(1020);
  engine.setChain("Clock", setKnob(clock, "delay", "delay", 0), true);
  engine.tick(1020);
  at(1030);
  engine.tick(1030);
  assert.deepEqual(received, [1, 0]);
});

test("a message on a port no Track listens to is not an evaluation of all Tracks (a busy device's notes cost the engine nothing)", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "A", chain: thru("A") }, { id: "B", chain: { ...addModule({ ...emptyChain(), track: "B" }, "midi-out", 0) } }]);
  const spy = engine as unknown as { evaluateAll: (...a: unknown[]) => void };
  const real = spy.evaluateAll.bind(engine);
  let runs = 0;
  spy.evaluateAll = (...a: unknown[]) => { runs++; real(...a); };
  engine.midi([0x90, 61, 100], 0, "OTHER");
  engine.midi([0xb0, 7, 100], 0, "OTHER");
  assert.equal(runs, 0, "nobody listens to OTHER");
  engine.midi([0x90, 60, 100], 1, "KEYS");
  assert.equal(runs, 1, "A listens to KEYS");
  assert.equal(sent.length, 1);
});

/** Two MIDI ins (KEYS ch 1, PADS ch 1) each wired by cable into a MIDI out of its own on SYNTH (channels 1 and 2),. */
function twoIns(padsDevice = "PADS"): { chain: Chain; a: string; b: string } {
  let c = addModule(addModule({ ...emptyChain(), track: "A" }, "midi-in", 0), "midi-in", 1);
  c = addModule(addModule(c, "midi-out", 2), "midi-out", 3);
  const [a, b, oa, ob] = c.modules.map((m) => m.id);
  c = { ...c, modules: c.modules.map((m) => (m.id === a ? { ...m, device: "KEYS" } : m.id === b ? { ...m, device: padsDevice } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  for (const s of ["gate", "pitch", "velocity"]) {
    c = setConn(c, oa, { slot: s }, { module: a, out: s });
    c = setConn(c, ob, { slot: s }, { module: b, out: s });
  }
  return { chain: setKnob(c, ob, "ch", 2), a, b };
}

test("a second MIDI in can be added to a Track", () => {
  const c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-in", 1);
  assert.equal(c.modules.filter((m) => m.type === "midi-in").length, 2);
});

test("two MIDI ins in one Track, each on its own device, play through their own MIDI out", () => {
  const { engine, sent } = rig();
  engine.setTracks([{ id: "A", chain: twoIns().chain }]);
  engine.midi([0x90, 60, 100], 0, "PADS");
  assert.deepEqual(sent.map((x) => [...x.bytes]), [[0x91, 60, 100]], "the note from PADS goes out on channel 2 only");
  engine.midi([0x90, 62, 100], 1, "KEYS");
  assert.deepEqual(sent.map((x) => [...x.bytes]).slice(1), [[0x90, 62, 100]], "the note from KEYS goes out on channel 1 only");
});

test("two MIDI ins on the same device and channel both take a message: each MIDI out fed by one plays it once", () => {
  const { chain, a, b } = twoIns("KEYS");
  const { engine, sent } = rig();
  engine.setTracks([{ id: "A", chain }]);
  engine.midi([0x90, 60, 100], 0, "KEYS");
  const pitch = (id: string) => engine.liveContext("A").stream!.read(handleOf(`${id}.pitch`))?.slice();
  assert.deepEqual([pitch(a), pitch(b)], [[60 << 7], [60 << 7]], "both took the key");
  assert.deepEqual(sent.map((x) => [...x.bytes]), [[0x90, 60, 100], [0x91, 60, 100]], "each MIDI out plays it once");
});

test("a learn for one MIDI in is answered only by its device", () => {
  const { chain, b } = twoIns();
  const { engine, sent, told } = rig();
  engine.setTracks([{ id: "A", chain }]);
  engine.learn("A", "cc", b);
  engine.midi([0xb0, 74, 10], 0, "KEYS");
  assert.ok(!told.includes("learned 74"), "a controller from KEYS does not answer a learn for the PADS MIDI in");
  engine.midi([0xb0, 75, 10], 1, "PADS");
  assert.ok(told.includes("learned 75"));
  void sent;
});
