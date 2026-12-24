// infix: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob } from "../helpers.ts";
import { INDEX_VOICES } from "../index/definition.ts";

// the two knobs one under the other, the module is slim (as Index)
const layout: LayoutItem[] = [{ at: [0, 0], knob: "index" }, { at: [0, 2], knob: "fill" }];

// the counterpart of Index: `value` goes into voice `index` of the list on `in` (counted from 0, as Index); past the end of the list (or without one) the voices up to
// the index are filled with `fill` (7 bit; 64 is "no decision" for a Sequencer's `pre`). `value` not connected: the list passes unchanged; neither connected: nothing goes out.
// A list of several values on `value` gives its first. The inputs are no bus (connected by hand); Infixes chain, each writing its own voice. The index knob takes a cable as a number
export const infixDefinition: ModuleKind = kind("infix", "Infix", "processor", "puts a value at one voice of a list", () => ({
  inputs: [{ name: "in", type: "value" as const, conn: "none" as const }, { name: "value", type: "value" as const, conn: "none" as const }],
  outputs: ["out"],
  // a reader of `out` shows the name (and the colour) of what comes into `in`: the list is that one, with a voice changed
  nameFrom: { out: "in" },
  knobs: [
    { ...mkKnob("index", "index", 0, INDEX_VOICES - 1, 0), step: 1, morph: "switch" as const, input: { read: "number" as const, mode: 0 } },
    { ...mkKnob("fill", "fill", 0, 127, 0), step: 1 },
  ],
  layout,
}));
