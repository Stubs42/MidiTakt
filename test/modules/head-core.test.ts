import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceHead, loopRange, newHead, positionAfter, readTape, type HeadSettings, type HeadState } from "../../src/modules/head/core.ts";

const settings = (over: Partial<HeadSettings> = {}): HeadSettings => ({ direction: 0, play: 0, stride: 1, ends: 0, lo: 0, hi: 7, ...over });
/** The positions of the head over `n` advances, beginning with where it starts. */
function walk(s: HeadSettings, n: number, random?: () => number): number[] {
  const st = newHead(s.lo);
  const out = [st.pos];
  for (let i = 0; i < n; i++) {
    advanceHead(st, s, random);
    out.push(st.pos);
  }
  return out;
}

test("the loop range: from and to count from 1, to 0 is the end of the tape, a range that is none is the whole tape, a range beyond the tape repeats it", () => {
  assert.deepEqual(loopRange(8, 1, 0), [0, 7]);
  assert.deepEqual(loopRange(8, 3, 6), [2, 5]);
  assert.deepEqual(loopRange(8, 6, 3), [0, 7], "to before from: the whole tape");
  assert.deepEqual(loopRange(8, 1, 12), [0, 11], "longer than the tape: the tape repeats");
  assert.deepEqual(loopRange(0, 1, 0), [0, 0], "no tape");
  assert.equal(readTape([10, 20, 30, 40], 5), 20, "the tape is read by the position modulo its length");
  assert.equal(readTape([], 3), null);
});

test("forward and backward, with a stride that wraps within the loop range", () => {
  assert.deepEqual(walk(settings(), 10), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2]);
  assert.deepEqual(walk(settings({ stride: 2 }), 8), [0, 2, 4, 6, 0, 2, 4, 6, 0]);
  assert.deepEqual(walk(settings({ stride: 3 }), 8), [0, 3, 6, 1, 4, 7, 2, 5, 0], "a stride that is coprime to the length visits every step");
  assert.deepEqual(walk(settings({ direction: 1 }), 4), [0, 7, 6, 5, 4]);
  assert.deepEqual(walk(settings({ direction: 1, stride: 3 }), 4), [0, 5, 2, 7, 4]);
  // a loop range inside the tape
  assert.deepEqual(walk(settings({ lo: 2, hi: 5 }), 6), [2, 3, 4, 5, 2, 3, 4]);
});

test("a bounce turns at the ends: played once, the first twice, the last twice, both twice", () => {
  const b = (ends: number) => walk(settings({ direction: 2, ends, hi: 3 }), 11);
  assert.deepEqual(b(0), [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1]);
  assert.deepEqual(b(1), [0, 1, 2, 3, 2, 1, 0, 0, 1, 2, 3, 2]);
  assert.deepEqual(b(2), [0, 1, 2, 3, 3, 2, 1, 0, 1, 2, 3, 3]);
  assert.deepEqual(b(3), [0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3]);
});

test("a one-shot plays to the end of the loop and holds", () => {
  const st = newHead(0);
  const s = settings({ play: 1, hi: 3 });
  const seen: number[] = [];
  const moved: boolean[] = [];
  for (let i = 0; i < 6; i++) {
    moved.push(advanceHead(st, s).moved);
    seen.push(st.pos);
  }
  assert.deepEqual(seen, [1, 2, 3, 3, 3, 3]);
  assert.deepEqual(moved, [true, true, true, false, false, false]);
  // backward: down to the start
  const back = newHead(3);
  const downs: number[] = [];
  for (let i = 0; i < 5; i++) {
    advanceHead(back, settings({ direction: 1, play: 1, hi: 3 }));
    downs.push(back.pos);
  }
  assert.deepEqual(downs, [2, 1, 0, 0, 0]);
});

test("a pass is as many advances as the loop is long: that is the event loop", () => {
  const st = newHead(0);
  const s = settings({ hi: 3 });
  const passes: boolean[] = [];
  for (let i = 0; i < 9; i++) passes.push(advanceHead(st, s).pass);
  assert.deepEqual(passes, [false, false, false, true, false, false, false, true, false]);
  // with a stride the pass is still as long as the loop
  const st2 = newHead(0);
  const p2: boolean[] = [];
  for (let i = 0; i < 8; i++) p2.push(advanceHead(st2, settings({ hi: 3, stride: 2 })).pass);
  assert.deepEqual(p2, [false, false, false, true, false, false, false, true]);
});

test("random: a position of the loop range from the draw; a head outside the range goes to its start", () => {
  const draws = [0, 0.5, 0.99];
  let k = 0;
  const w = walk(settings({ direction: 3, lo: 2, hi: 5 }), 3, () => draws[k++]);
  assert.deepEqual(w, [2, 2, 4, 5]);
  const st = newHead(0);
  st.pos = 9;
  advanceHead(st, settings({ lo: 2, hi: 5 }));
  assert.equal(st.pos, 2, "the range was changed: back to its start");
});

test("the position after n advances is a function of n and the settings: the same as n advances from the start, for every direction, stride, ends, range and one-shot", () => {
  const draws = (k: number): number => ((k * 7919 + 13) % 997) / 997;
  for (const direction of [0, 1, 2, 3]) {
    for (const play of [0, 1]) {
      for (const stride of [1, 2, 3, 5]) {
        for (const ends of [0, 1, 2, 3]) {
          for (const [lo, hi] of [[0, 0], [0, 3], [2, 9], [5, 5], [1, 7]]) {
            const s = settings({ direction, play, stride, ends, lo, hi });
            const st = newHead(lo);
            for (let n = 0; n <= 40; n++) {
              // the random direction uses draw number n-1 for advance number n
              advanceHeadAt(st, s, n, draws);
              const placed = positionAfter(n, s, direction === 3 ? draws : null)!;
              assert.equal(placed.pos, st.pos, `direction ${direction} play ${play} stride ${stride} ends ${ends} range ${lo}..${hi} after ${n}`);
              assert.equal(placed.idle, st.idle, `idle: direction ${direction} play ${play} stride ${stride} ends ${ends} range ${lo}..${hi} after ${n}`);
            }
          }
        }
      }
    }
  }
  // the free random cannot be made again
  assert.equal(positionAfter(5, settings({ direction: 3 }), null), null);
  // a change of the range moves the head to where it would be now: forward, 3 advances, the range 0..2 puts it at 0 (3 % 3), not at the end
  assert.equal(positionAfter(3, settings({ hi: 2 }), null)!.pos, 0);
});

/** One more advance for the test above: the head state after n advances, kept between calls (n = 0 is the start). */
function advanceHeadAt(st: HeadState, s: HeadSettings, n: number, draws: (k: number) => number): void {
  if (n === 0) return;
  advanceHead(st, s, () => draws(n - 1));
}
