// attenuator: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, mkChoice } from "../helpers.ts";

export const attenuatorDefinition: ModuleKind = { ...valuesOnly(kind("attenuator", "Attenuator", "processor", "scale and offset a value", () => ({
  // `in`: a value (7 or 14 bit: it is taken as a fraction of its own range). The output has the depth the choice says: 127 or 16383 at most.
  // scale: -200..+200 %. mode: unipolar scales the value itself (0 stays 0); bipolar is for a signal with its 0 in the middle of the range: the
  // scale works on the distance from the centre (the centre stays put, a negative scale turns the signal upside down).
  // offset: in the units of the output, plus and minus its largest value (the range follows the depth). order: the scale first, or the offset first.
  inputs: [
    { name: "in", type: "value", conn: "none" },
    { name: "offset", type: "value", conn: "none" },
    { name: "scale", type: "value", conn: "none" },
  ],
  outputs: ["out"],
  // the offset first (it can be large, so it comes first), then the scale
  knobs: [{ ...mkKnob("offset", "offset", -127, 127, 0), rangeByChoice: { choice: "depth", ranges: [[-127, 127], [-16383, 16383]] } }, { ...mkKnob("scale", "scale", -200, 200, 100, "%"), defaults: [100, 0, -100] }],
  // all three are buttons: a click shows the next option, there is no on or off to light. order: the scale first, then the offset (`scale > offset`), or the
  // other way round; mode: unipolar or bipolar
  choices: [{ ...mkChoice("order", "order", ["scale > offset", "offset > scale"]), plain: true }, { ...mkChoice("mode", "mode", ["unipolar", "bipolar"]), plain: true }, { ...mkChoice("depth", "output", ["7 bit", "14 bit"]), plain: true }],
  layout: [
    { at: [0, 0], knob: "offset" },
    { at: [2, 0], knob: "scale" },
    // three wide buttons, each half a knob high and as wide as both knobs: the output depth, the mode, the order
    { at: [0, 2], span: [4, 1], button: "depth" },
    { at: [0, 3], span: [4, 1], button: "mode" },
    { at: [0, 4], span: [4, 1], button: "order" },
  ],
}))), renameSlots: true };
