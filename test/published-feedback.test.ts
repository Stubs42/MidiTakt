import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../src/engine/engine.ts";
import { lateBusKey, providerKey, busCandidates, resolve } from "../src/ui/chain.ts";
import { from7 } from "../src/platform/signal.ts";
import { addModule, addPublishRow, emptyChain, publisherInfo, publishedNames, publishedTypes, renamePublishRow, setChoice, setConn, setKnob, setPublishLate, upgradeChain } from "../src/ui/strip.ts";
import { movePublishRow } from "../src/modules/publish/ops.ts";
import type { Chain } from "../src/modules/types.ts";
import { handleOf } from "../src/engine/stream.ts";

const makeTrack = (track: string, ...modules: string[]): Chain =>
  modules.reduce<Chain>((c, type, at) => addModule(c, type, at), { ...emptyChain(), track, published: [], publishedTypes: {} });

const device = (c: Chain, module: string, port: string): Chain => ({
  ...c, modules: c.modules.map((m) => m.id === module ? { ...m, device: port } : m),
});

const engineFor = (sent: [string, number[]][] = []): Engine => new Engine({
  sendTo: (port, bytes) => { sent.push([port, [...bytes]]); return true; },
}, { sent() {}, received() {}, learned() {}, clock() {}, error(_track, message) { assert.fail(message); } });

test("only opted-in late publishers are offered, while saved late cables survive hiding and renaming", () => {
  let c = makeTrack("Drums", "math", "publish");
  c = addPublishRow(c, "publish", { module: "math", out: "r1" });
  const [name] = publishedNames(c);
  assert.deepEqual(busCandidates(c, 0), []);
  c = setPublishLate(c, "publish", "s1", true);
  assert.equal(busCandidates(c, 0)[0].late, true);
  // (auto takes an offered late name when nothing on the left or above has it:)
  assert.equal(providerKey(resolve(c, 0, name, "auto")!), lateBusKey(name));
  assert.equal(resolve(c, 0, name, { bus: name }), null);

  c = setConn(c, "math", { slot: "b1" }, { bus: name, late: true });
  c = renamePublishRow(c, "publish", "s1", "duration");
  c = setPublishLate(c, "publish", "s1", false);
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  const conn = c.modules[0].inputs.find((slot) => slot.name === "b1")!.conn;
  assert.deepEqual(conn, { bus: "duration", late: true });
  assert.deepEqual(busCandidates(c, 0), []);
  assert.equal(providerKey(resolve(c, 0, "b1", conn)!), lateBusKey("duration"));
});

test("a late event arrives exactly once next pass while a lower track receives it immediately", () => {
  let source = device(makeTrack("Controller", "midi-in", "publish"), "midi-in", "KEYS");
  source = addPublishRow(source, "publish", { module: "midi-in", out: "program change" });
  source = setPublishLate(source, "publish", "s1", true);
  const [bus] = publishedNames(source);
  const receiver = (name: string, late: boolean): Chain => {
    let c = device(makeTrack(name, "math", "midi-out"), "midi-out", name);
    c = setChoice(setKnob(setKnob(c, "math", "a", from7(9)), "math", "b", 0), "math", "operation", 0);
    c = setConn(c, "midi-out", { slot: "program" }, { module: "math", out: "r1" });
    c = { ...c, ...(late ? { laterPublished: publisherInfo(source) } :
      { published: publishedNames(source), publishedTypes: publishedTypes(source) }) };
    return setConn(c, "midi-out", { slot: "program change" }, late ? { bus, late: true } : { bus });
  };
  const sent: [string, number[]][] = [];
  const engine = engineFor(sent);
  for (const chain of [receiver("Above", true), source, receiver("Below", false)])
    engine.addTrack({ id: chain.track, chain }, 10);
  engine.midi([0xc0, 7], 1, "KEYS");
  assert.deepEqual(sent, [["Below", [0xc0, 9]]]);
  engine.setChain("Above", receiver("Above", true), true);
  assert.equal(sent.length, 1, "a local redraw does not deliver pending events");
  engine.midi([0xc0, 7], 2, "KEYS");
  assert.deepEqual(sent.slice(1), [["Above", [0xc0, 9]], ["Below", [0xc0, 9]]]);
  engine.tick(3);
  engine.tick(4);
  assert.deepEqual(sent.slice(3), [["Above", [0xc0, 9]]]);
});

test("a Head duration lane can hold its new step for four clocks via its own late bus", () => {
  let c = device(makeTrack("Drums", "midi-in", "sequence", "head", "publish"), "midi-in", "KEYS");
  c = setKnob(c, "sequence", "length", 3);
  c = setConn(c, "head", { slot: "step" }, { module: "midi-in", out: "program change" });
  c = setConn(c, "head", { slot: "tape 1" }, { module: "sequence", out: "tape 1" });
  c = addPublishRow(c, "publish", { module: "head", out: "value 1" });
  c = setPublishLate(c, "publish", "s1", true);
  c = setConn(c, "head", { knob: "div" }, { bus: publishedNames(c)[0], late: true });
  const engine = engineFor();
  engine.addTrack({ id: c.track, chain: c }, 0);
  [0, from7(3), from7(1)].forEach((value, at) =>
    engine.nodeCommand(c.track, "sequence", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  engine.tick(0);
  const seen: number[] = [];
  for (let i = 1; i <= 6; i++) {
    engine.midi([0xc0, 0], i, "KEYS");
    seen.push(engine.liveContext(c.track).stream?.read(handleOf("head.value 1"))?.[0] ?? -1);
  }
  assert.deepEqual(seen, [0, 384, 384, 384, 384, 128]);
});

test("moving Publish rows keeps their wiring and sets forward and late picker order", () => {
  let c = makeTrack("Song", "math", "publish");
  c = addPublishRow(addPublishRow(c, "publish", { module: "math", out: "r1" }), "publish", { module: "math", out: "r2" });
  c = setPublishLate(renamePublishRow(c, "publish", "s1", "1"), "publish", "s1", true);
  c = setPublishLate(renamePublishRow(c, "publish", "s2", "2"), "publish", "s2", true);
  const [first, second] = c.modules[1].inputs;
  assert.equal(movePublishRow(c, "publish", first.name, -1), c);
  c = movePublishRow(c, "publish", first.name, 1);
  assert.deepEqual(c.modules[1].inputs, [second, first]);
  assert.deepEqual(publishedNames(c), ["2", "1"]);
  const reader = { ...makeTrack("Reader", "math"), laterPublished: publisherInfo(c) };
  assert.deepEqual(busCandidates(reader, 0).map((p) => p.bus), ["2", "1"]);
  c = addPublishRow(c, "publish", { module: "math", out: "r3" });
  const third = c.modules[1].inputs[2];
  c = movePublishRow(c, "publish", second.name, 2);
  assert.deepEqual(c.modules[1].inputs, [first, third, second], "dragging across several rows shifts the intervening rows in order");
});

test("auto takes a late name when nothing on the left or above has it; only an opted-in one", () => {
  let c = makeTrack("Drums", "math", "math", "publish");
  c = addPublishRow(c, "publish", { module: "math", out: "r1" });
  c = renamePublishRow(c, "publish", "s1", "a1");
  assert.equal(resolve(c, 1, "a1", "auto"), null, "not opted in: auto does not take it");
  c = setPublishLate(c, "publish", "s1", true);
  assert.equal(providerKey(resolve(c, 1, "a1", "auto")!), lateBusKey("a1"), "opted in: auto takes it, late");
  c = { ...c, published: ["a1"] };
  assert.equal(providerKey(resolve(c, 1, "a1", "auto")!), "a1", "a name published above comes first");
});

test("an input on auto that reads a published name follows its rename", async () => {
  const { renameBusRefs } = await import("../src/ui/chain.ts");
  let c = setConn(makeTrack("Reader", "math"), "math", { slot: "a1" }, "auto");
  c = { ...c, published: ["a1"], publishedTypes: { a1: "value" } };
  assert.equal(providerKey(resolve(c, 0, "a1", "auto")!), "a1", "auto reads the name");
  const next = renameBusRefs(c, "a1", "level");
  assert.deepEqual(next.modules[0].inputs.find((s) => s.name === "a1")?.conn, { bus: "level" });
  assert.equal(next.modules[0].inputs.find((s) => s.name === "b1")?.conn, c.modules[0].inputs.find((s) => s.name === "b1")?.conn, "the others stay");
  // a late name of its own Track (a Publish row to the right, late on)
  let d = makeTrack("Drums", "math", "math", "publish");
  d = setConn(d, d.modules[1].id, { slot: "a1" }, "auto");
  d = setPublishLate(renamePublishRow(addPublishRow(d, "publish", { module: "math", out: "r1" }), "publish", "s1", "a1"), "publish", "s1", true);
  d = renamePublishRow(d, "publish", "s1", "level");
  assert.deepEqual(d.modules[1].inputs.find((s) => s.name === "a1")?.conn, { bus: "level", late: true });
});

test("a Publish row names its source, in the colour of its module", async () => {
  const { rowSource } = await import("../src/modules/publish/ops.ts");
  let c = makeTrack("Drums", "math", "publish");
  c = addPublishRow(c, "publish", { module: "math", out: "r1" });
  const math = c.modules[0];
  assert.deepEqual(rowSource(c, 1, "s1"), { text: `${math.title} › r1`, hue: math.hue });
  c = { ...c, modules: c.modules.map((m) => (m.id === "math" ? { ...m, label: "Level", outAlias: { r1: "out" } } : m)) };
  assert.deepEqual(rowSource(c, 1, "s1"), { text: "Level › out", hue: math.hue }, "the name the user gave the module and the output");
  c = setConn(c, "publish", { slot: "s1" }, "none");
  assert.equal(rowSource(c, 1, "s1"), null, "not connected: nothing");
});
