// fader: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, mkChoice, mkSlot } from "../helpers.ts";
import { clockSlot, CLOCK_RENAMES } from "../sync.ts";

// fades a value in and out (for a volume CC): an event toggles it, the times are in quarter notes (128 = 32 bars of 4/4), 0 = at once
export const faderDefinition: ModuleKind = { ...valuesOnly(kind("fader", "Fader", "modulator", "fades a value in and out, toggled by an event", () => ({
  // the trigger is a button (pressed by hand, an event assigned to it); the display shows the level between the lines of min (red) and max (green)
  // `clock`: the ticks of a Clock: the times are in quarter notes, counted in its ticks; without a cable at 120 bpm
  inputs: [{ name: "toggle", type: "event", conn: "none", button: true }, { name: "gate", type: "gate", conn: "none", button: true }, clockSlot()],
  outputs: ["level"],
  knobs: [mkKnob("in", "beats in", 0, 128, 4, "♩"), mkKnob("out", "beats out", 0, 128, 4, "♩"), mkKnob("max", "max", 0, 127, 100), mkKnob("min", "min", 0, 127, 0)],
  // loop: a fade in that is complete turns into the fade out (a toggle is a one shot; a gate that stays high goes on in and out, like an LFO)
  choices: [{ ...mkChoice("loop", "loop", ["off", "on"]), connectable: true }],
  layout: [
    // the times, the two ends (min may be above max: the fade runs downwards), then the buttons (a key toggles, a key held opens, loop) and the display
    { at: [0, 0], knob: "in" },
    { at: [2, 0], knob: "out" },
    { at: [0, 2], knob: "min" },
    { at: [2, 2], knob: "max" },
    // the last two rows: toggle and gate, then loop and the display (half height, left to right) in the lower right corner
    { at: [0, 4], button: "toggle" },
    { at: [2, 4], button: "gate" },
    { at: [0, 5], button: "loop" },
    { at: [2, 5], display: "level", span: [2, 1] },
  ],
}))), slotRenames: CLOCK_RENAMES };
