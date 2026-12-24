// fader: a normal module (stage 3 part B): its node fades its level by its runtime (FaderRuntime) and writes it at its place in the strip.

import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { LiveContext, LiveNode } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import { FaderRuntime } from "./runtime.ts";
import type { FaderSettings } from "./runtime.ts";

/** A Fader module's settings: its times, its ends (which a controller may set), what toggles it and what holds it open. */
export function faderLive(c: Chain, at: number): FaderSettings {
  const m = c.modules[at];
  const knob = (id: string): number => Math.round(m.knobs.find((k) => k.id === id)?.value ?? 0);
  const toggle = triggerOf(c, at, "toggle");
  const gate = triggerOf(c, at, "gate");
  // the loop button takes a cable
  const loop = (ctx: LiveContext): boolean => liveChoice(c, at, "loop", ctx) === 1;
  const value = (id: string) => (ctx: LiveContext): number => Math.max(0, Math.min(127, Math.round(liveKnob(c, at, id, ctx))));
  return { id: m.id, inBeats: knob("in"), outBeats: knob("out"), max: value("max"), min: value("min"), toggle, gate, loop, clock: (ctx: LiveContext) => liveSlot(c, at, "clock", ctx) };
}

/** A Fader with these settings at its place in the strip: `level` is the value it sends (0..127, 14 bit on the cable). */
export function faderNodeOf(f: FaderSettings): LiveNode {
  return {
    id: f.id,
    eval: (ctx, write, _localOnly, timed) => {
      const rt = ctx.runtime?.(f.id, () => new FaderRuntime());
      if (!rt) return;
      write("level", [Math.min(SIGNAL_MAX, rt.step(f, ctx, !!timed) * 128)]);
    },
  };
}

/** The Fader at `at` in the strip. */
export const faderNode = (c: Chain, at: number): LiveNode => faderNodeOf(faderLive(c, at));
