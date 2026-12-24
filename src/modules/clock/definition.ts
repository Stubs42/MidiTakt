// clock: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, mkChoice } from "../helpers.ts";

export const clockDefinition: ModuleKind = valuesOnly(kind("clock", "Clock", "source", "the MIDI clock and transport of a device, or (device: internal) a tempo of its own", () => ({
  inputs: [],
  // `clock`: a list with one value for every tick of this evaluation (24 to a quarter note; usually none or one); `start`, `stop`, `continue`: a pulse in the evaluation
  // they came; `running`: high while the transport runs; `bpm`: the tempo (16383 is 300 bpm); `position`: the ticks since the start (the song position of a device), from 0 again every 168 bars
  outputs: ["clock", "start", "stop", "continue", "running", "bpm", "position"],
  outTypes: { clock: "event", start: "event", stop: "event", continue: "event" },
  // the tempo of the internal clock, in bpm
  knobs: [{ ...mkKnob("tempo", "tempo", 20, 300, 120, "bpm"), fine: 0.5, when: { choice: "device", values: [0] }, hideWhenOff: true }],
  choices: [
    { ...mkChoice("device", "device", ["internal"]), field: true },
    // the transport of the internal clock: a button that starts and stops it (a device has its own transport)
    { ...mkChoice("play", "run", ["off", "on"], 0), toggleOnly: true, startsFirst: true, when: { choice: "device", values: [0] }, connectable: true },
  ],
  layout: [
    // the tempo (internal clock), and right of it the button run (the transport of the internal clock; not there with a device)
    { at: [0, 0], knob: "tempo" },
    // centred on the middle of the circle of the knob beside it (alone in its cell)
    { at: [2, 0], button: "play", span: [2, 1], onArc: true },
  ],
  device: "",
})));
