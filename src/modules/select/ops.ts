// select: the ways of the module are its inputs `in 0` .. `in 11` (see ways.ts); pure.

import type { Chain, Module } from "../types.ts";
import { addWay, removeLastWay, selectedWay, waysOf } from "../ways.ts";
import type { Ways } from "../ways.ts";

export const SELECT_WAYS: Ways = { type: "select", side: "in", prefix: "in" };

/** The names of the inputs of a Select module, in order. */
export const selectInputs = (c: Chain, id: string): string[] => waysOf(c.modules.find((m) => m.id === id) ?? ({ inputs: [], outputs: [] } as unknown as Module), SELECT_WAYS);

/** Add an input at the end (up to twelve); the selection stays. */
export const addSelectInput = (c: Chain, id: string): Chain => addWay(c, id, SELECT_WAYS);

/** Take the last input away (never below two). */
export const removeLastSelectInput = (c: Chain, id: string): Chain => removeLastWay(c, id, SELECT_WAYS);

/** The input that the knob says is selected: its name, or null. */
export const selectedInput = (m: Module, value: number): string | null => selectedWay(m, SELECT_WAYS, value);
