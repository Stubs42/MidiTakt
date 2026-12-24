// gate: its state over time: a voice for each value of its input, open for a length, and the rise of its trigger. Kept by the live path like the state of any module.

import { Rise } from "../../platform/rise.ts";
import type { StageRuntime } from "../../platform/live.ts";
import { preValue } from "../drums/tables.ts";

/** The state of one voice of a Gate. */
export interface GateVoice {
  high: boolean;
  until: number;
  /** whether its value passed the threshold the last time it was looked at (null: nothing to look at, which is low; undefined: not looked at yet, the first look only notes) */
  passing: boolean | null | undefined;
  reopen: boolean;
  /** the velocity of the gate: sampled when it rises and held */
  velocity: number;
  /** the random decision of its latest hit, the `pre` output */
  pre: number;
}

export class GateRuntime implements StageRuntime {
  voices: GateVoice[] = [];
  readonly rise = new Rise();
  /** the Gate was evaluated once: a voice that comes later (a key, a second key of a chord) was low before it */
  looked = false;

  /** The voices, one for each value of the input (a voice that is not there any more is gone). */
  sized(n: number): GateVoice[] {
    const gs = this.voices;
    while (gs.length < n) gs.push({ high: false, until: 0, passing: this.looked ? null : undefined, reopen: false, velocity: 0, pre: preValue(null) });
    if (gs.length > n) gs.length = n;
    return gs;
  }

  /** The next moment the Gate needs an evaluation by the time alone: the end of a gate that is open, at once for a gate that opens again. */
  dueAfter(_t: number): number | undefined {
    let due: number | undefined;
    for (const g of this.voices) {
      const at = g.reopen ? -Infinity : g.high ? g.until : undefined;
      if (at !== undefined && (due === undefined || at < due)) due = at;
    }
    return due;
  }

  // (a stop, a panic or another route leaves the gates as they are: they end by their length)
  up(): void {}
}
