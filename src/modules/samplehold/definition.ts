// samplehold: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, valuesOnly, mkSlot } from "../helpers.ts";

export const sampleHoldDefinition: ModuleKind = valuesOnly(kind("samplehold", "S&H", "modulator", "samples a value on a trigger and holds it", () => ({
  // `in`: the value (a cv of the Turing module, a Random, any value). `trigger`: when to take it (an event: the step of the Turing module, a key; or the rise of a gate:
  // the gate of a Gate module). Without a trigger the output follows the input
  // no bus: the inputs are connected by hand, as Index's
  inputs: [{ ...mkSlot("in"), conn: "none" as const, manual: true }, { ...mkSlot("trigger"), type: "event" as const, conn: "none" as const, manual: true }],
  // `out`: the value that was taken at the last trigger (it has the depth of the input)
  outputs: ["out"],
  knobs: [],
  // mode: sample & hold takes the input at the rise of the trigger; track & hold follows the input while the trigger is high and holds the last value while it is low
  choices: [{ ...mkChoice("mode", "mode", ["sample & hold", "track & hold"], 0), plain: true }],
  layout: [{ at: [0, 0], span: [2, 1], button: "mode" }],
})));
