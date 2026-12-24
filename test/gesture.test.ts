// The pinch of the rack: two fingers zoom, one finger never does — not even when a finger came up somewhere the rack did not see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gesture, installGestures } from "../src/web/gesture.ts";

const touch = (type: string, id: number, x: number, y: number, primary: boolean, keys = false): Event =>
  Object.assign(new Event(type), { pointerType: "touch", pointerId: id, clientX: x, clientY: y, isPrimary: primary, keys, preventDefault() {} });

function setup() {
  const rack = new EventTarget();
  const doc = new EventTarget();
  const zooms: number[] = [];
  let u = 10;
  installGestures(rack as HTMLElement, { get: () => u, set: (v) => { u = v; zooms.push(v); } }, doc, (ev) => (ev as unknown as { keys: boolean }).keys);
  gesture.pinching = false;
  return { rack, doc, zooms };
}

test("two fingers moving apart zoom", () => {
  const { rack, zooms } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 200, 100, false));
  rack.dispatchEvent(touch("pointermove", 2, 300, 100, false));
  assert.equal(zooms.length, 1);
});

test("a finger lifted outside the rack (on a menu) is forgotten: the next finger alone drags, it does not zoom", () => {
  const { rack, doc, zooms } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  doc.dispatchEvent(touch("pointerup", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 200, 100, true));
  rack.dispatchEvent(touch("pointermove", 2, 260, 100, true));
  assert.deepEqual(zooms, []);
  assert.equal(gesture.pinching, false);
});

test("a finger whose lift nobody heard is forgotten when a first finger comes down again", () => {
  const { rack, zooms } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 200, 100, true));
  rack.dispatchEvent(touch("pointermove", 2, 260, 100, true));
  assert.deepEqual(zooms, []);
  assert.equal(gesture.pinching, false);
});

test("the first finger on keys that are played: a second finger never pinches, on the keys (a chord) or elsewhere", () => {
  const { rack, zooms } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true, true));
  rack.dispatchEvent(touch("pointerdown", 2, 130, 100, false, true));
  rack.dispatchEvent(touch("pointermove", 2, 200, 100, false, true));
  rack.dispatchEvent(touch("pointerdown", 3, 400, 100, false));
  rack.dispatchEvent(touch("pointermove", 3, 500, 100, false));
  assert.deepEqual(zooms, []);
  assert.equal(gesture.pinching, false);
});

test("the first finger elsewhere: a second finger on the keys pinches (and is no key: pinching is set before the keys hear it)", () => {
  const { rack, zooms } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 200, 100, false, true));
  assert.equal(gesture.pinching, true);
  rack.dispatchEvent(touch("pointermove", 2, 300, 100, false, true));
  assert.equal(zooms.length, 1);
});
