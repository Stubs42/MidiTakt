// The Head's movement as a player that the Head and the Sequencer share: it reads what drives it (the step events, reset, pos, set pos, the settings) and moves
// one head over a loop of `len` steps; the caller reads its tapes at the position.

import { test } from "node:test";
import assert from "node:assert/strict";
import { HeadPlayer, type HeadInputs } from "../../src/modules/head/player.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";

const base = (over: Partial<HeadInputs> = {}): HeadInputs => ({ len: 4, from: 1, to: 0, direction: 0, play: 0, stride: 1, ends: 0, weights: [], seed: 0, hashKey: "t", div: 1,
  step: [SIGNAL_MAX], reset: null, pos: null, setPos: null, ...over });

test("a player on a loop of 4 advances on each step event and says when a pass starts", () => {
  const p = new HeadPlayer();
  const seen = Array.from({ length: 6 }, () => p.play(base()));
  assert.deepEqual(seen.map((o) => o.pos), [0, 1, 2, 3, 0, 1], "the first step after the start only confirms it");
  assert.deepEqual(seen.map((o) => o.loop), [false, false, false, false, true, false]);
  assert.deepEqual(seen.map((o) => o.advances), [0, 1, 1, 1, 1, 1]);
  assert.equal(seen[4].lo, 0);
  assert.equal(seen[4].hi, 3);
});

test("a set pos into the loop is a jump: the head is there, and the outcome says it jumped", () => {
  const p = new HeadPlayer();
  p.play(base());
  p.play(base());
  const o = p.play(base({ step: [0], pos: [2], setPos: [SIGNAL_MAX] }));
  assert.equal(o.pos, 2);
  assert.equal(o.jumped, true);
  assert.equal(o.step, true);
});

test("a reset rise sends the head to the start with step and loop", () => {
  const p = new HeadPlayer();
  p.play(base({ reset: [0] }));
  p.play(base({ reset: [0] }));
  const o = p.play(base({ step: [0], reset: [SIGNAL_MAX] }));
  assert.equal(o.pos, 0);
  assert.equal(o.reset, true);
  assert.equal(o.loop, true);
});

// freeze and goto of the Sequencer (§4): `hold` stops the steps, `land` places the head on a target in time
const idle = (over: Partial<HeadInputs> = {}): HeadInputs => base({ step: [0], ...over });
/** A player on a loop of `len` moved to `pos` (the first event only confirms the start). */
function at(pos: number, over: Partial<HeadInputs> = {}): HeadPlayer {
  const p = new HeadPlayer();
  for (let k = 0; k <= pos; k++) p.play(base(over));
  assert.equal(p.st.pos, pos);
  return p;
}

test("hold: the div count and the pass go on; each step the head would make starts the held step again", () => {
  // a reference that plays on: the frozen head has its steps and pass starts at the same events, and stands
  const p = at(1);
  const ref = at(1);
  const frozen = Array.from({ length: 9 }, () => p.play(base({ div: 2, hold: true })));
  const played = Array.from({ length: 9 }, () => ref.play(base({ div: 2 })));
  assert.deepEqual(frozen.map((o) => o.pos), new Array(9).fill(1), "the head stands");
  assert.deepEqual(frozen.map((o) => o.advances), new Array(9).fill(0), "no advance");
  assert.deepEqual(frozen.map((o) => o.held), played.map((o) => o.advances), "a held step where the head would step");
  assert.deepEqual(frozen.map((o) => o.step), played.map((o) => o.advances > 0), "the held step starts again");
  assert.deepEqual(frozen.map((o) => o.loop), played.map((o) => o.loop), "the pass ends where it would");
  assert.equal(p.st.passAdvances, ref.st.passAdvances);
  assert.equal(p.div.skip, ref.div.skip, "the div count went on");
});

test("hold off: the head goes on from the held step and its pass follows it again", () => {
  const p = at(1);
  for (let k = 0; k < 2; k++) p.play(base({ hold: true }));
  const seen = Array.from({ length: 4 }, () => p.play(base()));
  assert.deepEqual(seen.map((o) => o.pos), [2, 3, 0, 1]);
  assert.deepEqual(seen.map((o) => o.loop), [false, false, true, false], "the pass starts where the head wraps");
});

test("hold: a goto lands at the next step the head would make, not at the next event", () => {
  const p = at(1, { len: 8 });
  const ref = at(1, { len: 8 });
  const firstStep = Array.from({ length: 4 }, () => ref.play(base({ len: 8, div: 3 })).advances > 0).indexOf(true);
  assert.ok(firstStep > 0, "the reference steps after more than one event");
  const landed: (string | null)[] = [];
  for (let k = 0; k < 4 && !landed.includes("step"); k++) landed.push(p.play(base({ len: 8, div: 3, hold: true, land: { pos: 6, at: "step" } })).landed);
  assert.equal(landed.length - 1, firstStep);
  assert.equal(p.st.pos, 6);
});

test("hold: reset and set pos still act", () => {
  const p = at(2);
  p.play(idle({ hold: true }));
  assert.equal(p.play(idle({ hold: true, reset: [SIGNAL_MAX] })).pos, 0);
  p.play(idle({ hold: true }));
  assert.equal(p.play(idle({ hold: true, pos: [3], setPos: [SIGNAL_MAX] })).pos, 3);
});

test("land at step: the next own step places the head on the target", () => {
  const p = at(2, { len: 8 });
  const o = p.play(base({ len: 8, land: { pos: 6, at: "step" } }));
  assert.equal(o.pos, 6);
  assert.equal(o.jumped, true);
  assert.equal(o.step, true);
  assert.equal(o.landed, "step");
  const n = p.play(base({ len: 8 }));
  assert.equal(n.pos, 7);
  assert.equal(n.landed, null);
});

test("land at step: no step event, no landing", () => {
  const p = at(2, { len: 8 });
  const o = p.play(idle({ len: 8, land: { pos: 6, at: "step" } }));
  assert.equal(o.pos, 2);
  assert.equal(o.landed, null);
});

test("land at pass: lands on the step that would start a pass", () => {
  const p = at(1, { len: 8, to: 4 });
  const land = { pos: 2, at: "pass" as const };
  const a = p.play(base({ len: 8, to: 4, land }));
  const b = p.play(base({ len: 8, to: 4, land }));
  assert.deepEqual([a.pos, a.landed, b.pos, b.landed], [2, null, 3, null]);
  const c = p.play(base({ len: 8, to: 4, land }));
  assert.equal(c.pos, 2);
  assert.equal(c.landed, "pass");
  assert.equal(c.loop, true);
  assert.equal(c.jumped, false);
});

test("land while holding: the head stays held where it landed", () => {
  const p = at(1, { len: 8 });
  assert.equal(p.play(idle({ len: 8, div: 4, hold: true, land: { pos: 5, at: "step" } })).landed, null, "no event, no landing");
  const o = p.play(base({ len: 8, div: 1, hold: true, land: { pos: 5, at: "step" } }));
  assert.deepEqual([o.pos, o.landed], [5, "step"]);
  for (let k = 0; k < 5; k++) assert.equal(p.play(base({ len: 8, div: 4, hold: true })).pos, 5);
});

test("land outside the range wraps into it", () => {
  const p = new HeadPlayer();
  assert.equal(p.play(base({ len: 8, from: 3, to: 6 })).pos, 2);
  const o = p.play(base({ len: 8, from: 3, to: 6, land: { pos: 9, at: "step" } }));
  assert.equal(o.pos, 5);
});

test("a goto lands in the pass as if played from from: the pass ends where the head wraps", () => {
  const p = at(1);
  p.play(base({ land: { pos: 3, at: "step" } }));
  assert.equal(p.play(base()).loop, true, "from the last step the next step starts a pass");
});

// moving the loop markers of a Sequencer: the head stays where it is and goes into the new range at the next step
test("rangeOnStep: a change of the loop range does not move the head until the next step", () => {
  const p = at(5, { len: 8, rangeOnStep: true });
  assert.equal(p.play(idle({ len: 8, to: 3, rangeOnStep: true })).pos, 5, "no step: the head stays outside the new range");
  const o = p.play(base({ len: 8, to: 3, rangeOnStep: true }));
  assert.equal(o.pos, 0, "the next step: into the range, at from");
  assert.equal(o.loop, true, "a pass starts there");
  assert.equal(p.play(base({ len: 8, to: 3, rangeOnStep: true })).pos, 1);
});

test("rangeOnStep: a head inside the new range goes on from where it is at the next step", () => {
  const p = at(2, { len: 8, rangeOnStep: true });
  assert.equal(p.play(idle({ len: 8, from: 2, to: 6, rangeOnStep: true })).pos, 2);
  assert.equal(p.play(base({ len: 8, from: 2, to: 6, rangeOnStep: true })).pos, 3);
});

test("without rangeOnStep (the Head) a change of the loop range places the head at once", () => {
  const p = at(5, { len: 8 });
  assert.notEqual(p.play(idle({ len: 8, to: 3 })).pos, 5);
});

test("rangeOnStep: after a change of the range the pass starts where the head wraps to from", () => {
  const p = at(5, { len: 8, rangeOnStep: true });
  const r = { len: 8, from: 5, to: 8, rangeOnStep: true };
  const seen = [p.play(base(r)), p.play(base(r)), p.play(base(r))].map((o) => `${o.pos}${o.loop ? "L" : ""}`);
  assert.deepEqual(seen, ["6", "7", "4L"]);
});

// the Head's markers too: every direction leaves the head where it is until its next step
test("rangeOnStep backward: the head stays, enters at to from outside, the pass starts there", () => {
  const p = new HeadPlayer();
  const b = { len: 8, direction: 1, rangeOnStep: true };
  for (let k = 0; k < 3; k++) p.play(base(b));
  assert.equal(p.st.pos, 6, "backward from the start: 0, 7, 6");
  assert.equal(p.play(idle({ ...b, to: 4 })).pos, 6, "no step: stays outside the new range");
  const o = p.play(base({ ...b, to: 4 }));
  assert.equal(o.pos, 3, "enters at to");
  // (review: one backward rule: a pass ends where it does after a reset, on from)
  assert.equal(o.loop, false, "entering at to is a step of the pass that ends on from");
  const next = Array.from({ length: 3 }, () => p.play(base({ ...b, to: 4 })));
  assert.deepEqual(next.map((x) => `${x.pos}${x.loop ? "L" : ""}`), ["2", "1", "0L"]);
});

/** The steps as "pos" with "L" where a pass starts. */
const trail = (os: { pos: number; loop: boolean }[]): string => os.map((o) => `${o.pos}${o.loop ? "L" : ""}`).join(" ");

test("backward: the pass ends on from after a reset, a moved range and a goto alike, once per pass (review)", () => {
  const b = { len: 8, direction: 1, rangeOnStep: true };
  const reset = new HeadPlayer();
  assert.equal(trail(Array.from({ length: 10 }, () => reset.play(base(b)))), "0 7 6 5 4 3 2 1 0L 7");
  // a moved range (from 2: 1..7) with the head inside: on to its next steps, the pass ends on from (1)
  const moved = new HeadPlayer();
  for (let k = 0; k < 4; k++) moved.play(base(b));
  moved.play(idle({ ...b, from: 2 }));
  assert.equal(trail(Array.from({ length: 12 }, () => moved.play(base({ ...b, from: 2 })))), "4 3 2 1L 7 6 5 4 3 2 1L 7");
  // a goto to from: that step starts a pass, the next pass starts on from again, not on the step after it
  const goto = new HeadPlayer();
  for (let k = 0; k < 3; k++) goto.play(base(b));
  const landed = goto.play(base({ ...b, land: { pos: 0, at: "step" } }));
  assert.equal(trail([landed, ...Array.from({ length: 9 }, () => goto.play(base(b)))]), "0L 7 6 5 4 3 2 1 0L 7");
});

for (const direction of [2, 3]) test(`direction ${direction}: a goto landing at the pass end starts a pass; the next comes a whole pass later (review)`, () => {
  const d = { len: 8, direction, seed: 5 };
  const p = new HeadPlayer();
  for (let k = 0; k < 3; k++) p.play(base(d));
  const seen: boolean[] = [];
  let at = -1;
  for (let k = 0; k < 30; k++) {
    const o = p.play(base({ ...d, land: at >= 0 ? null : { pos: 5, at: "pass" } }));
    if (o.landed) at = k;
    seen.push(o.loop);
  }
  assert.ok(at >= 0, "landed");
  assert.deepEqual(seen.slice(at, at + 9), [true, false, false, false, false, false, false, false, true], "a pass of 8 advances after the landing");
});

for (const direction of [2, 3]) test(`direction ${direction}: a goto landing at the next step is no pass start (review)`, () => {
  const d = { len: 8, direction, seed: 5 };
  const p = new HeadPlayer();
  for (let k = 0; k < 3; k++) p.play(base(d));
  const o = p.play(base({ ...d, land: { pos: 0, at: "step" } }));
  assert.deepEqual([o.pos, o.loop], [0, false], "on from, but the pass count goes on");
});

for (const hold of [false, true]) test(`a reset with a step in the same evaluation drops a waiting goto${hold ? " (frozen)" : ""} (review)`, () => {
  const p = new HeadPlayer();
  for (let k = 0; k < 3; k++) p.play(base({ len: 8, reset: [0] }));
  const o = p.play(base({ len: 8, reset: [SIGNAL_MAX], hold, land: { pos: 5, at: "step" } }));
  assert.deepEqual([o.pos, o.landed, o.reset], [0, null, true], "the reset wins: at from, nothing landed");
});

for (const direction of [2, 3]) test(`rangeOnStep direction ${direction}: the head does not move before the next step`, () => {
  const d = { len: 8, direction, rangeOnStep: true, seed: 7 };
  const p = new HeadPlayer();
  for (let k = 0; k < 6; k++) p.play(base(d));
  const was = p.st.pos;
  assert.equal(p.play(idle({ ...d, to: 3 })).pos, was);
  const o = p.play(base({ len: 8, direction, to: 3, rangeOnStep: true, seed: 7 }));
  assert.ok(o.pos >= 0 && o.pos <= 2, `into the range: ${o.pos}`);
});

test("land at pass on a random head lands after a pass's worth of advances", () => {
  const p = new HeadPlayer();
  for (let k = 0; k < 2; k++) p.play(base({ len: 8, direction: 3, seed: 5 }));
  const land = { pos: 6, at: "pass" as const };
  const seen = Array.from({ length: 9 }, () => p.play(base({ len: 8, direction: 3, seed: 5, land })).landed);
  assert.ok(seen.includes("pass"), JSON.stringify(seen));
});
