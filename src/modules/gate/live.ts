// gate: a normal module: its node opens and times the gates of its voices; their state is its GateRuntime.

import { liveChoice, liveKnob, liveSlot, liveVoices } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import { BPM_MAX } from "../clock/runtime.ts";
import { MIN_GATE_MS, MIN_GATE_UNITS } from "../../platform/build.ts";
import { draw } from "../../core/hash.ts";
import { idOf } from "../helpers.ts";
import { scaleHit } from "../drums/tables.ts";
import { from7, SIGNAL_MAX, to7 } from "../../platform/signal.ts";
import type { LiveContext, LiveNode } from "../../platform/live.ts";
import { triggerLevel } from "../../platform/rise.ts";
import { preValue } from "../drums/tables.ts";
import { GateRuntime } from "./runtime.ts";
import type { GateVoice } from "./runtime.ts";
import type { Chain, Module } from "../types.ts";

/** The length of a gate in milliseconds: the knob `length` (or the cable on it) as it is, or with a tempo (bpm) in units of 1/512 of a quarter note; never shorter than the minimum of the build. */
export function gateLengthMs(bpm: number | null, value: number): number {
  return bpm === null ? Math.max(MIN_GATE_MS, value) : (Math.max(MIN_GATE_UNITS, value) * 60000) / (512 * bpm);
}

/** The mode heat: whether a value is a hit as the Drums module makes it; a hit that is not sure is drawn from the seed and the salt, not from the names of
 * the Track and the module; `decided` hears the draw. */
export function gateHeatHit(c: Chain, at: number, value: number, voice: number, ctx: LiveContext, decided?: (played: boolean) => void): boolean {
  const hit = scaleHit(to7(value));
  if (!hit) return false;
  if (hit.always) return true;
  const seed = liveSlot(c, at, "seed", ctx);
  const chance = liveKnob(c, at, "threshold", ctx) / 127;
  const random = seed === null ? Math.random() : draw(Math.round(seed[0] ?? 0), `gate.${idOf(c.modules[at])}`, voice, 0) / 4294967296;
  const played = random < chance;
  decided?.(played);
  return played;
}

/** The length of a gate in milliseconds for each voice: the list on `length` (a short list repeats its last element) or the knob, in ms or, with a tempo on `bpm`, in 1/512 quarter notes. */
export function gateLengths(c: Chain, at: number, ctx: LiveContext): number[] {
  const sig = liveSlot(c, at, "bpm", ctx);
  // the tempo of the Clock: a value 0..16383 of 0..300 bpm (a tempo of 0 or no cable: the length is in ms)
  const bpm = sig !== null && (sig[0] ?? 0) > 0 ? Math.max(20, Math.min(BPM_MAX, ((sig[0] ?? 0) / SIGNAL_MAX) * BPM_MAX)) : null;
  return (liveVoices(c, at, "length", ctx) ?? [liveKnob(c, at, "length", ctx)]).map((v) => gateLengthMs(bpm, v));
}

/**
 * A Gate at its place in the strip: each voice ends when its length is over; the rise of the trigger opens the voices whose value passes; without a trigger a voice opens
 * at the rise of its value. A trigger that comes while a gate is open ends it and makes another one: the gate is low for this evaluation and opens again at the next, so
 * every trigger is a gate (a note) of its own; with `long` it only keeps the gate open for another length (prolong) or is left out (ignore). A gate that rises samples `velocity` and holds it.
 */
export function gateNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const knob = (id: string, ctx: LiveContext): number => liveKnob(c, at, id, ctx);
  const trigger = triggerOf(c, at, "trigger");
  // 7 bit: 0 opens nothing, 127 opens every value; a value of 0 is no gate whatever the threshold (the chance of a gate for random values)
  const passes = (v: number, ctx: LiveContext): boolean => {
    const threshold = Math.max(0, Math.min(127, Math.round(knob("threshold", ctx))));
    return v > 0 && threshold > 0 && (v >> 7) + threshold >= 127;
  };
  const heatHit = (value: number, voice: number, ctx: LiveContext, decided: (played: boolean) => void): boolean => gateHeatHit(c, at, value, voice, ctx, decided);
  const lengths = (ctx: LiveContext): number[] => gateLengths(c, at, ctx);
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new GateRuntime());
      if (!rt) return;
      const now = ctx.now ?? 0;
      const v = liveSlot(c, at, "in", ctx);
      const values = v && v.length > 0 ? v : null;
      const gs = rt.sized(Math.max(1, values?.length ?? 1));
      const lens = lengths(ctx);
      const lengthOf = (i: number): number => lens[Math.min(i, lens.length - 1)] ?? 0;
      // the mode heat (its button takes a cable)
      const heatOn = liveChoice(c, at, "heat", ctx) === 1;
      const velocityOf = (x: number): number => (heatOn ? from7(scaleHit(to7(x))?.vel ?? 0) : x);
      const open = (g: GateVoice, length: number, velocity: number): void => {
        const long = g.high ? liveChoice(c, at, "long", ctx) : 0;
        // prolong: the gate is kept open for another length; ignore: the trigger is left out, the gate ends at its own length
        if (long === 1) g.until = now + length;
        if (long !== 0) return;
        // (also for the gate that rises at the next evaluation: the value is the one of its trigger)
        g.velocity = velocity;
        if (g.high) {
          g.high = false;
          g.reopen = true;
          return;
        }
        g.high = true;
        g.until = now + length;
      };
      gs.forEach((g, i) => {
        if (g.high && now >= g.until) g.high = false;
        // the gate that a trigger ended while it was open opens again now (it was low in the evaluation before)
        if (g.reopen) {
          g.reopen = false;
          g.high = true;
          g.until = now + lengthOf(i);
        }
      });
      if (trigger) {
        // (the trigger is looked at every evaluation, so a level is never counted twice); every trigger writes every voice's `pre`: no random decision (64) unless its hit makes one
        if (rt.rise.of(triggerLevel(ctx, trigger.key)) && values) {
          gs.forEach((g, i) => {
            g.pre = preValue(null);
            if (values[i] !== undefined && (heatOn ? heatHit(values[i], i, ctx, (played) => { g.pre = preValue(played); }) : passes(values[i], ctx))) open(g, lengthOf(i), velocityOf(values[i]));
          });
        }
      } else {
        // without a trigger the rise of a value makes a gate (from not passing to passing); a value that stays high is one gate. In heat only a new onset gets a draw: a held
        // value looked at again must not turn a missed hit into a late one
        gs.forEach((g, i) => {
          const value = values?.[i];
          const pass = value === undefined ? null : heatOn ? to7(value) > 0 : passes(value, ctx);
          if (value !== undefined && pass === true && (g.passing === false || g.passing === null)) {
            // the rise writes the voice's `pre`
            g.pre = preValue(null);
            if (!heatOn || heatHit(value, i, ctx, (played) => { g.pre = preValue(played); })) open(g, lengthOf(i), velocityOf(value));
          }
          g.passing = pass;
        });
      }
      rt.looked = true;
      write("gate", gs.map((g) => (g.high ? SIGNAL_MAX : 0)));
      write("velocity", gs.map((g) => g.velocity));
      write("pre", gs.map((g) => g.pre));
    },
  };
}
