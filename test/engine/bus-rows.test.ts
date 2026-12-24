// PASSES step 5, stage 1: a module's cable to a published name reads it from the Track that publishes it (no bus store in between).

import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/engine.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { addPublishRow, publishedNames, publisherInfo, setChoice, setConn, setKnob, setPublishLate } from "../../src/ui/strip.ts";
import { makeTrack, mathOf, publisher, reader } from "../published.ts";

const engineFor = (): Engine => new Engine({ sendTo: () => true },
  { sent() {}, received() {}, learned() {}, clock() {}, error(_t, m) { assert.fail(m); } });

const r1 = (e: Engine, track: string): number[] | undefined => e.liveContext(track).stream!.read(handleOf("math.r1"))?.map((v) => v >> 7);

test("a name two Tracks above publish is read from the nearest that has a value", () => {
  const a = publisher("A", 9);
  const b = publisher("B", null);
  const c = reader("C", [a, b]);
  const engine = engineFor();
  for (const chain of [a, b, c]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.tick(10);
  engine.tick(20);
  assert.deepEqual(engine.liveContext("C").buses!.read(handleOf("x"))?.map((v) => v >> 7), [9]);
  assert.deepEqual(r1(engine, "C"), [9]);
  engine.setChain("B", publisher("B", 40));
  engine.tick(30);
  assert.deepEqual(r1(engine, "C"), [40]);
});

test("a Track worked out by itself reads the nearest publisher above", () => {
  const a = publisher("A", 9);
  const b = reader("B", [a]);
  const c = publisher("C", 40);
  const engine = engineFor();
  for (const chain of [a, b, c]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.tick(10);
  engine.tick(20);
  engine.setChain("B", b, true);
  assert.deepEqual(r1(engine, "B"), [9]);
});

test("a Track that is moved below or removed is no longer read", () => {
  const a = publisher("A", 9);
  const c = reader("C", [a]);
  const engine = engineFor();
  for (const chain of [a, c]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.tick(10);
  assert.deepEqual(engine.liveContext("C").buses!.read(handleOf("x"))?.map((v) => v >> 7), [9]);
  engine.setOrder(["C", "A"]);
  engine.tick(20);
  assert.equal(engine.liveContext("C").buses!.read(handleOf("x")), undefined);
  engine.setOrder(["A", "C"]);
  engine.tick(30);
  assert.deepEqual(engine.liveContext("C").buses!.read(handleOf("x"))?.map((v) => v >> 7), [9]);
  engine.removeTrack("A");
  engine.tick(40);
  assert.equal(engine.liveContext("C").buses!.read(handleOf("x")), undefined);
});

test("a late name reads the value its publisher below had in the last pass", () => {
  const b = setPublishLate(publisher("B", 9), "publish", "s1", true);
  let a = setConn(mathOf(makeTrack("A", "math"), 0), "math", { slot: "a1" }, { bus: "x", late: true });
  a = { ...a, laterPublished: publisherInfo(b) };
  const engine = engineFor();
  for (const chain of [a, b]) engine.addTrack({ id: chain.track, chain }, 10);
  engine.tick(10);
  assert.notDeepEqual(r1(engine, "A"), [9], "nothing yet in the first pass");
  engine.tick(20);
  assert.deepEqual(r1(engine, "A"), [9]);
  engine.setChain("B", setPublishLate(publisher("B", 40), "publish", "s1", true));
  engine.tick(30);
  assert.deepEqual(r1(engine, "A"), [9], "A runs before B: B's new value comes a pass later");
  engine.tick(40);
  assert.deepEqual(r1(engine, "A"), [40]);
});

test("a late cable inside one Track whose source stands left of the reader reads the source's value", () => {
  // m1 (a = 9) → published late as `y` by a Publish at the end; m2 between them reads `y` late
  let c = mathOf(makeTrack("T", "math", "math", "publish"), 9);
  const [, second] = c.modules;
  c = addPublishRow(c, "publish", { module: "math", out: "r1" });
  c = setPublishLate(c, "publish", "s1", true);
  const [y] = publishedNames(c);
  c = setChoice(setKnob(c, second.id, "b", 0), second.id, "operation", 0);
  c = setConn(c, second.id, { slot: "a1" }, { bus: y, late: true });
  const engine = engineFor();
  engine.addTrack({ id: "T", chain: c }, 0);
  engine.tick(10);
  engine.tick(20);
  assert.deepEqual(engine.liveContext("T").stream!.read(handleOf(`${second.id}.r1`))?.map((v) => v >> 7), [9]);
});
