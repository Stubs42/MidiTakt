// A tap and right away a finger down again on the same spot: that finger holds Shift until it comes up (a touch screen has no Shift key).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TouchShift } from "../src/web/touchshift.ts";

/** a tap: down and up again at once, on the spot */
const tap = (s: TouchShift, id: number, x: number, y: number, t: number): void => {
  s.down(id, x, y, t, "touch");
  s.up(id, t + 80);
};

test("a tap and a finger down again on the spot: that finger holds Shift until it comes up", () => {
  const s = new TouchShift();
  tap(s, 1, 100, 100, 0);
  s.down(2, 104, 98, 250, "touch");
  assert.equal(s.shifted(2), true);
  s.move(2, 300, 100);
  assert.equal(s.shifted(2), true, "a drag keeps it");
  s.up(2, 900);
  assert.equal(s.shifted(2), false);
});

test("the first touch alone holds no Shift", () => {
  const s = new TouchShift();
  s.down(1, 100, 100, 0, "touch");
  assert.equal(s.shifted(1), false);
});

test("too late, too far away, or after a drag or a long hold: no Shift", () => {
  const late = new TouchShift();
  tap(late, 1, 100, 100, 0);
  late.down(2, 100, 100, 600, "touch");
  assert.equal(late.shifted(2), false, "late");
  const far = new TouchShift();
  tap(far, 1, 100, 100, 0);
  far.down(2, 200, 100, 200, "touch");
  assert.equal(far.shifted(2), false, "far");
  const drag = new TouchShift();
  drag.down(1, 100, 100, 0, "touch");
  drag.move(1, 160, 100);
  drag.up(1, 80);
  drag.down(2, 160, 100, 200, "touch");
  assert.equal(drag.shifted(2), false, "after a drag");
  const hold = new TouchShift();
  hold.down(1, 100, 100, 0, "touch");
  hold.up(1, 700);
  hold.down(2, 100, 100, 800, "touch");
  assert.equal(hold.shifted(2), false, "after a long hold");
});

test("the mouse is left alone: it has its Shift key", () => {
  const s = new TouchShift();
  s.down(1, 100, 100, 0, "mouse");
  s.up(1, 80);
  s.down(2, 100, 100, 200, "mouse");
  assert.equal(s.shifted(2), false);
});

test("it does not chain: the touch after a Shift touch is a plain one", () => {
  const s = new TouchShift();
  tap(s, 1, 100, 100, 0);
  s.down(2, 100, 100, 200, "touch");
  s.up(2, 260);
  s.down(3, 100, 100, 400, "touch");
  assert.equal(s.shifted(3), false);
});

test("the click of a Shift touch holds Shift too, once; a new touch ends it", () => {
  const s = new TouchShift();
  tap(s, 1, 100, 100, 0);
  s.down(2, 100, 100, 200, "touch");
  s.up(2, 260);
  assert.equal(s.clickShifted(), true);
  assert.equal(s.clickShifted(), false);
  tap(s, 3, 100, 100, 1000);
  s.down(4, 100, 100, 1200, "touch");
  s.up(4, 1260);
  s.down(5, 400, 400, 1300, "touch");
  assert.equal(s.clickShifted(), false);
});

test("on keys that are played (marked plain), quick taps stay taps: no Shift, and they start no Shift either", () => {
  const s = new TouchShift();
  tap(s, 1, 100, 100, 0);
  s.down(2, 100, 100, 150, TouchShift.kindOf("touch", true));
  assert.equal(s.shifted(2), false, "a second quick tap on a key plays it");
  s.up(2, 200);
  s.down(3, 100, 100, 300, "touch");
  assert.equal(s.shifted(3), false, "a tap on a key does not begin a Shift elsewhere");
  assert.equal(TouchShift.kindOf("touch", false), "touch");
});
