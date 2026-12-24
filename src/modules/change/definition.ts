// change: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly } from "../helpers.ts";

// `in`: a value, or a list of them (the voices of a chord, a velocity for each key). `out`: the last value that came in, held until another one comes; `change`: an event in the
// evaluation in which a value comes in that is not the one that was held. Without a cable nothing comes in and what is held stays (an empty list on a cable is a value as any
// other). The slots can be given names: name `in` and `out` both `velocity` and the module holds the velocity of the left and is the velocity for what is on its right
export const changeDefinition: ModuleKind = { ...valuesOnly(kind("change", "Change", "modulator", "the last value that came in, and a pulse when a new one differs", () => ({
  inputs: [{ name: "in", type: "value" as const, conn: "none" as const }],
  outputs: ["out", "change"],
  outTypes: { change: "event" as const },
  knobs: [],
}))), renameSlots: true };
