// quantizer: its state over time: what it gave out for each voice, which lasts while the pitch and the seed on that voice stay the same. The live path (platform/live.ts) owns one for each Quantizer.

import type { StageRuntime } from "../../platform/live.ts";

export class QuantizerRuntime implements StageRuntime {
  /** for each voice that is on: what came in (note) and the pitch that went out */
  readonly voices = new Map<number, { in: number; out: number }>();

  /** The voices for the display: the pitch in and the pitch out of each. */
  view(): { in: number; out: number }[] {
    return [...this.voices.values()].map((v) => ({ in: v.in, out: v.out }));
  }

  up(): void {
    this.voices.clear();
  }
}
