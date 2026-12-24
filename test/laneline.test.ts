import { test } from "node:test";
import assert from "node:assert/strict";
import { drawStepLine } from "../src/ui/laneline.ts";

/** A canvas context that only records the rectangles that are filled. */
function recorder() {
  const rects: { x: number; y: number; w: number; h: number; alpha: number; fill: string }[] = [];
  const g = {
    fillStyle: "",
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, alpha: g.globalAlpha, fill: String(g.fillStyle) });
    },
  };
  return { g: g as unknown as CanvasRenderingContext2D, rects };
}

test("a stepped line: a horizontal line for every step at its height, a vertical line on the gap between two steps that joins them", () => {
  const { g, rects } = recorder();
  // three steps of 10 px: high (y 20), low (y 80), the same low
  drawStepLine(g, [{ y: 20, fill: "a", alpha: 1 }, { y: 80, fill: "b", alpha: 1 }, { y: 80, fill: "c", alpha: 1 }], 10, 2, 0, 100);
  const horizontal = rects.filter((r) => r.w > 2);
  const vertical = rects.filter((r) => r.w === 2);
  assert.equal(horizontal.length, 3, "a line for each step");
  assert.equal(vertical.length, 2, "a join on each gap");
  // the first line starts at the left edge, at the height 20 (the middle of the line)
  assert.equal(horizontal[0].x, 0);
  assert.equal(horizontal[0].y + 1, 20);
  // the join between step 1 and 2 stands on the gap at x = 10 (its middle) and runs from 20 to 80
  const j = vertical[0];
  assert.equal(j.x + 1, 10, "exactly on the gap");
  assert.equal(j.y + 1, 20, "from the line before");
  assert.equal(j.y + j.h - 1, 80, "to this one");
  assert.equal(j.fill, "b", "in the colour of the step it leads to");
  // the second join is as long as the line is thick: the two steps are at the same height
  assert.equal(vertical[1].h, 2);
  assert.equal(vertical[1].x + 1, 20);
});

test("the lines stay inside the lane: a value at the very top or bottom is drawn a half line in", () => {
  const { g, rects } = recorder();
  drawStepLine(g, [{ y: -5, fill: "a", alpha: 1 }, { y: 500, fill: "b", alpha: 1 }], 10, 2, 0, 100);
  for (const r of rects) {
    assert.ok(r.y >= 0 && r.y + r.h <= 100 + 1e-9, `inside: ${r.y} ${r.h}`);
  }
});
