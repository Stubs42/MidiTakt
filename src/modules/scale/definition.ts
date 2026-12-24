// scale: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, mkChoice } from "../helpers.ts";
import { noteInputs } from "../notesin.ts";

/** The pitch classes of the black keys. */
const BLACK_KEYS = [1, 3, 6, 8, 10];

/** The twelve keys of the Scale module. */
export const SCALE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

/** The width of the keyboard in grid columns: as wide as the narrowest a module can be (the width its title needs), so the keys reach both borders with the weights off, and the same keys stand beside the weights with them on. */
export const KEY_COLUMNS = 3;

/** The layout of the module as it always was: a vertical keyboard like a real one seen from the side, the highest key on top (the black keys lie across the white ones), the whole body in twelve equal rows;
 * the weight of each key is a field beside it while the weights are on (0..127 shown in percent: drag it like a knob or type it). */
export function scaleLayout(weights: boolean): LayoutItem[] {
  return SCALE_NAMES.flatMap((_, pc): LayoutItem[] => {
    const black = BLACK_KEYS.includes(pc);
    // the white keys continue behind the black key above and below them
    const extend: ("up" | "down")[] = black ? [] : [...(BLACK_KEYS.includes(pc + 1) ? ["up" as const] : []), ...(BLACK_KEYS.includes(pc - 1) ? ["down" as const] : [])];
    return [
      { at: [0, 11 - pc], span: [KEY_COLUMNS, 1], key: `k${pc}`, black, ...(extend.length > 0 ? { extend } : {}) },
      ...(weights ? [{ at: [KEY_COLUMNS, 11 - pc], span: [2, 1], value: `w${pc}` } as LayoutItem] : []),
    ];
  });
}

const zeros = (): number[] => new Array<number>(12).fill(0);

// a keyboard of one octave to play with the mouse or a finger: a key plays while it is held, a latched key stays (Shift, or a long press); the keys that are down are the scale (the lowest is its root). Its weights
// (one for each key, 0..127 shown in percent) can be switched off in the menu of the keyboard; then the fields and the `weights` output are gone
export const scaleDefinition: ModuleKind = valuesOnly(kind("scale", "Scale", "source", "a small keyboard: a scale or a chord by hand, with weights", () => ({
  // the keys that are down are the voices (lowest first); a note on `pitch`, `gate` and `velocity` (connected by hand) is the key of its name played
  inputs: noteInputs(),
  // `velocity`: 100 for a key down on the screen, the velocity of a note that comes in for its key
  outputs: ["gate", "pitch", "velocity"],
  outTypes: { gate: "gate", pitch: "pitch", velocity: "value", weights: "value" },
  optionalOutputs: { weights: "weights" },
  knobs: [
    ...SCALE_NAMES.map((n, pc) => ({ ...mkKnob(`w${pc}`, n, 0, 127, 64), connectable: false, format: "percent" as const })),
    // the octave of the lowest key (the keyboard starts at its C; C4 is MIDI note 60): drag on the name of the key, the wheel, Page up and Page down
    { ...mkKnob("octave", "octave", -1, 8, 4), connectable: false },
  ],
  // latch (menu of the module): on, a press on a key toggles it (it stays down until it is pressed again), without Shift or a long press
  choices: [mkChoice("weights", "weights", ["off", "on"], 0), mkChoice("latch", "latch", ["off", "on"], 0), mkChoice("mono", "monophonic", ["off", "on"], 0)],
  // C major is latched to begin with
  tables: { held: zeros(), latched: [100, 0, 100, 0, 100, 100, 0, 100, 0, 100, 0, 100] },
  fill: true,
  layout: scaleLayout(false),
})));
