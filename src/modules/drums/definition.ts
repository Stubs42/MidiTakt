// drums: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkKnob, idKnob, mkChoice, mkSlot } from "../helpers.ts";
import { defaultNames, defaultTables } from "./tables.ts";

export const drumsDefinition: ModuleKind = kind("drums", "Drums", "processor", "drum channels: heat, velocity curve, gate length", () => ({
  // `seed`: the draws of the random hits come from it (the same seed and pitch always give the same draw); not connected: free draws
  // the notes come in through gate, pitch and velocity (they find the MIDI in of the Track by themselves, like the slots of the other modules) and
  // go out through the same three, which MIDI out reads: the module is in the path of the notes like any other
  inputs: [
    mkSlot("gate"), mkSlot("pitch"), mkSlot("velocity"),
    { name: "seed", type: "value" as const, conn: "none" as const },
    // `clock`: an event (the `step` of a Turing module; no bus flag: it is not the ticks of the Clock). With it connected, the velocities are those of the channels, one voice for each (the `all` of a Turing module:
    // lane 1 is channel 1): at every event every voice with a velocity above 0 is a hit, with a gate of its own (the gate length of its channel, a 32nd note when that is 0); the `gate` is not read.
    // Without a pitch cable the voice is the channel (its pitch in is the key)
    { name: "step", type: "event" as const, conn: "none" as const, manual: true },
    // `bpm`: the tempo of a Clock (its `bpm` output, or a published one): the gate length is in 32nd notes, so it needs it; without a cable 120 bpm
    mkSlot("bpm"),
  ],
  // `pre`: for each voice the random decision of its latest step: 127 played, 0 dropped by the heat, 64 none (a sure hit, velocity 0); with `step` every step writes
  // every voice (step conditions: fed back to a Sequencer's `pre` by a late cable)
  outputs: ["gate", "pitch", "velocity", "pre"],
  // the heat is the performance knob of the Home page: how many of the random hits (velocity below 64) play
  knobs: [{ ...mkKnob("heat", "heat", 0, 127, 127), format: "percent" as const }, idKnob()],
  tables: defaultTables(),
  names: defaultNames(),
  // the page of the display (kept with the module, drawn by the display itself)
  choices: [mkChoice("page", "page", ["map", "gate", "curve", "heat"])],
  // the performance knob stands by itself; the pages (16 sliders wide) are one display
  layout: [
    { at: [0, 0], knob: "heat" },
    { at: [2, 0], span: [16, 6], display: "pages" },
  ],
}));
