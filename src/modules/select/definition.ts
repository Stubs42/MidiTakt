// select: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, valuesOnly } from "../helpers.ts";

/** The most inputs of the module (two columns of slots, the + slot included while there is room). */
export const SELECT_INPUTS_MAX = 12;

const layout: LayoutItem[] = [
  { at: [0, 0], knob: "select" },
  // the buttons for direct access (a grid of 2 columns and 6 rows under the knob; a button only for an input that is there)
  { at: [0, 2], span: [2, 4], display: "pick" },
];

// the output is what is on the input the knob `select` says (the whole list of voices, whatever it is: notes, values, a scale). The knob is connectable: a Random, a Turing lane or a Math steps through the inputs; its
// range is 0 to the number of inputs less one (the + slot adds one, the menu of a slot takes it away). No events, no state: no second sequencer here
export const selectDefinition: ModuleKind = valuesOnly(kind("select", "Select", "processor", "one of several inputs, picked by a knob that can be connected", () => ({
  inputs: [
    { name: "in 0", type: "value" as const, conn: "none" as const },
    { name: "in 1", type: "value" as const, conn: "none" as const },
  ],
  outputs: ["out"],
  outTypes: { out: "value" },
  knobs: [{ ...mkKnob("select", "select", 0, 1, 0), morph: "switch" as const }],
  laneSlots: { input: "in", output: "", max: SELECT_INPUTS_MAX, fixedOutputs: ["out"] },
  layout,
})));
