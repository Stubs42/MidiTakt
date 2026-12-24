// The one MIDI clock of the app: 24 ticks per quarter note, start / continue / stop and
// song position from the clock device. Pure: feed it the messages, read the state.

/** MIDI clock ticks per quarter note, and per 16th (the grid unit of the app) */
export const TICKS_PER_QUARTER = 24;
export const TICKS_PER_STEP = 6;

export type ClockEvent =
  | { kind: "tick"; ticks: number; at: number }
  | { kind: "start" | "continue" | "stop" | "position"; ticks: number; at: number };

/** The tempo is the mean over this many tick intervals (four quarter notes), so jitter of single ticks does not show */
const WINDOW = TICKS_PER_QUARTER * 4;
/** the tempo shown only changes when it moved by at least this much (bpm) */
const SHOWN_STEP = 0.3;
/** no tick for this long (ms): the clock is gone */
const ALIVE_MS = 600;
/** the tempo that the Clock module gives out and the header shows is only taken up when this many tick intervals have been heard since the clock began (a start, or ticks after a pause): a half beat */
const SETTLE_INTERVALS = 12;

export class MidiClock {
  /** the transport state the clock device announced */
  running = false;
  /**
   * While developing (the page is reloaded all the time): ticks that arrive before any start, continue or stop since the page was loaded mean that the
   * sequencer is running (the start was missed by the reload). A real stop or start after it is followed as usual.
   */
  assumeRunning = false;
  private transportSeen = false;
  /** The device clock is not in use (the module runs its own): when it is used again it is stopped until its start, whatever ticks arrive. */
  forgetTransport(): void {
    this.transportSeen = true;
    this.running = false;
  }
  /** ticks since the start (or the song position), the tick that comes next */
  ticks = 0;
  private last: number | null = null;
  private intervals: number[] = [];
  /** the next tick is the first of a new run (after a start or a pause): it has no interval to the one before */
  private firstTick = true;

  /** Feed one incoming message (only the clock and transport messages count; returns what happened). */
  feed(bytes: ArrayLike<number>, at: number): ClockEvent | null {
    switch (bytes[0]) {
      case 0xf8: {
        // the first tick after a pause (the clock was gone, or stopped) has no interval to the one before it: the pause is not a tempo
        if (this.last !== null && at - this.last > ALIVE_MS) this.beginTempo();
        if (this.last !== null && !this.firstTick) {
          this.intervals.push(at - this.last);
          if (this.intervals.length > WINDOW) this.intervals.shift();
        }
        this.last = at;
        this.firstTick = false;
        if (!this.running && this.assumeRunning && !this.transportSeen) this.running = true;
        if (!this.running) return { kind: "tick", ticks: this.ticks, at };
        return { kind: "tick", ticks: this.ticks++, at };
      }
      case 0xfa:
        this.transportSeen = true;
        this.running = true;
        this.ticks = 0;
        this.beginTempo();
        return { kind: "start", ticks: 0, at };
      case 0xfb:
        this.transportSeen = true;
        this.running = true;
        this.beginTempo();
        return { kind: "continue", ticks: this.ticks, at };
      case 0xfc:
        this.transportSeen = true;
        this.running = false;
        return { kind: "stop", ticks: this.ticks, at };
      case 0xf2: {
        if (bytes.length < 3 || bytes[1] > 0x7f || bytes[2] > 0x7f) return null;
        // the song position counts MIDI beats, a 16th each
        this.ticks = ((bytes[2] << 7) | bytes[1]) * TICKS_PER_STEP;
        return { kind: "position", ticks: this.ticks, at };
      }
      default:
        return null;
    }
  }

  /** A start (or a continue): the intervals of the ticks before it say nothing about the tempo now, the tempo is measured again from the first ticks. */
  private beginTempo(): void {
    this.intervals = [];
    this.firstTick = true;
  }

  /** The moment the clock is taken as gone if no tick comes before it (null: none came). */
  aliveUntil(): number | null {
    return this.last === null ? null : this.last + ALIVE_MS;
  }

  /** Is a clock arriving (a tick within the last moments)? */
  alive(now: number): boolean {
    return this.last !== null && now - this.last < ALIVE_MS;
  }

  /** The tempo in bpm from the recent tick intervals, null before two ticks. */
  get bpm(): number | null {
    if (this.intervals.length === 0) return null;
    const mean = this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length;
    return mean > 0 ? 60000 / (mean * TICKS_PER_QUARTER) : null;
  }

  /** The tempo once it has been measured over a few ticks since the clock began (a start, ticks after a pause): null before. The tempo that was there before stays what it was until then. */
  get settledBpm(): number | null {
    return this.intervals.length >= SETTLE_INTERVALS ? this.bpm : null;
  }

  private shown: number | null = null;

  /** The tempo for the display: rounded to 0.1 and only changed when it really moved, so it does not flicker. */
  get displayBpm(): number | null {
    const b = this.settledBpm ?? (this.shown === null ? this.bpm : null);
    if (b === null) return this.shown;
    if (this.shown === null || Math.abs(b - this.shown) >= SHOWN_STEP) this.shown = Math.round(b * 10) / 10;
    return this.shown;
  }

  /** Where the clock is: bar (4 beats), beat and 16th step, all counted from 1. */
  get position(): { bar: number; beat: number; step: number } {
    return {
      bar: Math.floor(this.ticks / (TICKS_PER_QUARTER * 4)) + 1,
      beat: (Math.floor(this.ticks / TICKS_PER_QUARTER) % 4) + 1,
      step: (Math.floor(this.ticks / TICKS_PER_STEP) % 4) + 1,
    };
  }

  /** The clock has gone: forget the tempo (the transport state stays until a stop arrives). */
  reset(): void {
    this.last = null;
    this.intervals = [];
    this.firstTick = true;
    this.shown = null;
  }
}

/** A short text for the top bar and the clock module: "120.0 bpm · running" (no position: it only counts the time since the start). */
/** The tempo of a MIDI clock as the header shows it: "120.0", "…" while it is measured, null when no clock comes. */
export function clockTempo(c: MidiClock, now: number): string | null {
  if (!c.alive(now)) return null;
  const bpm = c.displayBpm;
  return bpm === null ? "…" : bpm.toFixed(1);
}

export function describeClock(c: MidiClock, now: number): string {
  if (!c.alive(now)) return "no clock";
  const bpm = c.displayBpm;
  return `${bpm === null ? "…" : bpm.toFixed(1)} bpm · ${c.running ? "running" : "stopped"}`;
}
