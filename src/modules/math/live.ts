// math: what it does: every evaluation, voice by voice, r1 = a1 with b1 by the first operation, r2 = a2 (r1 when not cabled) with b2 by the second, r3 = a3 (r2 when not cabled) with b3
// by the third; a stage that is off passes the result before it on. The results go out in their 7 or 14 bit units (held between 0 and the top of the cable); the page is shown the first voice.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { cableNumber, calculate, calculateStage } from "./core.ts";
import { MATH_OPERANDS, MATH_RESULTS, mathBits, mathFloat } from "./model.ts";

export interface MathViewState {
  r: [number, number, number];
  held: [boolean, boolean, boolean];
  voices: [number, number, number];
  operands: Record<string, number | undefined>;
}

const emptyView = (): MathViewState => ({ r: [0, 0, 0], held: [false, false, false], voices: [0, 0, 0], operands: {} });

class MathRuntime implements StageRuntime {
  shown = emptyView();
  view(): MathViewState { return this.shown; }
  up(): void { this.shown = emptyView(); }
}

const voiceAt = (list: Signal, voice: number): number | undefined => list[Math.min(voice, list.length - 1)];

export function mathNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const choice = (id: string, def: number): number => Math.max(0, Math.round(m.choices?.find((x) => x.id === id)?.value ?? def));
  const op1 = choice("operation", 2);
  const op2 = choice("operation2", 0);
  const op3 = choice("operation3", 0);
  const floating = mathFloat(m);
  const bits = MATH_RESULTS.map((id) => mathBits(m, id));
  return {
    id: m.id,
    eval: (ctx, write) => {
      const inputs = MATH_OPERANDS.map((operand) =>
        liveSlot(c, at, operand.slot, ctx) ?? ("before" in operand ? null : [Math.round(liveKnob(c, at, operand.field, ctx))]));
      const size = Math.max(1, ...inputs.map((signal) => signal?.length ?? 0));
      const raw: [number[], number[], number[]] = [[], [], []];
      const operands: MathViewState["operands"] = {};
      for (let i = 0; i < size; i++) {
        const a1 = voiceAt(inputs[0]!, i);
        const b1 = voiceAt(inputs[1]!, i);
        const r1 = a1 === undefined || b1 === undefined ? undefined : calculate(op1, a1, b1, floating);
        const a2 = inputs[2] === null ? r1 : voiceAt(inputs[2], i);
        const b2 = voiceAt(inputs[3]!, i);
        const r2 = op2 === 0 ? r1 : a2 === undefined || b2 === undefined ? undefined : calculateStage(op2, a2, b2, floating);
        const a3 = inputs[4] === null ? r2 : voiceAt(inputs[4], i);
        const b3 = voiceAt(inputs[5]!, i);
        const r3 = op3 === 0 ? r2 : a3 === undefined || b3 === undefined ? undefined : calculateStage(op3, a3, b3, floating);
        if (r1 !== undefined) raw[0].push(r1);
        if (r2 !== undefined) raw[1].push(r2);
        if (r3 !== undefined) raw[2].push(r3);
        if (i === 0) Object.assign(operands, { a: a1, b: b1, a2, c: b2, a3, d: b3 });
      }
      MATH_RESULTS.forEach((id, stage) => write(id, raw[stage].map((result) => cableNumber(result, bits[stage]))));
      const rt = ctx.runtime?.(m.id, () => new MathRuntime());
      if (rt) {
        const r: MathViewState["r"] = [raw[0][0] ?? 0, raw[1][0] ?? 0, raw[2][0] ?? 0].map(Math.round) as MathViewState["r"];
        rt.shown = {
          r,
          held: [cableNumber(r[0]) !== r[0], cableNumber(r[1]) !== r[1], cableNumber(r[2]) !== r[2]],
          voices: [raw[0].length, raw[1].length, raw[2].length],
          operands,
        };
      }
    },
  };
}
