// scale: the keys that are down, as signals: `gate` and `pitch` are the keys, lowest first, the gate high; a key that is up is gone from the lists; `velocity` is 100 for
// a key down on the screen and the velocity of the note that holds it down from the inputs; `weights` is the weight of each (paired by index; the output is there while the weights are on). A note that
// comes in on `pitch`, `gate` and `velocity` (a voice with a high gate) is the key of its name, in the octave of the module. The page is shown those keys.

import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_MAX, from7, pitchOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { NotesInRuntime, notesIn } from "../notesin.ts";
import { scaleOf } from "./pairs.ts";

export function scaleNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new NotesInRuntime());
      const incoming = new Map<number, number>();
      for (const [n, v] of notesIn(c, at, ctx)) if (!incoming.has(n % 12)) incoming.set(n % 12, v);
      rt?.show(incoming.keys());
      const s = scaleOf(m, incoming);
      write("gate", s.pitch.map(() => SIGNAL_MAX));
      write("pitch", s.pitch.map(pitchOf));
      write("velocity", s.velocity.map(from7));
      write("weights", s.weight.map(from7));
    },
  };
}
