// concat: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly } from "../helpers.ts";

/** The most inputs of the module (two columns of slots) and the least. */
export const CONCAT_INPUTS_MAX = 12;
export const CONCAT_INPUTS_MIN = 2;

// joins the lists of its inputs into one list: `in 1` .. `in n` (the + slot adds one, the menu of a slot removes it; nothing is connected to begin with) and one output `out`, the lists one after the other, `in 1` first. One signal
// at a time (pitches, or gates, or values); an input that is not connected is left out. It has no widgets: a slim module of slots
export const concatDefinition: ModuleKind = valuesOnly(kind("concat", "Concat", "processor", "joins the lists of its inputs into one list (up to twelve inputs)", () => ({
  inputs: [
    { name: "in 1", type: "value" as const, conn: "none" as const },
    { name: "in 2", type: "value" as const, conn: "none" as const },
  ],
  outputs: ["out"],
  outTypes: { out: "value" },
  knobs: [],
  laneSlots: { input: "in", output: "", max: CONCAT_INPUTS_MAX, fixedOutputs: ["out"] },
})));
