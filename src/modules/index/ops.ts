// index: adding and removing channels; pure. A channel is an input `in n` and an output `out n` (input i and output i are a channel), the module always has
// one. A channel keeps its names when the channels after a removed one move up, and a cable to an `out n` follows its channel.

import { mapModule, removeSlotOutputs } from "../../ui/chain.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, InSlot, Module } from "../types.ts";
import { INDEX_PAIRS_MAX } from "./definition.ts";

const isChannelIn = (name: string): boolean => /^in \d+$/.test(name);

/** The number of channels of an Index. */
export const pairCountOf = (m: { inputs: { name: string }[] }): number => m.inputs.filter((x) => isChannelIn(x.name)).length;

const pairedModule = (c: Chain, id: string): Module | undefined => c.modules.find((x) => x.id === id && (x.type === "index" || x.type === "delay"));

/** Add a channel at the end of the channels (its input on auto). Not beyond INDEX_PAIRS_MAX. */
export function addIndexPair(c: Chain, id: string): Chain {
  const m = pairedModule(c, id);
  if (!m || pairCountOf(m) >= (m.laneSlots?.max ?? INDEX_PAIRS_MAX)) return c;
  const n = freeSlotId(numberedSlotIds(m, "in"));
  const slot: InSlot = { name: `in ${n}`, type: "value", conn: "auto" };
  return mapModule(c, id, (x) => {
    const pairs = x.inputs.filter((s) => isChannelIn(s.name));
    const rest = x.inputs.filter((s) => !isChannelIn(s.name));
    return { ...x, inputs: [...pairs, slot, ...rest], outputs: [...pairs.map((input) => input.name.replace("in ", "out ")), `out ${n}`] };
  });
}

/** Remove the pair at this position, keeping the surviving slot names. */
export function removeIndexPair(c: Chain, id: string, pair: number): Chain {
  const m = pairedModule(c, id);
  if (!m || pairCountOf(m) <= 1 || !Number.isInteger(pair) || pair < 0) return c;
  const number = numberedSlotIds(m, "in")[pair];
  if (number === undefined || (number === 1 && m.type === "delay")) return c;
  return mapModule(removeSlotOutputs(c, id, [`out ${number}`]), id, (x) => ({
    ...x, inputs: x.inputs.filter((slot) => slot.name !== `in ${number}`),
  }));
}
