// fader: the state of one Fader over time (a normal module since stage 3 part B). It fades its level up and down; its node tells it what happens (a toggle, a key held, the time
// that passed). The times are in quarter notes, 0 = at once.

import { Rise, triggerLevel } from "../../platform/rise.ts";
import { SIGNAL_HALF } from "../../platform/signal.ts";
import type { LiveContext, LiveTrigger, StageRuntime } from "../../platform/live.ts";
import { Elapsed } from "../../platform/elapsed.ts";
import { TickTime } from "../../platform/ticktime.ts";
import { ticksOf, type Signal } from "../../platform/signal.ts";

/** A Fader's settings, as its node reads them: fades its level up (to `max`) and down; the times are in quarter notes, 0 = at once. */
export interface FaderSettings {
  id: string;
  inBeats: number;
  outBeats: number;
  max(ctx: LiveContext): number;
  /** the value when faded out: the output moves between min and max */
  min(ctx: LiveContext): number;
  toggle: LiveTrigger | null;
  /** the key (or any key) whose being held opens the fader: it fades in while the key is down and out when it is released */
  gate: LiveTrigger | null;
  /** a fade in that is complete starts the fade out at once; while a gate is high the two go on in turn */
  loop?(ctx: LiveContext): boolean;
  /** what is on its `clock` input (the ticks of a Clock): null: nothing connected (ms, a quarter note 500) */
  clock(ctx: LiveContext): Signal | null;
}

/** Where a Fader is (its view): the value it sends (between min and max, 0..127), the two ends, how far it is (0..1), where it goes (0 or 1), and whether its gate is high. */
export interface FaderState {
  value: number;
  min: number;
  max: number;
  level: number;
  target: number;
  gate: boolean;
}

export class FaderRuntime implements StageRuntime {
  /** where it is (0..1) and where it goes (0 or 1) */
  level = 0;
  target = 0;
  /** the gate as it was at the last look (only its edges move the target), and the button of the gate held by hand */
  private gate = false;
  private hand = false;
  /** the time since its last timed evaluation; it rests at its target (PASSES step 4) */
  private readonly time = new Elapsed();
  /** the ticks of its `clock` input */
  private readonly ticks = new TickTime();
  /** it loops (the fade turns round by itself) */
  private looping = false;
  private readonly toggleRise = new Rise();
  /** the ends and the gate at the last evaluation (the view; null before the first) */
  private ends: { min: number; max: number; gate: boolean } | null = null;
  /** it counts up when a press (its button, its toggle) brought it to rest at a level other than where it rested last (what it keeps changed: the project is written then; while it
   * moves nothing is counted, and a gate that moves it counts nothing: the gate sets it again after a reload) */
  savedRev = 0;
  private restedAt: number | null = null;
  private pressed = false;

  /** The button of a Fader was pressed: it fades the other way (the same as its toggle). */
  press(): void {
    this.target = this.target >= 1 ? 0 : 1;
    this.pressed = true;
  }

  /** The button of a Fader's gate is held (true) or let go (false): the gate is high as long as it is held. */
  hold(on: boolean): void {
    this.hand = on;
  }

  /** It moves (or loops): every step. */
  dueAfter(): number | undefined {
    return this.level === this.target && !this.looping ? undefined : -Infinity;
  }

  // (a stop, a panic or another route leaves a Fader where it is)
  up(): void {}

  /** Where it is, kept over a reload. */
  save(): { level: number; target: number } {
    return { level: +this.level.toFixed(4), target: this.target };
  }

  load(data: unknown): void {
    const d = data as { level?: unknown; target?: unknown } | null;
    if (!d || typeof d.level !== "number" || !Number.isFinite(d.level) || typeof d.target !== "number") return;
    this.level = Math.max(0, Math.min(1, d.level));
    this.target = d.target >= 1 ? 1 : 0;
    this.restedAt = null;
  }

  view(): FaderState | undefined {
    const e = this.ends;
    return e ? { value: valueOf(e.min, e.max, this.level), min: e.min, max: e.max, level: this.level, target: this.target, gate: e.gate } : undefined;
  }

  /** Is the gate high: its key is down (any key when it has no pitch: a voice of its cable at 50 % or more), or its button is held by hand. */
  private gateHigh(f: FaderSettings, ctx: LiveContext): boolean {
    if (this.hand) return true;
    if (!f.gate) return false;
    const sig = triggerLevel(ctx, f.gate.key);
    return !!sig && sig.some((v) => v >= SIGNAL_HALF);
  }

  /**
   * One evaluation: the rise of the toggle presses it; a timed one moves it towards its target by the time that passed (the full range takes the fade time of its direction, so a
   * fade that turns around goes on from where it is; a pause of more than a second counts as one); then an edge of its gate sends it to its maximum or back. Returns the value it sends.
   */
  step(f: FaderSettings, ctx: LiveContext, timed: boolean): number {
    // (the toggle is looked at every evaluation, so a level is never counted twice)
    if (f.toggle && this.toggleRise.of(triggerLevel(ctx, f.toggle.key))) this.press();
    // with a clock its time is the ticks it counts (a quarter note is 24, it stands while they stop); without one ms at 120 bpm
    const clock = f.clock(ctx);
    if (clock === null) this.ticks.clear();
    else this.ticks.look(ticksOf(clock) ?? 0, ctx.now ?? 0);
    if (timed) {
      // (the time the timer step gave: a page that steps by hand, the self test, gives its own)
      const now = ctx.tickMs ?? ctx.now ?? 0;
      const msDt = this.time.take(now, ctx.stepBefore, 1000);
      const dt = clock !== null ? this.ticks.take() : msDt;
      if (dt > 0) this.move(f, dt, clock !== null, ctx);
    }
    this.looping = !!f.loop?.(ctx);
    // (only the edges of the gate, so a toggle in between still works)
    const high = this.gateHigh(f, ctx);
    if (high !== this.gate) {
      this.gate = high;
      this.target = high ? 1 : 0;
      this.pressed = false;
    }
    const min = f.min(ctx);
    const max = f.max(ctx);
    this.ends = { min, max, gate: high };
    // (only where the time was taken: a press between two steps does not end the rest it counts from)
    if (timed) this.time.resting = this.level === this.target && !this.looping;
    if (this.level === this.target && !this.looping && this.level !== this.restedAt) {
      // (the first rest, at its start or after a load, is where it was: nothing changed)
      if (this.restedAt !== null && this.pressed) this.savedRev++;
      this.restedAt = this.level;
      this.pressed = false;
    }
    return valueOf(min, max, this.level);
  }

  /** `dt`: ticks (synced) or ms */
  private move(f: FaderSettings, dt: number, synced: boolean, ctx: LiveContext): void {
    const time = (this.level < this.target ? f.inBeats : f.outBeats) * (synced ? 24 : 500);
    // (a tiny rest of a fade that the ticks count is not left over)
    const step = time <= 0 ? 1 : dt / time + (synced ? 1e-9 : 0);
    if (this.level < this.target) this.level = Math.min(this.target, this.level + step);
    else if (this.level > this.target) this.level = Math.max(this.target, this.level - step);
    // loop: arrived at the top, the fade out starts at once; at the bottom it fades in again as long as the gate is high
    if (f.loop?.(ctx)) {
      if (this.level >= 1 && this.target >= 1) this.target = 0;
      else if (this.level <= 0 && this.target <= 0 && this.gateHigh(f, ctx)) this.target = 1;
    }
  }
}

/** The value between the two ends (min may be above max: the fade then runs downwards), 0..127. */
const valueOf = (min: number, max: number, level: number): number => Math.max(0, Math.min(127, Math.round(min + level * (max - min))));
