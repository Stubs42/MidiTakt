// clock: the state of a Clock module over time. Pure: no browser. It takes the clock and transport messages of its device, or makes ticks from a tempo, and
// keeps what the outputs of the module say in the evaluation that is running: the ticks of this evaluation (a list), the pulses of start, stop and continue.

import { clockTempo, describeClock, MidiClock } from "../../platform/clock.ts";
import type { LiveListener, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import { Elapsed, firstAfter } from "../../platform/elapsed.ts";

/** The longest tempo that a 14 bit value stands for (16383 is this many bpm). */
export const BPM_MAX = 300;

/** Where `position` begins again: 168 bars of 96 ticks (21 groups of 8 bars), the most whole 8-bar groups below 16384 (a cue can wait for a bar, 2, 4 or 8 bars). */
export const POSITION_WRAP = 16128;

/** The tempo (bpm) that a cable on a `bpm` input gives: null when nothing is connected, 0 when the cable has no good value yet (the module keeps the last good one), else 20..300. */
export function bpmOfSignal(s: readonly number[] | null): number | null {
  if (s === null) return null;
  const v = s[0] ?? 0;
  return v > 0 ? Math.max(20, Math.min(BPM_MAX, (v / 16383) * BPM_MAX)) : 0;
}

/** What a Clock on a port listens to (channel 0: the system messages only); `internal`: no device, the tempo of its own. */
export interface ClockListener extends LiveListener {
  internal: boolean;
  /** a ticking clock is taken as running after a reload (for the development) */
  assume: boolean;
}

/** What the page shows of a Clock module (its view): the tempo, the transport, the ticks so far, and the text of the header and the module. */
export interface ClockView {
  bpm: number;
  running: boolean;
  internal: boolean;
  ticks: number;
  /** "120.0 bpm · running", "no clock" */
  text: string;
  /** the tempo as the header shows it: "120.0", "…" while a device clock is measured, null when no device clock comes */
  tempo: string | null;
}

/** The event outputs of one pass (see `ClockRuntime.events`). */
export interface ClockEvents {
  clock: number[];
  start: number[];
  stop: number[];
  cont: number[];
}

export class ClockRuntime implements StageRuntime {
  /** the clock and transport of the device (the same class the header used) */
  readonly mc = new MidiClock();
  /** the ticks of this evaluation, and the pulses of the transport: cleared by `endFrame` when the pass over all Tracks is over */
  ticks = 0;
  start = false;
  stop = false;
  cont = false;
  /** the transport of an internal clock, or of a device clock that runs by itself (a stopped or missing device with *run*) */
  private fraction = 0;
  /** the time since the last timed evaluation; an internal clock that is stopped rests (PASSES step 4) */
  private readonly time = new Elapsed();
  /** the time of the last timed evaluation (the next tick of an internal clock is worked out from it) */
  private timerAt = 0;
  /** the transport of the internal clock (the button of the module); a start or a stop of it is a pulse like the one of a device */
  playing = true;
  private playSeen = false;
  /** the last tempo that was known (bpm) */
  bpm = 120;
  /** the ticks an internal clock made since its start (held while it is stopped) */
  private ownTicks = 0;

  /** whether the clock is the internal one (the node says so at every evaluation) */
  internal = false;
  /** the time (ms) of the last evaluation or message: the view says "no clock" by it */
  private nowMs = 0;
  /** the lists of the event outputs in this pass: the same list while nothing new came (MIDI out sends a list once), new when a tick or a pulse came */
  private lists: ClockEvents = { clock: [], start: [], stop: [], cont: [] };

  /** A system message of the port (the listener has channel 0): the clock and the transport. An internal clock takes none. */
  midi(bytes: readonly number[], listener: LiveListener, atMs?: number): boolean {
    const l = listener as ClockListener;
    if (l.internal) return false;
    const at = atMs ?? this.nowMs;
    if (at > this.nowMs) this.nowMs = at;
    this.feed(bytes, at, l.assume);
    return false;
  }

  /** The time of an evaluation (the view is worked out by it). */
  at(nowMs: number): void {
    if (nowMs > this.nowMs) this.nowMs = nowMs;
  }

  /** The event outputs of this pass: a value for each tick, a pulse for start, stop, continue. A list is the same list until what it says changes (a list is new in each pass it has values). */
  events(): ClockEvents {
    const l = this.lists;
    if (l.clock.length !== this.ticks) l.clock = new Array<number>(this.ticks).fill(SIGNAL_MAX);
    if (l.start.length !== (this.start ? 1 : 0)) l.start = this.start ? [SIGNAL_MAX] : [];
    if (l.stop.length !== (this.stop ? 1 : 0)) l.stop = this.stop ? [SIGNAL_MAX] : [];
    if (l.cont.length !== (this.cont ? 1 : 0)) l.cont = this.cont ? [SIGNAL_MAX] : [];
    return l;
  }

  view(): ClockView {
    const text = this.internal ? `${this.bpm.toFixed(1)} bpm · ${this.playing ? "running" : "stopped"}` : describeClock(this.mc, this.nowMs);
    const tempo = this.internal ? this.bpm.toFixed(1) : clockTempo(this.mc, this.nowMs);
    return { bpm: this.bpm, running: this.running(this.internal, this.nowMs), internal: this.internal, ticks: this.mc.ticks, text, tempo };
  }

  /**
   * An internal clock that runs: the moment of its next tick (`timer` counts a tick that a float rest leaves a hair short); a device clock: the moment its view says "no clock" (its ticks come as
   * messages, which wake its Track by themselves).
   */
  dueAfter(t: number): number | undefined {
    if (!this.internal) return firstAfter(t, [this.mc.aliveUntil()]);
    if (!this.playing) return undefined;
    return this.timerAt + ((1 - this.fraction) * 60000) / (this.bpm * 24);
  }

  /** Panic, another route: the clock keeps its transport and its tempo (it is the device's, or the button's). */
  up(): void {}

  /** One message of the device: the clock and the transport. */
  feed(bytes: ArrayLike<number>, at: number, assume: boolean): void {
    this.mc.assumeRunning = assume;
    const ev = this.mc.feed(bytes, at);
    if (!ev) return;
    // the tempo that is given out changes when it has been measured over a few ticks since the clock began: a start or a pause does not make it fall
    const b = this.mc.settledBpm;
    if (b !== null) this.bpm = b;
    if (ev.kind === "tick") {
      if (this.mc.running) this.ticks++;
    } else if (ev.kind === "start") this.start = true;
    else if (ev.kind === "continue") this.cont = true;
    else if (ev.kind === "stop") this.stop = true;
  }

  /** Whether the transport runs: the device says so (and its clock is there), or the internal clock is on. */
  running(internal: boolean, nowMs: number): boolean {
    // the transport as the device announced it (a clock that has gone is noticed by the timer: it makes the ticks itself when asked to)
    void nowMs;
    return internal ? this.playing : this.mc.running;
  }

  /** Time has passed (the timer): an internal clock that is running makes the ticks of its tempo; a device clock makes none by itself. A pause of more than a second (a throttled timer) counts as one second. */
  timer(nowMs: number, internal: boolean, tempo: number, stepBefore?: number): void {
    // (a clock that ran rested between its ticks: the steps it skipped ran at the tempo it had — a change of the tempo wakes its Track, so only the last step has the new one)
    const ran = !this.time.resting;
    const dt = this.time.take(nowMs, stepBefore, 1000);
    const skipped = ran && stepBefore !== undefined ? Math.max(0, Math.min(dt, stepBefore - this.timerAt)) : 0;
    this.timerAt = nowMs;
    this.time.resting = !internal || !this.playing;
    if (!internal || !this.playing) {
      this.fraction = 0;
      return;
    }
    const bpm = Math.max(20, Math.min(BPM_MAX, tempo));
    this.fraction += ((skipped * this.bpm + (dt - skipped) * bpm) * 24) / 60000;
    this.bpm = bpm;
    // (a tick that falls on a pass is at that pass: a sum of the parts of a beat that comes to 0.99999… is a whole one, PASSES step 5, stage 3)
    const whole = Math.floor(this.fraction + 1e-6);
    this.fraction = Math.max(0, this.fraction - whole);
    this.ticks += whole;
    this.ownTicks += whole;
  }

  /** The ticks since the start (a device: its start and song position; the internal clock: its own count), from 0 again every POSITION_WRAP. */
  position(internal: boolean): number {
    return (internal ? this.ownTicks : this.mc.ticks) % POSITION_WRAP;
  }

  /** The button of an internal clock: a change of it makes the start or the stop pulse (not the first look at it). */
  transport(on: boolean): void {
    this.mc.forgetTransport();
    if (this.playSeen && on !== this.playing) {
      if (on) {
        this.start = true;
        this.ownTicks = 0;
      } else this.stop = true;
    }
    this.playing = on;
    this.playSeen = true;
  }

  /** The pass over the Tracks is over: the ticks and the pulses are gone; true: there were some. */
  endFrame(): boolean {
    const had = this.ticks > 0 || this.start || this.stop || this.cont;
    this.ticks = 0;
    this.start = false;
    this.stop = false;
    this.cont = false;
    this.lists = { clock: [], start: [], stop: [], cont: [] };
    return had;
  }
}
