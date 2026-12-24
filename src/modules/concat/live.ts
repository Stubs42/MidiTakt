// concat: what it does: the lists of its inputs one after the other (in the order of the numbers); an input that is not connected, or that has nothing on it, adds nothing.

import { liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import type { Chain } from "../types.ts";

export function concatNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const inputs = m.inputs.filter((s) => /^in \d+$/.test(s.name)).sort((a, b) => Number(a.name.slice(3)) - Number(b.name.slice(3)));
  return {
    id: m.id,
    eval: (ctx, write) => {
      write("out", inputs.flatMap((s) => (s.conn !== "none" ? [...(liveSlot(c, mi, s.name, ctx) ?? [])] : [])));
    },
  };
}
