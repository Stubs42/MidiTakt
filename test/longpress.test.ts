// A long press with a finger opens the menu a right click opens: iPad browsers send no `contextmenu` of their own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LongPress } from "../src/web/longpress.ts";

/** a timer that runs when the test says so */
function fakeTimer() {
  let pending: (() => void) | null = null;
  return {
    timer: { set: (fn: () => void) => ((pending = fn), 1), clear: () => (pending = null) },
    run: () => { const f = pending; pending = null; f?.(); },
    get armed() { return pending !== null; },
  };
}

function setup() {
  const t = fakeTimer();
  const fired: [number, number][] = [];
  const lp = new LongPress((x, y) => fired.push([x, y]), t.timer);
  return { t, fired, lp };
}

test("a finger held still opens the menu where it is", () => {
  const { t, fired, lp } = setup();
  lp.down(1, 100, 200, "touch");
  t.run();
  assert.deepEqual(fired, [[100, 200]]);
});

test("a finger that moves (a drag, a scroll) opens nothing; a small tremble does", () => {
  const a = setup();
  a.lp.down(1, 100, 200, "touch");
  a.lp.move(1, 130, 200);
  assert.equal(a.t.armed, false);
  const b = setup();
  b.lp.down(1, 100, 200, "touch");
  b.lp.move(1, 104, 203);
  b.t.run();
  assert.deepEqual(b.fired, [[100, 200]]);
});

test("a short tap opens nothing", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, "touch");
  lp.up(1);
  assert.equal(t.armed, false);
});

test("the mouse is left alone: it has its right button", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, "mouse");
  assert.equal(t.armed, false);
});

test("where the browser sends its own menu event, ours steps aside", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, "touch");
  lp.native();
  assert.equal(t.armed, false);
});

test("a second finger (a pinch) opens nothing", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, "touch");
  lp.down(2, 300, 200, "touch");
  assert.equal(t.armed, false);
});

test("the tap of lifting the finger after the menu opened is swallowed, once", () => {
  const { t, lp } = setup();
  assert.equal(lp.swallowClick(), false);
  lp.down(1, 100, 200, "touch");
  t.run();
  lp.up(1);
  assert.equal(lp.swallowClick(), true);
  assert.equal(lp.swallowClick(), false);
});

test("no tap came after the menu: the next touch is not swallowed", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, "touch");
  t.run();
  lp.up(1);
  lp.down(2, 50, 50, "touch");
  lp.up(2);
  assert.equal(lp.swallowClick(), false);
});

test("a finger that holds Shift (a double tap held) opens no menu", () => {
  const { t, lp } = setup();
  lp.down(1, 100, 200, LongPress.kindOf("touch", true));
  assert.equal(t.armed, false);
  lp.down(2, 100, 200, LongPress.kindOf("touch", false));
  assert.equal(t.armed, true);
});
