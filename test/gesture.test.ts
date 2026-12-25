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
  const pans: string[] = [];
  let u = 10;
  installGestures(rack as HTMLElement, { get: () => u, set: (v) => { u = v; zooms.push(v); }, pan: (dx, dy, at) => pans.push(`${dx} ${dy} at ${at.x} ${at.y}`) }, doc, (ev) => (ev as unknown as { keys: boolean }).keys);
  gesture.pinching = false;
  return { rack, doc, zooms, pans };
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

test("two fingers moving together pan by how far the point between them has moved since they came down, the strip chosen where they came down", () => {
  const { rack, pans } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 200, 100, false));
  rack.dispatchEvent(touch("pointermove", 1, 80, 110, true));
  rack.dispatchEvent(touch("pointermove", 2, 180, 110, false));
  assert.deepEqual(pans, ["-10 5 at 150 100", "-20 10 at 150 100"]);
});

test("two fingers on keys that are played do not pan", () => {
  const { rack, pans } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true, true));
  rack.dispatchEvent(touch("pointerdown", 2, 130, 100, false, true));
  rack.dispatchEvent(touch("pointermove", 1, 50, 150, true, true));
  rack.dispatchEvent(touch("pointermove", 2, 80, 150, false, true));
  assert.deepEqual(pans, []);
});

test("one finger never pans by the gesture (the strip pans it itself)", () => {
  const { rack, pans } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointermove", 1, 50, 150, true));
  assert.deepEqual(pans, []);
});

test("two fingers that pan and change their spread a little do not zoom: the zoom starts only past a dead zone, and then without a jump", () => {
  const { rack, zooms, pans } = setup();
  rack.dispatchEvent(touch("pointerdown", 1, 100, 100, true));
  rack.dispatchEvent(touch("pointerdown", 2, 300, 100, false));
  // both move about 40 to the left in small steps; the spread wanders by up to 25 on the way (fingers never move quite together)
  rack.dispatchEvent(touch("pointermove", 1, 75, 100, true));
  rack.dispatchEvent(touch("pointermove", 2, 280, 100, false));
  rack.dispatchEvent(touch("pointermove", 1, 50, 100, true));
  rack.dispatchEvent(touch("pointermove", 2, 270, 100, false));
  assert.deepEqual(zooms, []);
  assert.equal(pans.length, 4);
  // spread on: past the dead zone the zoom follows, from the size it had
  rack.dispatchEvent(touch("pointermove", 2, 300, 100, false));
  assert.equal(zooms.length, 1);
  assert.ok(zooms[0] > 10 && zooms[0] < 10 * 1.1, String(zooms[0]));
});
