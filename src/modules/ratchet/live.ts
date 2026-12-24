// ratchet: what it does with the notes. When the gate of a voice rises, the count of ratchets says what happens: 0, the note passes as it is; n, the length is divided into n + 1
// hits of the same note. The length, the count, the share of a hit and the ramp are taken then and hold for that note. The hits all play, also when the note that came in ends earlier; after
// the last one the voice is silent, also when the note is still held. A new note on the voice starts again. The engine is woken at every edge (`nextDeadline`), not only at its tick.

import { combine, liveKnob, liveSlot, modeOf, type CableRead } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, SIGNAL_MAX, from7, noteOf, to7, type Signal } from "../../platform/signal.ts";
import { bpmOfSignal } from "../clock/runtime.ts";
import type { Chain, Knob } from "../types.ts";
import { hitMs, rampOfSeven, rampVelocity } from "./core.ts";

/** The hits of one note. */
interface Roll {
  start: number;
  hits: number;
  slotMs: number;
  onMs: number;
  ramp: number;
  pitch: number;
  velocity: number;
  /** the last hit that began (-1: none yet) */
  played: number;
  /** that hit sounds at the output now */
  sounding: boolean;
}

interface Voice {
  high: boolean;
  note: number;
  roll: Roll | null;
  /** the note that passes as it is has to go low for one evaluation first (it cut a hit that sounded) */
  cut: boolean;
}

export class RatchetRuntime implements StageRuntime {
  voices: Voice[] = [];
  bpm = 120;
  evals = 0;
  /** a low pass waits for its high one: wake again at once */
  again: number | undefined;
  /** what the outputs were at the last evaluation that ran what comes after */
  last: { pitch: Signal; gate: Signal; velocity: Signal } = { pitch: [], gate: [], velocity: [] };

  nextDeadline(): number | undefined {
    let earliest = this.again;
    for (const { roll: r } of this.voices) {
      if (!r) continue;
      // the end of the hit that sounds, else the start of the next one
      const at = r.sounding ? r.start + r.played * r.slotMs + r.onMs : r.played + 1 < r.hits ? r.start + (r.played + 1) * r.slotMs : undefined;
      if (at !== undefined && (earliest === undefined || at < earliest)) earliest = at;
    }
    return earliest;
  }

  up(): void {
    this.voices = [];
    this.evals = 0;
    this.again = undefined;
    this.last = { pitch: [], gate: [], velocity: [] };
  }

  reset(): void {
    this.up();
  }
}

/** Move the hits of a note on to `now`; says whether one sounds. One low evaluation lies between two hits. */
function sound(r: Roll, now: number): boolean {
  if (r.sounding) {
    if (now >= r.start + r.played * r.slotMs + r.onMs) r.sounding = false;
    return r.sounding;
  }
  if (r.played + 1 >= r.hits || now < r.start + (r.played + 1) * r.slotMs) return false;
  // a hit whose whole time went by without an evaluation is left out
  // (at least the next one: at its own time the division may come out a hair below it, and its deadline would stand still)
  const j = Math.max(r.played + 1, Math.min(r.hits - 1, Math.floor((now - r.start) / r.slotMs)));
  r.played = j;
  r.sounding = now < r.start + j * r.slotMs + r.onMs;
  return r.sounding;
}

export function ratchetNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const knobOf = (id: string): Knob => m.knobs.find((k) => k.id === id) as Knob;
  return {
    id: m.id,
    eval: (ctx, write, localOnly) => {
      const rt = ctx.runtime?.(m.id, () => new RatchetRuntime());
      const gate = liveSlot(c, mi, "gate", ctx) ?? [];
      const pitch = liveSlot(c, mi, "pitch", ctx) ?? [];
      const velocity = liveSlot(c, mi, "velocity", ctx);
      const emit = (out: RatchetRuntime["last"]): void => {
        write("pitch", out.pitch);
        write("gate", out.gate);
        write("velocity", out.velocity);
      };
      if (!rt) return emit({ pitch, gate, velocity: velocity ?? [] });
      // an evaluation after an edit does not run what comes after: nothing moves on, what was there stays
      if (localOnly) return emit(rt.last);
      const firstLook = rt.evals++ === 0;
      rt.again = undefined;
      const now = ctx.now ?? 0;
      const tempo = bpmOfSignal(liveSlot(c, mi, "bpm", ctx));
      if (tempo !== null && tempo > 0) rt.bpm = tempo;
      // a sixteenth note now (without a cable on `bpm`: at 120)
      const sixteenthMs = 15000 / (tempo === null ? 120 : rt.bpm);

      // a knob for voice i: the knob (with its cable, one value for all voices), and the list on its slot by voice index, by the mode of the knob
      const perVoice = (id: string, read: CableRead, convert: (v: number) => number): ((i: number) => number) => {
        const k = knobOf(id);
        const value = liveKnob(c, mi, id, ctx);
        const list = liveSlot(c, mi, k.list!.slot, ctx);
        if (!list || list.length === 0) return () => value;
        return (i) => combine(k, modeOf(k), convert(list[i] ?? list[0]), value, read);
      };
      const count = perVoice("ratchets", "seven", to7);
      const length = perVoice("length", "seven", to7);
      const share = perVoice("glen", "fraction", (v) => Math.max(1, to7(v)));
      const ramp = perVoice("ramp", "fraction", (v) => rampOfSeven(to7(v)));

      // the voices that come in, and those whose hits are still on their way
      let n = gate.length;
      rt.voices.forEach((v, i) => {
        if (v.roll) n = Math.max(n, i + 1);
      });
      const pitchOut: number[] = [];
      const gateOut: number[] = [];
      const velocityOut: number[] = [];
      for (let i = 0; i < n; i++) {
        const v = (rt.voices[i] ??= { high: false, note: -1, roll: null, cut: false });
        const high = (gate[i] ?? 0) >= SIGNAL_HALF;
        const inPitch = pitch[i] ?? pitch[0] ?? 0;
        const inVelocity = velocity?.[i] ?? velocity?.[0] ?? from7(100);
        // a new note: the gate rises, or the pitch changes while it stays high (a gate that was high before the module looked is not one)
        if (high && (!v.high || noteOf(inPitch) !== v.note) && !firstLook) {
          const wasSounding = v.roll?.sounding ?? false;
          const ratchets = Math.round(count(i));
          if (ratchets <= 0) {
            v.cut = wasSounding;
            v.roll = null;
          } else {
            const hits = ratchets + 1;
            const slotMs = Math.max(2, (Math.max(1, length(i)) * sixteenthMs) / hits);
            // a hit that is cut leaves a low evaluation before the first of the new ones
            const start = wasSounding ? now + 1 : now;
            v.roll = { start, hits, slotMs, onMs: hitMs(slotMs, share(i) / 127), ramp: ramp(i) / 100, pitch: inPitch, velocity: to7(inVelocity), played: -1, sounding: false };
          }
        }
        v.high = high;
        v.note = noteOf(inPitch);

        const r = v.roll;
        if (!r) {
          // the note passes as it is
          pitchOut[i] = inPitch;
          gateOut[i] = v.cut ? 0 : (gate[i] ?? 0);
          velocityOut[i] = inVelocity;
          if (v.cut) rt.again = now;
          v.cut = false;
          continue;
        }
        const out = sound(r, now);
        pitchOut[i] = r.pitch;
        gateOut[i] = out ? SIGNAL_MAX : 0;
        velocityOut[i] = from7(rampVelocity(r.velocity, r.ramp, Math.max(0, r.played), r.hits));
        // all hits are over and the note is let go: the voice is free again (a note that is still held stays silent until the next one)
        if (!out && !high && r.played >= r.hits - 1) v.roll = null;
      }
      rt.last = { pitch: pitchOut, gate: gateOut, velocity: velocityOut };
      emit(rt.last);
    },
  };
}
