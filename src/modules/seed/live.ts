// seed: what it writes on the live path: every output is a 14 bit value from the seed that comes in and the number of the output.

import { draw } from "../../core/hash.ts";
import { liveSlot } from "../../ui/chain.ts";
import { idOf } from "../helpers.ts";
import type { LiveNode } from "../../platform/live.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain, Module } from "../types.ts";

/** The Seed as a node (stage 3 part A): at its place in the strip it writes every output from the seed on its input. */
export function seedNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  // the values of the last seed: the seed seldom changes (the same lists again, so what reads them keeps what it made of them)
  let last: { seed: number; out: Record<string, Signal> } | null = null;
  return {
    id: m.id,
    eval: (ctx, write) => {
      // without a seed connected the values come from seed 0: the same ones every time
      const seed = Math.round(liveSlot(c, at, "seed", ctx)?.[0] ?? 0);
      if (last?.seed !== seed) {
        const out: Record<string, Signal> = {};
        m.outputs.forEach((name, i) => {
          out[name] = [draw(seed, `seed.${idOf(m)}.${name}`, 0, i) % 16384];
        });
        last = { seed, out };
      }
      for (const name in last.out) write(name, last.out[name]);
    },
  };
}

