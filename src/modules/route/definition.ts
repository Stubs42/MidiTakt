// route: the description of the module (what it has and how it looks); its code is next to this file. The mirror of the Select.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, valuesOnly } from "../helpers.ts";

const layout: LayoutItem[] = [
  { at: [0, 0], knob: "select" },
  // the buttons for direct access: 2 columns and 6 rows under the knob; a button only for an output that is there, and the + button after the last one
  { at: [0, 2], span: [2, 4], display: "pick" },
];

// the input goes out at the output the knob `select` says (the whole list of voices, whatever it is); every other output is an empty list. The knob is connectable; its range is 0 to the number of outputs less one
// (the + button adds an output, the menu of the module takes the last one away). No events, no state
export const routeDefinition: ModuleKind = valuesOnly(kind("route", "Route", "processor", "one input to one of several outputs, picked by a knob that can be connected", () => ({
  inputs: [{ name: "in", type: "value" as const, conn: "none" as const }],
  outputs: ["out 0", "out 1"],
  outTypes: { "out 0": "value", "out 1": "value" },
  knobs: [{ ...mkKnob("select", "select", 0, 1, 0), morph: "switch" as const }],
  layout,
})));
