import { kind, valuesOnly } from "../helpers.ts";
import type { InSlot, ModuleKind } from "../types.ts";

export const OSC_INPUTS_MAX = 8;
/** the width a new Osc comes up with (two grid columns wider), and the narrowest it can be made */
export const OSC_WIDTH = 3;
export const OSC_WIDTH_MIN = 1;
export const OSC_WIDTH_MAX = 72;

export const oscInput = (id: number): InSlot => ({ name: `in ${id}`, type: "value", conn: "none", manual: true });
const per = (value: number): number[] => Array<number>(OSC_INPUTS_MAX).fill(value);

export const oscDefinition: ModuleKind = {
  ...valuesOnly(kind("osc", "Osc", "output", "watch the live values of several inputs on a scrolling display", () => ({
    inputs: [oscInput(1)],
    outputs: [],
    knobs: [],
    laneSlots: { input: "in", output: "", max: OSC_INPUTS_MAX, fixedOutputs: [] },
    tables: {
      hue: per(-1), offset: per(0), scale: per(100), token: per(0),
      nextToken: [1], scroll: [1],
    },
    layout: [{ at: [0, 0], span: [OSC_WIDTH, 6], display: "scope", grow: true }],
  }))),
  resize: { min: OSC_WIDTH_MIN, max: OSC_WIDTH_MAX },
};
