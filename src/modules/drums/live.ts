// drums: what it does with live notes. The Drums module works on the voices of the note bus: a voice that rises is a hit, and it is changed in place (the pitch
// out of its channel, the velocity curve, a gate that is dropped by the heat or ends by its length); the first 16 input voices keep their order, and the outputs carry one value per processed voice.

import { draw } from "../../core/hash.ts";
import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { DrumHit, LiveContext, LiveNode, LiveVoice, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, from7, noteOf, pitchOf, to7 } from "../../platform/signal.ts";
import { bpmOfSignal } from "../clock/runtime.ts";
import { idOf } from "../helpers.ts";
import type { Chain } from "../types.ts";
import { MIN_GATE_MS } from "../../platform/build.ts";
import { CHANNELS, channelHeat, curveVelocity, defaultTables, gateLength32, preValue, scaleHit } from "./tables.ts";

/** What became of the hit of one voice: it passes unchanged (a pitch that is not in the map), is dropped (heat, curve, velocity 0), or plays as the module says. */
interface HitState {
  /** the key that made the hit (a new key on the voice is a new hit) */
  key: number;
  /** whether the gate of the voice was high at the last evaluation (a rise is a new hit) */
  inputHigh: boolean;
  mode: "pass" | "drop" | "hit";
  pitch: number;
  velocity: number;
  /** the channel of the hit (-1: none) */
  channel: number;
  /** whether the gate of the voice was high on the output at the last evaluation (a new hit then retriggers) */
  outHigh?: boolean;
  /** the time (ms) the gate length ends the note, or null while the gate of the input does */
  endAt: number | null;
}

/** The state of a Drums module over time: the hit of each voice, and what became of the last note of each channel (what the page shows). */
export class DrumsRuntime implements StageRuntime {
  readonly voices = new Map<number, HitState>();
  readonly last = new Map<number, DrumHit>();
  now = 0;
  msPerBeat = 500;
  /** the last good tempo of its `bpm` cable (0: none: 120 bpm) */
  bpm = 0;
  /**
   * `pre` (step conditions): for each voice the random decision of its latest step: SIGNAL_MAX where a random hit played, 0 where the heat dropped it, SIGNAL_HALF where there
   * was none (a hit that always plays, velocity 0, no hit at a step of the `step` cable; and before any)
   */
  pre: number[] = [];
  /** the `step` cable was up at the evaluation before (a rise is a step: every voice's `pre` is written) */
  stepHigh = false;

  /** quiet steps: a hit's end and the end of a hit's flash on the page are moments in ms */
  dueAfter(t: number): number | undefined {
    let due: number | undefined;
    const add = (x: number): void => { if (x > t && (due === undefined || x < due)) due = x; };
    for (const v of this.voices.values()) if (v.endAt !== null) add(v.endAt);
    const flash = Math.max(20, this.msPerBeat / 8);
    for (const h of this.last.values()) add(h.at + flash);
    return due;
  }

  view(): { hits: DrumHit[]; now: number; flashMs: number } | undefined {
    return this.last.size > 0 ? { hits: [...this.last.values()], now: this.now, flashMs: Math.max(20, this.msPerBeat / 8) } : undefined;
  }

  reset(): void {
    this.voices.clear();
    this.pre = [];
  }

  up(key?: number): void {
    // the state of a hit lives with its voice, not with the key: a note-off of the input must not end a hit that has a gate length
    if (key === undefined) this.voices.clear();
  }
}

export function drumsNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const hashKey = `drums.${idOf(m)}`;
  const t = { ...defaultTables(), ...(m.tables ?? {}) };
  /** the hits come from a clock event, not from a gate (set at every evaluation) */
  let clocked = false;

  /** The decision for one hit: what goes out for a pitch that comes in with a velocity (null: no hit, undefined: not in the map, it passes unchanged). */
  const hit = (pitch: number, velocity: number, ctx: LiveContext, report: (h: Omit<DrumHit, "at">) => void, decided: (played: boolean | null) => void): { pitch: number; vel: number; gate: number; ch: number } | null | undefined => {
    const ch = t.in.indexOf(pitch);
    // a pitch without a channel passes unchanged
    if (ch < 0) {
      decided(null);
      report({ channel: -1, velocity, out: velocity, why: "unknown", detail: `pitch ${pitch} is not in the map: it passes unchanged` });
      return undefined;
    }
    const scaled = scaleHit(velocity);
    if (!scaled) {
      decided(null);
      report({ channel: ch, velocity, out: null, why: "zero", detail: "velocity 0: no hit" });
      return null;
    }
    // a hit that always plays is no random decision
    if (scaled.always) decided(null);
    else {
      // a random hit: it plays when the draw is below the heat of its channel (heat 100 %: all of them, 0: none)
      const heat = channelHeat(liveKnob(c, at, "heat", ctx) / 127, (t.heat[ch] ?? 100) / 100);
      const seed = liveSlot(c, at, "seed", ctx);
      const r = seed === null ? Math.random() : draw(Math.round(seed[0] ?? 0), hashKey, pitch, 0) / 4294967296;
      // the random decision is what `pre` tells
      decided(r < heat);
      if (!(r < heat)) {
        report({ channel: ch, velocity, out: null, why: "heat", detail: `a random hit (velocity below 64): the draw ${r.toFixed(2)} is not below the heat ${heat.toFixed(2)}` });
        return null;
      }
    }
    // -100 % on the velocity curve: nothing of this channel plays
    const bend = t.vcurve[ch] ?? 0;
    if (bend <= -100) {
      report({ channel: ch, velocity, out: null, why: "curve", detail: "the velocity curve is at -100 %: nothing of this channel plays" });
      return null;
    }
    const vel = curveVelocity(scaled.vel, bend);
    report({ channel: ch, velocity, out: vel, why: "played", detail: `${scaled.always ? "always plays" : "a random hit that plays"}: velocity ${velocity} goes out as ${vel}` });
    // there is no gate of the input to end the note when a clock makes the hits: a gate length of 0 is a 32nd note then
    const len = gateLength32(t.gate[ch] ?? 0);
    return { pitch: t.out[ch] ?? pitch, vel, gate: len > 0 ? len : clocked ? 1 : 0, ch };
  };

  /** The hits of the voices, one voice after the other in their order on the cable: a new hit is played, dropped or passed; the voices are changed in place, never their number or order. */
  const process = (voices: LiveVoice[], ctx: LiveContext): void => {
      const rt = ctx.runtime?.(m.id, () => new DrumsRuntime());
      if (!rt) return;
      const now = ctx.now ?? 0;
      rt.now = now;
      // the tempo of the cable on `bpm` (the last good one stays; no cable: 120 bpm)
      const b = bpmOfSignal(liveSlot(c, at, "bpm", ctx));
      if (b === null) rt.bpm = 0;
      else if (b > 0) rt.bpm = b;
      rt.msPerBeat = rt.bpm > 0 ? 60000 / rt.bpm : 500;
      voices.forEach((v, i) => {
        let st = rt.voices.get(i);
        // a rise of the gate (or another key on the voice) is a new hit
        let again = false;
        if (v.gate && (!st || !st.inputHigh || st.key !== v.key)) {
          again = !!st?.outHigh;
          const res = hit(v.pitch, v.velocity, ctx, (h) => rt.last.set(h.channel < 0 ? -1 - v.pitch : h.channel, { ...h, at: now }), (played) => { rt.pre[i] = preValue(played); });
          st = res === undefined
            ? { key: v.key, inputHigh: true, mode: "pass", pitch: v.pitch, velocity: v.velocity, channel: -1, endAt: null }
            : res === null
              ? { key: v.key, inputHigh: true, mode: "drop", pitch: v.pitch, velocity: v.velocity, channel: -1, endAt: null }
              : { key: v.key, inputHigh: true, mode: "hit", pitch: res.pitch, velocity: res.vel, channel: res.ch, endAt: res.gate > 0 ? now + Math.max(MIN_GATE_MS, (res.gate * rt.msPerBeat) / 8) : null };
          rt.voices.set(i, st);
        } else if (st && st.key === v.key) {
          st.inputHigh = v.gate;
        } else if (st && !v.gate) {
          // the voice was given to another key that is not down (a voice that lets go keeps its key, so this is a key that changed while the gate is low)
          st.inputHigh = false;
        }
        if (!st) return;
        if (st.mode === "drop") {
          v.gate = false;
          return;
        }
        if (st.mode === "hit") {
          v.pitch = st.pitch;
          v.velocity = st.velocity;
          // a gate length ends the note by itself (and, when the key was let go before, keeps it until then): the gate of the input does not
          if (st.endAt !== null) v.gate = now < st.endAt;
          // a hit on a voice whose last note still sounds is played again: the gate is low for this evaluation (a repeated note needs a dip)
          if (again && v.gate) v.gate = false;
        }
        st.outHigh = st.mode === "hit" && v.gate;
      });
      // voices that are gone from the list have no hit any more
      for (const k of [...rt.voices.keys()]) if (k >= voices.length) rt.voices.delete(k);
      rt.pre.length = Math.min(rt.pre.length, voices.length);
  };
  return {
    id: m.id,
    eval: (ctx, write) => {
      const clock = liveSlot(c, at, "step", ctx);
      clocked = clock !== null;
      const gate = liveSlot(c, at, "gate", ctx) ?? [];
      const pitchSignal = liveSlot(c, at, "pitch", ctx);
      const pitch = pitchSignal ?? [];
      const velocity = liveSlot(c, at, "velocity", ctx) ?? [];
      // with a clock the velocities are the channels (one voice each) and the voice hits when the event is up and its velocity is above 0; the gate is not read. Without a pitch cable the key of
      // the voice is the pitch in of its channel (a voice beyond the channels is left silent)
      const fired = clock !== null && (clock[0] ?? 0) >= SIGNAL_HALF;
      const voices: LiveVoice[] = clock !== null
        ? velocity.slice(0, CHANNELS).map((v, i) => {
          const note = pitchSignal === null ? t.in[i] ?? -1 : noteOf(pitch[i] ?? pitch[0] ?? 0);
          const vel = to7(v);
          return { key: note, pitch: Math.max(0, note), gate: fired && note >= 0 && vel > 0, velocity: vel };
        })
        : gate.slice(0, CHANNELS).map((g, i) => {
          const note = noteOf(pitch[i] ?? pitch[0] ?? 0);
          return { key: note, pitch: note, gate: g >= SIGNAL_HALF, velocity: to7(velocity[i] ?? velocity[0] ?? 0) };
        });
      // a step of the `step` cable (its rise) writes every voice's `pre`: no random decision (64) unless its hit makes one
      const rt = ctx.runtime?.(m.id, () => new DrumsRuntime());
      if (rt && clock !== null) {
        if (fired && !rt.stepHigh) rt.pre = voices.map(() => SIGNAL_HALF);
        rt.stepHigh = fired;
      }
      process(voices, ctx);
      write("gate", voices.map((v) => (v.gate ? SIGNAL_MAX : 0)));
      write("pitch", voices.map((v) => pitchOf(v.pitch)));
      // a voice without a gate has no velocity
      write("velocity", voices.map((v) => (v.gate ? from7(v.velocity) : 0)));
      // the random decision of each voice's latest step: 127 played, 0 dropped, 64 none (step conditions: a Sequencer's `pre`, by a late cable)
      write("pre", voices.map((_v, i) => rt?.pre[i] ?? SIGNAL_HALF));
    },
  };
}
