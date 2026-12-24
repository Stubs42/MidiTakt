// logic: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, valuesOnly } from "../helpers.ts";

/** The most inputs of the module (one column of slots). */
export const LOGIC_INPUTS_MAX = 6;
/** The operations: all inputs that are connected are combined (an input that is not connected is left out); NOT inverts the first connected input alone. */
export const OPERATIONS = ["AND", "OR", "XOR", "NAND", "NOR", "NOT"] as const;

const layout: LayoutItem[] = [{ at: [0, 0], span: [2, 1], button: "operation" }];

export const logicDefinition: ModuleKind = valuesOnly(kind("logic", "Logic", "processor", "AND, OR, XOR, NAND of gates: voice by voice, up to six inputs", () => ({
  // the inputs `in 1` .. `in n` (the + slot adds one, the menu of a slot removes it): lists of values, high at 50 % or more; nothing is connected to begin with. One output of the same number of voices as the
  // longest input list: full when the operation says high, else 0
  inputs: [
    { name: "in 1", type: "value" as const, conn: "none" as const },
    { name: "in 2", type: "value" as const, conn: "none" as const },
  ],
  outputs: ["out"],
  outTypes: { out: "gate" },
  knobs: [],
  choices: [{ ...mkChoice("operation", "operation", OPERATIONS.slice()), plain: true }],
  laneSlots: { input: "in", output: "", max: LOGIC_INPUTS_MAX, fixedOutputs: ["out"] },
  layout,
})));
