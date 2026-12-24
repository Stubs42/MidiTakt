// head: the pure part. A Head plays a tape (a list of values, from a lane of a Turing module) with its own settings: the loop range, the direction, the stride, bounce ends, one-shot.
// The way the position moves is the one of the old sequencer engine, here on a list of values. No clock, no browser.

/** Which end of a bounce plays twice. */
export type BounceEnds = "none" | "first" | "last" | "both";

/**
 * The closed cycle of positions of a bounce over `span` steps; an advance moves along it by the
 * stride. Without repeated ends it is 0 1 .. n-1 n-2 .. 1 (period 2n-2); a repeated last step adds
 * n-1 once more, a repeated first step adds 0, both give the ping-pong 0 .. n-1 n-1 .. 0.
 */
export function bounceCycle(span: number, ends: BounceEnds): number[] {
  if (span <= 1) return [0];
  const cycle: number[] = [];
  for (let i = 0; i < span; i++) cycle.push(i);
  if (ends === "last" || ends === "both") cycle.push(span - 1);
  for (let i = span - 2; i >= 1; i--) cycle.push(i);
  if (ends === "first" || ends === "both") cycle.push(0);
  return cycle;
}

export const DIRECTIONS = ["forward", "backward", "bounce", "random"];
export const PLAYS = ["loop", "one-shot"];
export const ENDS = ["played once", "first twice", "last twice", "both twice"];
const ENDS_KEYS: BounceEnds[] = ["none", "first", "last", "both"];

/** How a Head moves, in the numbers of its choices; the loop range is positions of the tape (0 based, `hi` may be beyond the end of the tape: the tape repeats). */
export interface HeadSettings {
  direction: number;
  play: number;
  stride: number;
  ends: number;
  lo: number;
  hi: number;
  /** the weights of the steps for the direction random (a list read by the position modulo its length): a step with more weight is drawn more often, one with 0 never. Missing, empty, or all 0 in the loop range: all steps are equal */
  weights?: readonly number[];
}

/**
 * The step the direction random picks for a draw `r` (0..1): the weights of the steps of the loop range decide how likely each one is (a weight of 0 never; the weights are read by the position
 * modulo their length). Without weights, or when every weight in the range is 0, all steps are equal.
 */
export function pickRandom(s: HeadSettings, r: number): number {
  const span = s.hi - s.lo + 1;
  const w = s.weights;
  if (w && w.length > 0) {
    const weightAt = (p: number): number => Math.max(0, w[((p % w.length) + w.length) % w.length] ?? 0);
    let total = 0;
    for (let p = s.lo; p <= s.hi; p++) total += weightAt(p);
    if (total > 0) {
      const target = Math.max(0, Math.min(1 - 1e-12, r)) * total;
      let acc = 0;
      for (let p = s.lo; p <= s.hi; p++) {
        acc += weightAt(p);
        if (weightAt(p) > 0 && target < acc) return p;
      }
      // the rounding of the sums: the last step that has a weight
      for (let p = s.hi; p >= s.lo; p--) if (weightAt(p) > 0) return p;
    }
  }
  return s.lo + Math.min(span - 1, Math.floor(r * span));
}

/** Where a Head is. */
export interface HeadState {
  pos: number;
  /** bounce: the place in the closed cycle of positions (see bounceCycle) */
  bounceIdx: number;
  /** a one-shot has played its last step and holds */
  idle: boolean;
  /** the advances of the pass that is going on (a pass is as many advances as the loop is long) */
  passAdvances: number;
}

export const newHead = (lo = 0): HeadState => ({ pos: lo, bounceIdx: 0, idle: false, passAdvances: 0 });

/**
 * The loop range for a tape of `len` steps and the settings `from` (1 based) and `to` (1 based, 0: the end of the tape). A range that is not a range (to before from) is the whole tape.
 * A range longer than the tape repeats it: the tape is read by the position modulo its length.
 */
export function loopRange(len: number, from: number, to: number): [number, number] {
  if (len <= 0) return [0, 0];
  const lo = Math.max(0, Math.round(from) - 1);
  const hi = Math.round(to) <= 0 ? len - 1 : Math.round(to) - 1;
  return hi < lo ? [0, len - 1] : [lo, hi];
}

/**
 * A lane's own loop: the step a lane of `len` steps reads after `count` of the head's steps since it came in line, with `from` and `to` as the
 * Head's (1 based, 0: not set). A step past the lane's length is its last.
 */
export function laneLoopStep(len: number, from: number, to: number, count: number): number {
  if (len <= 0) return 0;
  const [lo, hi] = laneLoopRange(len, from, to);
  const span = hi - lo + 1;
  return lo + (((count % span) + span) % span);
}

/** The first and the last step (0 based) of a lane loop of a lane of `len` steps: a step past the lane's length is its last. */
export function laneLoopRange(len: number, from: number, to: number): [number, number] {
  const inside = (v: number): number => (v <= 0 ? 0 : Math.min(Math.max(1, len), v));
  return loopRange(Math.max(1, len), inside(from), inside(to));
}

/** The field of a lane's loop: empty (the whole lane), one step (from it to the end) or a start and an end step, counted from 1; [from, to] or what is wrong. */
export function parseLaneLoop(text: string): [number, number] | string {
  const parts = text.trim().split(/[\s,]+/).filter((x) => x !== "");
  const wrong = "empty, a step, or a start and an end step (1 to 128)";
  if (parts.length > 2) return wrong;
  const steps = parts.map(Number);
  if (steps.some((n) => !Number.isInteger(n) || n < 1 || n > 128)) return wrong;
  if (steps.length === 2 && steps[1] < steps[0]) return "the end step comes after the start step";
  return [steps[0] ?? 0, steps[1] ?? 0];
}

/** What the field of a lane's loop shows for these settings. */
export const laneLoopText = (from: number, to: number): string => (from <= 0 && to <= 0 ? "" : to <= 0 ? String(from) : `${Math.max(1, from)} ${to}`);

/** The value a Head reads: the tape at the position (the tape repeats when the position is beyond its end). */
export const readTape = (tape: readonly number[], pos: number): number | null => (tape.length === 0 ? null : tape[((pos % tape.length) + tape.length) % tape.length]);

/**
 * Where the head is after `count` advances since its reset, with these settings (the same as `count` calls of `advanceHead` from `newHead(lo)`). A change of the loop range, the stride or
 * the direction puts the head where it would be now if it had always had them: it stays in step with the count of its steps. `random(k)` is the draw of advance number k (0..1) for the
 * direction random; null if the draws cannot be made again (free random): the result is null then.
 */
export function positionAfter(count: number, s: HeadSettings, random: ((k: number) => number) | null): HeadState | null {
  const span = s.hi - s.lo + 1;
  const stride = Math.max(1, Math.floor(s.stride));
  const st = newHead(s.lo);
  if (span < 1 || count <= 0) return st;
  st.passAdvances = count % span;
  const oneShot = s.play === 1;
  // the advances a one-shot can make before it would pass the end of the loop
  const last = Math.floor((span - 1) / stride);
  if (s.direction === 0) {
    const k = oneShot ? Math.min(count, last) : count;
    st.idle = oneShot && count > last;
    st.pos = s.lo + ((k * stride) % span);
  } else if (s.direction === 1) {
    // backward from the start of the range: the first advance wraps round to the end
    if (oneShot) {
      st.idle = true;
      return st;
    }
    st.pos = s.lo + ((((-count * stride) % span) + span) % span);
  } else if (s.direction === 2) {
    if (span === 1) return st;
    const cycle = bounceCycle(span, ENDS_KEYS[s.ends] ?? "none");
    const k = oneShot ? Math.min(count, last) : count;
    st.idle = oneShot && count > last;
    st.bounceIdx = (k * stride) % cycle.length;
    st.pos = s.lo + cycle[st.bounceIdx];
  } else {
    if (!random) return null;
    st.pos = pickRandom(s, random(count - 1));
  }
  return st;
}

/**
 * One advance of the head. `moved` is false when a one-shot has reached its end (it holds); `pass` is true when a pass is complete (as many advances as the loop is long): the event `loop`.
 * A head that is outside the loop range (the range was changed) goes to its start.
 */
export function advanceHead(st: HeadState, s: HeadSettings, random: () => number = Math.random): { moved: boolean; pass: boolean } {
  if (st.idle) return { moved: false, pass: false };
  const span = s.hi - s.lo + 1;
  const stride = Math.max(1, Math.floor(s.stride));
  const oneShot = s.play === 1;
  const p = st.pos;
  const o = p - s.lo;
  let next = p;
  if (o < 0 || o >= span) {
    // from outside the range (its markers moved): backward enters at `to`, the others at `from`
    next = s.direction === 1 ? s.hi : s.lo;
    st.bounceIdx = 0;
  } else if (s.direction === 0) {
    if (oneShot && o + stride >= span) {
      st.idle = true;
      return { moved: false, pass: false };
    }
    next = s.lo + ((o + stride) % span);
  } else if (s.direction === 1) {
    if (oneShot && o - stride < 0) {
      st.idle = true;
      return { moved: false, pass: false };
    }
    next = s.lo + ((((o - stride) % span) + span) % span);
  } else if (s.direction === 2) {
    if (span > 1) {
      const cycle = bounceCycle(span, ENDS_KEYS[s.ends] ?? "none");
      let idx = st.bounceIdx;
      // a position set from outside (a reset, a change of the loop) puts the bounce on the rising side
      if (cycle[idx] !== o) idx = o;
      if (oneShot && idx <= span - 1 && idx + stride > span - 1) {
        st.idle = true;
        return { moved: false, pass: false };
      }
      idx = (idx + stride) % cycle.length;
      st.bounceIdx = idx;
      next = s.lo + cycle[idx];
    }
  } else {
    next = pickRandom(s, random());
  }
  st.pos = next;
  st.passAdvances++;
  if (st.passAdvances >= span) {
    st.passAdvances = 0;
    return { moved: true, pass: true };
  }
  return { moved: true, pass: false };
}
