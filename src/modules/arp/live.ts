// arp: what it does with the chord on its cables.
//
// Every evaluation it follows the chord (the voices whose gate is high, in the order the gates rose), looks at the restarts (the keys, the `reset` input), counts the events of its `step` input
// and, on every div-th of them, plays the note the cycle says (`arpNote`). One voice comes out: the gate is high for `gate` percent of the step, the pitch and the velocity are the note's.

import { draw } from "../../core/hash.ts";
import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { firstAfter } from "../../platform/elapsed.ts";
import { MIN_GATE_MS } from "../../platform/build.ts";
import { SIGNAL_HALF, SIGNAL_MAX, from7, noteOf, pitchOf, ticksOf, to7 } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { idOf } from "../helpers.ts";
import { arpNote, cycleLength, isUser, traversal, userOf, userTables, virtualList, type ArpSettings, type Held } from "./core.ts";
import { defaultOrderTables } from "./definition.ts";
import { divide } from "../div/core.ts";
import type { DivState } from "../div/core.ts";

/** A bar of the preview: the line of its note (0 is the lowest) and its gate as a share of the step. */
export type ArpBar = { line: number; gate: number };

/** What the page shows: the step of the cycle that was played last (null: none yet), the length of the cycle and the number of notes held, and the preview of the cycle. */
export interface ArpViewState {
  step: number | null;
  steps: number;
  notes: number;
  /**
   * the preview of the cycle: for each step the bar of its note (null: a rest, or not played yet with random and no seed). The notes are lines, not pitches: one line for
   * every pitch the cycle can play (the notes of the chord in every octave it plays them in), the lowest at the bottom
   */
  bars: (ArpBar | null)[];
  lines: number;
  /** the pitch of every line, low to high (the display names them by the note of the chord and its octave) */
  pitches: number[];
  /** no chord is held: the preview is of 4 notes (drawn grey) */
  idle: boolean;
  /** the order random without a seed: nothing to foresee; the bars are the steps as they were played, the lines are drawn faint */
  free: boolean;
  /** the step whose note sounds now (its gate is open), or null */
  live: number | null;
  /** the chord the preview is made of, its pitches low to high (the 4 notes of the preview while nothing is held): the display of the user's order builds its lines from it */
  chord: number[];
  /** the order user: the step of the order (0..15) whose note sounds now, or null */
  userStep: number | null;
  /** counts up when the preview changed (the page draws again) */
  rev: number;
}

const EMPTY_VIEW: ArpViewState = { step: null, steps: 0, notes: 0, bars: [], lines: 0, pitches: [], idle: true, free: false, live: null, chord: [], userStep: null, rev: 0 };

/** The chord the preview shows while nothing is held: 4 notes. */
const IDLE_CHORD: Held[] = [60, 64, 67, 71].map((pitch) => ({ pitch, velocity: 100 }));

/**
 * The preview of a cycle: the lines (every pitch the cycle can play, low to high: with random every note it may draw) and the bar of every step (`rand` the draws of random; `free`:
 * random without a seed, no bars).
 */
export function arpPreview(held: readonly Held[], s: ArpSettings, gate: number, rand: (pos: number) => number, free: boolean): { lines: number[]; bars: (ArpBar | null)[] } {
  const len = cycleLength(held.length, s);
  const m = virtualList(held, s).length;
  const picks = s.direction === 5 ? Array.from({ length: Math.max(1, m) }, (_x, j) => (j + 0.5) / Math.max(1, m)) : [0];
  // every note of the virtual chord (the chord in every octave the knob octaves gives it: the lines double with +1, also when the length plays only some of them), and every pitch
  // the cycle plays besides (the notes that went round with wrapped, the octaves of the user's steps)
  const pitches = new Set<number>(virtualList(held, s).map((x) => x.pitch));
  for (let pos = 0; pos < len; pos++) for (const r of picks) {
    const n = arpNote(held, pos, s, () => r);
    if (n) pitches.add(n.pitch);
  }
  const lines = [...pitches].sort((a, b) => a - b);
  const bars = Array.from({ length: len }, (_x, pos): ArpBar | null => {
    if (free) return null;
    const n = arpNote(held, pos, s, rand);
    return n ? { line: lines.indexOf(n.pitch), gate } : null;
  });
  return { lines, bars };
}
/** The state of an Arp over time. */
export class ArpRuntime implements StageRuntime {
  /** the notes that are held, by pitch, in the order they came */
  held: Held[] = [];
  /** the reset input was high at the evaluation before */
  resetHigh = false;
  /** the module has looked at its inputs once: a reset that is high before that is no rise */
  looked = false;
  /** the number of the step that plays next (counted from the restart of the cycle) */
  pos = 0;
  /** how the module divides its `step` input: the events since its last step (0: the next event is a step) */
  div: DivState = { skip: 0 };
  /** the next step of the grid starts the cycle again */
  restartNext = false;
  /** the length of its own step as it measures it (the time between its last steps, smoothed: the gate is a part of it) and the time of the last step */
  stepMs = 0;
  stepAt: number | null = null;
  /** the note that sounds (null: none) and until when; a gate that was high the evaluation before falls for a moment before a new note */
  sounding: Held | null = null;
  gateUntil = 0;
  dipUntil = 0;
  gateWas = false;
  lastPitch = 60;
  lastVelocity = 100;
  /** the preview: what it was made from, its lines (pitches, low to high) and bars, the step that sounds, a counter of changes */
  made = "";
  lines: number[] = [];
  bars: (ArpBar | null)[] = [];
  free = false;
  idle = true;
  liveAt: number | null = null;
  /** the order user: the step of the order that plays now */
  userAt: number | null = null;
  chord: number[] = [];
  rev = 0;
  /** for the page */
  shown: ArpViewState = EMPTY_VIEW;

  view(): ArpViewState {
    return this.shown;
  }

  /** The note that sounds: its dip ends, then its gate. */
  dueAfter(t: number): number | undefined {
    return this.sounding ? firstAfter(t, [this.dipUntil, this.gateUntil]) : undefined;
  }

  /** The start of the sequencer: the cycle begins again with the next tick. */
  reset(): void {
    this.pos = 0;
    this.div = { skip: 0 };
    this.restartNext = false;
    this.sounding = null;
  }

  up(): void {
    this.held = [];
    this.resetHigh = false;
    this.looked = false;
    this.sounding = null;
    this.gateWas = false;
    this.made = "";
    this.bars = [];
    this.liveAt = null;
    this.rev++;
    this.shown = EMPTY_VIEW;
    this.pos = 0;
    this.div = { skip: 0 };
    this.stepAt = null;
    this.stepMs = 0;
  }
}

/** The settings of the module now. */
export function arpSettings(c: Chain, mi: number, ctx: Parameters<typeof liveKnob>[3]): ArpSettings {
  const m = c.modules[mi];
  // (order and wrapped take a cable)
  const choice = (id: string): number => liveChoice(c, mi, id, ctx);
  const tables = { ...defaultOrderTables(), ...(m.tables ?? {}) };
  const direction = choice("direction");
  // the tables of the user's order that is chosen (for another direction the first, which it does not read)
  const names = userTables(isUser(direction) ? userOf(direction) : 1);
  return {
    direction,
    wrap: choice("wrap"),
    octaves: Math.round(liveKnob(c, mi, "oct", ctx)),
    steps: Math.round(liveKnob(c, mi, "steps", ctx)),
    order: tables[names.order],
    stepOctaves: tables[names.octave],
  };
}

export function arpNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const hashKey = `arp.${idOf(m)}`;
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new ArpRuntime());
      const now = ctx.now ?? 0;
      if (!rt) return;
      const gate = liveSlot(c, mi, "gate", ctx) ?? [];
      const pitch = liveSlot(c, mi, "pitch", ctx) ?? [];
      const velocity = liveSlot(c, mi, "velocity", ctx) ?? [];
      const restart = liveChoice(c, mi, "restart", ctx);
      // the chord: the pitches whose gate is high, in the order they came: a note is known by its pitch, not by its place on the cable, so a source that keeps its list
      // sorted (a Scale that latches keys, a Harmony) still gives the order the notes were added in. A pitch that comes is added at the end, one that goes is taken out, the velocity
      // of one that stays follows. A gate shorter than the pitch list repeats its last value (one gate, a knob at its top, holds the whole chord). A note that is added restarts the
      // cycle if the user says so
      const voices = gate.length === 0 ? 0 : Math.max(gate.length, pitch.length);
      const gateOf = (i: number): number => gate[Math.min(i, gate.length - 1)];
      const current = new Map<number, number>();
      for (let i = 0; i < voices; i++) {
        if (gateOf(i) < SIGNAL_HALF) continue;
        const p = noteOf(pitch[i] ?? pitch[0] ?? 0);
        if (!current.has(p)) current.set(p, Math.max(1, to7(velocity[i] ?? velocity[0] ?? 0)));
      }
      const wasEmpty = rt.held.length === 0;
      rt.held = rt.held.filter((h) => current.has(h.pitch)).map((h) => ({ ...h, velocity: current.get(h.pitch)! }));
      let rises = 0;
      for (const [p, v] of current) {
        if (rt.held.some((h) => h.pitch === p)) continue;
        rt.held.push({ pitch: p, velocity: v });
        rises++;
      }
      if ((restart === 1 && rises > 0 && wasEmpty) || (restart === 2 && rises > 0)) rt.restartNext = true;
      // the reset input: a rise restarts the cycle and the grid (the next tick is a step)
      const reset = liveSlot(c, mi, "reset", ctx);
      const resetHigh = !!reset && reset.some((v) => v >= SIGNAL_HALF);
      if (resetHigh && !rt.resetHigh && rt.looked) {
        rt.restartNext = true;
        rt.div = { skip: 0 };
        // the steps played without a seed start empty again (a loop only overwrites them, step by step)
        if (rt.free) rt.bars = rt.bars.map(() => null);
        rt.liveAt = null;
        rt.rev++;
      }
      rt.resetHigh = resetHigh;
      rt.looked = true;
      // the steps: every div-th event of the `step` input is a step of the module; the first one after a restart of the grid is a step at once
      const events = ticksOf(liveSlot(c, mi, "step", ctx));
      let stepped = false;
      if (events !== null && events > 0) {
        const own = divide(rt.div, events, Math.round(liveKnob(c, mi, "div", ctx)), false);
        const s = arpSettings(c, mi, ctx);
        // the order `random`: without a cable on `seed` free (never the same twice); with one the number on it and the place in the cycle decide the draw, so every cycle has the same notes
        const seedIn = liveSlot(c, mi, "seed", ctx);
        const seed = seedIn === null ? null : Math.round(seedIn[0] ?? 0);
        const len = Math.max(1, cycleLength(rt.held.length, s));
        const rand = (pos: number): number => (seed === null ? Math.random() : draw(seed, hashKey, ((pos % len) + len) % len, 0) / 4294967296);
        for (let n = 0; n < own && n < 64; n++) {
          stepped = true;
          // the length of its own step, as the time between its last steps (smoothed): the gate is a part of it
          if (rt.stepAt !== null && now > rt.stepAt && now - rt.stepAt < 2000) rt.stepMs = rt.stepMs > 0 ? rt.stepMs * 0.5 + (now - rt.stepAt) * 0.5 : now - rt.stepAt;
          rt.stepAt = now;
          if (rt.restartNext) {
            rt.pos = 0;
            rt.restartNext = false;
          }
          const note = arpNote(rt.held, rt.pos, s, rand);
          const length = cycleLength(rt.held.length, s);
          const at = rt.held.length === 0 || length === 0 ? null : rt.pos % length;
          // the step that sounds; random without a seed: the bar of this step is what was played (a rest leaves it empty)
          if (rt.free && at !== null && at < rt.bars.length) rt.bars[at] = note ? { line: rt.lines.indexOf(note.pitch), gate: Math.max(0, Math.min(1, liveKnob(c, mi, "glen", ctx) / 127)) } : null;
          rt.liveAt = note ? at : null;
          // the order user: which of its steps this is (the cycle goes round the order up to its last note)
          const tLen = isUser(s.direction) ? traversal(Math.max(1, rt.held.length), s.direction, s.order).length : 0;
          rt.userAt = note && at !== null && tLen > 0 ? at % tLen : null;
          rt.rev++;
          rt.shown = { ...rt.shown, step: at, steps: length, notes: rt.held.length };
          rt.pos++;
          if (note) {
            const stepMs = rt.stepMs > 0 ? rt.stepMs : 125;
            rt.sounding = note;
            rt.gateUntil = now + Math.max(MIN_GATE_MS, (liveKnob(c, mi, "glen", ctx) / 127) * stepMs);
            // a gate that is high falls for a moment first, so the step is a new note
            rt.dipUntil = rt.gateWas ? now + 1 : 0;
            rt.lastPitch = note.pitch;
            rt.lastVelocity = note.velocity;
          } else rt.sounding = null;
        }
      }
      const on = !!rt.sounding && now >= rt.dipUntil && now < rt.gateUntil;
      rt.gateWas = on;
      // the preview, made again when what it comes from changed: the chord (or 4 notes while nothing is held), the settings, the seed, the gate
      {
        const s = arpSettings(c, mi, ctx);
        const seedIn = liveSlot(c, mi, "seed", ctx);
        const seed = seedIn === null ? null : Math.round(seedIn[0] ?? 0);
        const gate = Math.max(0, Math.min(1, liveKnob(c, mi, "glen", ctx) / 127));
        const idle = rt.held.length === 0;
        const notes = idle ? IDLE_CHORD : rt.held;
        const free = s.direction === 5 && seed === null;
        const made = JSON.stringify([notes.map((x) => x.pitch), s, seed, gate]);
        if (made !== rt.made) {
          rt.made = made;
          const len = Math.max(1, cycleLength(notes.length, s));
          const rand = (pos: number): number => (seed === null ? 0 : draw(seed, hashKey, ((pos % len) + len) % len, 0) / 4294967296);
          const p = arpPreview(notes, s, gate, rand, free);
          // random without a seed keeps what was played where it still fits
          rt.bars = free && rt.free && rt.lines.join() === p.lines.join() ? Array.from({ length: p.bars.length }, (_x, k) => rt.bars[k] ?? null) : p.bars;
          rt.lines = p.lines;
          rt.chord = notes.map((x) => x.pitch).sort((a, b) => a - b);
          rt.free = free;
          rt.idle = idle;
          rt.rev++;
        }
      }
      // what the page shows: the preview, and the step that sounds while its gate is open (not while idle)
      const live = on && !rt.idle ? rt.liveAt : null;
      const userStep = on && !rt.idle ? rt.userAt : null;
      if (live !== rt.shown.live || userStep !== rt.shown.userStep || rt.rev !== rt.shown.rev) rt.shown = { ...rt.shown, bars: rt.bars.slice(), lines: rt.lines.length, pitches: rt.lines.slice(), idle: rt.idle, free: rt.free, live, chord: rt.chord.slice(), userStep, rev: rt.rev };
      write("gate", [on ? SIGNAL_MAX : 0]);
      write("pitch", [pitchOf(rt.sounding ? rt.sounding.pitch : rt.lastPitch)]);
      write("velocity", [from7(rt.sounding ? rt.sounding.velocity : rt.lastVelocity)]);
      // the module's own step goes on to what comes after it (a pulse)
      write("step", [stepped ? SIGNAL_MAX : 0]);
    },
  };
}
