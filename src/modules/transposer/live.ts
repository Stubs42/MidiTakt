// transposer: what it does with the pitch signal.

import type { StageRuntime } from "../../platform/live.ts";
import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_HALF, noteOf, pitchOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { cMajorDegrees, classesOf, matchingDegrees, rootOf, transpose } from "./core.ts";

/** The shift of the pitch methods stays while no control pitch is held. */
class TransposerRuntime implements StageRuntime {
  shift = 0;
  up(): void {
    this.shift = 0;
  }
}

/**
 * The Transposer moves every pitch (the notes stay between 0 and 127: a result outside moves back by whole octaves). The methods: semitones (plain), in scale (by semitones, then down into the
 * scale), degrees (along the notes of the scale), pitch C major and pitch matching (the shift in degrees comes from the control pitch on `transpose`). A voice with a gate that is low is left alone.
 */
export function transposerNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new TransposerRuntime());
      const method = Math.max(0, Math.min(4, m.choices?.find((x) => x.id === "method")?.value ?? 0));
      const scale = (liveSlot(c, mi, "scale", ctx) ?? []).map(noteOf);
      const pcs = classesOf(scale);
      let amount = Math.round(liveKnob(c, mi, "steps", ctx));
      if (method >= 3) {
        const control = (liveSlot(c, mi, "transpose", ctx) ?? []).map(noteOf);
        if (control.length > 0) {
          const low = Math.min(...control);
          // the root: the lowest pitch of `root` when one is held there, else the lowest pitch of the scale
          const rootIn = (liveSlot(c, mi, "root", ctx) ?? []).map(noteOf);
          const source = rootIn.length > 0 ? rootIn : scale;
          const root = rootOf(source);
          // zero: the root in the octave from C4 up, or (menu: "zero follows the octave of the root") the root note itself
          const follow = (m.choices?.find((x) => x.id === "zero")?.value ?? 0) === 1 && source.length > 0;
          const zero = follow ? Math.min(...source) : 60 + root;
          if (rt) rt.shift = method === 3 ? cMajorDegrees(low) : matchingDegrees(pcs, root, low, zero);
        }
        amount = rt?.shift ?? 0;
      }
      const gate = liveSlot(c, mi, "gate", ctx);
      // (the bus written in place, in a list of the output's own: stage 2a)
      const out = write.buffer("pitch", liveSlot(c, mi, "pitch", ctx));
      for (let i = 0; i < out.length; i++) {
        if (gate !== null && (gate[i] ?? gate[0] ?? 0) < SIGNAL_HALF) continue;
        out[i] = pitchOf(transpose(method, pcs, noteOf(out[i]), amount));
      }
      write("pitch", out);
    },
  };
}
