// seed: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, idKnob } from "../helpers.ts";

const outputs = (n: number): string[] => Array.from({ length: n }, (_, i) => `seed ${i + 1}`);

export const seedDefinition: ModuleKind = valuesOnly(kind("seed", "Seed", "modulator", "many random values from one seed", () => ({
  // one seed in (a Random's value), as many random values out as the knob says: each is worked out from the seed and its own number, so the same
  // seed always gives the same values, and they all change together when the seed does. They are seeds for other modules or anything else.
  inputs: [{ name: "seed", type: "value" as const, conn: "none" as const }],
  outputs: outputs(4),
  outputsFromKnob: { knob: "count", prefix: "seed" },
  // the id goes into the draws (see idKnob): the values stay when the Track is renamed; the same id gives the same values
  knobs: [mkKnob("count", "outputs", 1, 12, 4), idKnob()],
  layout: [{ at: [0, 0], knob: "count" }, { at: [0, 2], value: "id", label: true }],
})));
