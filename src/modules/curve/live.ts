// curve: what it does in the live path: every value on its input through the curve, in its place in the list, and the curve that is in use (which a
// cable may be turning) for the display.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { CURVE_DEF, curveValue } from "./core.ts";

/** What the page may show: the curve that is in use now (0..100 %), also when a cable turns the knob. */
export interface CurveViewState {
  percent: number;
}

export class CurveRuntime implements StageRuntime {
  shown: CurveViewState = { percent: CURVE_DEF };
  view(): CurveViewState {
    return this.shown;
  }
  up(): void {
    this.shown = { percent: CURVE_DEF };
  }
}

export function curveNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const percent = liveKnob(c, at, "curve", ctx);
      const input = liveSlot(c, at, "in", ctx);
      // nothing connected: nothing comes out (as on an Attenuator)
      if (input) write("out", input.map((v) => Math.round(SIGNAL_MAX * curveValue(v / SIGNAL_MAX, percent))));
      const rt = ctx.runtime?.(m.id, () => new CurveRuntime());
      if (rt) rt.shown = { percent };
    },
  };
}
