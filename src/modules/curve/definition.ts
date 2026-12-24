// curve: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, valuesOnly } from "../helpers.ts";
import { CURVE_DEF, CURVE_MAX, CURVE_MIN } from "./core.ts";

// a slim module of one column: the square curve box on top (2 columns of the grid, and as high as it is wide), the knob that bends it right under it
const layout: LayoutItem[] = [
  { at: [0, 0], span: [2, 2], display: "curve" },
  { at: [0, 2], knob: "curve" },
];

// `in`: a value, or a list of them (the voices of a chord, a velocity for each): every value keeps its place and comes out through the curve on `out`.
// `curve`: 0..100 %, straight at 50 %; 0 % lies flat along the bottom (nothing comes out), 100 % along the top (everything at the top).
export const curveDefinition: ModuleKind = { ...valuesOnly(kind("curve", "Curve", "processor", "a value along a curve: straight at 50 %, flat at the ends", () => ({
  inputs: [{ name: "in", type: "value" as const, conn: "none" as const }],
  outputs: ["out"],
  knobs: [mkKnob("curve", "curve", CURVE_MIN, CURVE_MAX, CURVE_DEF, "%")],
  layout,
}))), renameSlots: true };
