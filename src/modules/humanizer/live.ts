// humanizer: what it does. On a new hit it draws a delay (the base delay of its voice plus or minus timing, never below 0) and a velocity (around the incoming one, within 1–127);
// both edges of the hit come out that much later. The hits of one voice keep their order and leave a low pass between them.

import { SIGNAL_HALF, SIGNAL_MAX, from7, noteOf, to7, type Signal } from "../../platform/signal.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { follow, liveKnob, liveSlot, resolve } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";

interface Hit {
  pitch: number;
  velocity: number;
}
interface Transition {
  at: number;
  hit: Hit | null;
}
interface Voice {
  inputNote: number | undefined;
  delay: number;
  sounding: Hit | null;
  pending: Transition[];
}

const draw = (min: number, max: number): number =>
  min === max ? min : min + Math.floor(Math.random() * (max - min + 1));

const valueAt = (signal: Signal | null, voice: number): number | undefined => signal?.[voice] ?? signal?.at(-1);
const newVoice = (): Voice => ({ inputNote: undefined, delay: 0, sounding: null, pending: [] });

class HumanizerRuntime implements StageRuntime {
  voices: Voice[] = [];
  private source = "";

  sync(source: string): void {
    if (source !== this.source) {
      this.up();
      this.source = source;
    }
  }

  up(): void { this.voices = []; }

  nextDeadline(): number | undefined {
    let next = Infinity;
    for (const voice of this.voices) next = Math.min(next, voice.pending[0]?.at ?? Infinity);
    return Number.isFinite(next) ? next : undefined;
  }

  step(gates: Signal, pitches: Signal, velocities: Signal | null, delays: Signal | null,
    now: number, timing: number, velocity: number): void {
    for (let i = 0; i < Math.max(gates.length, this.voices.length); i++) {
      const voice = this.voices[i] ?? (this.voices[i] = newVoice());
      const pitch = valueAt(pitches, i);
      const note = (gates[i] ?? 0) >= SIGNAL_HALF && pitch !== undefined ? noteOf(pitch) : undefined;
      if (note !== voice.inputNote) {
        if (voice.inputNote !== undefined) voice.pending.push({ at: now + voice.delay, hit: null });
        voice.inputNote = note;
        if (note !== undefined) {
          const base = to7(valueAt(delays, i) ?? 0);
          const jittered = draw(Math.max(0, base - timing), base + timing);
          // A new hit on this input voice cannot get ahead of the previous hit's release.
          const at = Math.max(now + jittered, voice.pending.at(-1)?.at ?? now);
          voice.delay = at - now;
          const raw = valueAt(velocities, i) ?? from7(100);
          const level = Math.max(1, to7(raw));
          const humanized = velocity === 0
            ? Math.max(from7(1), raw)
            : from7(draw(Math.max(1, level - velocity), Math.min(127, level + velocity)));
          voice.pending.push({ at, hit: { pitch: pitch!, velocity: humanized } });
        }
      }
      // Emit one edge per voice per pass, including a low pass before a retrigger at the same time.
      const next = voice.pending[0];
      if (next && next.at <= now) {
        voice.sounding = next.hit;
        voice.pending.shift();
      }
    }
    while (this.voices.length) {
      const last = this.voices.at(-1)!;
      if (last.inputNote !== undefined || last.sounding || last.pending.length) break;
      this.voices.pop();
    }
  }

  emit(write: Parameters<LiveNode["eval"]>[1]): void {
    let length = this.voices.length;
    while (length > 0 && !this.voices[length - 1].sounding) length--;
    const voices = this.voices.slice(0, length);
    write("gate", voices.map((voice) => voice.sounding ? SIGNAL_MAX : 0));
    write("pitch", voices.map((voice) => voice.sounding?.pitch ?? 0));
    write("velocity", voices.map((voice) => voice.sounding?.velocity ?? 0));
  }
}

export function humanizerNode(c: Chain, at: number): LiveNode {
  const module = c.modules[at];
  const source = JSON.stringify(["gate", "pitch", "velocity"].map((name) => {
    const slot = module.inputs.find((input) => input.name === name);
    return slot ? follow(c, resolve(c, at, name, slot.conn)) : null;
  }));

  return {
    id: module.id,
    syncRuntime(runtime) {
      if (runtime instanceof HumanizerRuntime) runtime.sync(source);
    },
    eval(ctx, write, localOnly) {
      const runtime = ctx.runtime?.(module.id, () => new HumanizerRuntime());
      if (!runtime) return;
      runtime.sync(source);
      if (!localOnly) runtime.step(
        liveSlot(c, at, "gate", ctx) ?? [],
        liveSlot(c, at, "pitch", ctx) ?? [],
        liveSlot(c, at, "velocity", ctx),
        liveSlot(c, at, "delay", ctx),
        ctx.now ?? 0,
        Math.round(liveKnob(c, at, "timing", ctx)),
        Math.round(liveKnob(c, at, "velocity", ctx)),
      );
      runtime.emit(write);
    },
  };
}
