// logic: what it does. Every evaluation the connected inputs are combined voice by voice: a value of 50 % or more is high. A single value counts for every voice; a voice missing from a
// list is unknown (three-valued logic) until the result is written to the gate output, where unknown is low. An input without a cable is left out (with none connected the output is low).

import { liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

type Truth = boolean | null;

const invert = (truth: Truth): Truth => truth === null ? null : !truth;

/** Three-valued logic. NOT looks only at the first connected operand. */
export function combine(operation: number, values: readonly Truth[]): Truth {
  if (values.length === 0) return false;
  if (operation === 5) return invert(values[0]);

  let high = 0;
  let low = 0;
  for (const value of values) {
    if (value === true) high++;
    if (value === false) low++;
  }
  const unknown = high + low < values.length;
  const and = low > 0 ? false : unknown ? null : true;
  const or = high > 0 ? true : unknown ? null : false;
  switch (operation) {
    case 1: return or;
    case 2: return unknown ? null : high % 2 === 1;
    case 3: return invert(and);
    case 4: return invert(or);
    default: return and;
  }
}

export function logicNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const operation = m.choices?.find((x) => x.id === "operation")?.value ?? 0;
      // A connected input with no signal has unknown voices. Unconnected inputs are omitted.
      const lists = m.inputs
        .filter((s) => /^in \d+$/.test(s.name) && s.conn !== "none")
        .map((s) => liveSlot(c, mi, s.name, ctx) ?? []);
      const n = Math.max(1, ...lists.map((s) => s.length));
      write("out", Array.from({ length: n }, (_x, i) => {
        const values = lists.map((list) => {
          const value = list[list.length === 1 ? 0 : i];
          return value === undefined ? null : value >= SIGNAL_HALF;
        });
        return combine(operation, values) === true ? SIGNAL_MAX : 0;
      }));
    },
  };
}
