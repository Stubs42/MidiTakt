// bass: what it does. Without a gate (its input not connected) the output is one pitch: the lowest of all the voices that come in. With a gate only the voices whose gate is high
// (50 % or more; a gate list shorter than the pitches repeats its last value) count: the lowest of them goes out with one gate, high; with none high the gate is low and the pitch stays the
// one it was (the note that ends is the note that began). A change of the lowest voice while a gate is high changes the pitch without a new gate (legato). `velocity` gives the velocity of the voice
// that goes out (a list shorter than the pitches repeats its last value), held with the pitch.

import { liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX } from "../../platform/signal.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

/** The pitch and the velocity that went out last: kept while no gate is high. */
export class BassRuntime implements StageRuntime {
  last: number | null = null;
  lastVelocity: number | null = null;
  up(): void {
    this.last = null;
    this.lastVelocity = null;
  }
}

/** The voice with the lowest pitch among those whose gate is high (all of them without a gate), or -1 when there is none (the first of two equal ones). */
export function lowestVoice(pitch: Signal, gate: Signal | null): number {
  let at = -1;
  pitch.forEach((p, i) => {
    if (gate !== null && (gate.length === 0 || (gate[Math.min(i, gate.length - 1)] ?? 0) < SIGNAL_HALF)) return;
    if (at < 0 || p < pitch[at]) at = i;
  });
  return at;
}

/** The lowest pitch of the voices whose gate is high (all of them without a gate), or null when there is none. */
export function lowest(pitch: Signal, gate: Signal | null): number | null {
  const at = lowestVoice(pitch, gate);
  return at < 0 ? null : pitch[at];
}

/** The value of a list for voice `i` (a shorter list repeats its last value), or null for an empty one. */
const voiceOf = (s: Signal, i: number): number | null => (s.length === 0 ? null : s[Math.min(i, s.length - 1)]);

export function bassNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const pitch = liveSlot(c, at, "pitch", ctx);
      // (nothing connected: nothing comes out)
      if (!pitch) return;
      const gate = liveSlot(c, at, "gate", ctx);
      const velocity = liveSlot(c, at, "velocity", ctx);
      const rt = ctx.runtime?.(m.id, () => new BassRuntime());
      const voice = lowestVoice(pitch, gate);
      const low = voice < 0 ? null : pitch[voice];
      const vel = voice < 0 || !velocity ? null : voiceOf(velocity, voice);
      if (gate === null) {
        write("pitch", low === null ? [] : [low]);
        if (velocity) write("velocity", vel === null ? [] : [vel]);
        return;
      }
      if (low !== null && rt) {
        rt.last = low;
        rt.lastVelocity = vel;
      }
      const held = low ?? rt?.last ?? null;
      write("pitch", held === null ? [] : [held]);
      write("gate", [low !== null ? SIGNAL_MAX : 0]);
      if (velocity) {
        const v = low !== null ? vel : rt?.lastVelocity ?? null;
        write("velocity", v === null ? [] : [v]);
      }
    },
  };
}
