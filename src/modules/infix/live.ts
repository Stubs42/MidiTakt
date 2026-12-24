// infix: its code in the live path. The list on `in` with `value` at voice `index`; voices filled up to the index get `fill`.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import type { LiveNode } from "../../platform/live.ts";
import { from7, type Signal } from "../../platform/signal.ts";

/** The list with `value` at voice `index` (filled with `fill` up to it); no value: the list as it is; neither: null. */
export function infixList(list: Signal | null, value: number | null, index: number, fill: number): number[] | null {
  if (value === null) return list === null ? null : [...list];
  const out = list === null ? [] : [...list];
  while (out.length <= index) out.push(fill);
  out[index] = value;
  return out;
}

export function infixNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const index = Math.max(0, Math.round(liveKnob(c, at, "index", ctx)));
      const fill = from7(Math.max(0, Math.min(127, Math.round(liveKnob(c, at, "fill", ctx)))));
      const value = liveSlot(c, at, "value", ctx);
      const out = infixList(liveSlot(c, at, "in", ctx), value !== null && value.length > 0 ? value[0] : null, index, fill);
      if (out !== null) write("out", out);
    },
  };
}
