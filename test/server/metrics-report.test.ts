import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../../scripts/metrics-report.ts";

test("a metrics file sums up: worst late, late ticks above 4 ms (and per minute), worst MIDI in→out, major GCs, and the seconds where a late tick met a major GC; a line that is not JSON is skipped", () => {
  const lines = [
    JSON.stringify({ late: 2, over4: 0, inOut: 1, gc: { count: 3, worst: 1.5, total: 3, major: 0 } }),
    "not json",
    JSON.stringify({ late: 9, over4: 1, inOut: 2, gc: { count: 4, worst: 8.2, total: 12, major: 1 } }),
    JSON.stringify({ late: 6, over4: 2, inOut: 0.5 }),
  ];
  assert.deepEqual(summarize(lines), { seconds: 3, worstLate: 9, over4: 3, over4PerMin: 60, worstInOut: 2, gcMajor: 1, worstGc: 8.2, lateWithGc: 1 });
});
