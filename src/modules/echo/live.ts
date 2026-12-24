// echo: what it does with the notes. Every evaluation it looks at the voices that come in: a gate that rises is a note (its pitch and velocity), a gate that falls ends it. Each note is
// played again `count` times, later, with the note-off as much later as the note-on: an echo is a delayed copy of the note, as long as it. The voices that come in keep their place; the echoes follow in
// rounds (voice i of echo k is output voice k * n + i), and `pan` has the same layout. With a clock cable time counts in its ticks (24 to a quarter note; when they stop the echoes play out on the timer), without one in ms; `reset` ends what sounds.
// The velocity that comes in is 100 %: an echo is softer by the falloff, and one that would have no velocity is not played. The pan that comes in is the centre: an echo is moved from it (alternating,
// or at random: the same seed gives the same pan for the same echo). The lists `velocities`, `pans` and `delays` make a pattern of the repetitions instead (element k is echo k, the longest list says how many).
// A pitch is one note for MIDI out: a note that comes in while a voice of its pitch still sounds goes low for one evaluation (as an echo that begins does), so it is played again, and the
// voices of a pitch that are high together tell the velocity and the pan of the youngest onset among them (the note that came in, or the echo that began last).

import { draw } from "../../core/hash.ts";
import { idOf } from "../helpers.ts";
import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_LENGTH_MAX, SIGNAL_MAX, from7, noteOf, pitchOf, ticksOf, to7 } from "../../platform/signal.ts";
import type { Chain, Module } from "../types.ts";
import { NO_LISTS, accelGap, echoPan, planEcho, repetitionsOf, resolveEchoes } from "./core.ts";
import type { EchoLists, EchoPlan } from "./core.ts";
import { TickTime } from "../../platform/ticktime.ts";

/** One note that came in, with the plan of its echoes made at its note-on (a change of the settings later does not touch echoes that are on their way). */
interface Note {
  /** the time (ticks of the clock) of the note-on, and of the note-off (null: it still sounds) */
  on: number;
  off: number | null;
  pitch: number;
  velocity: number;
  plan: EchoPlan;
  /** how many of its echoes may still play: the count of the knob at its note-on, and never more than the count has been since (a count that is turned down takes the echoes away for good; turning it up again
   *  does not bring them back: a knob makes no sound by itself) */
  cap: number;
  /** how many of its echoes have come due so far: the next one is echo `fired + 1`, due at `on + plan.starts[fired]` */
  fired: number;
  /** a number of its own: the rule `long notes` looks at all notes together */
  id: number;
}

/** What is known of one voice that comes in: its notes that still have echoes to play, the note that sounds now, whether its gate was high. */
interface VoiceState {
  notes: Note[];
  open: Note | null;
  high: boolean;
  pitch: number;
}

/** What is known of one echo voice: the note it plays now (null: none), and the last pitch (a voice that is off keeps it). */
interface Slot {
  cur: Note | null;
  pitch: number;
  velocity: number;
}

/**
 * What the page may show: the plan of the echoes for the velocity of the last note (100 before the first): when each one comes (ticks from the note, `end` is where the display ends), how loud it is
 * (0: not played), how far it is panned; whether the pan counts (a pan, or a list of pans), and which repetitions sound at this moment (0 is the note itself).
 */
export interface EchoViewState {
  starts: number[];
  end: number;
  velocity: number;
  velocities: number[];
  offsets: number[];
  panned: boolean;
  lit: boolean[];
  /** how many times each repetition has begun to sound since the module began (0 is the note itself): the page sees every onset, also one that was over before it looked */
  onsets: number[];
  /** the time (ms, the clock of the page) of the last onset of each repetition */
  onsetAt: number[];
}

export class EchoRuntime implements StageRuntime {
  /** the time in ticks of the clock (24 to a quarter note), counted from the start */
  q = 0;
  readonly voices = new Map<number, VoiceState>();
  readonly slots = new Map<string, Slot>();
  velocity = 100;
  /** the number the last note got (see `Note.id`) */
  noteIds = 0;
  /** the time of the page at the last evaluation, while there is no cable on `clock` (null: there is one) */
  lastMs: number | null = null;
  /** the plan of the last note: what the page shows in the pan mode random without a seed */
  lastPlan: EchoPlan | null = null;
  shown: EchoViewState = { starts: [], end: 1, velocity: 100, velocities: [], offsets: [], panned: false, lit: [], onsets: [], onsetAt: [] };
  /** how often each repetition has begun (0 is the note itself) and when (the time of the page): for the display */
  onsets: number[] = [];
  onsetAt: number[] = [];
  /** the ticks of its `clock` input: with a cable its time; when they stop it plays out on the timer */
  readonly ticks = playingOut(new TickTime());
  /** the time counts in ticks (a clock cable) or in ms: a change starts it again */
  synced: boolean | null = null;
  /** the `reset` input was high at the last evaluation */
  resetHigh = false;
  /** how many evaluations the module has had: a gate that is high in the first one was there before the module began to look */
  evals = 0;
  /** the pitches that had a gate high at the last evaluation (an echo that starts while its pitch was high cuts it: see `eval`) */
  highPitches = new Set<number>();
  /** the voices of the echoes: which echo (`k.i`) each one plays now (null: free), and its pitch, velocity (7 bit) and pan while it is low (it keeps those of the last one) */
  poolOwner: (string | null)[] = [];
  poolPitch: number[] = [];
  poolVelocity: number[] = [];
  poolPan: number[] = [];

  view(): EchoViewState {
    return this.shown;
  }

  /** A note kept for its echoes, an echo that sounds or a pitch that is high: every step (its time counts); else it rests. */
  dueAfter(): number | undefined {
    for (const v of this.voices.values()) if (v.notes.length > 0) return -Infinity;
    for (const s of this.slots.values()) if (s.cur !== null) return -Infinity;
    return this.highPitches.size > 0 || this.poolOwner.some((x) => x !== null) ? -Infinity : undefined;
  }

  up(): void {
    this.evals = 0;
    this.q = 0;
    this.voices.clear();
    this.slots.clear();
    this.lastPlan = null;
    this.highPitches.clear();
    this.poolOwner = [];
    this.poolPitch = [];
    this.poolVelocity = [];
    this.poolPan = [];
  }

  reset(): void {
    this.up();
  }
}

const playingOut = (t: TickTime): TickTime => {
  t.playOut = true;
  return t;
};

/** The most notes (of all voices) that are kept for their echoes: the oldest go first. */
const MAX_NOTES = 48;

const choice = (m: Module, id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;

export function echoNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  // (the salt)
  const hashKey = `echo.${idOf(m)}`;
  /** the display is told that repetition `k` (0: the note itself) began: the time of the page, and a count (the page may look later than it happened) */
  const noteOnset = (rt: EchoRuntime, now: number, k: number): void => {
    rt.onsets[k] = (rt.onsets[k] ?? 0) + 1;
    rt.onsetAt[k] = now;
  };
  const timeKnob = m.knobs.find((k) => k.id === "time");
  const msKnob = m.knobs.find((k) => k.id === "ms");
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new EchoRuntime());
      // the time: with a clock cable the ticks of the Clock (they play out on the timer when they stop), else ms. A change of that, or a rise of `reset`, starts it again: what
      // sounds ends (its gates are low in this evaluation) and what was to come is dropped (a cable from the Clock's stop to reset cuts the echoes at a stop)
      const clockIn = liveSlot(c, mi, "clock", ctx);
      const clockCable = clockIn !== null;
      if (rt) {
        if (clockCable) rt.ticks.look(ticksOf(clockIn) ?? 0, ctx.now ?? 0);
        else rt.ticks.clear();
        const resetNow = (liveSlot(c, mi, "reset", ctx) ?? []).some((v) => v >= SIGNAL_HALF);
        if ((resetNow && !rt.resetHigh) || (rt.synced !== null && rt.synced !== clockCable)) rt.up();
        rt.resetHigh = resetNow;
        rt.synced = clockCable;
      }
      // the first evaluation of the module (the page was loaded, the route changed): a gate that is high now was there before
      const firstLook = !rt || rt.evals === 0;
      if (rt) rt.evals++;
      const onset = (k: number): void => {
        if (rt) noteOnset(rt, ctx.now ?? 0, k);
      };
      const gate = liveSlot(c, mi, "gate", ctx);
      const pitch = liveSlot(c, mi, "pitch", ctx) ?? [];
      const velocity = liveSlot(c, mi, "velocity", ctx);
      const panIn = liveSlot(c, mi, "pan", ctx);
      const n = gate?.length ?? 0;
      // the voices that come in keep their place and their values; the pan that comes in is their centre (the middle without one)
      const pitchIn = Array.from({ length: n }, (_x, i) => pitch[i] ?? pitch[0] ?? 0);
      const velocityIn = Array.from({ length: n }, (_x, i) => velocity?.[i] ?? velocity?.[0] ?? from7(100));
      const centre = Array.from({ length: n }, (_x, i) => to7(panIn?.[i] ?? panIn?.[0] ?? from7(64)));
      // the lists only count while the multitap slots are switched on (a connection is kept while they are off)
      const multitap = choice(m, "multitap") === 1;
      const lists: EchoLists = multitap ? { velocities: liveSlot(c, mi, "velocities", ctx) ?? [], pans: liveSlot(c, mi, "pans", ctx) ?? [], delays: liveSlot(c, mi, "delays", ctx) ?? [] } : NO_LISTS;
      const unit32 = choice(m, "stepunit") === 1;
      const seedSignal = liveSlot(c, mi, "seed", ctx);
      const seed = seedSignal === null ? null : Math.round(seedSignal[0] ?? 0);
      const pan = liveKnob(c, mi, "pan", ctx) / 127;
      // (first echo, shape and long notes take a cable)
      const side = liveChoice(c, mi, "panside", ctx);
      // the number of echoes: the knob count (or the longest list), whatever the number of voices that come in (the echoes share the voices after them; the lists are never
      // longer than 16 voices, and an echo that finds no voice takes the one of the oldest echo that plays)
      const echoCount = Math.max(0, repetitionsOf(Math.max(0, Math.min(8, Math.round(liveKnob(c, mi, "count", ctx)))), lists, SIGNAL_LENGTH_MAX - 1));
      // the plan of the echoes of a note with this velocity: from the knobs, the draws of the pan from the seed (the same seed and echo, the same pan; free without one) and the lists
      // the time between the echoes now: with a clock cable in 1/16 (or 1/32) notes, counted in ticks (6 or 3), without one in ms, and how it changes along the repetitions; the longest gap
      // is 16 quarter notes (384 ticks, or 8 s in ms: 120 bpm)
      const step = unit32 ? 3 : 6;
      const gapMax = clockCable ? 16 * 24 : 16 * 500;
      const gapNow = clockCable ? Math.max(1, liveKnob(c, mi, "time", ctx) * step) : Math.max(1, liveKnob(c, mi, "ms", ctx));
      const accelNow = liveKnob(c, mi, "accel", ctx) / 100;
      const planFor = (v: number, count: number): EchoPlan =>
        planEcho(
          {
            velocity: v,
            count,
            gap: gapNow,
            gapMax,
            accel: accelNow,
            falloff: liveKnob(c, mi, "falloff", ctx) / 127,
            curve: liveKnob(c, mi, "fallcurve", ctx) / 100,
            pan,
            side,
            panCurve: liveKnob(c, mi, "pancurve", ctx) / 100,
            panShape: liveChoice(c, mi, "panshape", ctx),
            // a list of delays follows the knob that is there: the time in 1/16 notes (1 .. the range of the knob) with a clock cable, the time in ms (the range of the knob ms, a logarithmic turn) without one
            ticksPerUnit: clockCable ? step : 1,
            delayMin: clockCable ? 1 : (msKnob?.min ?? 50),
            delayMax: clockCable ? (timeKnob?.max ?? 64) : (msKnob?.max ?? 4000),
            delayLog: !clockCable,
          },
          lists,
          (k) => (seed === null ? Math.random() : draw(seed, hashKey, k, 0) / 4294967296),
        );
      const panned = pan > 0 || lists.pans.length > 0;
      const show = (count: number, lit: boolean[]): void => {
        if (!rt) return;
        // the random pan without a seed cannot be known before a note: the pan of the last one is shown
        const plan = side === 2 && pan > 0 && seed === null && lists.pans.length === 0 && rt.lastPlan && rt.lastPlan.starts.length === count ? { ...planFor(rt.velocity, count), offsets: rt.lastPlan.offsets } : planFor(rt.velocity, count);
        rt.shown = { starts: plan.starts, end: plan.end, velocity: rt.velocity, velocities: plan.velocities, offsets: plan.offsets, panned, lit, onsets: rt.onsets.slice(), onsetAt: rt.onsetAt.slice() };
      };
      if (!rt || !gate || n === 0) {
        write("pitch", pitchIn);
        write("gate", gate ?? []);
        write("velocity", velocityIn);
        write("pan", centre.map((p) => from7(p)));
        // (time stands still while nothing comes in: it starts again from here)
        if (rt) rt.lastMs = null;
        show(echoCount, []);
        return;
      }
      // the time: with a clock cable the ticks it counts (see above); without one the timer of the page, in ms. A time that waits more than two seconds for the next evaluation (the page was asleep)
      // counts as two, so the notes that wait do not pile up.
      if (clockCable) rt.q = rt.ticks.time;
      else {
        const nowMs = ctx.now ?? 0;
        if (rt.lastMs !== null && nowMs > rt.lastMs) rt.q += Math.min(nowMs - rt.lastMs, 2000);
        rt.lastMs = nowMs;
      }
      // (the time of a note that comes: with a clock, its tick when it comes right after one, in a pass of its own; its end stays where it is, so a short note keeps its length)
      const qEvent = clockCable ? Math.min(rt.q, rt.ticks.eventTime) : rt.q;
      // what to do with the echoes of a note that is longer than the time between them: 0 retrigger, 1 prolong, 2 no echo, 3 skip (see `resolveEchoes`)
      const overlap = liveChoice(c, mi, "overlap", ctx);
      const count = echoCount;
      // the pitches of the notes that came in (a gate that rose): a note that comes in while its pitch still sounds is played again — MIDI out plays a
      // pitch as one note, so the pitch has to go low for one evaluation first, as it does when an echo begins (see below)
      const cameIn = new Set<number>();
      for (let i = 0; i < n; i++) {
        let v = rt.voices.get(i);
        if (!v) rt.voices.set(i, (v = { notes: [], open: null, high: false, pitch: noteOf(pitchIn[i]) }));
        const high = gate[i] >= SIGNAL_HALF;
        const note = noteOf(pitchIn[i]);
        // a gate that falls ends the note; a pitch that changes while the gate stays high is a new note (legato)
        if (v.open && (!high || note !== v.pitch)) {
          v.open.off = rt.q;
          v.open = null;
        }
        if (high && !v.open) {
          const velocity7 = to7(velocityIn[i]);
          // a gate that is already high when the module looks for the first time (the page was loaded, the route changed) is a note that sounds, not one that came in: it has no echoes
          const arrived = !firstLook;
          const plan = arrived ? planFor(velocity7, count) : { starts: [], velocities: [], offsets: [], end: 0 };
          v.open = { on: qEvent, off: null, pitch: note, velocity: velocity7, plan, cap: arrived ? count : 0, fired: 0, id: ++rt.noteIds };
          v.notes.push(v.open);
          if (arrived) {
            rt.velocity = velocity7;
            rt.lastPlan = plan;
            onset(0);
            cameIn.add(note);
          }
        }
        v.high = high;
        v.pitch = note;
      }
      // when each echo plays and how long each note sounds: the rule of the long notes works on all notes of all voices together (a pitch sounds once, whatever the source)
      for (const v of rt.voices.values()) for (const x of v.notes) x.cap = Math.min(x.cap, count);
      // the echoes that have not come due yet follow the knobs as they are now: the distance to the next one is the time now, counted from the one before it (a time knob that is turned while echoes
      // are on their way slows them down or speeds them up; an echo that is playing keeps its place). The lists of the multitap make their own times.
      if (lists.delays.length === 0) {
        for (const v of rt.voices.values()) {
          for (const x of v.notes) {
            for (let k = x.fired + 1; k <= x.plan.starts.length; k++) x.plan.starts[k - 1] = (k === 1 ? 0 : x.plan.starts[k - 2]) + accelGap(gapNow, accelNow, k, gapMax);
          }
        }
      }
      const resolved = resolveEchoes(overlap, [...rt.voices.values()].flatMap((v) => v.notes).map((x) => ({ id: x.id, pitch: x.pitch, on: x.on, off: x.off, starts: x.plan.starts.slice(0, x.cap), velocities: x.plan.velocities.slice(0, x.cap) })));
      const windows = resolved.echoes;
      // an echo that comes due is played (or left out by the rule of the long notes: then it is no event): its line in the display flashes
      for (const v of rt.voices.values()) {
        for (const x of v.notes) {
          while (x.fired < Math.min(x.cap, x.plan.starts.length) && rt.q >= x.on + x.plan.starts[x.fired]) {
            x.fired++;
            if (windows.get(x.id)?.[x.fired - 1]) onset(x.fired);
          }
        }
      }
      const pitchOut = [...pitchIn];
      // the gates of the notes that came in: as they came in, unless a note is made longer (prolong) by an echo that runs into it
      const gateOut = Array.from({ length: n }, (_x, i) => gate[i]);
      // when the note of an input voice began (the newest onset of a pitch gives it its velocity and pan: see below)
      const onsetOut: number[] = Array.from({ length: n }, (_x, i) => rt.voices.get(i)?.open?.on ?? -Infinity);
      for (let i = 0; i < n; i++) {
        const held = (rt.voices.get(i)?.notes ?? []).filter((x) => {
          const w = resolved.inputs.get(x.id);
          return !!w && rt.q >= w.from && rt.q < w.to;
        });
        if (held.length > 0 && gate[i] < SIGNAL_HALF) {
          gateOut[i] = SIGNAL_MAX;
          pitchOut[i] = pitchOf(held[held.length - 1].pitch);
        }
      }
      // a note keeps the velocity it came in with as long as it sounds: what is on the cable later does not count (the velocity of a Gate that follows a pulse is gone at once, and a note
      // that is played again after the dip would be all but silent)
      const velocityOut = Array.from({ length: n }, (_x, i) => {
        const v = rt.voices.get(i);
        const note = v?.open ?? (v?.notes ?? []).filter((x) => { const w = resolved.inputs.get(x.id); return !!w && rt.q >= w.from && rt.q < w.to; }).at(-1);
        return note && note.velocity > 0 ? from7(note.velocity) : velocityIn[i];
      });
      const panOut = centre.map((p) => from7(p));
      const lit: boolean[] = [gateOut.some((g) => g >= SIGNAL_HALF)];
      // the pitches that begin in this evaluation: those of the echoes that start (see below: MIDI out takes a pitch that rings for one note), and those of
      // the notes that came in — a note is always played, whatever rings on its pitch (the rule of the long notes is about the echoes)
      const started = new Set<number>(cameIn);
      // what each echo of each voice plays now (`k.i`: echo k of input voice i)
      interface Echo { key: string; k: number; i: number; slot: Slot; chosen: Note | null; high: boolean }
      const echoes: Echo[] = [];
      for (let k = 1; k <= count; k++) {
        lit[k] = false;
        for (let i = 0; i < n; i++) {
          const key = `${k}.${i}`;
          let slot = rt.slots.get(key);
          if (!slot) rt.slots.set(key, (slot = { cur: null, pitch: noteOf(pitchIn[i]), velocity: 64 }));
          // the note that this echo plays now: the latest that began (on + its time <= now < off + its time) and that has a velocity at this echo (an echo with none, a rest, is not played)
          // (when the echoes of a note play, and which: see `resolveEchoes`)
          let chosen: Note | null = null;
          for (const x of rt.voices.get(i)?.notes ?? []) {
            const w = windows.get(x.id)?.[k - 1];
            if (w && rt.q >= w.from && rt.q < w.to && (!chosen || x.on > chosen.on)) chosen = x;
          }
          let high = false;
          if (chosen && chosen === slot.cur) high = true;
          else if (chosen && slot.cur) slot.cur = null; // another note on the same echo voice: the gate is low for this evaluation, the new note follows
          else if (chosen) {
            slot.cur = chosen;
            high = true;
            started.add(chosen.pitch);
          } else slot.cur = null;
          if (chosen && high) {
            slot.pitch = chosen.pitch;
            slot.velocity = chosen.plan.velocities[k - 1] ?? 0;
          }
          echoes.push({ key, k, i, slot, chosen, high });
        }
      }
      // the voices of the echoes: as many as the echoes of the voices that come in would take, within 16 in all. An echo that begins takes its own place (echo k of voice i:
      // the place k·n + i of the list, as it always had) while that is there and free, else the first free voice, else the voice of the oldest echo that plays (that one ends); it keeps
      // its voice as long as it plays (and for the evaluation in which it goes low to begin a new note)
      const poolSize = Math.max(0, Math.min(SIGNAL_LENGTH_MAX - n, count * n));
      const byKey = new Map(echoes.map((e) => [e.key, e]));
      const onsetOf = (e: Echo): number => (e.chosen ? (windows.get(e.chosen.id)?.[e.k - 1]?.from ?? rt.q) : -Infinity);
      // below 0: `a` is to give up its voice before `z` (the higher repetition, then the one that began first)
      const age = (a: Echo, z: Echo): number => z.k - a.k || onsetOf(a) - onsetOf(z);
      rt.poolOwner.length = poolSize;
      for (let p = 0; p < poolSize; p++) {
        const key = rt.poolOwner[p] ?? null;
        const e = key === null ? undefined : byKey.get(key);
        rt.poolOwner[p] = e && (e.high || e.slot.cur !== null) ? key : null;
      }
      const placeOf = new Map<string, number>();
      rt.poolOwner.forEach((key, p) => { if (key !== null) placeOf.set(key, p); });
      for (const e of echoes.filter((x) => x.high && !placeOf.has(x.key)).sort((a, z) => onsetOf(a) - onsetOf(z))) {
        if (poolSize === 0) {
          e.high = false;
          continue;
        }
        const own = (e.k - 1) * n + e.i;
        let p = own < poolSize && rt.poolOwner[own] === null ? own : rt.poolOwner.findIndex((x) => x === null);
        if (p < 0) {
          // no voice is free: the oldest echo that plays gives its voice up
          let oldest = -1;
          for (let q = 0; q < poolSize; q++) {
            const o = byKey.get(rt.poolOwner[q] as string);
            if (o && (oldest < 0 || age(o, byKey.get(rt.poolOwner[oldest] as string)!) < 0)) oldest = q;
          }
          const old = byKey.get(rt.poolOwner[oldest] as string)!;
          old.high = false;
          old.slot.cur = null;
          placeOf.delete(old.key);
          p = oldest;
        }
        rt.poolOwner[p] = e.key;
        placeOf.set(e.key, p);
      }
      for (let p = 0; p < poolSize; p++) {
        const e = rt.poolOwner[p] === null ? undefined : byKey.get(rt.poolOwner[p] as string);
        const high = !!e && e.high;
        if (e) {
          rt.poolPitch[p] = e.slot.pitch;
          rt.poolVelocity[p] = e.slot.velocity;
          rt.poolPan[p] = echoPan(centre[e.i], (e.chosen ?? e.slot.cur)?.plan.offsets[e.k - 1] ?? rt.lastPlan?.offsets[e.k - 1] ?? 0);
        }
        if (high) lit[e!.k] = true;
        // (a voice that has not played yet stands where its own echo would: the pitch of its voice, the middle velocity, its centre)
        const own = { i: p % Math.max(1, n), k: Math.floor(p / Math.max(1, n)) + 1 };
        pitchOut.push(pitchOf(rt.poolPitch[p] ?? noteOf(pitchIn[own.i] ?? 0)));
        gateOut.push(high ? SIGNAL_MAX : 0);
        velocityOut.push(from7(Math.max(1, rt.poolVelocity[p] ?? 64)));
        panOut.push(from7(rt.poolPan[p] ?? echoPan(centre[own.i] ?? 64, rt.lastPlan?.offsets[own.k - 1] ?? 0)));
        onsetOut.push(high && e!.chosen ? onsetOf(e!) : -Infinity);
      }
      // MIDI out plays a pitch that is wanted as one note, however many voices have it: to play it again it has to be gone for a moment. An echo that starts while a voice of its pitch was high a moment ago
      // (a note that is longer than the time between its echoes) cuts it: every voice of that pitch is low for this evaluation, and the echo follows at the next one
      for (const pitch of started) {
        if (!rt.highPitches.has(pitch)) continue;
        for (let j = 0; j < gateOut.length; j++) if (gateOut[j] >= SIGNAL_HALF && noteOf(pitchOut[j]) === pitch) gateOut[j] = 0;
      }
      // One pitch is one note for MIDI out, which takes the velocity and the pan of the last of its voices in the list: the voices of a pitch that are high
      // together (the note that came in and the echo that still rings, or two repetitions) tell the same velocity and the same pan, and that of the
      // youngest onset (the note that came in or the echo that began last; what may not play over another is left out before) — so an echo that rings on does not take the velocity of a note that came in,
      // and an old, quiet echo does not take the velocity of a new one (a voice with no velocity is no note and is left out)
      const plays = (j: number): boolean => gateOut[j] >= SIGNAL_HALF && velocityOut[j] > 0;
      const owner = new Map<number, number>();
      for (let j = 0; j < gateOut.length; j++) {
        if (!plays(j)) continue;
        const pitch = noteOf(pitchOut[j]);
        const now = owner.get(pitch);
        if (now === undefined || onsetOut[j] > onsetOut[now]) owner.set(pitch, j);
      }
      for (let j = 0; j < gateOut.length; j++) {
        if (!plays(j)) continue;
        const pitch = noteOf(pitchOut[j]);
        const k = owner.get(pitch);
        if (k === undefined || k === j) continue;
        velocityOut[j] = velocityOut[k];
        panOut[j] = panOut[k];
      }
      rt.highPitches = new Set(gateOut.flatMap((g, j) => (g >= SIGNAL_HALF ? [noteOf(pitchOut[j])] : [])));
      // (and never more than a number of notes that wait: a clock that does not run must not make the work grow)
      const all = [...rt.voices.values()].flatMap((v) => v.notes);
      if (all.length > MAX_NOTES) {
        const keep = new Set(all.sort((a, b) => b.on - a.on).slice(0, MAX_NOTES));
        for (const v of rt.voices.values()) v.notes = v.notes.filter((x) => keep.has(x));
      }
      // a note whose gate and echoes have all played is forgotten (the end of a note can be later than its own echoes: another echo can make it longer)
      for (const v of rt.voices.values()) {
        v.notes = v.notes.filter((x) => {
          if (x.off === null) return true;
          let until = x.off + (x.plan.starts[Math.min(x.cap, x.plan.starts.length) - 1] ?? 0);
          const iw = resolved.inputs.get(x.id);
          if (iw && Number.isFinite(iw.to)) until = Math.max(until, iw.to);
          for (const w of windows.get(x.id) ?? []) if (w && Number.isFinite(w.to)) until = Math.max(until, w.to);
          return rt.q < until;
        });
      }
      write("pitch", pitchOut);
      write("gate", gateOut);
      write("velocity", velocityOut);
      write("pan", panOut);
      show(count, lit);
    },
  };
}
