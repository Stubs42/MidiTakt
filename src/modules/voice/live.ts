// voice: what it does in the live path: the rows of the selected voicing whose place is among the places of the chord, as pitches.

import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX, noteOf, pitchOf } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { VOICINGS, voiceChord } from "./core.ts";
import { voicingRows } from "./ops.ts";

/** What the page may show: the slot that is selected now (a number on `voicing` makes it, else the knob), whether a cable makes it, and the pitch of each row (-1: silent). */
export interface VoiceViewState {
  slot: number;
  cable: boolean;
  rows: number[];
}

export class VoiceRuntime implements StageRuntime {
  shown: VoiceViewState = { slot: 0, cable: false, rows: [] };
  /** the pitches of the chord that last came out (what voice leading moves away from; an empty chord leaves it as it was) */
  previous: number[] = [];
  view(): VoiceViewState {
    return this.shown;
  }
  up(): void {
    this.shown = { slot: 0, cable: false, rows: [] };
    this.previous = [];
  }
}

export function voiceNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const scale = (liveSlot(c, at, "scale", ctx) ?? []).map(noteOf);
      // the places arrive as plain numbers counted from 1
      const places = (liveSlot(c, at, "chord pos", ctx) ?? []).map((v) => Math.round(v) - 1).filter((p) => p >= 0);
      const cableIn = liveSlot(c, at, "voicing", ctx);
      const cable = cableIn !== null && cableIn.length > 0;
      const slot = Math.max(0, Math.min(VOICINGS - 1, Math.round(cable ? cableIn![0] : liveKnob(c, at, "slot", ctx)) - 1));
      const centerIn = liveSlot(c, at, "center", ctx);
      const center = centerIn !== null && centerIn.length > 0 ? noteOf(centerIn[0]) : Math.round(liveKnob(c, at, "center", ctx));
      const rt = ctx.runtime?.(m.id, () => new VoiceRuntime());
      const out = voiceChord(scale, places, voicingRows(m, slot), {
        // (lead and octaves take a cable)
        lead: liveChoice(c, at, "lead", ctx) === 1,
        previous: rt?.previous ?? [],
        octaves: liveChoice(c, at, "octaves", ctx) === 1 ? "nearest" : "all",
        center,
        inversion: Math.round(liveKnob(c, at, "inversion", ctx)),
        spread: Math.round(liveKnob(c, at, "spread", ctx)),
        range: Math.round(liveKnob(c, at, "range", ctx)),
      });
      write("chord", out.pitches.map(pitchOf));
      // one high value for each pitch of the chord (a pitch that two rows give is one voice, as the output carries it once): with both on the gate and the pitch of a MIDI out the
      // whole chord plays
      write("gates", out.pitches.map(() => SIGNAL_MAX));
      if (rt) {
        rt.shown = { slot, cable, rows: out.rowPitch };
        if (out.pitches.length > 0) rt.previous = out.pitches;
      }
    },
  };
}
