// index: its code in the live path. Every channel gives the voice `index` of its own list; an index past the voices of a list gives 0.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import type { LiveNode } from "../../platform/live.ts";
import type { Signal } from "../../platform/signal.ts";

/** The voice `i` of a list: the element, or 0 when the list has no such voice (an index past its voices, or no list at all). */
export const voiceAt = (list: Signal | null, i: number): number => (list !== null && i >= 0 && Number.isInteger(i) && i < list.length ? list[i] : 0);

export function indexNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const index = Math.round(liveKnob(c, at, "index", ctx));
      for (const s of m.inputs) {
        const j = /^in (\d+)$/.exec(s.name);
        if (!j) continue;
        // nothing is connected: nothing goes out of that channel (an empty out slot would say the same, and a cable to it reads it as empty)
        const list = liveSlot(c, at, s.name, ctx);
        if (list === null) continue;
        write(`out ${j[1]}`, [voiceAt(list, index)]);
      }
    },
  };
}
