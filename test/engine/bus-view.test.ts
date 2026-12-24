// PASSES step 5, stage 1: a module's cable to a published name reads it through the Track's view, straight from the Track that publishes it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { BusView, NO_BUSES } from "../../src/engine/buses.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

test("a view reads the first source that has a value", () => {
  const a = new Stream();
  const b = Stream.from({ "m.out": [5] });
  const view = new BusView(() => [{ from: () => a, h: handleOf("n.out") }, { from: () => b, h: handleOf("m.out") }]);
  assert.deepEqual(view.read(handleOf("x")), [5]);
  a.publish(handleOf("n.out"), [7]);
  assert.deepEqual(view.read(handleOf("x")), [7]);
});

test("a view resolves a name once until reset", () => {
  let calls = 0;
  const view = new BusView(() => (calls++, []));
  view.read(handleOf("x"));
  view.read(handleOf("x"));
  assert.equal(calls, 1);
  view.reset();
  view.read(handleOf("x"));
  assert.equal(calls, 2);
});

test("a view with no source reads undefined", () => {
  assert.equal(new BusView(() => []).read(handleOf("x")), undefined);
  assert.equal(NO_BUSES.read(handleOf("x")), undefined);
});

test("a source's stream is looked up at each read", () => {
  let s = Stream.from({ "m.out": [1] });
  const view = new BusView(() => [{ from: () => s, h: handleOf("m.out") }]);
  assert.deepEqual(view.read(handleOf("x")), [1]);
  s = Stream.from({ "m.out": [2] });
  assert.deepEqual(view.read(handleOf("x")), [2]);
});

test("record copies the values of the keys that have one", () => {
  const s = Stream.from({ "m.out": [5] });
  const view = new BusView((key) => (key === "x" ? [{ from: () => s, h: handleOf("m.out") }] : []));
  const r = view.record(["x", "y"]);
  assert.deepEqual(r, { x: [5] });
  assert.notEqual(r.x, s.read(handleOf("m.out")));
});
