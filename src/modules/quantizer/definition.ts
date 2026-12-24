// quantizer: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, mkSlot, idKnob } from "../helpers.ts";

export const quantizerDefinition: ModuleKind = kind("quantizer", "Quantizer", "processor", "pitch to a scale", () => ({
  // `scale`: the pitches of a Scale module or the ones another Track publishes from its MIDI in; they are the scale (the last chord
  // stays while no key is down), whatever their root: C major, D dorian and A minor are the same keys. Without a scale the notes pass.
  // `weights`: the velocities or weights published beside them, one for each pitch (none: all equal).
  inputs: [
    mkSlot("pitch"),
    // `gate`: which voices are on (a voice that is off keeps its pitch: no draw); a rise of the gate is a new draw. Not connected: all voices are on and a draw lasts while the pitch stays
    mkSlot("gate"),
    { name: "scale", type: "pitch", conn: "none" },
    { name: "weights", type: "value", conn: "none" },
    // `seed`: what the random draws are made from (a Random's value, 14 bit). The same seed and the same note always give the same result;
    // whoever provides the seed gives a new one for every step. Not connected: the draws are free, a continuous random chain
    { name: "seed", type: "value", conn: "none" },
  ],
  outputs: ["pitch"],
  // a note outside the scale goes to the nearest note of it (down when two are as near). With a span the Quantizer draws a note of the
  // scale within +-span semitones of the incoming one, by the weights and the bell curve: rise 127 is a rectangle over the span, rise 0
  // only the centre. The draw is a pure function of the seed and the incoming note: it counts nothing and needs no reset.
  knobs: [mkKnob("span", "span", 0, 12, 0, "st"), { ...mkKnob("rise", "rise", 0, 127, 64), format: "percent" as const }, idKnob()],
  // GRAB (menu of the module, off to begin with): with a span, a weight of 100 % in the range of the span is taken, no draw (the nearest of them; the notes below 100 % are ignored)
  choices: [mkChoice("grab", "GRAB", ["off", "on"], 0)],
  // the bell curve (2 knobs wide, 1 high) above the knobs
  layout: [
    { at: [0, 0], span: [4, 2], display: "curve" },
    { at: [0, 2], knob: "span" },
    { at: [2, 2], knob: "rise" },
  ],
}));
