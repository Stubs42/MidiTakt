// The difference of two states and its apply (the light link, stage 1 "Patches"): the engine host sends only what changed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { StateStream, apply, diff } from "../../src/engine/patch.ts";

test("equal states give no patch", () => {
  const s = { a: { b: [1, 2] } };
  assert.equal(diff(s, structuredClone(s)), undefined);
});

test("a changed number deep inside is one path", () => {
  assert.deepEqual(diff({ v: { m1: { pos: 1 } } }, { v: { m1: { pos: 2 } } }), { keys: { v: { keys: { m1: { keys: { pos: { set: 2 } } } } } } });
});

test("a key that is gone is deleted", () => {
  assert.deepEqual(diff({ views: { a: 1, b: 2 } }, { views: { a: 1 } }), { keys: { views: { keys: { b: { del: true } } } } });
});

test("a key that comes is set", () => {
  assert.deepEqual(diff({ views: { a: 1 } }, { views: { a: 1, b: { x: 2 } } }), { keys: { views: { keys: { b: { set: { x: 2 } } } } } });
});

test("an array of 128 steps with two changed is two items", () => {
  const a = new Array<number>(128).fill(0);
  const b = a.slice();
  b[4] = 7;
  b[9] = 8;
  assert.deepEqual(diff(a, b), { items: [[4, { set: 7 }], [9, { set: 8 }]], len: 128 });
});

test("an array mostly changed is set whole", () => {
  assert.deepEqual(diff([1, 2, 3], [4, 5, 3]), { set: [4, 5, 3] });
});

test("a shorter array gives its new length", () => {
  const a = Array.from({ length: 10 }, (_x, i) => i);
  assert.deepEqual(apply(a, diff(a, a.slice(0, 8))!), a.slice(0, 8));
});

test("apply gives the next state and keeps what did not change", () => {
  const prev = { t: { A: { views: { x: { s: [1, 2] }, y: { s: [3] } } } } };
  const next = { t: { A: { views: { x: { s: [1, 9] }, y: { s: [3] } } } } };
  const out = apply(prev, diff(prev, next)!);
  assert.deepEqual(out, next);
  assert.equal(out.t.A.views.y, prev.t.A.views.y, "unchanged view keeps its identity");
  assert.notEqual(out.t.A.views.x, prev.t.A.views.x);
  assert.deepEqual(prev.t.A.views.x.s, [1, 2], "prev is not changed");
});

test("random states: apply(prev, diff(prev, next)) equals next", () => {
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const value = (depth: number): unknown => {
    const r = rnd();
    if (depth <= 0 || r < 0.3) return rnd() < 0.1 ? null : Math.floor(rnd() * 5);
    if (r < 0.6) return Array.from({ length: Math.floor(rnd() * 6) }, () => value(depth - 1));
    return Object.fromEntries(Array.from({ length: Math.floor(rnd() * 4) }, () => [`k${Math.floor(rnd() * 5)}`, value(depth - 1)]));
  };
  const mutate = (v: unknown, depth: number): unknown => {
    if (rnd() < 0.2) return value(depth);
    if (Array.isArray(v)) return rnd() < 0.2 ? v.slice(0, Math.floor(rnd() * (v.length + 1))) : v.map((x) => mutate(x, depth - 1));
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (rnd() > 0.15) out[k] = mutate(x, depth - 1);
      if (rnd() < 0.2) out[`n${Math.floor(rnd() * 5)}`] = value(depth - 1);
      return out;
    }
    return v;
  };
  for (let n = 0; n < 500; n++) {
    const prev = value(4);
    const next = mutate(structuredClone(prev), 4);
    const before = JSON.stringify(prev);
    const node = diff(prev, next);
    const out = node === undefined ? prev : apply(prev, node);
    assert.deepEqual(out, next, `pair ${n}`);
    assert.equal(JSON.stringify(prev), before, `pair ${n}: prev unchanged`);
  }
});

test("a stream counts only patches that change something", () => {
  const s = new StateStream<{ a: number }>();
  assert.ok(s.next({ a: 1 }));
  assert.equal(s.rev, 1);
  assert.equal(s.next({ a: 1 }), undefined);
  assert.equal(s.rev, 1);
  s.next({ a: 2 });
  assert.deepEqual(s.full(), { rev: 2, state: { a: 2 } });
});
