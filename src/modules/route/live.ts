// route: what it does. The knob `select` (0 to the number of outputs less one; connectable) says which output the input goes to: that output is the whole list of voices of the input, every other output is an
// empty list (so a note on the output that is left ends there).

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import { liveWay } from "../ways.ts";
import { routeOutputs, selectedOutput } from "./ops.ts";

export function routeNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = liveWay(ctx, m.id);
      const value = liveKnob(c, at, "select", ctx);
      if (rt) rt.selected = Math.round(value);
      const chosen = selectedOutput(m, value);
      const input = liveSlot(c, at, "in", ctx) ?? [];
      for (const name of routeOutputs(m)) write(name, name === chosen ? [...input] : []);
    },
  };
}
