// index: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob } from "../helpers.ts";

/** The voices the knob can point at, counted from 0: 64, as many as the lanes of a Turing. */
export const INDEX_VOICES = 64;

/** The most channels of an Index (an input and its output are one): 8, the width of the slots area in two columns. */
export const INDEX_PAIRS_MAX = 8;

// one knob on the left, the channels in the slots area
const layout: LayoutItem[] = [{ at: [0, 0], knob: "index" }];

// the voice at one index, for each channel: one knob says which voice, and every channel gives that voice out of its own list (`in n` and `out n` are one channel,
// as the pairs of a Repeat; the + slot adds one, the menu of an input takes it away). The knob counts from 0. An index past the voices of a list gives 0, and so does
// a list without a voice. No bus (the inputs are connected by hand) and nothing held: what comes in on a cable goes out at once, and the channels are read again
// when the index changes or a cable is connected. The knob can be connected: a cable's number is the index
export const indexDefinition: ModuleKind = kind("index", "Index", "processor", "the voice at one index, for each channel", () => ({
  inputs: [{ name: "in 1", type: "value" as const, conn: "none" as const }],
  outputs: ["out 1"],
  laneSlots: { input: "in", output: "out", max: INDEX_PAIRS_MAX, fixedOutputs: [] },
  knobs: [{ ...mkKnob("index", "index", 0, INDEX_VOICES - 1, 0), step: 1, morph: "switch" as const, input: { read: "number" as const, mode: 0 } }],
  layout,
}));
