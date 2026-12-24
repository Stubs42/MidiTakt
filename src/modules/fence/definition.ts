// fence: the description of the module (what it has and how it looks); its code is next to this file (after OrangeLine's FENCE).

import type { Knob, LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";

// a slim module: the two knobs in one column, under them the link of the two as a button (none, range, center on the face; it belongs to the knobs above) and the
// fallback as a number field; the rest is in the menu of the module
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "high" },
  { at: [0, 2], knob: "low" },
  { at: [0, 4], span: [2, 1], button: "link" },
  { at: [0, 5], span: [2, 1], value: "step", label: true },
];

/**
 * What the knobs are, by the hidden choice `cfg` (the menu of the module sets it with mode, values and link: `cfgOf` in ops.ts): 0 quantized, 1 quantized and center, 2 raw 7 bit, 3 raw 7 bit
 * and center, 4 raw 14 bit, 5 raw 14 bit and center. Quantized: low and high are notes, step is the fallback note (C .. B); raw: values (0 .. 127 in 7 bit, 0 .. 16383 in 14 bit) and the step
 * by which a value comes back. In the link center low is the spread (half the width of the range) and high the center.
 */
const CFG = "cfg";
const low: Knob = {
  ...mkKnob("low", "low", 0, 127, 60),
  format: "note",
  rangeByChoice: { choice: CFG, ranges: [[0, 127], [0, 63], [0, 127], [0, 64], [0, 16383], [0, 8192]], defs: [60, 6, 0, 64, 0, 8192] },
  labelByChoice: { choice: CFG, labels: ["low", "spread", "low", "spread", "low", "spread"] },
  formatByChoice: { choice: CFG, formats: ["note", "", "", "", "", ""] },
};
const high: Knob = {
  ...mkKnob("high", "high", 0, 127, 71),
  format: "note",
  rangeByChoice: { choice: CFG, ranges: [[0, 127], [0, 127], [0, 127], [0, 127], [0, 16383], [0, 16383]], defs: [71, 66, 127, 64, 16383, 8192] },
  labelByChoice: { choice: CFG, labels: ["high", "center", "high", "center", "high", "center"] },
  formatByChoice: { choice: CFG, formats: ["note", "note", "", "", "", ""] },
};
const step: Knob = {
  ...mkKnob("step", "fallback", 0, 11, 0),
  format: "pc",
  morph: "switch",
  rangeByChoice: { choice: CFG, ranges: [[0, 11], [0, 11], [1, 127], [1, 127], [1, 16383], [1, 16383]], defs: [0, 0, 1, 1, 1, 1] },
  labelByChoice: { choice: CFG, labels: ["fallback", "fallback", "step", "step", "step", "step"] },
  formatByChoice: { choice: CFG, formats: ["pc", "pc", "", "", "", ""] },
};

export const fenceDefinition: ModuleKind = { ...kind("fence", "Fence", "processor", "a value kept inside a range: by whole steps, or a note by octaves", () => ({
  // `pitch` (renamed: `velocity`, any value): what is fenced, a value or a list of them (each voice by itself); `step` (auto: the step of a Turing or a Head on the left finds it by
  // itself): with a cable the input is only taken at its events (sample and hold; it was `trigger` in an older version)
  // `seed`: the draws of the random octave, a number (0 or no cable: free, never the same twice; another number gives the same octaves from every start on)
  inputs: [mkSlot("pitch"), { name: "step", type: "event" as const, conn: "auto" as const, keepName: true }, { name: "seed", type: "value" as const, conn: "none" as const, keepName: true, optional: "randomoct" }],
  // `pitch` (renamed with the input: the module is part of that bus); `changed`: a pulse whenever the output changes (or, in the menu, a gate that dips)
  outputs: ["pitch", "changed"],
  outTypes: { changed: "gate" as const },
  // (the salt of its draws)
  knobs: [low, high, step, idKnob()],
  choices: [
    mkChoice("mode", "mode", ["quantized", "raw"], 0),
    mkChoice("bits", "values", ["7 bit", "14 bit"], 0),
    mkChoice("link", "link", ["none", "range", "center"], 1),
    mkChoice("changed", "changed", ["pulse", "gate dip"], 0),
    // random octave (not in FENCE): a note goes to one of the octaves of its name in the range, each as likely (quantized only)
    mkChoice("randomoct", "random octave", ["off", "on"], 0),
    // what the knobs are, made of the three above (not shown: see `cfgOf`)
    mkChoice(CFG, "knobs", ["quantized", "quantized, center", "raw 7 bit", "raw 7 bit, center", "raw 14 bit", "raw 14 bit, center"], 0),
  ],
  layout,
})), renameSlots: true, slotRenames: { trigger: "step" } };
