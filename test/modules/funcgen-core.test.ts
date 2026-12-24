import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCurve, newEnv, resetEnv, segmentLevel, stepEnv, unwarpTime, warpPlace, waveLevel } from "../../src/modules/funcgen/core.ts";
import type { Curve, EnvSettings } from "../../src/modules/funcgen/core.ts";

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

/** An ADSR: attack 100 ms to 1, decay 100 ms to 0.6 (the sustain, start and end), release 200 ms to 0. */
const adsr: Curve = {
  points: [
    { level: 0, time: 100, shape: 1 },
    { level: 1, time: 100, shape: 1 },
    { level: 0.6, time: 200, shape: 1 },
    { level: 0, time: 0, shape: 1 },
  ],
  susStart: 2,
  susEnd: 2,
};
const env = (over: Partial<EnvSettings> = {}): EnvSettings => ({ curve: adsr, repeat: false, decay: Infinity, ...over });

test("the segments: step, straight, smooth and exponential", () => {
  assert.equal(segmentLevel(0, 0, 1, 0.5), 0);
  assert.equal(segmentLevel(0, 0, 1, 1), 1);
  assert.equal(segmentLevel(1, 0, 1, 0.25), 0.25);
  assert.equal(segmentLevel(2, 0, 1, 0.5), 0.5);
  assert.ok(segmentLevel(2, 0, 1, 0.25) < 0.25, "smooth: slow at first");
  assert.ok(segmentLevel(3, 0, 1, 0.25) > 0.25, "exponential: fast at first");
});

test("an envelope: attack, decay, hold at the sustain while a gate is held, release when it falls", () => {
  const st = newEnv(adsr);
  const set = env();
  near(stepEnv(st, set, true, 0).level, 0);
  near(stepEnv(st, set, true, 50).level, 0.5);
  near(stepEnv(st, set, true, 50).level, 1);
  near(stepEnv(st, set, true, 50).level, 0.8);
  near(stepEnv(st, set, true, 50).level, 0.6);
  near(stepEnv(st, set, true, 1000).level, 0.6, 1e-6);
  assert.equal(st.mode, "hold");
  // the gate falls: the release from 0.6 to 0 in 200 ms
  near(stepEnv(st, set, false, 100).level, 0.3);
  const last = stepEnv(st, set, false, 100);
  near(last.level, 0);
  assert.equal(last.end, true);
});

test("no gate: the sustain section is passed like the rest of the curve", () => {
  const st = newEnv(adsr);
  const set = env();
  stepEnv(st, set, false, 200);
  near(stepEnv(st, set, false, 100).level, 0.3, 1e-6);
  const r = stepEnv(st, set, false, 400);
  near(r.level, 0);
  assert.equal(r.end, true);
});

test("the sustain decay: a factor that falls from 1 to 0 in the decay time, the output is the sustain times it, the release is scaled by the factor it had", () => {
  const st = newEnv(adsr);
  const set = env({ decay: 1000 });
  stepEnv(st, set, true, 200);
  near(stepEnv(st, set, true, 500).level, 0.6 * 0.5, 1e-6);
  // let go: the release levels are scaled by the factor of that moment (0.5): from 0.3 to 0
  near(stepEnv(st, set, false, 100).level, 0.15, 1e-6);
  // the sustain has faded away: a silent release
  const st2 = newEnv(adsr);
  stepEnv(st2, set, true, 200);
  near(stepEnv(st2, set, true, 5000).level, 0);
  near(stepEnv(st2, set, false, 100).level, 0);
});

test("repeat: the curve starts again when it has ended (an LFO)", () => {
  const tri: Curve = {
    points: [
      { level: 0, time: 100, shape: 1 },
      { level: 1, time: 100, shape: 1 },
      { level: 0, time: 0, shape: 1 },
    ],
    susStart: -1,
    susEnd: -1,
  };
  const st = newEnv(tri);
  const set: EnvSettings = { curve: tri, repeat: true, decay: Infinity };
  near(stepEnv(st, set, false, 100).level, 1);
  const wrap = stepEnv(st, set, false, 150);
  assert.equal(wrap.loop, true);
  near(wrap.level, 0.5);
  near(stepEnv(st, set, false, 100).level, 0.5, 1e-6);
});

test("a reset starts from the first point again", () => {
  const st = newEnv(adsr);
  const set = env();
  stepEnv(st, set, true, 500);
  resetEnv(st, adsr);
  near(stepEnv(st, set, true, 50).level, 0.5);
});

test("the waves: the skew moves the turning point (a triangle becomes a saw, a square changes its pulse)", () => {
  near(waveLevel(1, 0, 0), 0);
  near(waveLevel(1, 0.25, 0), 0.5);
  near(waveLevel(1, 0.5, 0), 1);
  near(waveLevel(1, 0.75, 0), 0.5);
  // skew +1: the peak is at the end of the cycle: a saw up
  near(waveLevel(1, 0.5, 1), 0.5, 0.01);
  near(waveLevel(1, 0.9, 1), 0.9, 0.01);
  // skew -1: the peak at the start: a saw down
  near(waveLevel(1, 0.5, -1), 0.5, 0.01);
  near(waveLevel(1, 0.1, -1), 0.9, 0.01);
  // the square: high for the first half; skew gives the pulse width
  assert.equal(waveLevel(2, 0.25, 0), 1);
  assert.equal(waveLevel(2, 0.75, 0), 0);
  assert.equal(waveLevel(2, 0.7, 0.5), 1, "skew +50 %: a longer pulse (to 0.75)");
  assert.equal(waveLevel(2, 0.2, -0.5), 1, "skew -50 %: a shorter pulse (the first quarter of the cycle)");
  assert.equal(waveLevel(2, 0.3, -0.5), 0);
  // the sine starts at the bottom and has its peak in the middle
  near(waveLevel(0, 0, 0), 0);
  near(waveLevel(0, 0.5, 0), 1);
});

test("repeat: the first and the last point need not be at the same level: the curve jumps when it starts again", () => {
  const ramp: Curve = {
    points: [
      { level: 0, time: 100, shape: 1 },
      { level: 1, time: 0, shape: 1 },
    ],
    susStart: -1,
    susEnd: -1,
  };
  const st = newEnv(ramp);
  const set: EnvSettings = { curve: ramp, repeat: true, decay: Infinity };
  near(stepEnv(st, set, false, 50).level, 0.5);
  near(stepEnv(st, set, false, 49).level, 0.99, 1e-2);
  const wrap = stepEnv(st, set, false, 11);
  assert.equal(wrap.loop, true, "it began again");
  assert.ok(wrap.level < 0.15, `after the end at 1 the level is at the start of the next round: ${wrap.level}`);
});

test("the skew of a curve of points: a bend of time round the middle, the ends stay, the first half takes more time above 0", () => {
  assert.equal(warpPlace(0, 0.5), 0);
  assert.equal(warpPlace(1, 0.5), 1);
  near(warpPlace(0.3, 0), 0.3);
  near(warpPlace(0.5, 0.5), 0.75, 1e-9);
  near(warpPlace(0.5, -0.5), 0.25, 1e-9);
  assert.ok(warpPlace(0.25, 0.5) > 0.25, "above 0 the first half takes more time: a point in it comes later");
  for (const skew of [-1, -0.5, 0, 0.3, 1]) for (const c of [0, 0.1, 0.5, 0.77, 1]) near(unwarpTime(warpPlace(c, skew), skew), c, 1e-6);
  // the curve for the engine: the places 0, 125, 250, 1000 permille over 640 ms, skew 0.5 (turn at 0.75): the points come at 120, 240 and 640 ms
  const tables = { count: [4], time: [0, 125, 250, 1000], level: [0, 1000, 600, 0], shape: [1, 1, 1, 1], mark: [0, 0, 1, 0] };
  assert.deepEqual(buildCurve(tables, 640, 0.5).points.map((p) => Math.round(p.time)), [120, 120, 400, 0]);
  assert.deepEqual(buildCurve(tables, 640).points.map((p) => Math.round(p.time)), [80, 80, 480, 0], "no skew: as before");
});

// ---- played by step triggers
import { newSeq, stepSeq, MARK_STEP } from "../../src/modules/funcgen/core.ts";

/** Five points, 100 ms apart, levels 0, .25, .5, .75, 1; step points at 2 (and the last point). */
const seqCurve: Curve = {
  points: [0, 0.25, 0.5, 0.75, 1].map((level, i) => ({ level, time: i < 4 ? 100 : 0, shape: 1 })),
  susStart: -1,
  susEnd: -1,
  steps: [2],
};

test("step: it waits at the first point, a trigger runs it to the next step point and it waits there", () => {
  const st = newSeq(seqCurve);
  near(stepSeq(st, seqCurve, false, false, 500).level, 0);
  near(stepSeq(st, seqCurve, false, true, 100).level, 0.25);
  near(stepSeq(st, seqCurve, false, false, 1000).level, 0.5);
  const last = stepSeq(st, seqCurve, false, true, 1000);
  near(last.level, 1);
  assert.equal(last.end, true);
  // at the last point a trigger does nothing without repeat
  near(stepSeq(st, seqCurve, false, true, 50).level, 1);
});

test("step: one trigger on the way is remembered and goes on at once, more are ignored", () => {
  const st = newSeq(seqCurve);
  stepSeq(st, seqCurve, false, true, 100);
  stepSeq(st, seqCurve, false, true, 10);
  stepSeq(st, seqCurve, false, true, 10);
  // 120 ms in: arrived at the step point (200 ms) is not yet; run on to it and past, into the second leg
  const r = stepSeq(st, seqCurve, false, false, 180);
  // 100 + 10 + 10 + 180 = 300 ms: at the step point after 200 ms, then 100 ms of the next leg
  near(r.level, 0.75);
  // the extra trigger was dropped: after the pending one it goes on to the last point and stops there
  near(stepSeq(st, seqCurve, false, false, 1000).level, 1);
  near(stepSeq(st, seqCurve, false, false, 1000).level, 1);
});

test("step: with repeat a trigger at the last point starts again from the first", () => {
  const st = newSeq(seqCurve);
  stepSeq(st, seqCurve, true, true, 5000);
  stepSeq(st, seqCurve, true, true, 5000);
  const r = stepSeq(st, seqCurve, true, true, 100);
  assert.equal(r.loop, true);
  near(r.level, 0.25);
});

test("step: no step points: a trigger runs to the end", () => {
  const plain: Curve = { ...seqCurve, steps: [] };
  const st = newSeq(plain);
  near(stepSeq(st, plain, false, true, 1000).level, 1);
});

test("the mark of a step point is its own bit", () => {
  const c = buildCurve({ count: [4], time: [0, 300, 600, 1000], level: [0, 1000, 500, 0], shape: [1, 1, 1, 1], mark: [0, MARK_STEP, 1 | MARK_STEP, 0] }, 1000);
  assert.deepEqual(c.steps, [1, 2]);
  assert.equal(c.susStart, 2);
});
