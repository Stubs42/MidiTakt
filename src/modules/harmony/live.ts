// harmony: what it does with its inputs.
//
// Two ways to say what the harmony is. `control` (one pitch cable): the octave of the pitches that are new on it says what they mean (scale, root, child, chord), and the last one seen in
// each octave stays; it carries no octave information, the octave of the root and of the child stay what the fields say. `pitch`, `gate`, `velocity`: a scale that is played (the held
// keys are the scale, their velocities the weights, the lowest key the root); it overrides the stored scales. Without `control` the knobs say scale, root, child and chord. Both ways read a
// chord, so what comes in is taken as one operation once it has not changed for the chord window (CHORD_WINDOW_MS).
// It makes the scale and its weights and the chord, each for the mother (seen from the root) and for the child (seen from its tonic), and two events: the scale changed, the chord changed.

import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { firstAfter } from "../../platform/elapsed.ts";
import { SIGNAL_HALF, SIGNAL_MAX, from7, noteOf, pitchOf, to7 } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { CHORD_WINDOW_MS } from "../helpers.ts";
import { CHILD_MAX, CHORDS, SCALES, chordPlaces, decode, harmonyOf, playedScale, type HarmonyInput, type HarmonyTables, type Played, type PlayedKey } from "./core.ts";

/** What the page may show: the harmony as it is used now, and whether `control` is connected. */
export interface HarmonyViewState {
  input: HarmonyInput;
  controlled: boolean;
}

/** The state of a Harmony over time. */
export class HarmonyRuntime implements StageRuntime {
  /** the parts now: the scale (0..11), the pitch class of the root, the chord (0..11) */
  value = [0, 0, 0];
  /** the child as the control said it (0..11; null: not said yet, the knob says it) */
  childValue: number | null = null;
  /** the scale that is played, as it was taken */
  played: Played | null = null;
  /** for each input that reads a chord: what is on it now, since when, and what was taken (a change is taken when it has stayed for the window) */
  raw: Record<string, string> = {};
  at: Record<string, number> = {};
  taken: Record<string, string | undefined> = {};
  /** the pitches of `control` as they were taken: a pitch that differs from it is new */
  control: number[] = [];
  /** the first evaluation after the start: what is on the inputs is taken at once (the state of a project that was loaded) */
  first = true;
  /** what the events compare with (null: nothing yet, no event at the first evaluation) */
  scaleKey: string | null = null;
  chordKey: string | null = null;
  shown: HarmonyViewState | null = null;

  /** A chord on an input that has not stayed for its window yet is taken at the end of the window. */
  dueAfter(t: number): number | undefined {
    return firstAfter(t, Object.keys(this.raw).map((name) => (this.raw[name] !== this.taken[name] ? this.at[name] + CHORD_WINDOW_MS : undefined)));
  }

  view(): HarmonyViewState | null {
    return this.shown;
  }

  up(): void {
    this.value = [0, 0, 0];
    this.childValue = null;
    this.played = null;
    this.raw = {};
    this.at = {};
    this.taken = {};
    this.control = [];
    this.scaleKey = null;
    this.chordKey = null;
    this.first = true;
  }
}

/** The tables of the module as it has them now. */
export const tablesOf = (c: Chain, mi: number): HarmonyTables => c.modules[mi].tables ?? {};

export function harmonyNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new HarmonyRuntime());
      if (!rt) return;
      const now = ctx.now ?? 0;
      const t = tablesOf(c, mi);
      /** an input that reads a chord: true when what is on it has changed and then stayed for the window (at the first evaluation it is taken at once) */
      const settled = (name: string, raw: string): boolean => {
        if (rt.raw[name] !== raw) {
          rt.raw[name] = raw;
          rt.at[name] = now;
        }
        if (rt.taken[name] === raw) return false;
        if (!rt.first && now - rt.at[name] < CHORD_WINDOW_MS) return false;
        rt.taken[name] = raw;
        return true;
      };
      const knob = {
        scale: Math.max(0, Math.min(SCALES - 1, Math.round(liveKnob(c, mi, "scale", ctx)) - 1)),
        root: ((Math.round(liveKnob(c, mi, "root", ctx)) % 12) + 12) % 12,
        child: Math.max(0, Math.min(CHILD_MAX, Math.round(liveKnob(c, mi, "child", ctx)))),
        chord: Math.max(0, Math.min(CHORDS - 1, Math.round(liveKnob(c, mi, "chord", ctx)) - 1)),
      };
      // scale, root, chord and the part of the child below an octave: from the knobs, or from `control` (what was seen last stays)
      const control = liveSlot(c, mi, "control", ctx);
      if (!control) {
        rt.value = [knob.scale, knob.root, knob.chord];
        rt.childValue = null;
        rt.control = [];
        delete rt.taken.control;
        delete rt.raw.control;
      } else {
        const pitches = control.map(noteOf);
        if (settled("control", pitches.join(","))) {
          const said = decode(pitches.filter((p, i) => p !== rt.control[i]), Math.round(liveKnob(c, mi, "base", ctx)));
          if (said.scale !== null) rt.value[0] = said.scale;
          if (said.root !== null) rt.value[1] = said.root;
          if (said.child !== null) rt.childValue = said.child;
          if (said.chord !== null) rt.value[2] = said.chord;
          rt.control = pitches;
        }
      }
      // a scale that is played: the held keys (all the keys when there is no gate), their velocities are the weights; when no key is held the last scale stays
      const pitch = liveSlot(c, mi, "pitch", ctx);
      if (!pitch) {
        rt.played = null;
        delete rt.taken.played;
        delete rt.raw.played;
      } else {
        const gate = liveSlot(c, mi, "gate", ctx);
        const velocity = liveSlot(c, mi, "velocity", ctx);
        const keys: PlayedKey[] = [];
        pitch.forEach((p, i) => {
          if (gate && (gate[i] ?? gate[0] ?? 0) < SIGNAL_HALF) return;
          keys.push({ pitch: noteOf(p), velocity: velocity ? to7(velocity[i] ?? velocity[0] ?? 0) : 64 });
        });
        if (keys.length > 0 && settled("played", keys.map((k) => `${k.pitch}:${k.velocity}`).join(","))) rt.played = playedScale(keys);
      }
      // the child: the knob says it, or the control when it has said it (a pitch class: the child has no octave)
      const child = control && rt.childValue !== null ? rt.childValue : knob.child;
      const input: HarmonyInput = {
        scale: rt.value[0],
        rootPc: rt.value[1],
        center: Math.max(0, Math.min(127, Math.round(liveKnob(c, mi, "center", ctx)))),
        child,
        // (the child mode takes a cable)
        mode: liveChoice(c, mi, "childmode", ctx),
        chord: rt.value[2],
        played: rt.played,
        dna: (m.choices?.find((x) => x.id === "dna")?.value ?? 1) === 1,
      };
      const res = harmonyOf(t, input);
      // the events: the mode changed (another scale, root or child), the chord changed (any reason); not at the first evaluation
      const scaleKey = rt.played ? `p${res.positions.join(",")}|${res.rootPitch}` : `s${input.scale}|${res.rootPitch}|${res.child.pos}|${res.tonic}`;
      const chordKey = `${res.childChord.join(",")}|${res.motherChord.join(",")}`;
      const scaleChanged = rt.scaleKey !== null && rt.scaleKey !== scaleKey;
      const chordChanged = rt.chordKey !== null && rt.chordKey !== chordKey;
      rt.scaleKey = scaleKey;
      rt.chordKey = chordKey;
      rt.shown = { input, controlled: !!control };
      write("child scale", res.childScale.map(pitchOf));
      write("child weights", res.childWeights.map(from7));
      write("mother scale", res.motherScale.map(pitchOf));
      write("mother weights", res.motherWeights.map(from7));
      write("child chord", res.childChord.map(pitchOf));
      write("mother chord", res.motherChord.map(pitchOf));
      // one high value for each note of the chord (the two chords have as many notes: the same chord type on two tonics), in the order of the chord lists: with a chord list on the gate
      // of a MIDI out it plays every note as a voice of its own
      write("chord gates", res.childChord.map(() => SIGNAL_MAX));
      // the places of the chord in the scale (1 is the tonic), each once, octaves left out: what a Voicing module reads (plain numbers, not scaled)
      write("chord positions", chordPlaces(t, input.chord));
      // the pitch center that everything is placed round, as one pitch (a Voice module keeps its register window round it)
      write("center", [pitchOf(input.center)]);
      write("scale change", [scaleChanged ? SIGNAL_MAX : 0]);
      write("chord change", [chordChanged ? SIGNAL_MAX : 0]);
      rt.first = false;
    },
  };
}
