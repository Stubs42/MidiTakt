// humanizer: the definition: gate, pitch and velocity in and out, an optional delay input, and the knobs timing and velocity, which set how far each hit may vary.

import { kind, mkKnob, mkSlot } from "../helpers.ts";

export const humanizerDefinition = kind("humanizer", "Humanizer", "processor", "per-hit timing and velocity variation", () => ({
  inputs: [
    mkSlot("gate"), mkSlot("pitch"), mkSlot("velocity"),
    { ...mkSlot("delay"), conn: "none", manual: true },
  ],
  outputs: ["gate", "pitch", "velocity"],
  knobs: [
    mkKnob("timing", "timing", 0, 127, 0, "ms"),
    mkKnob("velocity", "velocity", 0, 127, 0),
  ],
  layout: [{ at: [0, 0], knob: "timing" }, { at: [0, 2], knob: "velocity" }],
}));
