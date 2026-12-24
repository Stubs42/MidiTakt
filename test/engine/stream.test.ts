import { test } from "node:test";
import assert from "node:assert/strict";
import { Stream, handleOf, keyOf } from "../../src/engine/stream.ts";

test("a handle is the same number for the same key, another for another key, and says its key", () => {
  assert.equal(handleOf("a.out"), handleOf("a.out"));
  assert.notEqual(handleOf("a.out"), handleOf("b.out"));
  assert.equal(keyOf(handleOf("x.y")), "x.y");
});

test("publish says whether the value changed: the same numbers in another list are no change, another length is", () => {
  const s = new Stream();
  const h = handleOf("p.out");
  assert.equal(s.publish(h, [1, 2]), true);
  assert.equal(s.publish(h, [1, 2]), false);
  assert.equal(s.publish(h, [1, 2, 3]), true);
  assert.equal(s.publish(h, [1]), true);
  assert.equal(s.publish(h, []), true);
  assert.equal(s.changes, 4);
  assert.deepEqual(s.read(h), []);
});

test("clear takes the value away and says whether there was one", () => {
  const s = new Stream();
  const h = handleOf("c.out");
  s.publish(h, [7]);
  const before = s.changes;
  assert.equal(s.clear(h), true);
  assert.equal(s.read(h), undefined);
  assert.equal(s.clear(h), false);
  assert.equal(s.changes, before + 1);
});

test("a buffer is a copy of what it is given and never the list that is published: two lists take turns", () => {
  const s = new Stream();
  const h = handleOf("b.out");
  const first = s.buffer(h, [5, 6]);
  assert.deepEqual(first, [5, 6]);
  s.publish(h, first);
  const second = s.buffer(h);
  assert.notEqual(second, first);
  assert.equal(second.length, 0);
  second.push(1);
  s.publish(h, second);
  const third = s.buffer(h, [9]);
  assert.equal(third, first);
  assert.deepEqual(third, [9]);
  assert.notEqual(third, s.read(h));
});

test("record is a copy: a buffer written after it leaves it as it was", () => {
  const s = new Stream();
  const h = handleOf("r.out");
  const buf = s.buffer(h, [1, 2]);
  s.publish(h, buf);
  const rec = s.record();
  buf[0] = 99;
  assert.deepEqual(rec["r.out"], [1, 2]);
});

test("a stream made from a record reads it by handle", () => {
  assert.deepEqual(Stream.from({ "m.out": [3] }).read(handleOf("m.out")), [3]);
});

test("clearAll takes away every value the stream holds, and only those count as changes", () => {
  const s = new Stream();
  const a = handleOf("ca.a");
  const b = handleOf("ca.b");
  s.publish(a, [1]);
  s.publish(b, [2]);
  s.clear(b);
  const before = s.changes;
  s.clearAll();
  assert.equal(s.read(a), undefined);
  assert.equal(s.changes, before + 1);
  s.publish(b, [3]);
  s.clearAll();
  assert.equal(s.read(b), undefined);
});

test("a value that comes and goes many times is held once (a Track's stream never clears all)", () => {
  const s = new Stream();
  const h = handleOf("cg.out");
  for (let i = 0; i < 1000; i++) {
    s.publish(h, [i]);
    s.clear(h);
  }
  assert.equal((s as unknown as { held: number[] }).held.length, 1);
});

test("syncTo says whether another stream holds the same values, and makes it hold copies of them in lists of its own", () => {
  const s = new Stream();
  const seen = new Stream();
  const a = handleOf("sy.a");
  const b = handleOf("sy.b");
  s.publish(a, [1, 2]);
  assert.equal(s.syncTo(seen), false);
  assert.deepEqual(seen.read(a), [1, 2]);
  assert.notEqual(seen.read(a), s.read(a));
  // gone and back within a step: the same at the end
  s.clear(a);
  s.publish(a, [1, 2]);
  assert.equal(s.syncTo(seen), true);
  s.publish(b, [3]);
  assert.equal(s.syncTo(seen), false);
  s.clear(b);
  assert.equal(s.syncTo(seen), false);
  assert.equal(seen.read(b), undefined);
  assert.equal(s.syncTo(seen), true);
});

test("after the value was taken away a buffer is still not the list published last (a reader of the pass before may hold it)", () => {
  const s = new Stream();
  const h = handleOf("lp.out");
  const a = s.buffer(h, [1]);
  s.publish(h, a);
  s.clear(h);
  const b = s.buffer(h, [2]);
  assert.notEqual(b, a);
  s.publish(h, b);
  s.clear(h);
  assert.equal(s.buffer(h), a);
});

test("a buffer is never the list published last, also when a fresh list was published in between; a replaced list comes back only at the next write (2a review, Minor 1)", () => {
  const s = new Stream();
  const h = handleOf("mix.out");
  const a = s.buffer(h, [1]);
  s.publish(h, a);
  const fresh = [2];
  s.publish(h, fresh);
  const next = s.buffer(h, [3]);
  assert.notEqual(next, fresh);
  assert.deepEqual(next, [3]);
  assert.deepEqual(fresh, [2], "what was published last stays as it was");
});
