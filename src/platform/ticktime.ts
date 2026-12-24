// The musical time of a module in sync mode (sync counts ticks): the ticks of its `clock` input (24 to a quarter note), counted. At a tick the time is the count; between
// ticks it moves on by the measured gap between ticks but never past the next tick, so a clock that stops stops the time (at most short of the next tick, which puts it right).
// The modules know no transport: the time is the ticks that come. `playOut` (the Echo): when no tick has come for 1.5 gaps the time goes on at the last gap, like a delay that
// plays out (at 120 bpm when it never had a tempo, from its first look when no tick ever came); when the ticks come again they go on from there (the time never goes back).

/** A gap longer than this is a pause of the clock, not its tempo. */
const PAUSE_MS = 1000;
/** The tempo is the mean gap over the last beat of ticks (the ticks come in steps of the timer: one gap alone swings). */
const MEASURE = 24;
/** The gap a play out takes when no tempo was measured: 120 bpm. */
const PLAY_OUT_GAP = 2500 / 120;

export class TickTime {
  private count = 0;
  private lastTickAt: number | null = null;
  /** the gap between ticks (ms), the mean over the last MEASURE ticks; null before two ticks */
  private gap: number | null = null;
  /** the times of the last ticks (a time for each tick), since the last pause */
  private times: number[] = [];
  /** what the time is ahead of the count (after a play out) */
  private ahead = 0;
  private now = 0;
  /** the time of its first look (a play out without any tick runs from there) */
  private startAt: number | null = null;
  /** the time at the last `take` (null: none yet) */
  private takenAt: number | null = null;
  /** go on at the last gap when the ticks stop (the Echo) */
  playOut = false;

  /** One evaluation: `ticks` of the clock input came in it (ticksOf), at `now` (ms). */
  look(ticks: number, now: number): void {
    if (this.startAt === null) this.startAt = now;
    if (ticks > 0) {
      // (the first tick: the play out since the first look counts up to its moment, not to where the last look left it, so it is the same however often the module looked before)
      if (this.lastTickAt === null && now > this.now) this.now = now;
      const before = this.time;
      // (a pause starts the measure again: the tempo it had stays until the new one is measured)
      if (this.lastTickAt !== null && (now - this.lastTickAt) / ticks >= PAUSE_MS) this.times = [];
      for (let i = 0; i < ticks; i++) this.times.push(now);
      if (this.times.length > MEASURE + 1) this.times.splice(0, this.times.length - MEASURE - 1);
      const span = this.times[this.times.length - 1] - this.times[0];
      if (this.times.length > 1 && span > 0) this.gap = span / (this.times.length - 1);
      this.count += ticks;
      this.lastTickAt = now;
      this.now = now;
      // (after a play out the ticks go on from where the time is: it never goes back)
      if (this.count + this.ahead < before) this.ahead = before - this.count;
      return;
    }
    if (now > this.now) this.now = now;
  }

  /** The time in ticks. */
  get time(): number {
    const at = this.count + this.ahead;
    // (a play out without a measured tempo: 120 bpm; without any tick it runs from the first look)
    const gap = this.gap ?? (this.playOut ? PLAY_OUT_GAP : null);
    const from = this.lastTickAt ?? (this.playOut ? this.startAt : null);
    if (from === null || gap === null) return at;
    const part = (this.now - from) / gap;
    if (this.playOut && (part > 1.5 || this.lastTickAt === null)) return at + part;
    return at + Math.min(0.999, Math.max(0, part));
  }

  /** The ticks since the last `take` (0 the first time): what a module that counts the time moves by. */
  take(): number {
    const t = this.time;
    const d = this.takenAt === null ? 0 : Math.max(0, t - this.takenAt);
    this.takenAt = t;
    return d;
  }

  /** The time of an event in this evaluation: the last tick when it came less than half a tick ago (a note right after its clock, in a pass of its own, is on that tick). */
  get eventTime(): number {
    const t = this.time;
    const at = Math.floor(t + 1e-9);
    return t - at < 0.5 ? Math.min(t, at) : t;
  }

  /** An event starts something now: the ticks from its time to now (what it has moved already); the next `take` counts from now. */
  start(): number {
    const t = this.time;
    this.takenAt = t;
    return Math.max(0, t - this.eventTime);
  }

  /** The tempo the ticks give (bpm; null before two ticks). */
  get tempo(): number | null {
    return this.gap === null ? null : 2500 / this.gap;
  }

  /** As new: nothing counted, no tempo. */
  clear(): void {
    this.count = 0;
    this.lastTickAt = null;
    this.gap = null;
    this.times = [];
    this.ahead = 0;
    this.now = 0;
    this.startAt = null;
    this.takenAt = null;
  }
}
