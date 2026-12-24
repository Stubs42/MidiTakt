// compare: what it does. Every evaluation `a` and `b` (the knobs, or the numbers on their cables) are compared; each output is full while its comparison holds, else 0. Nothing is kept.

import { liveKnob } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { COMPARE_OUTPUTS } from "./definition.ts";

/** The five comparisons of `a` and `b`, in the order of the outputs (<, <=, ==, >=, >). */
export function compareAll(a: number, b: number): [boolean, boolean, boolean, boolean, boolean] {
  return [a < b, a <= b, a === b, a >= b, a > b];
}

export function compareNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const r = compareAll(Math.round(liveKnob(c, at, "a", ctx)), Math.round(liveKnob(c, at, "b", ctx)));
      COMPARE_OUTPUTS.forEach((o, i) => write(o, [r[i] ? SIGNAL_MAX : 0]));
    },
  };
}
