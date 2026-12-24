import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { addPoint, gridStep, snapStep, movePoint, normalizeLevels, pointsOf, roomForPoint, removePoint, setLength, setShape, setSustain, sustainOf } from "../../src/modules/funcgen/points.ts";
import { buildCurve } from "../../src/modules/funcgen/core.ts";
import type { Chain } from "../../src/ui/strip.ts";

/** The ADSR a new module has: places 0, 125, 250 and 1000 permille of the length 64 (attack 8, decay 8, release 48); levels 0, 100, 60, 0 %; the sustain on the third point. */
const born = (): Chain => setChoice(setConn({ ...addModule(emptyChain(), "funcgen", 0), published: ["Clock.clock"], publishedTypes: { "Clock.clock": "event" } }, "funcgen", { slot: "clock" }, { bus: "Clock.clock" }), "funcgen", "unit", 0);
/** A module with the places 0, 125, 250 and 1000 permille and the length 64 (attack 8, decay 8, release 48), the numbers of the tests below. */
const fresh = (): Chain => {
  const c = setKnob(born(), "funcgen", "length", 64);
  return { ...c, modules: c.modules.map((m) => ({ ...m, tables: { ...m.tables!, time: [0, 125, 250, 1000, ...new Array<number>(12).fill(0)] } })) };
};
const mod = (c: Chain) => c.modules.find((m) => m.type === "funcgen")!;
const pts = (c: Chain) => pointsOf(mod(c));
const length = (c: Chain): number => mod(c).knobs.find((k) => k.id === "length")!.value;

test("a new module is an ADSR over one bar (1/1): a sixteenth note to the top and another to the sustain, which is on the third point", () => {
  const c = born();
  assert.equal(length(c), 128, "the default length is a bar");
  const p = pts(c);
  assert.equal(sustainOf(p), 2);
  const units = p.time.map((t) => (t * 128) / 1000);
  assert.ok(Math.abs(units[1] - 8) < 0.5, `the attack is a sixteenth note: ${units[1]}`);
  assert.ok(Math.abs(units[2] - 16) < 0.1, `the sustain point is an eighth note in: ${units[2]}`);
  assert.deepEqual(p.level, [0, 1000, 600, 0]);
});

test("the points of a module: an ADSR with its sustain on the third point, anchored at both ends", () => {
  const c = fresh();
  const p = pts(c);
  assert.deepEqual(p.time, [0, 125, 250, 1000]);
  assert.deepEqual(p.level, [0, 1000, 600, 0]);
  assert.equal(sustainOf(p), 2);
  assert.equal(length(c), 64);
});

test("moving a point: its level and its place between its neighbours; the first and the last point only move up and down", () => {
  const c = fresh();
  const mid = mod(c).id;
  const a = movePoint(c, mid, 1, 800, 200);
  assert.deepEqual(pts(a).time, [0, 200, 250, 1000], "only that point moves, the others stay");
  assert.equal(pts(a).level[1], 800);
  assert.equal(pts(movePoint(c, mid, 1, 800, 900)).time[1], 250, "it cannot pass the next point");
  assert.equal(pts(movePoint(c, mid, 2, 800, 50)).time[2], 125, "or the one before it");
  const first = movePoint(c, mid, 0, 300, 500);
  assert.equal(pts(first).level[0], 300);
  assert.equal(pts(first).time[0], 0, "the first point stays at the start");
  const end = movePoint(c, mid, 3, 400, 500);
  assert.equal(pts(end).level[3], 400);
  assert.equal(pts(end).time[3], 1000, "the last at the end");
  assert.equal(pts(movePoint(c, mid, 1, 5000, 100)).level[1], 1000, "the level is kept inside 0 to 100 %");
});

test("adding a point puts it where it is, keeps the shape of the segment and the sustain point", () => {
  const c0 = fresh();
  const mid = mod(c0).id;
  const c = addPoint(setShape(c0, mid, 1, 3), mid, 180, 700);
  const p = pts(c);
  assert.deepEqual(p.time, [0, 125, 180, 250, 1000]);
  assert.deepEqual(p.level, [0, 1000, 700, 600, 0]);
  assert.equal(p.shape[2], 3, "the segment that was split");
  assert.equal(sustainOf(p), 3, "the sustain point is the same point");
  assert.equal(pts(addPoint(c0, mid, 600, 100)).time[3], 600, "a place after the sustain point");
});

test("at most sixteen points", () => {
  let c = fresh();
  const mid = mod(c).id;
  for (let k = 0; k < 20; k++) c = addPoint(c, mid, 100 + k, 100);
  assert.equal(pts(c).level.length, 16);
});

test("removing a point; the first and the last stay, and never fewer than two", () => {
  const c0 = fresh();
  const mid = mod(c0).id;
  const c = removePoint(c0, mid, 1);
  assert.deepEqual(pts(c).time, [0, 250, 1000]);
  assert.deepEqual(pts(c).level, [0, 600, 0]);
  assert.equal(sustainOf(pts(c)), 1);
  assert.equal(pts(removePoint(c0, mid, 0)).level.length, 4);
  assert.equal(pts(removePoint(c0, mid, 3)).level.length, 4);
  assert.equal(pts(removePoint(removePoint(removePoint(c0, mid, 1), mid, 1), mid, 1)).level.length, 2);
});

test("the sustain point: only one, not the first or the last; it can be cleared", () => {
  const c0 = fresh();
  const mid = mod(c0).id;
  const a = setSustain(c0, mid, 1, "set");
  assert.equal(sustainOf(pts(a)), 1, "it moved to the second point");
  assert.deepEqual(pts(a).mark, [0, 1, 0, 0]);
  assert.equal(sustainOf(pts(setSustain(a, mid, 0, "set"))), 1, "the first point cannot be it");
  assert.equal(sustainOf(pts(setSustain(a, mid, 3, "set"))), 1, "nor the last");
  assert.equal(sustainOf(pts(setSustain(a, mid, 1, "clear"))), -1);
});

test("the length: the points stay where they are in time, the last stays at the end; it cannot get shorter than the point before the last one", () => {
  const c0 = fresh();
  const mid = mod(c0).id;
  const c = setLength(c0, mid, 128);
  assert.equal(length(c), 128);
  assert.deepEqual(pts(c).time, [0, 63, 125, 1000], "twice as long: the points are at half the places (8, 16 units of 128)");
  const short = setLength(c0, mid, 10);
  assert.equal(length(short), 16, "the third point is at 16 units: no shorter");
  assert.deepEqual(pts(short).time, [0, 500, 1000, 1000]);
});

test("the curve for the engine: durations from the places and the length, the sustain point inside it", () => {
  const c = fresh();
  const curve = buildCurve(mod(c).tables!, 640);
  assert.deepEqual(curve.points.map((p) => Math.round(p.time)), [80, 80, 480, 0]);
  assert.equal(curve.susStart, 2);
  assert.equal(curve.susEnd, 2);
  assert.equal(buildCurve({ ...mod(c).tables!, mark: new Array<number>(16).fill(0) }, 640).susStart, -1);
});

test("normalize scales all levels so that the highest point is at 100 %, the shape stays; nothing to do at 100 % or with a flat zero curve", () => {
  const c0 = fresh();
  const mid = mod(c0).id;
  // the ADSR has 0, 100, 60, 0 %: drawn lower: the highest is 50 %
  let c = c0;
  for (const [i, l] of [[1, 500], [2, 300]] as [number, number][]) c = movePoint(c, mid, i, l, pts(c).time[i]);
  assert.deepEqual(pts(c).level, [0, 500, 300, 0]);
  const n = normalizeLevels(c, mid);
  assert.deepEqual(pts(n).level, [0, 1000, 600, 0], "the highest is 100 %, the others in the same proportion");
  assert.deepEqual(pts(n).time, pts(c).time, "the places do not change");
  assert.deepEqual(pts(normalizeLevels(c0, mid)).level, pts(c0).level, "already at 100 %");
  let flat = c0;
  for (let i = 0; i < 4; i++) flat = movePoint(flat, mid, i, 0, pts(flat).time[i]);
  assert.deepEqual(pts(normalizeLevels(flat, mid)).level, [0, 0, 0, 0], "all zero: nothing to scale");
});

test("the grid lines: 8 to 16 over the length; synced a sixteenth, eighth, quarter, half or whole note, in ms 0.1, 0.25, 0.5 or 1 s", () => {
  // synced: units of 1/128
  assert.equal(gridStep(64, false), 8, "a half note: sixteenths, 8 lines");
  assert.equal(gridStep(128, false), 8, "a bar: sixteenths, 16 lines");
  assert.equal(gridStep(129, false), 16, "more than 16 sixteenths: eighths");
  assert.equal(gridStep(256, false), 16, "two bars: eighths, 16 lines");
  assert.equal(gridStep(512, false), 32, "four bars: quarters, 16 lines");
  assert.equal(gridStep(1024, false), 64, "eight bars: halves, 16 lines");
  assert.equal(gridStep(1024, false) * 16 >= 1024, true);
  assert.equal(gridStep(32, false), 8, "a short curve has fewer lines: the sixteenth is the finest");
  // ms
  assert.equal(gridStep(1000, true), 100, "one second: 10 lines of 0.1 s");
  assert.equal(gridStep(3000, true), 250, "three seconds: 12 lines of 0.25 s");
  assert.equal(gridStep(8000, true), 500, "eight seconds: 16 lines of 0.5 s");
  assert.equal(gridStep(10000, true), 1000, "ten seconds: 10 lines of 1 s");
  for (const length of [1, 50, 700, 1500, 4000, 9000, 10000]) assert.ok(length / gridStep(length, true) <= 16 || gridStep(length, true) === 1000, `${length} ms`);
});

test("a point needs a whole unit of the length to sit on: a curve is never given more points than the places it has (a length of 5 has the places 1 to 4 between the first and the last point)", () => {
  let c = setKnob(fresh(), "funcgen", "length", 5);
  const mid = mod(c).id;
  assert.equal(pts(c).level.length, 4, "two points in between");
  c = addPoint(c, mid, 100, 300);
  c = addPoint(c, mid, 900, 300);
  assert.equal(pts(c).level.length, 6, "four points in between: all places of the length 5 are taken");
  assert.equal(roomForPoint(mod(c)), false);
  assert.equal(pts(addPoint(c, mid, 500, 300)).level.length, 6, "nothing is added");
  assert.equal(roomForPoint(mod(setKnob(c, "funcgen", "length", 6))), true, "a longer curve has room again");
  assert.equal(roomForPoint(mod(fresh())), true);
});

test("a length of one unit has only the start and the end, no point in between; two units have room for one", () => {
  const one = setKnob(fresh(), "funcgen", "length", 1);
  const mid = mod(one).id;
  const two = removePoint(removePoint(setKnob(fresh(), "funcgen", "length", 2), mid, 2), mid, 1);
  assert.equal(pts(two).level.length, 2, "start and end");
  assert.equal(roomForPoint(mod(two)), true, "two units: one place in between");
  assert.equal(pts(addPoint(two, mid, 500, 300)).level.length, 3);
  assert.equal(roomForPoint(mod(addPoint(two, mid, 500, 300))), false, "and then it is full");
  const bare = removePoint(removePoint(one, mid, 2), mid, 1);
  assert.equal(roomForPoint(mod(bare)), false, "one unit: no place in between");
  assert.equal(pts(addPoint(bare, mid, 500, 300)).level.length, 2);
});

test("the grid and the snap of the editor follow the unit: seconds (slow) and quarter notes (slow synced) have grids of their own, 8 to 16 lines over the length", () => {
  // slow, in seconds: 32 s is 16 lines of 2 s, a snap of half a second
  assert.equal(gridStep(32, 3), 2);
  assert.equal(gridStep(10, 3), 1);
  assert.equal(gridStep(600, 3), 50);
  assert.equal(gridStep(10000, 3), 1000);
  assert.equal(snapStep(32, 3, false), 0.1, "a tenth of a second, the grid lines are only an orientation");
  assert.equal(snapStep(32, 3, true), 0, "Alt: no snap at all");
  // slow synced, quarter notes: 128 quarters (32 bars) is 8 lines of 8 beats; one beat is the snap
  assert.equal(gridStep(128, 2), 8);
  assert.equal(gridStep(1024, 2), 64);
  assert.equal(gridStep(4, 2), 1);
  assert.equal(snapStep(128, 2, false), 0.25, "a sixteenth note");
  assert.equal(snapStep(128, 2, true), 0);
  // the units that were there before
  assert.equal(snapStep(128, 0, false), 8);
  assert.equal(snapStep(1000, 1, false), 10);
  for (const unit of [0, 1, 2, 3]) for (const length of [1, 7, 32, 100, 1024, 10000]) assert.ok(length / gridStep(length, unit) <= 16 || gridStep(length, unit) === [128, 1000, 64, 1000][unit], `unit ${unit} length ${length}`);
});
