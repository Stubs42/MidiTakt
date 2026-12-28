// gate: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, valuesOnly, mkKnob, mkSlot } from "../helpers.ts";
import { MIN_GATE_MS } from "../../platform/build.ts";

/** The longest gate: 14 bit, in milliseconds, or in units of 1/2048 of a whole note while `bpm` is connected. */
export const GATE_LENGTH_MAX = 16383;

// one column: threshold, length and under them the button of the choice (the size and style of the source button of the Turing module)
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "threshold" },
  { at: [0, 2], knob: "length" },
  { at: [0, 4], span: [2, 1], button: "long" },
  { at: [0, 5], span: [2, 1], button: "heat" },
];

export const gateDefinition: ModuleKind = valuesOnly(kind("gate", "Gate", "modulator", "a gate from a value, on a trigger", () => ({
  // `in`: the value (a cv of the Turing module, a Random, any value). `trigger`: when to look at it (the step event of the Turing module, a key); without a trigger the rise of `in` makes a gate.
  // `bpm`: the tempo (the `bpm` of the Clock): the length is then in units of 1/2048 of a whole note. `lengths`: a list, a length for each voice (the knob length works with it as its mode says; it is not found by itself)
  // `in` may have many voices: each makes a gate of its own, and `gate` has as many values
  inputs: [mkSlot("in"), { ...mkSlot("trigger"), type: "event" as const }, mkSlot("bpm"), { ...mkSlot("lengths"), conn: "none" as const }, { name: "seed", type: "value", conn: "none", optional: "heat" }],
  // `gate`: high while the gate is open, low otherwise
  // `pre`: for each voice the random decision of its latest hit (as the Drums one): 127 played, 0 dropped by the heat, 64 none (a sure hit, no hit, the mode threshold); with a trigger
  // every trigger writes every voice (step conditions: fed back to a Sequencer's `pre` by a late cable)
  outputs: ["gate", "velocity", "pre"],
  outTypes: { gate: "gate" },
  knobs: [
    // an inverse threshold in 7 bit units: a value opens a gate when value + threshold reaches 127 (0 opens nothing, 1 only the top, 127 every value); turned to the right there are more gates, with random values it is the
    // chance of a gate (0 never, 100 % always)
    { ...mkKnob("threshold", "threshold", 0, 127, 64), format: "percent" as const, labelByChoice: { choice: "heat", labels: ["threshold", "heat"] } },
    // the length of a gate (14 bit, so a Random or a cv can set it; the turn is exponential but the value is the time): in milliseconds, or, while `bpm` is connected, in units of 1/2048 of a whole note
    // (shown as a fraction of a whole note: 128 is 1/16, 512 is 1/4, 2048 is a bar of 4/4). One knob, the same number; only the unit changes
    { ...mkKnob("length", "length", MIN_GATE_MS, GATE_LENGTH_MAX, 128, "ms"), curve: "log" as const, fine: 2, step: 8, unitByInput: { slot: "bpm", unit: "/2048", format: "fraction" as const }, list: { slot: "lengths", mode: 0 } },
    // the salt of its heat draws
    idKnob(),
  ],
  // long gates: a trigger that comes while a gate is open ends it and starts a new one (retrigger: a new note) or only keeps it open for another length (prolong), or is left out: the gate keeps its own length (ignore). It has a meaning only with a trigger cable
  choices: [{ ...mkChoice("long", "long gates", ["retrigger", "prolong", "ignore"]), plain: true, whenInput: { slot: "trigger", connected: true }, connectable: true }, { ...mkChoice("heat", "mode", ["threshold", "heat"]), plain: true, connectable: true }],
  layout,
})));
