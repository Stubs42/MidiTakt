// cerberus (three heads, three stages: it guards the gates): the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";

// The slots stand one under the other in the order of the processing (gate, pitch, pool, value, heat, seed) and the widgets in the three rows of the module (a row is two slots high) in the same order: the button for the pool,
// the knob of the threshold, the knob of the heat; one knob cell wide
const layout: LayoutItem[] = [
  // (the button is centred in the first row of the module, which is two slots high)
  { at: [0, 0], span: [2, 2], button: "toggle" },
  { at: [0, 2], knob: "threshold" },
  { at: [0, 4], knob: "heat" },
];

// Thins out a gate line: it swallows some of the gates (the voice stays as it is, only its gate does not go out). A gate has to pass every stage that is on: (1) the pool: the pitch of the voice must be one of the pitches
// of the `pool` (exactly, octave included); only while `pitch` and `pool` are connected and the pool filter is on; (2) the threshold: the `value` plus the knob `threshold` must reach 100 % (a low value needs a high knob; at 0 %
// nothing passes, at 100 % the stage is off; without a `value` the stage is off); (3) the heat: the chance that a gate passes is the input `heat` (100 % when it is not connected) times the knob `heat`, drawn from the `seed`
// that comes in when the gate rises (a Random that gives a new seed on each step: the same line every time; no seed connected: free draws, as the Quantizer). The decision is made when a gate rises and kept until it falls.
// The pitch is never changed
export const cerberusDefinition: ModuleKind = kind("cerberus", "Cerberus", "processor", "swallows some of the gates: by a pool of pitches, a threshold on a value, a chance with a seed", () => ({
  inputs: [
    mkSlot("gate"),
    // only needed for the pool: without it the pool filter is off
    mkSlot("pitch"),
    { name: "pool", type: "pitch" as const, conn: "none" as const },
    // the button `pool` (an event assigned to it, or a click): the filter is switched on and off; it is lit while the pool filter is on and dim while there is no pitch or no pool to work with
    { name: "toggle", type: "event" as const, conn: "none" as const, button: true },
    { name: "value", type: "value" as const, conn: "none" as const, manual: true },
    { name: "heat", type: "value" as const, conn: "none" as const },
    // the seed of the heat draws: a sequence of numbers on a cable (a Random's value, new on every step); not connected: the draws are free
    { name: "seed", type: "value" as const, conn: "none" as const },
  ],
  // `pre`: for each voice the random decision of the heat at its latest gate (as the Drums one): 127 passed, 0 swallowed by the heat, 64 none (the heat stage off, or the gate swallowed
  // before, by the pool or the threshold); step conditions: fed back to a Sequencer's `pre` by a late cable
  outputs: ["gate", "pre"],
  knobs: [
    { ...mkKnob("threshold", "threshold", 0, 100, 100, "%"), defaults: [100, 0, 50] },
    { ...mkKnob("heat", "heat", 0, 100, 100, "%"), defaults: [100, 0, 50] },
    idKnob(),
  ],
  // `valuegate` and `heatgate`: the level of the gate is the value of the threshold and the heat, while `value` and `heat` are not connected (a gate line that carries
  // velocities thins itself by them); a gate is then up while it is above 0, not from the half on
  choices: [mkChoice("start", "pool at start", ["on", "off"]), mkChoice("valuegate", "value from gate", ["off", "on"]), mkChoice("heatgate", "heat from gate", ["off", "on"])],
  layout,
}));
