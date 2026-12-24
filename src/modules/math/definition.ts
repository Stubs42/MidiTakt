// math: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { OPERATIONS, OPERATIONS2, OPERATIONS3 } from "./core.ts";

import { MATH_OPERANDS, MATH_RESULTS } from "./model.ts";

const layout: LayoutItem[] = MATH_RESULTS.flatMap((result, stage): LayoutItem[] => {
  const row = stage * 4;
  return [
    { at: [0, row], span: [3, 1], value: MATH_OPERANDS[stage * 2].field, label: true, labelLeft: true },
    { at: [0, row + 1], span: [3, 1], value: MATH_OPERANDS[stage * 2 + 1].field, label: true, labelLeft: true },
    { at: [0, row + 2], span: [3, 1], button: stage === 0 ? "operation" : `operation${stage + 1}`, noLabel: true },
    { at: [0, row + 3], span: [3, 1], display: result },
  ];
});

export const mathDefinition: ModuleKind = valuesOnly(kind("math", "Math", "processor", "multivoice calculations in three stages", () => ({
  inputs: MATH_OPERANDS.map(({ slot }) => ({ name: slot, type: "value", conn: "none", manual: true })),
  outputs: [...MATH_RESULTS],
  outTypes: { r1: "value", r2: "value", r3: "value" },
  knobs: MATH_OPERANDS.map((operand) => ({
    ...mkKnob(operand.field, operand.slot, 0, 16383, "initial" in operand ? operand.initial : 0),
    // (an operand is cabled on its slot, not on its knob)
    input: { read: "number", mode: 0 }, fine: 0.25, connectable: false,
  })),
  choices: [
    { ...mkChoice("operation", "operation", [...OPERATIONS], 2), plain: true },
    { ...mkChoice("operation2", "operation 2", [...OPERATIONS2], 0), plain: true },
    { ...mkChoice("operation3", "operation 3", [...OPERATIONS3], 0), plain: true },
  ],
  fill: true,
  layout,
})));
