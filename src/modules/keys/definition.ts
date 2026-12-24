// keys: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob } from "../helpers.ts";
import { noteInputs } from "../notesin.ts";

/** The width of the module in grid columns: a white key is one column wide, so an octave (C to B) is 7 columns to begin with (the first row has the octave knob, its two buttons one column wide, the velocity knob and its buttons); the widest it can be made shows the whole range of MIDI notes (75 white keys). */
export const KEYS_COLS = 7;
export const KEYS_COLS_MAX = 75;
/** The rows of the keyboard (the module is as high as every module: one row of knobs above, the keyboard below). */
export const KEYS_ROWS = 4;

const layout: LayoutItem[] = [
  { at: [0, 0], knob: "octave" },
  // the two buttons beside the octave knob: an octave up, an octave down
  { at: [2, 0], span: [1, 2], display: "octave" },
  { at: [3, 0], knob: "velocity" },
  { at: [5, 0], span: [2, 1], button: "yvel" },
  { at: [5, 1], span: [2, 1], button: "latch" },
  { at: [0, 2], span: [KEYS_COLS, KEYS_ROWS], display: "keys", grow: true },
];

const zeros = (): number[] => new Array<number>(128).fill(0);

export const keysDefinition: ModuleKind = {
  ...kind("keys", "Keys", "source", "a keyboard on the screen: play notes, latch a chord", () => ({
    // the keys that are down are the voices (lowest first); the notes on `pitch`, `gate` and `velocity` (connected by hand) are keys played too
    inputs: noteInputs(),
    outputs: ["gate", "pitch", "velocity"],
    knobs: [
      // the octave of the lowest key that is shown (the keyboard starts at a C; C4 is MIDI note 60; with a wide module the keyboard moves down so that the last key is at the right end)
      { ...mkKnob("octave", "octave", -1, 8, 3), connectable: false },
      // the velocity of a key (when it does not come from the height of the click)
      { ...mkKnob("velocity", "velocity", 1, 127, 100), when: { choice: "yvel", values: [0] }, hideWhenOff: true },
    ],
    // yvel: the velocity comes from the height where a key is pressed: the upper end is soft, the lower end loud (set in the menu of the keyboard)
    choices: [
      { ...mkChoice("yvel", "velocity", ["fixed", "by height"]), plain: true },
      // latch on: a press latches the key (as a press with Shift does)
      { ...mkChoice("latch", "latch", ["off", "on"]), plain: true },
    ],
    // the keys that are down (1..127: the velocity, 0: up), by MIDI note: `held` while the mouse (or a finger) is on the key, `latched` until the key is latched off (shift and click)
    tables: { held: zeros(), latched: zeros() },
    layout,
  })),
  resize: { min: KEYS_COLS, max: KEYS_COLS_MAX },
};
