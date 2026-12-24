// range: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkKnob, mkSlot } from "../helpers.ts";

// only the notes between two keys pass: the others are removed from gate, pitch and velocity together (their `event` stays)
export const rangeDefinition: ModuleKind = kind("range", "Range", "processor", "only the notes between two keys pass", () => ({
  // a module on the note buses: what comes in on gate, pitch and velocity goes out on them, the notes outside the range removed
  inputs: [mkSlot("gate"), mkSlot("pitch"), mkSlot("velocity")],
  outputs: ["gate", "pitch", "velocity"],
  knobs: [{ ...mkKnob("lo", "from", 0, 127, 48), format: "note" as const }, { ...mkKnob("hi", "to", 0, 127, 127), format: "note" as const }],
}));
