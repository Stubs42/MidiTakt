// oct: what it does in the live path: every pitch of the bus moves by the octaves of the knob.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { noteOf, pitchOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { shiftOctaves } from "./core.ts";

export function octNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const octaves = Math.round(liveKnob(c, at, "octave", ctx));
      const out = write.buffer("pitch", liveSlot(c, at, "pitch", ctx));
      for (let i = 0; i < out.length; i++) out[i] = pitchOf(shiftOctaves(noteOf(out[i]), octaves));
      write("pitch", out);
    },
  };
}
