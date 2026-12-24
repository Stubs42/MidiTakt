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

test("the touch of a finger is known by its name: when it is not on the screen any more its key goes, wherever the other fingers are", () => {
  const f = new Fingers<number>();
  f.down(true);
  f.set(1, 50, 100, 300);
  f.touched([{ id: 7, x: 101, y: 300 }]);
  f.set(2, 57, 130, 300);
  f.touched([{ id: 8, x: 130, y: 301 }]);
  f.set(3, 55, 160, 300);
  f.touched([{ id: 9, x: 160, y: 300 }]);
  // finger 1 (touch 7) came up; the others moved over to where it was
  assert.deepEqual(f.lifted([{ id: 8, x: 100, y: 300 }, { id: 9, x: 102, y: 300 }]), [50]);
  assert.equal(f.get(2), 57);
  assert.equal(f.get(3), 55);
  assert.deepEqual(f.lifted([{ id: 9, x: 102, y: 300 }]), [57]);
  assert.deepEqual(f.lifted([]), [55]);
});

test("a finger whose touch is not known: the nearest finger on the screen, one to one; none on the screen: all", () => {
  const f = new Fingers<number>();
  f.down(true);
  f.set(1, 51, 100, 300);
  f.set(2, 57, 200, 300);
  f.set(3, 56, 160, 300);
  f.at(3, 170, 310);
  assert.deepEqual(f.lifted([{ id: 5, x: 175, y: 312 }]).sort(), [51, 57]);
  assert.equal(f.get(3), 56);
  assert.deepEqual(f.lifted([]), [56]);
});

test("a finger that moved within reach of where it was still counts as down", () => {
  const f = new Fingers<number>();
  f.set(1, 60, 100, 100);
  assert.deepEqual(f.lifted([{ id: 5, x: 140, y: 120 }]), []);
  assert.equal(f.get(1), 60);
});

test("a finger that slides onto another key keeps its touch", () => {
  const f = new Fingers<number>();
  f.set(1, 50, 100, 300);
  f.touched([{ id: 7, x: 100, y: 300 }]);
  f.set(1, 52, 130, 300);
  f.set(2, 60, 300, 300);
  assert.deepEqual(f.lifted([{ id: 9, x: 130, y: 300 }]).sort(), [50 + 2]);
});

test("let go of everything held by hand (Panic): each keyboard still on the page is asked once; one that is gone is forgotten", async () => {
  const { onLetGo, letGoAll } = await import("../src/web/fingers.ts");
  const calls: string[] = [];
  const a = { isConnected: true };
  const b = { isConnected: true };
  onLetGo(a, () => calls.push("a"));
  onLetGo(b, () => calls.push("b"));
  b.isConnected = false;
  letGoAll();
  assert.deepEqual(calls, ["a"]);
  b.isConnected = true;
  letGoAll();
  assert.deepEqual(calls, ["a", "a"]);
});
