// The keys a keyboard holds by hand: at every touch event the keys under the fingers on it now, as the event lists them; the mouse its one key. No following of single
// fingers through their events (the iPad lost some of them) — what is on the screen now is what is held.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyHolds } from "../src/web/keyholds.ts";

const k = (note: number, vel = 100) => ({ note, vel });

test("the fingers on the keyboard now are the keys held: one that is not listed any more is up", () => {
  const h = new KeyHolds();
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(48) }]), [[48, 100]]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(48) }, { id: 2, key: k(52) }, { id: 3, key: k(55) }]), [[52, 100], [55, 100]]);
  // finger 2 is not listed any more (its own events never came): its key goes
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(48) }, { id: 3, key: k(55) }]), [[52, 0]]);
  assert.equal(h.size, 2);
  assert.deepEqual(h.hold("touch", []).sort(), [[48, 0], [55, 0]]);
  assert.equal(h.size, 0);
});

test("a finger that slides onto another key: the old one goes, the new one comes; nothing for one that stays", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(48) }]);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(48) }]), []);
  assert.deepEqual(h.hold("touch", [{ id: 1, key: k(50) }]), [[48, 0], [50, 100]]);
});

test("two fingers on one key: it stays down until both are up", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(48) }, { id: 2, key: k(48) }]);
  assert.deepEqual(h.hold("touch", [{ id: 2, key: k(48) }]), []);
  assert.deepEqual(h.hold("touch", []), [[48, 0]]);
});

test("a finger whose key is not known now (its keyboard was drawn anew) keeps the key it held", () => {
  const h = new KeyHolds();
  h.hold("old", [{ id: 1, key: k(48) }]);
  assert.deepEqual(h.hold("old", [{ id: 1, key: null }]), []);
  assert.equal(h.size, 1);
  assert.deepEqual(h.hold("old", []), [[48, 0]]);
});

test("sources together (the fingers of a keyboard drawn before and after, the mouse): a key is down while any of them holds it", () => {
  const h = new KeyHolds();
  h.hold("old", [{ id: 1, key: k(48) }]);
  assert.deepEqual(h.hold("mouse", [{ id: 1, key: k(48) }]), []);
  assert.deepEqual(h.hold("old", []), []);
  assert.deepEqual(h.hold("mouse", []), [[48, 0]]);
});

test("let go of everything (Panic)", () => {
  const h = new KeyHolds();
  h.hold("touch", [{ id: 1, key: k(48) }, { id: 2, key: k(52, 90) }]);
  h.hold("mouse", [{ id: 1, key: k(60) }]);
  assert.deepEqual(h.clear().sort(), [[48, 0], [52, 0], [60, 0]]);
  assert.equal(h.size, 0);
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
