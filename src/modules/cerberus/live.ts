// cerberus: what it does. Every gate that rises is judged once, by the stages that are on, and the verdict holds until the gate falls: the voice goes out with its gate, or with the gate low. The pitch is not touched.

import { draw } from "../../core/hash.ts";
import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, noteOf } from "../../platform/signal.ts";
import { idOf } from "../helpers.ts";
import { preValue } from "../drums/tables.ts";
import type { Chain } from "../types.ts";

/** What the page may show: the state of the pool filter (the button is lit while it is on). `idle`: it has nothing to work with (no `pitch` or no `pool` connected). */
export interface CerberusViewState {
  pool: "on" | "off" | "idle";
}

export class CerberusRuntime implements StageRuntime {
  started = false;
  poolOn = true;
  /** the button was pressed since the last evaluation */
  hand = false;
  /** for each voice: was its gate up at the evaluation before, and the verdict of the gate that is up */
  up_: boolean[] = [];
  verdict: boolean[] = [];
  /** for each voice the random decision of the heat at its latest rise, the `pre` output */
  pre: number[] = [];
  /** which of the event inputs were high at the evaluation before (an event counts when it rises) */
  high: Record<string, boolean> = {};
  shown: CerberusViewState = { pool: "idle" };

  view(): CerberusViewState {
    return this.shown;
  }
  press(): void {
    this.hand = true;
  }
  up(): void {
    this.started = false;
    this.hand = false;
    this.up_ = [];
    this.verdict = [];
    this.pre = [];
    this.high = {};
  }
}

/** The number of a value (0..1) on voice `i`: the voice's own value, else the first. */
const unit = (sig: readonly number[], i: number): number => Math.max(0, Math.min(1, (sig[i] ?? sig[0] ?? 0) / SIGNAL_MAX));

export function cerberusNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const key = `cerberus.${idOf(m)}`;
  const start = (m.choices?.find((x) => x.id === "start")?.value ?? 0) === 1 ? false : true;
  const valueGate = (m.choices?.find((x) => x.id === "valuegate")?.value ?? 0) === 1;
  const heatGate = (m.choices?.find((x) => x.id === "heatgate")?.value ?? 0) === 1;
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new CerberusRuntime());
      const gateIn = liveSlot(c, at, "gate", ctx) ?? [];
      const pitchIn = liveSlot(c, at, "pitch", ctx);
      const poolIn = liveSlot(c, at, "pool", ctx);
      // (the gate itself is the value or the heat while it is switched so and the input is not connected)
      const valueFromGate = valueGate && liveSlot(c, at, "value", ctx) === null;
      const heatFromGate = heatGate && liveSlot(c, at, "heat", ctx) === null;
      const valueIn = valueFromGate ? gateIn : liveSlot(c, at, "value", ctx);
      const heatIn = heatFromGate ? gateIn : liveSlot(c, at, "heat", ctx);
      // with value from gate or heat from gate in play (on, and its input not connected), a gate is up while it is above 0 (a soft note is a note), else from the half on
      const isUp = (g: number): boolean => (valueFromGate || heatFromGate ? g > 0 : g >= SIGNAL_HALF);
      const seedIn = liveSlot(c, at, "seed", ctx);
      if (!rt) {
        // (a live path without a runtime: nothing is kept, every gate passes)
        write("gate", [...gateIn]);
        write("pre", gateIn.map(() => preValue(null)));
        return;
      }
      if (!rt.started) {
        rt.started = true;
        rt.poolOn = start;
      }
      const rose = (name: string): boolean => {
        const sig = liveSlot(c, at, name, ctx);
        const now = !!sig && sig.some((v) => v >= SIGNAL_HALF);
        const before = rt.high[name] ?? false;
        rt.high[name] = now;
        return now && !before;
      };
      if (rose("toggle") || rt.hand) rt.poolOn = !rt.poolOn;
      rt.hand = false;

      const threshold = Math.max(0, Math.min(1, liveKnob(c, at, "threshold", ctx) / 100));
      const heatKnob = Math.max(0, Math.min(1, liveKnob(c, at, "heat", ctx) / 100));
      const poolActive = rt.poolOn && pitchIn !== null && poolIn !== null;
      const pool = poolActive ? new Set(poolIn.map(noteOf)) : null;

      const out: number[] = [];
      gateIn.forEach((g, i) => {
        const high = isUp(g);
        if (high && !rt.up_[i]) {
          // a gate rises: judged now
          let pass = true;
          if (pool && pitchIn) pass = pool.has(noteOf(pitchIn[i] ?? pitchIn[0] ?? 0));
          // the value plus the knob has to reach 100 %: a low value needs a high knob; 0 %: nothing passes; 100 %: the stage is off
          if (pass && valueIn !== null && valueIn.length > 0) pass = threshold >= 1 ? true : threshold <= 0 ? false : unit(valueIn, i) + threshold >= 1;
          // the heat: the chance is the input (100 % without one) times the knob, drawn from the seed that comes in at this moment (free without one)
          const heatOn = heatIn !== null && heatIn.length > 0;
          rt.pre[i] = preValue(null);
          if (pass) {
            const p = (heatOn ? unit(heatIn, i) : 1) * heatKnob;
            if (p >= 1) pass = true;
            else if (p <= 0) pass = false;
            else pass = (seedIn !== null && seedIn.length > 0 ? draw(Math.round(seedIn[i] ?? seedIn[0] ?? 0), key, 0, i) / 4294967296 : Math.random()) < p;
            // the heat stage is in play with an input or below 100 %: its verdict is the random decision
            if (heatOn || heatKnob < 1) rt.pre[i] = preValue(pass);
          }
          rt.verdict[i] = pass;
        }
        rt.up_[i] = high;
        out.push(high && rt.verdict[i] ? g : 0);
      });
      // a voice that is gone from the list has fallen (its place may come back with a new gate)
      rt.up_.length = Math.min(rt.up_.length, gateIn.length);
      rt.verdict.length = Math.min(rt.verdict.length, gateIn.length);
      rt.pre.length = Math.min(rt.pre.length, gateIn.length);
      write("gate", out);
      // the random decision of each voice's latest gate: 127 passed, 0 swallowed by the heat, 64 none (step conditions: a Sequencer's `pre`, by a late cable)
      write("pre", gateIn.map((_g, i) => rt.pre[i] ?? preValue(null)));
      rt.shown = { pool: poolActive ? "on" : pitchIn === null || poolIn === null ? "idle" : "off" };
    },
  };
}
