// oct: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, mkSlot } from "../helpers.ts";

// one knob, the module is slim
const layout: LayoutItem[] = [{ at: [0, 0], knob: "octave" }];

// the pitch bus up or down by whole octaves: `pitch` in (finds its source by itself, as the pitch of the other modules), `pitch` out; the knob goes from -6 to +6 octaves, 0 in the middle (and can be connected)
export const octDefinition: ModuleKind = kind("oct", "Oct", "processor", "pitch up or down by octaves", () => ({
  inputs: [mkSlot("pitch")],
  outputs: ["pitch"],
  knobs: [mkKnob("octave", "octave", -6, 6, 0, "oct")],
  layout,
}));
