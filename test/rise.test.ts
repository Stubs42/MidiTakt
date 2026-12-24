// One rise helper for every trigger input (stage 3 part A): a value at or above the half that was below at the last look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Rise } from "../src/platform/rise.ts";
import { SIGNAL_MAX } from "../src/platform/signal.ts";

test("rise: the first look only notes the levels; a level that goes up is a rise once", () => {
  const r = new Rise();
  assert.equal(r.of([SIGNAL_MAX]), false, "high at the first look is no rise");
  assert.equal(r.of([0]), false);
  assert.equal(r.of([SIGNAL_MAX]), true);
  assert.equal(r.of([SIGNAL_MAX]), false, "staying high is no rise");
});

test("rise: a second voice that goes up is a rise; nothing counts as an empty list", () => {
  const r = new Rise();
  r.of([SIGNAL_MAX, 0]);
  assert.equal(r.of([SIGNAL_MAX, SIGNAL_MAX]), true);
  const n = new Rise();
  n.of([SIGNAL_MAX]);
  assert.equal(n.of(undefined), false);
  assert.equal(n.of([SIGNAL_MAX]), true);
  assert.equal(n.of(null), false);
});
