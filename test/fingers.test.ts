// The fingers that hold keys: a lift the browser never reports (iPadOS with a second finger on the screen) must not leave a key down.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Fingers } from "../src/web/fingers.ts";

test("a finger holds its note until it comes up", () => {
  const f = new Fingers<number>();
  assert.deepEqual(f.down(true), []);
  f.set(1, 60);
  assert.equal(f.get(1), 60);
  assert.equal(f.up(1), 60);
  assert.equal(f.up(1), undefined);
  assert.equal(f.size, 0);
});

test("two fingers at once each hold their own note", () => {
  const f = new Fingers<number>();
  f.down(true);
  f.set(1, 60);
  assert.deepEqual(f.down(false), []);
  f.set(2, 64);
  assert.equal(f.up(1), 60);
  assert.equal(f.get(2), 64);
});

test("a first finger down again: the notes of fingers whose lift was never heard are given back to let go", () => {
  const f = new Fingers<number>();
  f.down(true);
  f.set(1, 60);
  f.down(false);
  // (the lift of finger 1 was lost; finger 2 came up and was heard)
  f.up(2);
  assert.deepEqual(f.down(true), [60]);
  assert.equal(f.get(1), undefined);
  assert.equal(f.size, 0);
});

test("the mouse is always the first pointer: the same id down again gives back what it held", () => {
  const f = new Fingers<number>();
  f.down(true);
  f.set(1, 60);
  assert.deepEqual(f.down(true), [60]);
});
