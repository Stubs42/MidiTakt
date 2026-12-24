// concat: adding and removing inputs; pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, InSlot } from "../types.ts";
import { CONCAT_INPUTS_MAX, CONCAT_INPUTS_MIN } from "./definition.ts";

const isInput = (name: string): boolean => /^in \d+$/.test(name);

/** The inputs of a Concat module, in order. */
export const concatInputs = (c: Chain, id: string): InSlot[] => (c.modules.find((m) => m.id === id)?.inputs ?? []).filter((s) => isInput(s.name));

/** Add an input (the lowest free number), up to twelve; nothing is connected to it. */
export function addConcatInput(c: Chain, id: string): Chain {
  const have = concatInputs(c, id);
  if (!c.modules.some((m) => m.id === id && m.type === "concat") || have.length >= CONCAT_INPUTS_MAX) return c;
  const used = new Set(have.map((s) => s.name));
  let n = 1;
  while (used.has(`in ${n}`)) n++;
  const slot: InSlot = { name: `in ${n}`, type: "value", conn: "auto" };
  return mapModule(c, id, (m) => ({ ...m, inputs: [...m.inputs, slot].sort((a, b) => Number(a.name.slice(3)) - Number(b.name.slice(3))) }));
}

/** Take an input away; there are always at least two. */
export function removeConcatInput(c: Chain, id: string, name: string): Chain {
  const have = concatInputs(c, id);
  if (!c.modules.some((m) => m.id === id && m.type === "concat") || have.length <= CONCAT_INPUTS_MIN || !have.some((s) => s.name === name)) return c;
  return mapModule(c, id, (m) => ({ ...m, inputs: m.inputs.filter((s) => s.name !== name) }));
}
