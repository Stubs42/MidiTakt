// Stage 2a: the buses on a stream of the engine, the quiet steps by the end state of a Track's stream (syncTo).

import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/engine.ts";
import { from7 } from "../../src/platform/signal.ts";
import { addModule, addPublishRow, emptyChain, publishedNames, publishedTypes, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { mathOf } from "../published.ts";

const makeTrack = (track: string, ...modules: string[]): Chain =>
  modules.reduce<Chain>((c, type, at) => addModule(c, type, at), { ...emptyChain(), track, published: [], publishedTypes: {} });


const engineFor = (evaluated?: (t: string) => void): Engine => new Engine({ sendTo: () => true },
  { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); }, evaluated });

test("a module id that two Tracks share keeps its values apart: the bus carries only its publisher's value (stage 2a)", () => {
  let a = mathOf(makeTrack("A", "math", "publish"), 9);
  a = addPublishRow(a, "publish", { module: "math", out: "r1" });
  const [bus] = publishedNames(a);
  const b = mathOf(makeTrack("B", "math"), 40);
  let c = makeTrack("C", "math");
  c = { ...setConn(c, "math", { slot: "a1" }, { bus }), published: publishedNames(a), publishedTypes: publishedTypes(a) };
  const engine = engineFor();
  for (const chain of [a, b, c]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.tick(10);
  engine.tick(20);
  const onBus = engine.liveContext("C").buses!.read(handleOf(bus));
  assert.deepEqual(onBus?.map((v) => v >> 7), [9]);
  assert.deepEqual(engine.liveContext("B").stream!.read(handleOf("math.r1"))?.map((v) => v >> 7), [40]);
  assert.deepEqual(engine.liveContext("A").stream!.read(handleOf("math.r1"))?.map((v) => v >> 7), [9]);
});

test("a Track where nothing moves rests on the timer steps; a controller that comes in wakes it", () => {
  const seen: string[] = [];
  const keys = { ...makeTrack("K", "midi-in", "math"), modules: [] as Chain["modules"] };
  let k = addModule(addModule({ ...keys }, "midi-in", 0), "math", 1);
  k = { ...k, modules: k.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  const engine = engineFor((t) => seen.push(t));
  engine.addTrack({ id: "K", chain: k }, 0);
  for (let t = 10; t <= 100; t += 10) engine.tick(t);
  const before = seen.length;
  for (let t = 110; t <= 200; t += 10) engine.tick(t);
  assert.equal(seen.length, before, "settled: the timer leaves it alone");
  engine.midi([0xb0, 7, 64], 210, "KEYS");
  engine.tick(220);
  assert.ok(seen.length > before, "a controller wakes it");
});

test("two Tracks publish the same name late: each Track's late value is its own, not what another Track put on the bus (2a review, Minor 4)", () => {
  // A publishes `x` late from a Math (7); B publishes `x` late from an Index with nothing on its input (no value)
  let a = mathOf(makeTrack("A", "math", "publish"), 7);
  a = addPublishRow(a, "publish", { module: "math", out: "r1" });
  const late = (c: Chain, name: string): Chain => ({ ...c, modules: c.modules.map((m) => (m.type !== "publish" ? m : { ...m, inputs: m.inputs.map((s) => ({ ...s, publishAs: name, publishLate: true })) })) });
  a = late(a, "x");
  let b = makeTrack("B", "index", "publish");
  b = late(addPublishRow(b, "publish", { module: "index", out: "out" }), "x");
  const engine = engineFor();
  engine.addTrack({ id: "A", chain: a }, 10);
  engine.addTrack({ id: "B", chain: b }, 10);
  engine.tick(10);
  engine.tick(20);
  // the late `x` is A's: B has no value of its own, so a cable to the late `x` reads A's value, in every Track
  for (const t of ["A", "B"]) assert.deepEqual(engine.liveContext(t).buses!.read(handleOf("\0late:x"))?.map((v) => v >> 7), [7]);
});
