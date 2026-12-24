// random: its state over time. The Random makes a new value every `cycle` (its step, its resolution). Every `length` it resets itself
// (and it is reset from outside): that is when it reads its seed, and it starts counting its steps from 0 again, so what it played comes
// again as long as the seed stays. The value of a step comes from the latched seed and the number of the step (core hash). The live path
// (platform/live.ts) owns one for each Random module and tells it when time passes.

import { draw } from "../../core/hash.ts";
import type { LiveContext } from "../../platform/live.ts";

/** What a Random reads for its settings: its knobs (with what their cables make of them) and the readable key of its draws. */
export interface RandomInputs {
  key: string;
  cycle(ctx: LiveContext): number;
  /** the Random resets itself after this many sixteenth notes (0: never) and reads its seed then */
  length(ctx: LiveContext): number;
  low(ctx: LiveContext): number;
  high(ctx: LiveContext): number;
  /** 0: free */
  seed(ctx: LiveContext): number;
}

/** The settings of a Random at one moment (its knobs, read with their connections). */
export interface RandomSettings {
  /** the length of a cycle (a step) in sixteenth notes (4 to a quarter note) */
  cycle: number;
  /** the Random resets itself after this many sixteenth notes and reads its seed again (0: it does not) */
  length: number;
  low: number;
  high: number;
  /** read at the start and at every reset (itself or from outside), not in between. 0: random, a new seed every time it is read, so nothing repeats */
  seed: number;
  key: string;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function randomSettings(r: RandomInputs, ctx: LiveContext): RandomSettings {
  const low = clamp(Math.round(r.low(ctx)), 0, 16383);
  return {
    cycle: Math.max(1, Math.round(r.cycle(ctx))),
    length: clamp(Math.round(r.length(ctx)), 0, 16383),
    low,
    high: Math.max(low, clamp(Math.round(r.high(ctx)), 0, 16383)),
    seed: clamp(Math.round(r.seed(ctx)), 0, 16383),
    key: r.key,
  };
}

/** The width of a scope in sixteenth notes: at least this much, and at least twice the cycle or the length of the loop (so there are always 2 of them to see). */
export const SCOPE_MIN = 64;
export const scopeWindow = (cycle: number, length = 0): number => Math.max(SCOPE_MIN, 2 * Math.max(cycle, length));

/** A piece of the trace the scope draws: the value of a cycle from `from` to `to`, in sixteenth notes from the start of the sweep. */
export interface TraceSeg {
  from: number;
  to: number;
  value: number;
}

export class RandomRuntime {
  /** the number of the cycle (0 at the start and after a reset) */
  k = 0;
  /** which cycle of the loop plays, from 1 (the output `count`): 1 at the start, a reset and a loop end, one more at each cycle; 14 bit, past 16383 it starts again at 1 */
  counted = 1;
  /** how many loops have begun (with the first step of each: after the start, after a reset, when the length runs out): the live path gives an event for each */
  loops = 0;
  /** how far we are in the cycle, in quarter notes */
  phase = 0;
  /** the value of this cycle (14 bit) */
  value = 0;
  private started = false;
  /** the value is there (a start, a reset) and the first step of the loop has not come yet: that step is step 0 of the loop and counts no time */
  private justReset = false;
  /** the seed that is in use: read at the start and at every reset */
  private base = 1;
  /** time since the loop began, in sixteenth notes */
  private loopPos = 0;
  private cycleQuarters = 4;
  private last: RandomSettings | null = null;
  /** what the scope shows: the width of the sweep (sixteenths), where we are in it, the values of this sweep and of the one before; kept here because every Random has its own */
  private window = 0;
  private pos = 0;
  private cur: TraceSeg[] = [];
  private old: TraceSeg[] = [];

  private compute(s: RandomSettings): void {
    this.last = s;
    this.cycleQuarters = s.cycle / 4;
    const r = draw(this.base, s.key, this.k, 0);
    this.value = s.low + (r % (s.high - s.low + 1));
    // the piece we are in follows the value (a knob turned inside the cycle)
    const seg = this.cur[this.cur.length - 1];
    if (seg) seg.value = this.value;
  }

  /** The sweep begins again: what was drawn stays as the faint line of the sweep before (unless it was hardly anything). */
  private wrap(): void {
    if (this.pos > 0.5) this.old = this.cur;
    this.cur = [];
    this.pos = 0;
    this.cur.push({ from: 0, to: 0, value: this.value });
  }

  /** The seed is read: from the knob or what is connected to it; 0 is the random base of this run. */
  private latch(s: RandomSettings): void {
    // seed 0 is random: every time the seed is read (the start, a reset, the end of the loop) it is a new one, so nothing is repeated
    this.base = s.seed > 0 ? s.seed : 1 + Math.floor(Math.random() * 16383);
  }

  /**
   * A reset (a key, the trigger of another Random): cycle 0, the first value again, with the seed read anew (a seed of 0 gives a new random
   * one: nothing repeats). The loop and its first cycle begin with the first step after it, which is its step 0 (as the first clock after a reset
   * opens the group of a Div). The scope goes on where it is, like at the end of a loop: only a start begins its sweep again.
   */
  reset(s: RandomSettings): void {
    this.started = true;
    this.k = 0;
    this.counted = 1;
    this.phase = 0;
    this.loopPos = 0;
    this.justReset = true;
    this.latch(s);
    // Several resets can arrive before the cursor moves. Only the latest value at that position is drawn.
    if (this.cur[this.cur.length - 1]?.from !== this.pos) {
      this.cur.push({ from: this.pos, to: this.pos, value: this.value });
    }
    this.compute(s);
  }

  /**
   * The start (the first call, the start of the sequencer): like a reset, and the scope begins its sweep again at the left (what was drawn
   * stays as the sweep before).
   */
  restart(s: RandomSettings): void {
    this.started = true;
    this.k = 0;
    this.counted = 1;
    this.phase = 0;
    this.window = scopeWindow(s.cycle, s.length);
    this.loopPos = 0;
    this.justReset = true;
    this.latch(s);
    // the sweep begins first (what was drawn is kept as the one before), then the value is written into its first piece
    this.wrap();
    this.compute(s);
  }

  /** `quarters` of time passed: the number of new cycles that began (0 or more; the first step after a start or a reset begins the loop and its first cycle, and is counted here). */
  tick(s: RandomSettings, quarters: number): number {
    // the first call starts the Random: its first value; its loop begins with its first step, below
    if (!this.started) this.restart(s);
    this.cycleQuarters = s.cycle / 4;
    const window = scopeWindow(s.cycle, s.length);
    // another cycle length is another width of the scope: it starts again
    if (window !== this.window) {
      this.window = window;
      this.old = [];
      this.cur = [{ from: 0, to: 0, value: this.value }];
      this.pos = 0;
    }
    // time in sixteenth notes; the sweep and the cycles are walked event by event (a cycle begins, the sweep wraps)
    let left = Math.max(0, quarters) * 4;
    let inCycle = this.phase * 4;
    let n = 0;
    // the first step after a start or a reset is step 0 of the loop: the value is already there (the start or the reset drew it), so nothing is counted and
    // nothing is drawn; the loop and its first cycle begin with it, as the group of a Div begins with the first clock after its reset
    if (this.justReset && left > 0) {
      this.justReset = false;
      left = Math.max(0, left - 1);
      this.loops++;
      n++;
    }
    for (let guard = 0; guard < 100000; guard++) {
      const toCycle = s.cycle - inCycle;
      const toWrap = this.window - this.pos;
      const toLoop = s.length > 0 ? s.length - this.loopPos : Infinity;
      const step = Math.min(left, toCycle, toWrap, toLoop);
      this.pos += step;
      inCycle += step;
      this.loopPos += step;
      left -= step;
      const seg = this.cur[this.cur.length - 1];
      if (seg) seg.to = this.pos;
      let event = false;
      if (toLoop - step <= 1e-9) {
        // the loop is over: the Random resets itself, reads its seed again and counts its steps from 0 (the trace goes on)
        inCycle = 0;
        this.loopPos = 0;
        this.k = 0;
        this.counted = 1;
        this.loops++;
        n++;
        this.latch(s);
        this.cur.push({ from: this.pos, to: this.pos, value: this.value });
        this.compute(s);
        event = true;
      } else if (toCycle - step <= 1e-9) {
        inCycle = 0;
        this.k++;
        this.counted = this.counted >= 16383 ? 1 : this.counted + 1;
        n++;
        // the piece of the new cycle first: the value is written into the last piece, which must be the new one
        this.cur.push({ from: this.pos, to: this.pos, value: this.value });
        this.compute(s);
        event = true;
      }
      if (toWrap - step <= 1e-9) {
        this.wrap();
        event = true;
      }
      if (!event && left <= 1e-9) break;
    }
    this.phase = inCycle / 4;
    // the value follows the knobs inside a cycle too (a turned seed)
    this.compute(s);
    return n;
  }

  /** How far it is into its cycle (the output `progress`), the step that plays counted as done: 1/cycle on its first step, 16383 on its last (a cycle of one step is always full). */
  progress(): number {
    const cycle = Math.max(1, this.last?.cycle ?? 1);
    return Math.max(0, Math.min(16383, Math.round(((Math.floor(this.phase * 4) + 1) / cycle) * 16383)));
  }

  /** How many cycles begin in a loop (the output `cycles`): ⌈length / cycle⌉, 0 for a loop without end. */
  cycles(): number {
    const s = this.last;
    return s && s.length > 0 ? Math.min(16383, Math.ceil(s.length / Math.max(1, s.cycle))) : 0;
  }

  /** What the page shows: the value, the cycle, how far into it (0..1), the range, and the scope: its width, where we are in it, this sweep and the one before. */
  view(): { value: number; k: number; seed: number; phase: number; low: number; high: number; cycle: number; window: number; pos: number; cur: TraceSeg[]; old: TraceSeg[] } {
    return {
      value: this.value,
      k: this.k,
      seed: this.base,
      phase: this.cycleQuarters > 0 ? Math.min(1, this.phase / this.cycleQuarters) : 0,
      low: this.last?.low ?? 0,
      high: this.last?.high ?? 16383,
      cycle: this.last?.cycle ?? 16,
      window: this.window,
      pos: this.pos,
      cur: this.cur.map((x) => ({ ...x })),
      old: this.old.map((x) => ({ ...x })),
    };
  }
}
