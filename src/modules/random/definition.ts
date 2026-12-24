// random: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkKnob, mkSlot, idKnob } from "../helpers.ts";
import { valuesOnly } from "../helpers.ts";

export const randomDefinition: ModuleKind = valuesOnly(kind("random", "Random", "modulator", "random values in cycles, with a cycle and a loop event", () => ({
  // `reset` starts it from the beginning (a key, the Control track, the start of the sequencer, or the trigger of another Random: nesting): the first step
  // after it is step 0 of the loop, it plays the first value and does not move the loop on (as the first step after a reset of a Turing)
  // `step`: the events that count it (a 1/16 clock of the Track, found by name, or the `step` of a module before it); each one is a unit of `cycle` and `length`
  inputs: [{ ...mkSlot("step"), type: "event" as const }, { ...mkSlot("reset"), type: "event" as const }],
  // `value` (14 bit, between low and high) changes at the start of every cycle; `cycle` is an event at that moment (after every `cycle` steps, a new value even if it happens to be the same);
  // `loop` is an event at the start of every loop: with the first step after a start or a reset, and every time `length` runs out (never again with the length ∞),
  // so it is on the step grid like the first clock of a Div after its reset
  // `step` and `reset`: the inputs passed on, so the modules after it get them as a bus
  // `count` and `cycles`: which cycle of the loop plays, from 1 (14 bit: past 16383 it starts again at 1), and how many begin in a loop (⌈length / cycle⌉, 0 for ∞);
  // plain numbers, after the others so saved cables keep their places
  // `progress`: how far it is into its cycle, 0 at its start, rising towards 16383 by its end
  outputs: ["value", "cycle", "loop", "step", "reset", "count", "cycles", "progress"],
  outTypes: { value: "value", cycle: "event", loop: "event", step: "event", reset: "event", count: "value", cycles: "value", progress: "value" },
  thru: { step: "step", reset: "reset" },
  // cycle: how often it makes a new value, in steps (events of `step`). length: after this many steps it resets itself,
  // reads its seed again and counts its steps from 0, so the loop comes again as long as the seed stays (0, shown as ∞: it does not reset itself). The seed is
  // read only at the start and at a reset: a seed from another Random that changes slowly gives a new loop every time it changes.
  knobs: [
    { ...mkKnob("seed", "seed", 0, 16383, 0), morph: "switch" as const, step: 16, fine: 2, input: { read: "number" as const, mode: 0 }, zeroText: "random" },
    // cycle and length: a cable is a number of steps, combined with the knob by its mode (offset by default, the knob adds to the number; a number from a Math module arrives as it is)
    { ...mkKnob("cycle", "cycle", 1, 16383, 16), fine: 0.25, input: { read: "number" as const, mode: 1 } },
    { ...mkKnob("length", "length", 0, 16383, 0), fine: 0.25, zeroText: "∞", input: { read: "number" as const, mode: 1 } },
    { ...mkKnob("low", "low", 0, 16383, 0), fine: 4 },
    { ...mkKnob("high", "high", 0, 16383, 16383), fine: 4 },
    idKnob(),
  ],
  layout: [
    // the scope of the values it makes spans the module (6 wide, one knob row high) above the knobs; the knobs fill two rows of three
    { at: [0, 0], span: [6, 2], display: "scope" },
    // the seed is a number field with its name above it (half a knob high), so that the seeds can be read: it shows the seed that comes in
    { at: [0, 2], knob: "cycle" },
    { at: [2, 2], knob: "length" },
    { at: [4, 2], value: "seed", label: true },
    { at: [0, 4], knob: "low" },
    { at: [2, 4], knob: "high" },
  ],

})));
