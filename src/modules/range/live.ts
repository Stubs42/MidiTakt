// range: what it does with the signals of the note buses.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { noteOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

/** Range: the pitch and the velocity pass; the gate of a voice whose pitch is outside the two knobs (whichever is the lower) goes to 0. */
export function rangeNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const gate = liveSlot(c, mi, "gate", ctx) ?? [];
      const pitch = liveSlot(c, mi, "pitch", ctx) ?? [];
      const velocity = liveSlot(c, mi, "velocity", ctx) ?? [];
      const a = Math.round(liveKnob(c, mi, "lo", ctx));
      const b = Math.round(liveKnob(c, mi, "hi", ctx));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      write("pitch", pitch);
      write("velocity", velocity);
      write("gate", gate.map((g, i) => { const n = noteOf(pitch[i] ?? pitch[0] ?? 0); return n >= lo && n <= hi ? g : 0; }));
    },
  };
}
