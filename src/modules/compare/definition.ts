// compare: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, valuesOnly } from "../helpers.ts";

/** The outputs, in the order of the comparisons: each is high while its comparison of `a` and `b` holds. */
export const COMPARE_OUTPUTS = ["a<b", "a<=b", "a==b", "a>=b", "a>b"] as const;

// a slim module: the two knobs in one column, nothing else (no input slots: a cable goes on a knob)
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "a" },
  { at: [0, 2], knob: "b" },
];

// a comparator: `a` and `b` are knobs that can be connected; a cable on a knob is the number on it (as the numbers of Math), so a pitch, a Turing lane or a Random compares as it is.
// Five gate outputs, one for each comparison
export const compareDefinition: ModuleKind = valuesOnly(kind("compare", "Compare", "processor", "a comparator: a and b, five gates for <, <=, ==, >=, >", () => ({
  inputs: [],
  outputs: COMPARE_OUTPUTS.slice(),
  outTypes: Object.fromEntries(COMPARE_OUTPUTS.map((o) => [o, "gate" as const])),
  knobs: [
    { ...mkKnob("a", "a", 0, 16383, 0), input: { read: "number" as const, mode: 0 } },
    { ...mkKnob("b", "b", 0, 16383, 8192), input: { read: "number" as const, mode: 0 } },
  ],
  layout,
})));
