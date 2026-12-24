import { test } from "node:test";
import assert from "node:assert/strict";
import { probeLines, PROBE_LINES } from "../src/web/probe.ts";
import { from7 } from "../src/platform/signal.ts";

test("probe: a line per voice with 14 bit, 7 bit and the note", () => {
  const lines = probeLines([from7(64), 0]);
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^ 1 +8192 +64 +E4/);
  assert.match(lines[2], /^ 2 +0 +0 +C-1/);
});

test("probe: nothing connected, nothing on the cable, and more voices than lines", () => {
  assert.deepEqual(probeLines(null), ["not connected"]);
  assert.deepEqual(probeLines([]), ["no values"]);
  const many = probeLines(new Array<number>(PROBE_LINES + 5).fill(100));
  assert.equal(many.length, PROBE_LINES + 2);
  assert.equal(many[many.length - 1], "… 5 more");
});
