// slew: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { clockSlot, CLOCK_RENAMES } from "../sync.ts";

/** The most of the knob: 1024 ms, or 1024/1024 of a whole note with a tempo; in rate mode 1024 7-bit steps a second (or a quarter note). */
export const SLEW_MAX = 1024;

// one column: the knob, the button of the mode under it
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "slew" },
  { at: [0, 2], span: [2, 1], button: "mode" },
];

// `in`: a value, or a list of them (each voice slews by itself); `out`: the same, slewed. `clock`: the ticks of the Clock: time in 1/1024 of a whole note, rate per quarter note, counted in its ticks.
export const slewDefinition: ModuleKind = { ...valuesOnly(kind("slew", "Slew", "processor", "a value that follows its input no faster than set: in a time, or at a rate", () => ({
  inputs: [{ name: "in", type: "value" as const, conn: "none" as const }, { ...clockSlot("none"), keepName: true }],
  outputs: ["out"],
  knobs: [
    // time: every change takes this long (ms; 1/1024 of a whole note with a tempo); rate: at most so many 7-bit steps a second (a quarter note with a tempo); 0: no slew
    {
      ...mkKnob("slew", "time", 0, SLEW_MAX, 0, "ms"),
      curve: "log" as const,
      labelByChoice: { choice: "mode", labels: ["time", "rate"] },
      unitByChoice: { choice: "mode", units: ["ms", "/s"] },
      unitByInput: { slot: "clock", unit: "/1024", format: "fraction" as const, byChoice: { choice: "mode", units: ["/1024", "/4"], formats: ["fraction" as const, "" as const] } },
    },
  ],
  choices: [{ ...mkChoice("mode", "mode", ["time", "rate"]), plain: true }],
  layout,
}))), renameSlots: true, slotRenames: CLOCK_RENAMES };
