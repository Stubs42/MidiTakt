import { kind, mkKnob } from "../helpers.ts";

export const DELAY_PAIRS_MAX = 4;

export const delayDefinition = kind("delay", "Delay", "processor", "delay voices for swing and microtiming", () => ({
  inputs: [
    { name: "in 1", type: "value", conn: "none" },
    { name: "delays", type: "value", conn: "none" },
    { name: "bpm", type: "value", conn: "none" },
  ],
  outputs: ["out 1"],
  laneSlots: { input: "in", output: "out", max: DELAY_PAIRS_MAX, fixedOutputs: [] },
  knobs: [{ ...mkKnob("delay", "delay", 0, 127, 0), format: "percent", input: { read: "seven", mode: 0 } }],
  layout: [{ at: [0, 0], knob: "delay" }],
}));
