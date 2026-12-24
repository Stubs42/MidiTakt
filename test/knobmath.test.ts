import { test } from "node:test";
import assert from "node:assert/strict";
import { angleDelta, angleOf, dragValue, fractionOf, rotaryValue } from "../src/web/widgets/knobmath.ts";
import { theme } from "../src/web/widgets/theme.ts";

const r = { min: 0, max: 100 };

test("vertical drag: up raises, the whole range takes dragPx pixels, shift is finer, clamped", () => {
  assert.equal(dragValue(r, 50, theme.knob.dragPx / 2, false), 100);
  assert.equal(dragValue(r, 50, 15, false), 60);
  assert.equal(dragValue(r, 50, 12, true), 52);
  assert.equal(dragValue(r, 50, -1000, false), 0);
});

test("a knob can name how many values a pixel is worth with Shift; Ctrl+Shift is a quarter of that again", () => {
  const big = { min: 0, max: 16383, fine: 0.25 };
  // without Shift the whole range takes dragPx pixels (about 109 values a pixel)
  assert.equal(dragValue(big, 0, 1, false), Math.round(16383 / theme.knob.dragPx));
  // Shift: a pixel is a quarter of a value, so 4 pixels are one step
  assert.equal(dragValue(big, 100, 4, true), 101);
  assert.equal(dragValue(big, 100, 40, true), 110);
  // Ctrl+Shift: 16 pixels are one step
  assert.equal(dragValue(big, 100, 16, true, true), 101);
  assert.equal(dragValue(big, 100, 160, true, true), 110);
  // without a `fine` the Shift drag is a 600th of the range a pixel
  assert.equal(dragValue({ min: 0, max: 6000 }, 0, 3, true), 30);
  assert.equal(dragValue({ min: 0, max: 6000 }, 0, 4, true, true), 10);
});

test("angles: the short way round, clockwise positive on the screen", () => {
  assert.equal(angleDelta(170, -170), 20);
  assert.equal(angleDelta(-170, 170), -20);
  assert.equal(angleDelta(10, 40), 30);
  assert.equal(angleOf(0, 0, 1, 0), 0);
  assert.equal(angleOf(0, 0, 0, 1), 90); // below the centre is clockwise from the right
});

test("rotary: a sweep of the dial is the whole range, clockwise raises, clamped", () => {
  const sweep = theme.knob.dial.sweepDeg;
  const k = theme.knob.rotary.sensitivity;
  assert.ok(Math.abs(rotaryValue(r, 0, sweep / k) - 100) < 1e-9);
  assert.ok(rotaryValue(r, 50, 10) > 50);
  assert.ok(rotaryValue(r, 50, -10) < 50);
  assert.equal(rotaryValue(r, 99, 360), 100);
  assert.equal(rotaryValue(r, 1, -360), 0);
});

test("a logarithmic knob (the length of a gate, 1 .. 16383 ms): equal turns are equal ratios, the low end has room, the whole turn still reaches both ends", () => {
  const g = { min: 1, max: 16383, curve: "log" as const };
  // the middle of the turn is about the square root of the range, not the half of it
  const mid = dragValue(g, 1, theme.knob.dragPx / 2, false);
  assert.ok(mid > 100 && mid < 140, `mid ${mid}`);
  // a pixel near the low end changes the value by a few ms at most, near the high end by hundreds
  const lowStep = dragValue(g, 20, 1, false) - 20;
  const highStep = dragValue(g, 8000, 1, false) - 8000;
  assert.ok(lowStep >= 1 && lowStep <= 3, `low step ${lowStep}`);
  assert.ok(highStep > 300, `high step ${highStep}`);
  // the whole turn goes from one end to the other, clamped
  assert.equal(dragValue(g, 1, theme.knob.dragPx * 2, false), 16383);
  assert.equal(dragValue(g, 16383, -theme.knob.dragPx * 2, false), 1);
  // Shift is finer
  assert.ok(Math.abs(dragValue(g, 100, 10, true) - 100) < Math.abs(dragValue(g, 100, 10, false) - 100));
  // the arc follows the same curve
  assert.ok(Math.abs(fractionOf({ ...g, value: 128 }) - 0.5) < 0.02);
  assert.equal(fractionOf({ ...g, value: 1 }), 0);
  assert.equal(fractionOf({ ...g, value: 16383 }), 1);
  // the rotary mode too
  const rv = rotaryValue(g, 1, theme.knob.dial.sweepDeg / 2 / theme.knob.rotary.sensitivity);
  assert.ok(rv > 100 && rv < 140, `rotary ${rv}`);
});
