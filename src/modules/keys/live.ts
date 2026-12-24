// keys: what it does. The keys that are down on the screen and the notes that come in on `pitch`, `gate` and `velocity` (a voice with a high gate) are the voices, lowest
// key first, each with its velocity and the gate high (a key down on the screen keeps its own velocity); a key that goes up is gone from the lists. The page is shown the notes that come in.

import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_MAX, from7 } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { NotesInRuntime, notesIn } from "../notesin.ts";
import { keysDown } from "./ops.ts";

export function keysNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new NotesInRuntime());
      const incoming = notesIn(c, mi, ctx);
      rt?.show(incoming.map(([n]) => n));
      const all = keysDown(m);
      for (const [n, v] of incoming) if (!all.has(n)) all.set(n, v);
      const down = [...all].sort((a, b) => a[0] - b[0]);
      write("gate", down.map(() => SIGNAL_MAX));
      write("pitch", down.map(([note]) => from7(note)));
      write("velocity", down.map(([, vel]) => from7(vel)));
    },
  };
}
