// funcgen: what it does. Every evaluation the curve (or the wave) is taken as far on as the time that has passed (the clock of the page; the times are 1/128 notes at the tempo of the page, or
// ms). While any gate is high the sustain point is held; a rise of a gate (or of `reset`) starts the curve again, as the reset mode says. The level goes out through `out`; the events `loop` and `end`
// are pulses of one evaluation.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, ticksOf } from "../../platform/signal.ts";
import { Elapsed } from "../../platform/elapsed.ts";
import type { Chain, Module } from "../types.ts";
import { buildCurve, newEnv, newSeq, resetEnv, resetSeq, stepEnv, stepSeq, waveLevel } from "./core.ts";
import type { EnvState, SeqState } from "./core.ts";
import { TickTime } from "../../platform/ticktime.ts";

/** What the page may show: the level that goes out, how far along the curve (or the wave) it is (0..1), and whether the curve has ended. */
export interface FuncgenViewState {
  level: number;
  pos: number;
  done: boolean;
}

export class FuncgenRuntime implements StageRuntime {
  env: EnvState = newEnv();
  /** the curve as it is played by step triggers, and whether the last evaluation was in that mode */
  seq: SeqState = newSeq();
  stepMode = false;
  stepHigh = false;
  started = false;
  /** the time since its last evaluation; it rests while nothing moves (a wave or a curve at its end, a stepped curve that waits) */
  readonly time = new Elapsed();
  /** the ticks of its `clock` input */
  readonly ticks = new TickTime();
  /** the gates of the evaluation before, by voice */
  before: boolean[] = [];
  resetHigh = false;
  /** the module has looked at its inputs once: a gate or a reset that is high before that is no rise */
  looked = false;
  /** the place in the cycle of a wave (0..1) */
  phase = 0;
  /** a wave is running (a round is on); else it rests at its end */
  waveOn = false;
  shown: FuncgenViewState = { level: 0, pos: 0, done: false };

  view(): FuncgenViewState {
    return this.shown;
  }

  dueAfter(): number | undefined {
    return this.time.resting ? undefined : -Infinity;
  }

  up(): void {
    this.env = newEnv();
    this.seq = newSeq();
    this.stepMode = false;
    this.stepHigh = false;
    this.started = false;
    this.time.clear();
    this.time.resting = false;
    this.before = [];
    this.resetHigh = false;
    this.looked = false;
    this.phase = 0;
    this.waveOn = false;
  }

  reset(): void {
    this.up();
  }
}

const choice = (m: Module, id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;

export function funcgenNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new FuncgenRuntime());
      if (!rt) {
        write("out", [0]);
        write("loop", [0]);
        write("end", [0]);
        return;
      }
      const nowMs = ctx.now ?? 0;
      const msDt = rt.time.take(nowMs, ctx.stepBefore, 2000);
      const unit = choice(m, "unit");
      // synced needs the ticks of a Clock on `clock`: without a cable the times are in ms (or s)
      const clockIn = liveSlot(c, mi, "clock", ctx);
      if (clockIn === null) rt.ticks.clear();
      else rt.ticks.look(ticksOf(clockIn) ?? 0, nowMs);
      const synced = unit % 2 === 0 && clockIn !== null;
      // synced the time is the ticks of the clock: a quarter note is 24, and it stands while they stop
      // a unit: 1/128 note, a quarter note (slow) (in ticks), a millisecond, a second (slow)
      const perUnit = synced ? (unit >= 2 ? 24 : 24 / 32) : unit >= 2 ? 1000 : 1;
      const shape = choice(m, "shape");
      const gatesIn = liveSlot(c, mi, "gate", ctx);
      // without a gate cable nothing restarts the curve: it is free
      const resetMode = gatesIn === null ? 0 : choice(m, "restart");
      const repeat = choice(m, "repeat") === 1;
      const gates = gatesIn ?? [];
      const high = gates.map((g) => g >= SIGNAL_HALF);
      const anyHigh = high.some((x) => x);
      const rise = rt.looked && high.some((x, i) => x && !rt.before[i]);
      const hadAny = rt.before.some((x) => x);
      rt.before = high;
      const resetIn = liveSlot(c, mi, "reset", ctx);
      const resetNow = !!resetIn && resetIn.some((v) => v >= SIGNAL_HALF);
      const resetRise = resetNow && !rt.resetHigh && rt.looked;
      rt.resetHigh = resetNow;
      // `step` connected: the curve is played by steps; the gate does nothing
      const stepIn = shape === 0 ? liveSlot(c, mi, "step", ctx) : null;
      const stepNow = !!stepIn && stepIn.some((v) => v >= SIGNAL_HALF);
      const stepRise = stepNow && !rt.stepHigh && rt.looked;
      rt.stepHigh = stepNow;
      const restart = stepIn === null && (resetRise || (rise && (resetMode === 2 || (resetMode === 1 && !hadAny))));
      rt.looked = true;
      // (a synced curve that starts here starts at its tick: a note that comes right after it, in a pass of its own, is on it)
      const tickDt = clockIn === null ? 0 : restart ? rt.ticks.start() : rt.ticks.take();
      const dt = synced ? tickDt : msDt;
      let loop = false;
      let end = false;
      let level = 0;
      if (shape > 0) {
        // a wave plays one round and rests at its end (a gate, as `restart` says, or `reset` starts it), or loops; free and loop is an LFO that runs by itself, also when loop is switched on later
        const lfo = resetMode === 0 && repeat;
        if (!rt.started) {
          rt.phase = lfo || restart ? 0 : 1;
          rt.waveOn = lfo || restart;
          rt.started = true;
        } else if (restart || (lfo && !rt.waveOn)) {
          rt.phase = 0;
          rt.waveOn = true;
        }
        const cycle = Math.max(1, liveKnob(c, mi, "length", ctx) * perUnit);
        if (rt.waveOn) {
          rt.phase += dt / cycle;
          if (rt.phase >= 1) {
            if (repeat) {
              loop = true;
              rt.phase -= Math.floor(rt.phase);
            } else {
              // the end of a round: the wave rests there
              rt.phase = 1;
              rt.waveOn = false;
              end = true;
            }
          }
        }
        // (at its end a wave is where its cycle ends: the sine and the triangle at the bottom, the square low)
        level = waveLevel(shape - 1, Math.min(rt.phase, 1 - 1e-9) + liveKnob(c, mi, "phase", ctx) / 360, liveKnob(c, mi, "skew", ctx) / 100);
        rt.shown = { level, pos: rt.phase, done: !rt.waveOn };
      } else {
        const curve = buildCurve(m.tables ?? {}, liveKnob(c, mi, "length", ctx) * perUnit, liveKnob(c, mi, "skew", ctx) / 100);
        if (stepIn !== null) {
          // played by steps: reset (or the first look) takes it to the first point, where it waits
          if (!rt.stepMode || resetRise) resetSeq(rt.seq, curve);
          rt.stepMode = true;
          rt.started = false;
          const r = stepSeq(rt.seq, curve, repeat, stepRise, dt);
          const total = curve.points.reduce((s, p, i) => s + (i < curve.points.length - 1 ? p.time : 0), 0);
          let at = 0;
          for (let i = 0; i < rt.seq.i && i < curve.points.length; i++) at += curve.points[i].time;
          at += rt.seq.travelling ? rt.seq.at : 0;
          rt.shown = { level: r.level, pos: total > 0 ? Math.min(1, at / total) : 0, done: false };
          write("out", [Math.round(Math.max(0, Math.min(1, r.level)) * SIGNAL_MAX)]);
          write("loop", [r.loop ? SIGNAL_MAX : 0]);
          write("end", [r.end ? SIGNAL_MAX : 0]);
          rt.time.resting = !rt.seq.travelling;
          return;
        }
        rt.stepMode = false;
        const decayRaw = m.knobs.find((k) => k.id === "decay");
        const decayValue = liveKnob(c, mi, "decay", ctx);
        const decay = decayRaw && decayValue >= decayRaw.max ? Infinity : decayValue * perUnit;
        if (!rt.started) {
          resetEnv(rt.env, curve);
          // a curve starts by itself only as an LFO (free, and repeat on); otherwise it rests at its end until a gate (as the restart says) or the input `reset` starts it: a module that is loaded and has nothing
          // connected does not play
          if (!(resetMode === 0 && repeat) && !restart) {
            rt.env.mode = "done";
            rt.env.level = curve.points[curve.points.length - 1]?.level ?? 0;
          }
          rt.started = true;
        } else if (restart) resetEnv(rt.env, curve);
        // an LFO that is switched on again (repeat turned on while the curve rests at its end) starts too: repeat and free is a curve that runs by itself
        else if (repeat && resetMode === 0 && rt.env.mode === "done") resetEnv(rt.env, curve);
        const r = stepEnv(rt.env, { curve, repeat, decay }, anyHigh, dt);
        level = r.level;
        loop = r.loop;
        end = r.end;
        const total = curve.points.reduce((s, p, i) => s + (i < curve.points.length - 1 ? p.time : 0), 0);
        let at = 0;
        for (let i = 0; i < rt.env.i && i < curve.points.length; i++) at += curve.points[i].time;
        at += rt.env.mode === "done" ? 0 : rt.env.at;
        rt.shown = { level, pos: rt.env.mode === "done" ? 1 : total > 0 ? Math.min(1, at / total) : 0, done: rt.env.mode === "done" };
      }
      // (a held sustain counts its time: the decay)
      rt.time.resting = shape > 0 ? !rt.waveOn : rt.env.mode === "done";
      const out = Math.max(0, Math.min(1, level));
      write("out", [Math.round(out * SIGNAL_MAX)]);
      write("loop", [loop ? SIGNAL_MAX : 0]);
      write("end", [end ? SIGNAL_MAX : 0]);
    },
  };
}
