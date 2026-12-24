// quantizer: what it does with the pitch signal.

import { makePool, snap } from "../../core/quant.ts";
import { draw } from "../../core/hash.ts";
import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveContext, LiveNode } from "../../platform/live.ts";
import { SIGNAL_HALF, noteOf, pitchOf, to7 } from "../../platform/signal.ts";
import { sortPairs } from "../scale/pairs.ts";
import type { Chain } from "../types.ts";
import { bell } from "./curve.ts";
import { idOf } from "../helpers.ts";
import { QuantizerRuntime } from "./runtime.ts";

/**
 * The Quantizer. The pitches on the cable of `scale` are the scale, whatever their root (without a scale, or while the cable is empty, the notes pass). A note outside the scale
 * goes to the nearest note of it, down when two are as near. With a span the Quantizer draws instead: the notes of the scale within +-span of the incoming pitch are
 * the candidates, each with its weight (the values on the cable of `weights`, 64 when there is none) times the bell curve (rise 100 % is a rectangle over the span, 0 % the centre
 * only: see curve.ts). The draw is a pure function of the `seed` and the incoming note (the same seed and the same note give the same pitch, nothing is counted and nothing is
 * reset); without a seed the draws are free, and what was drawn for a voice stays while its pitch stays. Every voice of the pitch cable is quantized, the order and the number stay.
 */
export function quantizerNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const hashKey = `quantizer.${idOf(m)}`;
  const grab = (m.choices?.find((x) => x.id === "grab")?.value ?? 0) === 1;
  const choose = (p: number, pitches: number[], weights: number[], seed: number | null, ctx: LiveContext): number => {
    const pool = makePool(pitches, "scale", 0);
    const plain = (): number => snap(pool, p, "nearest-down", "nearest") ?? p;
    const span = Math.round(liveKnob(c, mi, "span", ctx));
    const rise = Math.round(liveKnob(c, mi, "rise", ctx));
    if (span <= 0) return plain();
    // the weight of each pitch class of the scale: the weights are paired with the pitches by index, 64 where there is none
    const byClass = new Map<number, number>();
    const pairs = sortPairs(pitches, weights);
    pairs.pitch.forEach((q, i) => byClass.set(q % 12, pairs.weight[i]));
    // GRAB: a note of the scale within +-span that has the weight 100 % is taken, there is no draw; of several the nearest (down when two are as near); the notes below 100 % are then ignored
    if (grab) {
      let best: number | null = null;
      for (let q = Math.max(0, p - Math.min(12, span)); q <= Math.min(127, p + Math.min(12, span)); q++) {
        if (!pool.sorted.includes(q % 12) || (byClass.get(q % 12) ?? 64) < 127) continue;
        if (best === null || Math.abs(q - p) < Math.abs(best - p)) best = q;
      }
      if (best !== null) return best;
    }
    if (rise <= 0) return plain();
    // the candidates: the notes of the scale within +-span of the incoming pitch, each with its weight times the bell curve
    const cands: { pitch: number; value: number }[] = [];
    const reach = Math.min(12, span);
    for (let q = Math.max(0, p - reach); q <= Math.min(127, p + reach); q++) {
      if (!pool.sorted.includes(q % 12)) continue;
      const v = (byClass.get(q % 12) ?? 64) * bell(rise, q - p, reach);
      if (v > 0) cands.push({ pitch: q, value: v });
    }
    if (cands.length === 0) return plain();
    const r = seed === null ? Math.floor(Math.random() * 4294967296) : draw(seed, hashKey, p, 0);
    // one candidate in proportion to its value: r is an unsigned 32-bit number
    const total = cands.reduce((sum, x) => sum + x.value, 0);
    const target = (r / 4294967296) * total;
    let acc = 0;
    let out = cands[cands.length - 1].pitch;
    for (const x of cands) {
      acc += x.value;
      if (target < acc) {
        out = x.pitch;
        break;
      }
    }
    return out;
  };
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new QuantizerRuntime());
      const input = liveSlot(c, mi, "pitch", ctx) ?? [];
      const scale = liveSlot(c, mi, "scale", ctx);
      const pitches = scale ? scale.map(noteOf) : [];
      const weights = (liveSlot(c, mi, "weights", ctx) ?? []).map(to7);
      const seedSignal = liveSlot(c, mi, "seed", ctx);
      const seed = seedSignal === null ? null : Math.round(seedSignal[0] ?? 0);
      const gate = liveSlot(c, mi, "gate", ctx);
      const out = write.buffer("pitch", input);
      for (let i = 0; i < out.length; i++) out[i] = pitchOf(quantize(noteOf(out[i]), i));
      function quantize(p: number, i: number): number {
        // a voice that is off keeps its pitch and forgets its draw (the next rise of its gate is a new one)
        if (gate !== null && (gate[i] ?? gate[0] ?? 0) < SIGNAL_HALF) {
          rt?.voices.delete(i);
          return p;
        }
        // what was drawn for a voice stays while its pitch stays (and its gate is high): turning a knob or a new seed does not change a note that sounds
        const held = rt?.voices.get(i);
        if (held && held.in === p) return held.out;
        const q = pitches.length === 0 ? p : choose(p, pitches, weights, seed, ctx);
        rt?.voices.set(i, { in: p, out: q });
        return q;
      }
      if (rt) for (const k of [...rt.voices.keys()]) if (k >= input.length) rt.voices.delete(k);
      write("pitch", out);
    },
  };
}
