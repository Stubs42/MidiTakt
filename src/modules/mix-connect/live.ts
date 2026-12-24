// mix connect: what it does. It reads the gate, volume and pan at its channel of the Mix lists and applies the gate to every hit of the Track: a mute or a solo releases the notes that sound,
// and a note held through a mute stays silent until the next hit. Pitch and velocity pass through.

import { SIGNAL_HALF, noteOf } from "../../platform/signal.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { follow, liveKnob, liveSlot, resolve } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";

class MixConnectRuntime implements StageRuntime {
  mutedNotes: (number | undefined)[] = [];
  private source = "";

  sync(source: string): void {
    if (source !== this.source) {
      this.up();
      this.source = source;
    }
  }

  up(): void { this.mutedNotes = []; }
}

export function mixConnectNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const source = JSON.stringify(["gate", "pitch"].map((name) => {
    const slot = m.inputs.find((input) => input.name === name);
    return slot ? follow(c, resolve(c, at, name, slot.conn)) : null;
  }));

  return {
    id: m.id,
    eval(ctx, write) {
      const runtime = ctx.runtime?.(m.id, () => new MixConnectRuntime());
      runtime?.sync(source);
      const mutedNotes = runtime?.mutedNotes ?? [];
      const channel = Math.round(liveKnob(c, at, "channel", ctx));
      const mixerGates = liveSlot(c, at, "gates", ctx);
      const audible = mixerGates === null || (mixerGates[channel] ?? 0) >= SIGNAL_HALF;
      const gates = liveSlot(c, at, "gate", ctx) ?? [];
      const pitch = liveSlot(c, at, "pitch", ctx);
      mutedNotes.length = gates.length;
      write("gate", gates.map((gate, voice) => {
        if (gate < SIGNAL_HALF) {
          mutedNotes[voice] = undefined;
          return gate;
        }
        const note = noteOf(pitch?.[voice] ?? pitch?.at(-1) ?? 0);
        // A hit present during a mute stays down until the voice plays a different note or goes low.
        if (!audible) {
          mutedNotes[voice] = note;
          return 0;
        }
        if (mutedNotes[voice] === note) return 0;
        mutedNotes[voice] = undefined;
        return gate;
      }));
      const volume = liveSlot(c, at, "volumes", ctx)?.[channel];
      const pan = liveSlot(c, at, "pans", ctx)?.[channel];
      write("volume", volume === undefined ? [] : [volume]);
      write("pan", pan === undefined ? [] : [pan]);
    },
  };
}
