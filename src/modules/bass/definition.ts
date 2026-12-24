// bass: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkSlot } from "../helpers.ts";

// the lowest voice of a chord, one voice out: the pairs `pitch`, `gate` and `velocity` (input i and output i: one name makes a bus of them; both can be renamed). It has no widgets: a slim
// module of slots. On the bus it breaks the rule that a module keeps the number of the voices and their order: what comes out is one voice
export const bassDefinition: ModuleKind = { ...kind("bass", "Bass", "processor", "the lowest voice of a chord: one pitch (and one gate) out", () => ({
  // `pitch`: the voices; `gate` (auto: the gate of the bus finds it by itself): with it only the voices whose gate is high count, and one gate goes out; `velocity`: the velocity of the voice
  // that goes out
  inputs: [mkSlot("pitch"), mkSlot("gate"), mkSlot("velocity")],
  outputs: ["pitch", "gate", "velocity"],
  outTypes: { gate: "gate" as const },
  knobs: [],
})), renameSlots: true };
