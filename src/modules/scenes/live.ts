// scenes: what it does in the live path: it makes no signal; it reads its inputs and tells the page what they say: the number on `scene` (1..), and how many times `apply` has risen.

import { liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF } from "../../platform/signal.ts";
import { MAX_SCENES } from "../../ui/scenes.ts";
import type { Chain } from "../types.ts";

/** What the page reads: the scene that the cable selects (1.., null: the slot is not connected) and the number of rises of `apply` so far. */
export interface ScenesViewState {
  scene: number | null;
  applies: number;
}

export class ScenesRuntime implements StageRuntime {
  shown: ScenesViewState = { scene: null, applies: 0 };
  applies = 0;
  high = false;
  view(): ScenesViewState {
    return this.shown;
  }
  up(): void {
    this.shown = { scene: null, applies: 0 };
    this.applies = 0;
    this.high = false;
  }
}

export function scenesNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx) => {
      const rt = ctx.runtime?.(m.id, () => new ScenesRuntime());
      if (!rt) return;
      const sc = liveSlot(c, at, "scene", ctx);
      const scene = sc !== null && sc.length > 0 ? Math.max(1, Math.min(MAX_SCENES, Math.round(sc[0]))) : null;
      // a rise on `apply` (a pulse, a gate, a value that goes high) counts once
      const ap = liveSlot(c, at, "apply", ctx);
      const high = ap !== null && ap.length > 0 && ap[0] >= SIGNAL_HALF;
      if (high && !rt.high) rt.applies++;
      rt.high = high;
      rt.shown = { scene, applies: rt.applies };
    },
  };
}
