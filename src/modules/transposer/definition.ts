// transposer: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";
import { METHODS } from "./core.ts";

// the amount knob, and the method as a button as wide as a knob (the labels of the methods are short)
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "steps" },
  { at: [0, 2], span: [2, 1], button: "method" },
];

export const transposerDefinition: ModuleKind = kind("transposer", "Transposer", "processor", "pitch up or down, by semitones or inside a scale", () => ({
  inputs: [
    mkSlot("pitch"),
    // `gate`: which voices are on (a voice that is off keeps its pitch). Not connected: all voices are on
    mkSlot("gate"),
    // `scale`: the pitches of a scale (the scale or the child scale of a Harmony, any octave); its lowest pitch is the root of the method "pitch matching". Without a scale the scale is chromatic
    { name: "scale", type: "pitch", conn: "none" },
    // `root`: optional; the pitch class of its lowest pitch is the root of "pitch matching" instead of the lowest pitch of the scale
    { name: "root", type: "pitch", conn: "none" },
    // `transpose`: the control pitch of the methods "pitch C major" and "pitch matching" (the lowest pitch counts; none held: the last shift stays)
    { name: "transpose", type: "pitch", conn: "none" },
  ],
  outputs: ["pitch"],
  // the id stays `steps` (saved projects); the amount is in semitones or in degrees, six octaves up and down
  knobs: [{ ...mkKnob("steps", "amount", -72, 72, 0, "st"), when: { choice: "method", values: [0, 1, 2] }, hideWhenOff: true }],
  choices: [
    { ...mkChoice("method", "method", [...METHODS]), plain: true },
    // where zero is for "pitch matching": the root in the octave from C4 up, or the octave of the root note (`root`, else the lowest pitch of the scale); set in the menu of the module
    mkChoice("zero", "zero", ["C4 up", "root octave"]),
  ],
  layout,
}));
