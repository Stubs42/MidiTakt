// repeat: what it does in the live path. It records all the time: at every evaluation (without a trigger) or at every step of its trigger (with one) each pair that is
// connected writes what it carries to its tape when that is not what its last entry says. While the button is held a copy of the tapes plays, round for round, the last time before
// the press; idle, and as soon as the button is let go, every `out n` is its `in n` in the same evaluation. A panic, a start or another route leave it alone: it goes on recording.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveContext, LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, ticksOf } from "../../platform/signal.ts";
import { BPM_MAX } from "../clock/runtime.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { framesOf, loopOf, placeOf, pressBelongs, record, trim, valueAt, windowMs } from "./core.ts";
import type { Entry, Frame, Loop } from "./core.ts";

/** What the page may show: whether the repeat is on (the button is lit while it is held, by hand or by its cable). */
export interface RepeatViewState {
  gate: boolean;
}

/** The tapes, the loop of a press and what a press waits for: the runtime's alone (nothing of it is saved). */
export class RepeatRuntime implements StageRuntime {
  /** the tape of each pair (index: the pair, 0 based) */
  tapes: (Entry[] | null)[] = [];
  /** what the moments of the tapes count: the time in ms (no trigger) or the steps of the trigger */
  unit: "ms" | "step" | null = null;
  /** the steps of the trigger since the module began (the moment of an entry with a trigger) */
  step = 0;
  /** when the last trigger came (ms) and the time between the last two (the length of a step; null: fewer than two came) */
  lastTrigger: number | null = null;
  stepMs: number | null = null;
  /** the button held by hand */
  hand = false;
  /** the level of the button (hand or cable) at the last evaluation: a rise is a press */
  level = false;
  /** a press with a trigger that was more than half a step late: it waits for the next trigger */
  pending = false;
  /** a press that belonged to a step already sent: the outputs stay live until this step, where the loop comes in with its second step (the first one has gone out live) */
  liveUntil: number | null = null;
  /** the loop that plays (null: the module is a cable) */
  loop: Loop | null = null;
  /** the tempo that was last good (bpm) */
  bpm = 120;
  /** the number of the evaluation (see `Entry.n`) */
  evals = 0;
  /** a loop in ms as it plays: its changes, the one that is out (`i` of round `round`), and when the next one is due */
  playing: { loop: Loop; frames: Frame[]; i: number; round: number } | null = null;
  wake: number | undefined;

  nextDeadline(): number | undefined {
    return this.wake;
  }

  hold(on: boolean): void {
    this.hand = on;
  }

  view(): RepeatViewState {
    return { gate: this.level };
  }

  /** A panic or another route: the module goes on recording, and a loop that plays goes on (it is played, not a note that hangs). */
  up(): void {}
}

/** The pairs of the module: the number of each `in n` (1 based), in their order. */
const pairsOf = (c: Chain, at: number): number[] =>
  c.modules[at].inputs.flatMap((s) => {
    const j = /^in (\d+)$/.exec(s.name);
    return j ? [Number(j[1])] : [];
  });

export function repeatNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const unit32 = (m.choices?.find((x) => x.id === "stepunit")?.value ?? 0) === 1;
  // what the tapes keep: the longest window the knobs allow, not the one they say now, so a time that grows at the very press (a beat-repeat selector) still finds what came before
  const most = (id: string, def: number): number => m.knobs.find((k) => k.id === id)?.max ?? def;
  return {
    id: m.id,
    eval: (ctx: LiveContext, write, localOnly) => {
      const rt = ctx.runtime?.(m.id, () => new RepeatRuntime());
      if (!rt) return;
      const now = ctx.now ?? 0;
      const evaluation = ++rt.evals;
      const pairs = pairsOf(c, at);
      const inputs: (Signal | null)[] = pairs.map((n) => liveSlot(c, at, `in ${n}`, ctx));
      const active = new Set(pairs.map((id) => id - 1));
      rt.tapes.forEach((_tape, i) => {
        if (!active.has(i)) {
          rt.tapes[i] = null;
          if (rt.loop) rt.loop.tapes[i] = null;
        }
      });
      const trigger = liveSlot(c, at, "trigger", ctx);
      const unit = trigger !== null ? "step" : "ms";
      // the moments of the tapes are in another unit now: what they hold says nothing in it (and a loop that plays ends)
      if (rt.unit !== unit) {
        rt.unit = unit;
        rt.tapes = [];
        rt.loop = null;
        rt.pending = false;
        rt.liveUntil = null;
        rt.step = 0;
        rt.lastTrigger = null;
        rt.stepMs = null;
      }
      const tapeOf = (i: number): Entry[] => (rt.tapes[i] ??= []);
      // the length of the window: in steps with a trigger, else in ms
      let length: number;
      let stepped = false;
      if (unit === "step") {
        length = Math.max(1, Math.round(liveKnob(c, at, "steps", ctx)));
        const n = ticksOf(trigger) ?? 0;
        if (n > 0) {
          stepped = true;
          rt.step += n;
          if (rt.lastTrigger !== null && now > rt.lastTrigger) rt.stepMs = now - rt.lastTrigger;
          rt.lastTrigger = now;
          inputs.forEach((v, i) => {
            if (v) record(tapeOf(pairs[i] - 1), rt.step, v);
          });
        }
        for (const t of rt.tapes) if (t) trim(t, rt.step - most("steps", 64));
      } else {
        const bpmSignal = liveSlot(c, at, "bpm", ctx);
        if (bpmSignal !== null && (bpmSignal[0] ?? 0) > 0) rt.bpm = Math.max(20, Math.min(BPM_MAX, ((bpmSignal[0] ?? 0) / SIGNAL_MAX) * BPM_MAX));
        length = windowMs(bpmSignal !== null, rt.bpm, liveKnob(c, at, "time", ctx), unit32, liveKnob(c, at, "ms", ctx));
        inputs.forEach((v, i) => {
          if (v) record(tapeOf(pairs[i] - 1), now, v, evaluation);
        });
        const keep = windowMs(bpmSignal !== null, rt.bpm, most("time", unit32 ? 128 : 64), unit32, most("ms", 4000));
        for (const t of rt.tapes) if (t) trim(t, now - keep);
      }
      // a pair that is not connected keeps no tape
      inputs.forEach((v, i) => {
        if (!v) rt.tapes[pairs[i] - 1] = null;
      });
      // the button: held by hand, or a level on its cable
      const cable = liveSlot(c, at, "repeat", ctx);
      const level = rt.hand || (!!cable && cable.length > 0 && cable[0] >= SIGNAL_HALF);
      if (level && !rt.level) {
        // without a trigger at once; with one to the nearest step: up to half a step late it belongs to the step that has been, later it waits for the next
        if (unit === "ms") rt.loop = loopOf(rt.tapes, now, length);
        else if (pressBelongs(now, rt.lastTrigger, rt.stepMs)) {
          // the loop is counted from the step that has been, so its rounds stay on the steps; but that step went out live already (MIDI out played it), unless the trigger came in
          // this very evaluation: then its first step is skipped and the loop comes in at the next trigger with its second
          rt.loop = loopOf(rt.tapes, rt.step, length);
          rt.liveUntil = stepped ? null : rt.step + 1;
        } else rt.pending = true;
      } else if (level && rt.pending && stepped) {
        rt.pending = false;
        rt.loop = loopOf(rt.tapes, rt.step, length);
      }
      if (!level) {
        rt.loop = null;
        rt.pending = false;
        rt.liveUntil = null;
      }
      rt.level = level;
      // the outputs: the loop where it has a tape of the pair, else the input as it is (a pair that is not connected writes nothing)
      if (rt.liveUntil !== null && rt.step >= rt.liveUntil) rt.liveUntil = null;
      const loop = rt.liveUntil === null ? rt.loop : null;
      const place = loop && unit === "step" ? placeOf(loop, rt.step) : 0;
      // in ms the changes are played one after the other, one for each evaluation, and the engine is woken when the next one is due
      let frame: Frame | null = null;
      rt.wake = undefined;
      if (loop && unit === "ms") {
        if (rt.playing?.loop !== loop) rt.playing = { loop, frames: framesOf(loop), i: 0, round: 0 };
        const p = rt.playing;
        const due = (): number => loop.origin + (p.i + 1 < p.frames.length ? p.round * loop.length + p.frames[p.i + 1].o : (p.round + 1) * loop.length);
        // (an evaluation after an edit does not run what comes after: nothing moves on)
        if (!localOnly && now >= due() - 0.001) {
          // rounds that went by without an evaluation (the page slept) are left out
          if (now - due() > loop.length) p.round += Math.floor((now - due()) / loop.length);
          if (p.i + 1 < p.frames.length) p.i++;
          else {
            p.i = 0;
            p.round++;
          }
        }
        frame = p.frames[p.i];
        rt.wake = due();
      } else rt.playing = null;
      pairs.forEach((n, i) => {
        const v = inputs[i];
        if (!v) return;
        const tape = loop?.tapes[n - 1];
        write(`out ${n}`, (frame ? frame.values[n - 1] : tape ? valueAt(tape, place) : null) ?? v);
      });
    },
  };
}
