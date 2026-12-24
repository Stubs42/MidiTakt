// logic: adding and removing inputs; pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, InSlot } from "../types.ts";
import { LOGIC_INPUTS_MAX } from "./definition.ts";

const isInput = (name: string): boolean => /^in \d+$/.test(name);

/** The inputs of a Logic module. */
export const logicInputs = (c: Chain, id: string): InSlot[] => (c.modules.find((m) => m.id === id)?.inputs ?? []).filter((s) => isInput(s.name));

/** Add an input (the lowest free number), up to six; nothing is connected to it. */
export function addLogicInput(c: Chain, id: string): Chain {
  const have = logicInputs(c, id);
  if (!c.modules.some((m) => m.id === id && m.type === "logic") || have.length >= LOGIC_INPUTS_MAX) return c;
  const used = new Set(have.map((s) => s.name));
  let n = 1;
  while (used.has(`in ${n}`)) n++;
  const slot: InSlot = { name: `in ${n}`, type: "value", conn: "auto" };
  return mapModule(c, id, (m) => ({ ...m, inputs: [...m.inputs, slot].sort((a, b) => Number(a.name.slice(3)) - Number(b.name.slice(3))) }));
}

/** Take an input away; there are always at least two. */
export function removeLogicInput(c: Chain, id: string, name: string): Chain {
  const have = logicInputs(c, id);
  if (!c.modules.some((m) => m.id === id && m.type === "logic") || have.length <= 2 || !have.some((s) => s.name === name)) return c;
  return mapModule(c, id, (m) => ({ ...m, inputs: m.inputs.filter((s) => s.name !== name) }));
}
