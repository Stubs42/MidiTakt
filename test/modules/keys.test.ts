import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf } from "../../src/ui/strip.ts";
import { clearLatched, keysDown, setKey } from "../../src/modules/keys/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

const build = () => {
  let c: Chain = { ...addModule(emptyChain(), "keys", 0), track: "T" };
  let t = 1000;
  const lp = new LivePath(() => t);
  const frame = (): void => {
    t += 10;
    lp.frame(liveRouteOf(c)!);
    lp.endFrame();
  };
  const out = (name: string): readonly number[] => lp.liveContext().stream?.read(handleOf(`keys.${name}`)) ?? [];
  return { set: (f: (c: Chain) => Chain): void => void (c = f(c)), frame, out };
};
const note = (v: number): number => v >> 7;

test("keys: nothing is down, nothing goes out", () => {
  const k = build();
  k.frame();
  assert.deepEqual(k.out("gate"), []);
  assert.deepEqual(k.out("pitch"), []);
});

test("keys: a chord, each key a voice (the lowest first) with its velocity, and a key that goes up lets go of the gate but keeps its pitch", () => {
  const k = build();
  k.set((c) => setKey(setKey(setKey(c, "keys", "latched", 64, 90), "keys", "latched", 60, 100), "keys", "held", 67, 40));
  k.frame();
  assert.deepEqual(k.out("pitch").map(note), [60, 64, 67]);
  assert.deepEqual(k.out("velocity").map(note), [100, 90, 40]);
  assert.ok(k.out("gate").every((g) => g > 8000));
  k.set((c) => setKey(c, "keys", "held", 67, 0));
  k.frame();
  // (the voice at the end is not needed any more: it is gone)
  assert.deepEqual(k.out("pitch").map(note), [60, 64]);
  assert.deepEqual(k.out("gate").map((g) => g > 8000), [true, true]);
  // a key in the middle goes up: its voice stays as a filler with the gate low, the others do not move
  k.set((c) => setKey(c, "keys", "held", 64, 0));
  k.set((c) => setKey(c, "keys", "latched", 64, 0));
  k.frame();
  assert.deepEqual(k.out("pitch").map(note), [60]);
  // a new key takes the voice at the end
  k.set((c) => setKey(c, "keys", "held", 72, 80));
  k.frame();
  assert.deepEqual(k.out("pitch").map(note), [60, 72]);
  assert.deepEqual(k.out("gate").map((g) => g > 8000), [true, true]);
});

test("keys: the voices are the keys that are down, lowest first; with every key up no voice is left", () => {
  const k = build();
  k.set((c) => [64, 60, 62].reduce((cc, n) => setKey(cc, "keys", "held", n, 100), c));
  k.frame();
  assert.deepEqual(k.out("pitch").map(note), [60, 62, 64]);
  k.set((c) => setKey(c, "keys", "held", 60, 0));
  k.frame();
  assert.deepEqual(k.out("pitch").map(note), [62, 64]);
  k.set((c) => [62, 64].reduce((cc, n) => setKey(cc, "keys", "held", n, 0), c));
  k.frame();
  assert.deepEqual(k.out("pitch"), []);
  assert.deepEqual(k.out("gate"), []);
});

test("keys: the tables, and letting go of the latched keys", () => {
  let c: Chain = { ...addModule(emptyChain(), "keys", 0), track: "T" };
  c = setKey(setKey(c, "keys", "latched", 60, 100), "keys", "held", 62, 50);
  assert.deepEqual([...keysDown(c.modules[0])].sort((a, b) => a[0] - b[0]), [[60, 100], [62, 50]]);
  c = clearLatched(c, "keys");
  assert.deepEqual([...keysDown(c.modules[0])], [[62, 50]]);
  assert.equal(setKey(c, "keys", "held", 200, 1), c);
});

test("keys: the velocity from the height of the click: the top part of a key is the softest and the bottom part the loudest, a line between", async () => {
  const { velocityAt, VELOCITY_EDGE } = await import("../../src/modules/keys/view.ts");
  assert.equal(velocityAt(0), 1);
  assert.equal(velocityAt(VELOCITY_EDGE), 1, "the soft end is reached before the edge of the key");
  assert.equal(velocityAt(1 - VELOCITY_EDGE), 127, "and the loud end");
  assert.equal(velocityAt(1), 127);
  assert.equal(velocityAt(0.5), 64);
  let last = 0;
  for (let i = 0; i <= 20; i++) {
    const v = velocityAt(i / 20);
    assert.ok(v >= last, "never goes down");
    last = v;
  }
});
