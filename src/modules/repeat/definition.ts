// repeat: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";

/** The outputs that pass the `trigger` and the `bpm` on, after the pairs. */
export const REPEAT_THRU = ["trigger", "bpm"];

/** The most pairs of a Repeat: with the two fixed slots they fill two columns of the slots area. */
export const REPEAT_PAIRS_MAX = 10;

// one column: the time (in steps with a trigger, else in 1/16 notes with a tempo, else in ms: one of the three is there) over the button that repeats it
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "steps" },
  { at: [0, 0], knob: "time" },
  { at: [0, 0], knob: "ms" },
  { at: [0, 2], span: [2, 1], button: "repeat" },
];

export const repeatDefinition: ModuleKind = { ...kind("repeat", "Repeat", "processor", "the last time of its inputs again, while its button is held", () => ({
  // the pairs first (`in n` and `out n`: input i and output i are a pair, so one name makes a bus of them); the + slot adds one, the menu of a slot takes it away.
  // `trigger`: the beat (an event): with it the inputs are written at its steps only, the time is in steps and a press goes to the nearest step; without it every change is written
  // when it happens. `bpm`: the tempo of a Clock, for a time in 1/16 notes. `repeat`: the button (a gate: held, the loop plays; a cable on it is a level). The three keep their names
  inputs: [
    { name: "in 1", type: "value" as const, conn: "none" as const },
    { name: "trigger", type: "event" as const, conn: "auto" as const, keepName: true },
    { ...mkSlot("bpm"), keepName: true },
    { name: "repeat", type: "gate" as const, conn: "none" as const, button: true, keepName: true },
  ],
  // `trigger` and `bpm` after the pairs: the inputs passed on, so the Repeats of a chain (nested repetitions) get the beat and the tempo as a bus; each stands at the place of
  // its input (the pairs of the module are by place)
  outputs: ["out 1", ...REPEAT_THRU],
  outTypes: { trigger: "event" as const },
  thru: { trigger: "trigger", bpm: "bpm" },
  laneSlots: { input: "in", output: "out", max: REPEAT_PAIRS_MAX, fixedOutputs: REPEAT_THRU },
  knobs: [
    // with a trigger: the time in steps of it (the trigger is the beat)
    // (a cable on steps and time is taken as the 7 bit value it carries, as it is: 16 is 16)
    { ...mkKnob("steps", "steps", 1, 64, 4), input: { read: "seven" as const, mode: 1 }, whenInput: { slot: "trigger", connected: true }, hideWhenOff: true },
    // with a tempo and no trigger: in sixteenth notes (32nd notes: the menu of the knob), as the time of the Echo
    { ...mkKnob("time", "time", 1, 64, 4, "/16"), input: { read: "seven" as const, mode: 1 }, rangeByChoice: { choice: "stepunit", ranges: [[1, 64], [1, 128]] }, unitByChoice: { choice: "stepunit", units: ["/16", "/32"] }, whenInput: [{ slot: "bpm", connected: true }, { slot: "trigger", connected: false }], hideWhenOff: true },
    // with neither: in ms, turned logarithmically
    { ...mkKnob("ms", "time", 50, 4000, 500, "ms"), curve: "log" as const, whenInput: [{ slot: "bpm", connected: false }, { slot: "trigger", connected: false }], hideWhenOff: true },
  ],
  choices: [mkChoice("stepunit", "step unit", ["1/16", "1/32"])],
  layout,
})), renameSlots: true };
