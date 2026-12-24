// Elapsed (PASSES step 4): the time a module that counts it (a fade, a curve, a clock of its own) takes from one look to the next; a module that rested counts from the step before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Elapsed } from "../src/platform/elapsed.ts";

test("Elapsed counts from its last look, at most max", () => {
  const e = new Elapsed();
  assert.equal(e.take(0, undefined, 1000), 0, "the first look: nothing passed");
  assert.equal(e.take(10, 0, 1000), 10);
  assert.equal(e.take(3010, 2000, 1000), 1000, "at most max");
});

test("Elapsed after a rest counts from the step before, not over the rest", () => {
  const e = new Elapsed();
  e.take(0, undefined, 1000);
  e.resting = true;
  assert.equal(e.take(5000, 4990, 1000), 10, "one step");
  e.resting = false;
  assert.equal(e.take(5030, 5020, 1000), 30, "moving: every ms counts (a skipped step too)");
  e.clear();
  assert.equal(e.take(6000, 5990, 1000), 0, "cleared: a first look again");
});
