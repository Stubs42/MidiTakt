// fence: what it does in the live path. Every value on `pitch` (each voice by itself) is kept inside the range of the knobs: quantized a note by octaves (with the fallback
// note when the range is narrower than an octave), raw a value by the step. With a cable on `step` the input is taken only at its events and held (a sample and hold; the knobs work on what
// is held, so a turn is heard at once); without one the output follows the input. `changed` says when the output changes: a pulse (high for one evaluation), or a gate that is high and
// dips for one evaluation.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveContext, LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX, ticksOf } from "../../platform/signal.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { draw } from "../../core/hash.ts";
import { idOf } from "../helpers.ts";
import { fenceNote, fenceNoteRandom, fenceValue, octavesOf, pitchClass, toNote } from "./core.ts";
import { rangeOf, settingsOf, stepOf } from "./ops.ts";

/** What the module keeps: the input taken at the last step (with a step cable), and the output of the evaluation before (to see a change). */
export class FenceRuntime implements StageRuntime {
  held: Signal | null = null;
  last: Signal | null = null;
  /** random octave: what each voice was given for the note it has (a note that stays keeps its octave), and the draws since the start (their place, for a seed) */
  picks: ({ note: number; out: number } | null)[] = [];
  draws = 0;

  /** A start: the draws of a seed begin again. */
  reset(): void {
    this.draws = 0;
    this.picks = [];
  }

  /** A panic or another route: nothing is held, the next output is no change. */
  up(): void {
    this.held = null;
    this.last = null;
    this.picks = [];
  }
}

function differs(a: Signal, b: Signal): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}

export function fenceNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const s = settingsOf(m);
  const dip = (m.choices?.find((x) => x.id === "changed")?.value ?? 0) === 1;
  const random = s.mode === 0 && (m.choices?.find((x) => x.id === "randomoct")?.value ?? 0) === 1;
  // (the salt)
  const key = `fence.${idOf(m)}`;
  return {
    id: m.id,
    eval: (ctx: LiveContext, write) => {
      const rt = ctx.runtime?.(m.id, () => new FenceRuntime());
      if (!rt) return;
      const input = liveSlot(c, at, "pitch", ctx);
      // (nothing connected: nothing comes out)
      if (!input) return;
      const steps = liveSlot(c, at, "step", ctx);
      if (steps === null) rt.held = input;
      else if ((ticksOf(steps) ?? 0) > 0 || rt.held === null) rt.held = input.slice();
      const [lo, hi] = rangeOf(s, liveKnob(c, at, "low", ctx), liveKnob(c, at, "high", ctx));
      const step = stepOf(s, liveKnob(c, at, "step", ctx));
      // random octave: a voice draws an octave when its note changes (or the octave it has is not in the range any more), and keeps it while the note stays
      const seedSig = random ? liveSlot(c, at, "seed", ctx) : null;
      const seed = seedSig && seedSig.length > 0 ? Math.round(seedSig[0]) : 0;
      const pick = (v: number, i: number): number => {
        const note = toNote(v);
        const had = rt.picks[i];
        if (had && had.note === note && had.out >= lo && had.out <= hi && pitchClass(had.out) === pitchClass(note) && octavesOf(note, lo, hi).length > 0) return had.out;
        const r = seed === 0 ? Math.random() : draw(seed, key, rt.draws, i) / 4294967296;
        rt.draws++;
        const out = fenceNoteRandom(note, lo, hi, step, r);
        rt.picks[i] = { note, out };
        return out;
      };
      const out = rt.held.map((v, i) => (s.mode !== 0 ? fenceValue(v, lo, hi, step) : random ? pick(v, i) : fenceNote(v, lo, hi, step)));
      if (random && rt.picks.length > out.length) rt.picks.length = out.length;
      const changed = rt.last !== null && differs(rt.last, out);
      rt.last = out;
      write("pitch", out);
      write("changed", [changed !== dip ? SIGNAL_MAX : 0]);
    },
  };
}
