// ratchet: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, mkSlot } from "../helpers.ts";

/** The most ratchets of a note: 7 are 8 hits. */
export const RATCHET_MAX = 7;

/** The longest time that is divided, in sixteenth notes (a bar of 4/4). */
export const RATCHET_LENGTH_MAX = 16;

const layout: LayoutItem[] = [
  { at: [0, 0], knob: "length" },
  { at: [2, 0], knob: "ratchets" },
  { at: [0, 2], knob: "glen" },
  { at: [2, 2], knob: "ramp" },
];

export const ratchetDefinition: ModuleKind = kind("ratchet", "Ratchet", "processor", "a note as several quick hits", () => ({
  // the notes (pitch, gate, velocity: found by themselves) go through; `bpm`: the tempo of a Clock (without a cable: 120).
  // `lengths`, `counts`, `gates`, `ramps`: a value for each voice, by voice index, combined with the knob as its mode says (a shorter list repeats its first value)
  inputs: [
    mkSlot("pitch"), mkSlot("gate"), mkSlot("velocity"), mkSlot("bpm"),
    { name: "lengths", type: "value" as const, conn: "none" as const },
    { name: "counts", type: "value" as const, conn: "none" as const },
    { name: "gates", type: "value" as const, conn: "none" as const },
    { name: "ramps", type: "value" as const, conn: "none" as const },
  ],
  outputs: ["pitch", "gate", "velocity"],
  knobs: [
    // the time that is divided into the hits, in sixteenth notes; a cable is the 7 bit number it carries (2 is 2/16)
    { ...mkKnob("length", "length", 1, RATCHET_LENGTH_MAX, 2, "/16"), input: { read: "seven" as const, mode: 1 }, list: { slot: "lengths", mode: 0 } },
    // 0: the note passes as it is; n: n + 1 hits. A cable is the 7 bit number it carries (a step of 3 is 3)
    { ...mkKnob("ratchets", "ratchets", 0, RATCHET_MAX, 0), input: { read: "seven" as const, mode: 1 }, list: { slot: "counts", mode: 0 } },
    // how much of its share of the length a hit sounds
    { ...mkKnob("glen", "gate len", 1, 127, 64), format: "percent" as const, list: { slot: "gates", mode: 0 } },
    // the velocity along the hits; the loudest hit has the velocity that comes in. Above 0 the hits rise to it, below 0 they fall from it
    { ...mkKnob("ramp", "ramp", -100, 100, 0, "%"), defaults: [0], list: { slot: "ramps", mode: 0 } },
  ],
  layout,
}));
