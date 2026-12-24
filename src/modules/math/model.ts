// math: the module's saved settings and how its fields read: the operand slots and the result fields, 7 or 14 bit per field, float, and the upgrade that moves old knob cables onto the slots.

import { from7 } from "../../platform/signal.ts";
import { mapModule, resolve } from "../../ui/chain.ts";
import type { Chain, Knob, Module } from "../types.ts";

// Keep the former field IDs so saved values, cables, and Scenes still refer to the same operands.
export const MATH_OPERANDS = [
  { slot: "a1", field: "a", initial: 4 }, { slot: "b1", field: "b", initial: 4 },
  { slot: "a2", field: "a2", before: "r1" }, { slot: "b2", field: "c", initial: 2 },
  { slot: "a3", field: "a3", before: "r2" }, { slot: "b3", field: "d", initial: 2 },
] as const;

export const MATH_RESULTS = ["r1", "r2", "r3"] as const;
const fields: readonly string[] = [...MATH_OPERANDS.map((operand) => operand.field), ...MATH_RESULTS];

export const mathBits = (m: Module, field: string): 7 | 14 =>
  m.tables?.mathBits?.[fields.indexOf(field)] === 7 ? 7 : 14;
export const mathFloat = (m: Module): boolean => m.tables?.mathFloat?.[0] === 1;

export function setMathBits(c: Chain, id: string, field: string, bits: 7 | 14): Chain {
  return mapModule(c, id, (m) => ({
    ...m, tables: { ...m.tables, mathBits: fields.map((key) => key === field ? bits : mathBits(m, key)) },
  }));
}

export function setMathFloat(c: Chain, id: string, enabled: boolean): Chain {
  return mapModule(c, id, (m) => ({ ...m, tables: { ...m.tables, mathFloat: [Number(enabled)] } }));
}

/**
 * An operand is cabled on its slot only: a cable that a project of before has on the operand's knob (`a`, `b`, `c`, `d`, connectable until then) moves to its slot when the slot has
 * none, and the knob is left without one.
 */
export function upgradeMathOperands(m: Module): Module {
  if (m.type !== "math") return m;
  const moved = new Map<string, Module["knobs"][number]["conn"]>();
  for (const operand of MATH_OPERANDS) {
    const k = m.knobs.find((x) => x.id === operand.field);
    if (k && k.conn !== "none" && k.conn !== "auto") moved.set(operand.slot, k.conn);
  }
  if (moved.size === 0) return m;
  return {
    ...m,
    inputs: m.inputs.map((s) => (moved.has(s.name) && s.conn === "none" ? { ...s, conn: moved.get(s.name)! } : s)),
    knobs: m.knobs.map((k) => (MATH_OPERANDS.some((operand) => operand.field === k.id) ? { ...k, conn: "none" as const } : k)),
  };
}

export function mathOperand(c: Chain, at: number, k: Knob) {
  const operand = MATH_OPERANDS.find((entry) => entry.field === k.id);
  if (!operand) return null;
  const slot = c.modules[at].inputs.find((input) => input.name === operand.slot);
  const source = slot ? resolve(c, at, slot.name, slot.conn) : null;
  const before = "before" in operand ? operand.before : undefined;
  return { source, before, fixed: !!source || !!before };
}

/** Format unclamped results in the chosen units. Intermediate fractions are never shown. */
export function mathText(bits: 7 | 14, number: number): string {
  const whole = Math.round(number);
  return String(bits === 7 ? Math.floor(whole / 128) : whole);
}

export function mathFieldDisplay(m: Module, field: string) {
  if (mathBits(m, field) !== 7) return null;
  const format = (value: number): string => mathText(7, value);
  return {
    format, edit: format,
    parse: (text: string): number | null => {
      const value = Number(text.trim());
      return text.trim() && Number.isInteger(value) && value >= 0 && value <= 127 ? from7(value) : null;
    },
  };
}
