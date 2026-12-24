// The fingers of a keyboard (the Keys module): at every touch event the fingers on it now, as the event lists them; the mouse its one key. A finger keeps the note it
// started until it moves to another key (an octave change under a still finger changes nothing), one that is not listed any more is up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyHolds } from "../src/web/keyholds.ts";

/** the key at place `pos` on the keyboard, playing `note` */
const k = (pos: number, note = 48 + pos, vel = 100) => ({ pos, note, vel });

test("the fingers on the keyboard now are the keys held: one that is not listed any more is up", () => {
  const h = new KeyHolds();
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0) }]), [[48, 100]]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0) }, { id: 2, key: k(4) }, { id: 3, key: k(7) }]), [[52, 100], [55, 100]]);
  // finger 2 is not listed any more (its own events never came): its key goes
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0) }, { id: 3, key: k(7) }]), [[52, 0]]);
  assert.deepEqual(h.notes(), [48, 55]);
  assert.deepEqual(h.hold("touch", []).sort(), [[48, 0], [55, 0]]);
  assert.deepEqual(h.notes(), []);
});

test("a finger that slides onto another key: the old one goes, the new one comes; nothing for one that stays", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(0) }]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0) }]), []);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(2) }]), [[48, 0], [50, 100]]);
});

test("an octave change while a key is held: the finger keeps its note; a move to another key plays it in the new octave", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(0, 48) }]);
  // the same place now plays 60 (an octave up): nothing changes under the still finger
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0, 60) }]), []);
  assert.deepEqual(h.notes(), [48]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(2, 62) }]), [[48, 0], [62, 100]]);
});

test("a finger that holds no key (a latch, a pinch, a gap) holds none for its whole touch, also when it slides onto a key", () => {
  const h = new KeyHolds();
  assert.deepEqual(h.hold("touch", [{ id: 1, key: null }]), []);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(3) }]), []);
  assert.deepEqual(h.notes(), []);
  // a new touch with the same identifier is a new finger
  h.hold("touch", []);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(3) }]), [[51, 100]]);
});

test("a held finger that slides off the keys keeps its key until it lifts", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(0) }]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: null }]), []);
  assert.deepEqual(h.notes(), [48]);
  assert.deepEqual(h.hold("touch", []), [[48, 0]]);
});

test("two fingers on one key, or a finger and the mouse: it stays down until both are up", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(0) }, { id: 2, key: k(0) }]);
  assert.deepEqual(h.hold("touch", [{ id: 2, key: k(0) }]), []);
  assert.deepEqual(h.hold("mouse", [{ id: 1, key: k(0) }]), []);
  assert.deepEqual(h.hold("touch", []), []);
  assert.deepEqual(h.hold("mouse", []), [[48, 0]]);
});

test("let go of everything (Panic)", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(0) }, { id: 2, key: k(4, 52, 90) }]);
  h.hold("mouse", [{ id: 1, key: k(12) }]);
  assert.deepEqual(h.clear().sort(), [[48, 0], [52, 0], [60, 0]]);
  assert.deepEqual(h.notes(), []);
  // the fingers still down hold nothing more
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(0) }]), []);
});

test("let go of everything held by hand (Panic): each keyboard still on the page is asked once; one that is gone is forgotten", async () => {
  const { onLetGo, letGoAll } = await import("../src/web/keyholds.ts");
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
