// div: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob } from "../helpers.ts";
import { DIV_MAX } from "./core.ts";

// one knob, the module is slim
const layout: LayoutItem[] = [{ at: [0, 0], knob: "div" }];

// a clock divider: `clk` in (no bus: it is connected by hand) and `clk` out; every `div`th clock goes out, the first one after a reset (`reset`: a rise). 1 passes every clock; the most is 128. The knob is the number of clocks to skip plus one
export const divDefinition: ModuleKind = kind("div", "Div", "processor", "a clock divider: every nth clock", () => ({
  inputs: [
    { name: "clk", type: "event" as const, conn: "none" as const },
    { name: "reset", type: "event" as const, conn: "none" as const },
  ],
  outputs: ["clk"],
  outTypes: { clk: "event" },
  knobs: [{ ...mkKnob("div", "div", 1, DIV_MAX, 1), morph: "switch" as const }],
  layout,
}));
