// math: the calculation of the module: the operations of the three stages on whole numbers (or with fractions when float is on), and how a result is put on a cable in 7 or 14 bit units. Pure.

import { from7, SIGNAL_MAX, to7 } from "../../platform/signal.ts";

/** The operations of the first stage, as the button shows them (the order is saved: a new one goes at the end). */
export const OPERATIONS = ["a1 + b1", "a1 − b1", "a1 × b1", "a1 ÷ b1", "a1 mod b1", "min", "max", "a1 ^ b1"] as const;

/** Later stages can also run the noncommutative operations with the operands reversed. */
const stageOperations = (a: string, b: string): string[] => [
  "off", `${a} + ${b}`, `${a} − ${b}`, `${b} − ${a}`, `${a} × ${b}`, `${a} ÷ ${b}`, `${b} ÷ ${a}`,
  `${a} mod ${b}`, `${b} mod ${a}`, "min", "max", `${a} ^ ${b}`, `${b} ^ ${a}`,
];
export const OPERATIONS2 = stageOperations("a2", "b2");
export const OPERATIONS3 = stageOperations("a3", "b3");

/** For each entry of the operations of a later stage (after `off`): the operation of OPERATIONS and whether the numbers go in the other way round. */
const SECOND: { op: number; swap: boolean }[] = [
  { op: 0, swap: false }, { op: 1, swap: false }, { op: 1, swap: true }, { op: 2, swap: false }, { op: 3, swap: false }, { op: 3, swap: true },
  { op: 4, swap: false }, { op: 4, swap: true }, { op: 5, swap: false }, { op: 6, swap: false }, { op: 7, swap: false }, { op: 7, swap: true },
];

/** The largest number a calculation gives (a power can be huge). */
export const MATH_LIMIT = 1e9;

/** Apply an operation, rounding its result unless floating-point intermediates are enabled. */
export function calculate(op: number, a: number, b: number, floating = false): number {
  let r: number;
  switch (op) {
    case 0: r = a + b; break;
    case 1: r = a - b; break;
    case 2: r = a * b; break;
    case 3: r = b === 0 ? 0 : a / b; break;
    case 4: r = b === 0 ? 0 : a % b; break;
    case 5: r = Math.min(a, b); break;
    case 6: r = Math.max(a, b); break;
    case 7: r = Math.pow(a, b); break;
    default: r = 0;
  }
  if (Number.isNaN(r)) return 0;
  return Math.max(-MATH_LIMIT, Math.min(MATH_LIMIT, floating ? r : Math.round(r)));
}

/** The result of a later stage (an index of its operations: OPERATIONS2 or OPERATIONS3) on the result before and the number of the stage; `off` gives the result before. */
export function calculateStage(op: number, before: number, number: number, floating = false): number {
  const s = SECOND[op - 1];
  if (!s) return before;
  return s.swap ? calculate(s.op, number, before, floating) : calculate(s.op, before, number, floating);
}

/** The number that goes on the cable: the result as it is, held between 0 and 16383 (what the 14 bit value of a cable can be). */
export function cableNumber(result: number, bits: 7 | 14 = 14): number {
  const whole = Math.max(0, Math.min(SIGNAL_MAX, Math.round(result)));
  return bits === 7 ? from7(to7(whole)) : whole;
}
