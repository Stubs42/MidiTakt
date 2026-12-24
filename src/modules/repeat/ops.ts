// repeat: adding and removing pairs; pure. A pair is an input `in n` and an output `out n`; they come first among the slots (input i and output i are a pair), the
// module always has one. A pair keeps its names when the pairs after a removed one move up, and a cable to an `out n` follows its pair.

import { mapModule, removeSlotOutputs } from "../../ui/chain.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, InSlot, Module } from "../types.ts";
import { REPEAT_PAIRS_MAX, REPEAT_THRU } from "./definition.ts";

const isPairIn = (name: string): boolean => /^in \d+$/.test(name);

/** The number of pairs of a Repeat. */
export const pairCountOf = (m: { inputs: { name: string }[] }): number => m.inputs.filter((x) => isPairIn(x.name)).length;

const isRepeat = (c: Chain, id: string): Module | undefined => c.modules.find((x) => x.id === id && x.type === "repeat");

/** Add a pair at the end of the pairs (its input on auto). Not beyond REPEAT_PAIRS_MAX. */
export function addRepeatPair(c: Chain, id: string): Chain {
  const m = isRepeat(c, id);
  if (!m || pairCountOf(m) >= REPEAT_PAIRS_MAX) return c;
  const n = freeSlotId(numberedSlotIds(m, "in"));
  const slot: InSlot = { name: `in ${n}`, type: "value", conn: "auto" };
  return mapModule(c, id, (x) => {
    const pairs = x.inputs.filter((s) => isPairIn(s.name));
    const rest = x.inputs.filter((s) => !isPairIn(s.name));
    return { ...x, inputs: [...pairs, slot, ...rest], outputs: [...pairs.map((input) => input.name.replace("in ", "out ")), `out ${n}`, ...REPEAT_THRU] };
  });
}

/** Remove the pair at this position, keeping the surviving slot names. */
export function removeRepeatPair(c: Chain, id: string, pair: number): Chain {
  const m = isRepeat(c, id);
  if (!m || pairCountOf(m) <= 1 || !Number.isInteger(pair) || pair < 0) return c;
  const number = numberedSlotIds(m, "in")[pair];
  if (number === undefined) return c;
  return mapModule(removeSlotOutputs(c, id, [`out ${number}`]), id, (x) => ({
    ...x, inputs: x.inputs.filter((slot) => slot.name !== `in ${number}`),
  }));
}
