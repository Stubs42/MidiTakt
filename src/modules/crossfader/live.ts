// crossfader: what it does in the live path: its position goes out as a value (the page reads it to morph the knobs of the scenes), and it shows where it is.

import { liveKnob } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import type { Chain } from "../types.ts";

/** What the page may show: the position now (0..16383) and the numbers of the scenes at the ends (1..), with a cable too. */
export interface CrossfaderViewState {
  position: number;
  a: number;
  b: number;
}

export class CrossfaderRuntime implements StageRuntime {
  shown: CrossfaderViewState = { position: 0, a: 1, b: 2 };
  view(): CrossfaderViewState {
    return this.shown;
  }
  up(): void {
    this.shown = { position: 0, a: 1, b: 2 };
  }
}

export function crossfaderNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const position = Math.max(0, Math.min(16383, Math.round(liveKnob(c, at, "position", ctx))));
      write("position", [position]);
      const rt = ctx.runtime?.(m.id, () => new CrossfaderRuntime());
      if (rt) rt.shown = { position, a: Math.round(liveKnob(c, at, "a", ctx)), b: Math.round(liveKnob(c, at, "b", ctx)) };
    },
  };
}
