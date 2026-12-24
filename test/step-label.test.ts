// show values: the value of each step as text on its bar, an add-on to the drawing. It fits the width as one line (F#-1), two (F# over -1) or a character a line
// (F, #, -, 1); it sits inside the bar below its top, or above the bar when the bar is too short (a bar from the middle down: inside above its lower end, or below it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { labelLines, labelSize, placeLabel, placeLabels } from "../src/ui/steplabel.ts";

// a font where every character is 0.6 of the size wide
const measure = (s: string, size: number): number => s.length * size * 0.6;
const sizes = { max: 10, min: 6 };

test("one line when the width takes it", () => {
  assert.deepEqual(labelLines("F#-1", 40, 20, measure, sizes), { lines: ["F#-1"], size: 10 });
});

test("the font shrinks to the minimum before the text breaks", () => {
  // 4 characters at 0.6: size 8 is 19.2 wide
  assert.deepEqual(labelLines("F#-1", 20, 20, measure, sizes), { lines: ["F#-1"], size: 8 });
});

test("a pitch breaks into its name and its octave", () => {
  assert.deepEqual(labelLines("F#-1", 13, 40, measure, sizes), { lines: ["F#", "-1"], size: 10 });
  assert.deepEqual(labelLines("C4", 7, 40, measure, sizes), { lines: ["C", "4"], size: 10 });
});

test("a number breaks in halves", () => {
  // (one line at 6 is 10.8 wide; two lines fit at 8)
  assert.deepEqual(labelLines("127", 10, 40, measure, sizes), { lines: ["12", "7"], size: 8 });
});

test("a slim column: a character a line", () => {
  assert.deepEqual(labelLines("F#-1", 6, 60, measure, sizes), { lines: ["F", "#", "-", "1"], size: 10 });
});

test("not tall enough: as many characters as fit, from the first", () => {
  // a line is 1.1 of the size high: two lines of 6 are 13.2
  assert.deepEqual(labelLines("F#-1", 4, 14, measure, sizes), { lines: ["F", "#"], size: 6 });
  assert.equal(labelLines("F#-1", 4, 5, measure, sizes), null, "not one line");
  assert.equal(labelLines("F#-1", 3, 40, measure, sizes), null, "not one character wide");
});

test("the label sits inside the bar below its top", () => {
  const p = placeLabel("64", 30, { top: 20, hgt: 80 }, 100, false, measure, sizes)!;
  assert.equal(p.inside, true);
  assert.ok(p.y >= 20 && p.y < 25, `just below the top (${p.y})`);
});

test("a bar too short: the label sits above it", () => {
  const p = placeLabel("64", 30, { top: 95, hgt: 5 }, 100, false, measure, sizes)!;
  assert.equal(p.inside, false);
  assert.ok(p.y + p.lines.length * p.size * 1.1 <= 95, "ends above the bar");
});

test("a bar from the middle down: inside above its lower end, or below it when short", () => {
  const p = placeLabel("-5", 30, { top: 50, hgt: 40 }, 100, true, measure, sizes)!;
  assert.equal(p.inside, true);
  assert.ok(p.y + p.size * 1.1 <= 90 && p.y > 70, `ends at the lower end (${p.y})`);
  const q = placeLabel("-5", 30, { top: 50, hgt: 3 }, 100, true, measure, sizes)!;
  assert.equal(q.inside, false);
  assert.ok(q.y >= 53, "below the bar");
});

test("the size comes from the column width alone (a reference C#4 in one line), not from the texts: every lane of that width has it", () => {
  // (13 less the pad of 2 is 11: C#4 at 0.6 a character fits up to 6)
  const bars = [{ top: 0, hgt: 100 }, { top: 0, hgt: 100 }];
  assert.equal(labelSize(13, 100, measure, sizes), 6);
  assert.deepEqual(placeLabels(["C1", "C#4"], 13, bars, 100, [false, false], measure, sizes).map((p) => p?.size), [6, 6]);
  assert.deepEqual(placeLabels(["1", "2"], 13, bars, 100, [false, false], measure, sizes).map((p) => p?.size), [6, 6], "short texts: the same size");
  assert.equal(labelSize(100, 100, measure, sizes), 10, "wide: the largest size");
  assert.equal(labelSize(4, 100, measure, sizes), 6, "narrow: the smallest");
});

test("the gap at the bar's end is its own: the sides keep the small pad", () => {
  const p = placeLabel("64", 30, { top: 20, hgt: 80 }, 100, false, measure, { ...sizes, pad: 1, gap: 6 })!;
  assert.equal(p.y, 26, "six below the top");
  assert.ok(labelLines("C#4", 11, 20, measure, sizes), "and the width loses only the pad");
  assert.equal(placeLabel("C#4", 12, { top: 0, hgt: 100 }, 100, false, measure, { max: 6, min: 6, pad: 1, gap: 6 })?.lines.length, 1, "10.8 fits 12 less 1");
});

test("a low lane caps the size: one line and its gaps fit half the lane, so a bar in the middle has room inside or above", () => {
  // (a lane 30 high: half is 15; with gaps of 2 a line may be 11 high: size 10 is 11)
  const sz = { max: 20, min: 4, pad: 1, gap: 2 };
  assert.equal(labelSize(200, 30, measure, sz), 10);
  for (let hgt = 1; hgt <= 30; hgt++) assert.ok(placeLabels(["8"], 200, [{ top: 30 - hgt, hgt }], 30, [false], measure, sz)[0], `a bar ${hgt} high has its label`);
});
