// slew: the core (pure). The output follows the input, but not faster than set: in time mode every change takes the time (a straight line from where the output is to where the input is), in
// rate mode it moves at most so many 7-bit steps a second (or a quarter note with a tempo). 0 is no slew in both modes.

import { SIGNAL_MAX } from "../../platform/signal.ts";
import { Elapsed } from "../../platform/elapsed.ts";

/** How a Slew moves now: time mode, the time of a change; rate mode, the most it may move in a unit of time (14 bit). The time is in ms, or in ticks of its clock when synced. 0: no slew. */
export interface SlewSettings {
  mode: "time" | "rate";
  ms: number;
  perMs: number;
}

/** The settings from the knob (time: ms, or synced 1/1024 of a whole note; rate: 7-bit steps a second, or synced a quarter note); synced the time is in ticks (a quarter note is 24). */
export function slewSettings(mode: "time" | "rate", knob: number, synced: boolean): SlewSettings {
  const k = Math.max(0, knob);
  if (mode === "time") return { mode, ms: synced ? (k / 1024) * 4 * 24 : k, perMs: 0 };
  // 7-bit steps in 14 bit: 128 each (the top of 127 steps is 16256, the most a 7-bit value comes to)
  return { mode, ms: 0, perMs: (k * ((SIGNAL_MAX + 1) / 128)) / (synced ? 24 : 1000) };
}

/** One voice of a Slew: where its output is, and in time mode the line it is on. */
export class SlewVoice {
  private at: number | null = null;
  private target = 0;
  private from = 0;
  private since = 0;
  /** the time since its last step (rate mode); a voice at its input rests (PASSES step 4) */
  private readonly time = new Elapsed();

  /** The output is not at the input yet: the voice needs time. */
  get moving(): boolean {
    return !this.time.resting;
  }

  /** The output for the input `input` at the time `now` (ms; `stepBefore`: the timer step before it, see Elapsed). A new voice starts at its input. */
  step(input: number, now: number, s: SlewSettings, stepBefore?: number): number {
    const dt = this.time.take(now, stepBefore, Infinity);
    const out = this.move(input, now, s, dt);
    this.time.resting = this.at === input;
    return out;
  }

  private move(input: number, now: number, s: SlewSettings, dt: number): number {
    if (this.at === null || (s.mode === "time" ? s.ms <= 0 : s.perMs <= 0)) {
      this.at = input;
      this.target = input;
      this.from = input;
      this.since = now;
      return Math.round(input);
    }
    if (s.mode === "time") {
      if (input !== this.target) {
        this.from = this.at;
        this.target = input;
        this.since = now;
      }
      const t = Math.min(1, Math.max(0, (now - this.since) / s.ms));
      this.at = this.from + (this.target - this.from) * t;
    } else {
      this.target = input;
      const most = s.perMs * dt;
      const d = input - this.at;
      this.at = Math.abs(d) <= most ? input : this.at + Math.sign(d) * most;
      // (a change of mode to time goes on from here)
      this.from = this.at;
      this.since = now;
    }
    return Math.round(this.at);
  }
}
