// div: what it does in the live path: the clocks of `clk` that go out, the first one after a reset and then every nth.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, ticksOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { divide } from "./core.ts";
import type { DivState } from "./core.ts";

class DivRuntime implements StageRuntime {
  state: DivState = { skip: 0 };
  resetHigh = false;
  up(): void {
    this.state = { skip: 0 };
    this.resetHigh = false;
  }
}

export function divNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new DivRuntime());
      if (!rt) return;
      // a rise on `reset` (a pulse, or a value that goes high) starts again: the next clock goes out
      const r = liveSlot(c, at, "reset", ctx);
      const high = r !== null && r.length > 0 && r[0] >= SIGNAL_HALF;
      const reset = high && !rt.resetHigh;
      rt.resetHigh = high;
      const ticks = ticksOf(liveSlot(c, at, "clk", ctx)) ?? 0;
      const out = divide(rt.state, ticks, Math.round(liveKnob(c, at, "div", ctx)), reset);
      write("clk", new Array<number>(out).fill(SIGNAL_MAX));
    },
  };
}
