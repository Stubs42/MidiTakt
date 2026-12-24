// knobs: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly } from "../helpers.ts";
import { knobsLayout, makeKnob } from "./ops.ts";

// knobs, each a value output; connect the CC rows of MIDI out to them to send the knobs as controllers. A new module has one; the menu of the module adds more (a column for every three), the menu of a knob
// removes it and sets how it is drawn (knob or field), its name, its range and 7 or 14 bit. A knob can be connected itself (a Turing lane, a Random, a controller): the cable moves it as it moves any knob
// (the knob is the base, the input scale of the cable says how far it swings it), and the output is what it comes to
export const knobsDefinition: ModuleKind = valuesOnly(kind("knobs", "Knobs", "modulator", "knobs and fields: values to send as controllers", () => {
  const knobs = [makeKnob(1)];
  return { inputs: [], outputs: knobs.map((k) => k.label), knobs, layout: knobsLayout(knobs, new Set()) };
}));
