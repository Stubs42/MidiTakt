// select: what it does. The knob `select` (0 to the number of inputs less one; connectable) says which input goes out: the output is the whole list of voices of that input, so a scale, a chord, a note bus or a value
// goes through as it is. An input that is not connected is an empty list.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import { liveWay } from "../ways.ts";
import { selectedInput } from "./ops.ts";

export function selectNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = liveWay(ctx, m.id);
      const value = liveKnob(c, at, "select", ctx);
      if (rt) rt.selected = Math.round(value);
      const name = selectedInput(m, value);
      write("out", [...((name !== null ? liveSlot(c, at, name, ctx) : null) ?? [])]);
    },
  };
}
