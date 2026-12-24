// attenuator: what it writes on the live path: the input scaled and offset, with the depth of its output.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { from7, to7, SIGNAL_HALF, SIGNAL_MAX, type Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

/**
 * The output of an Attenuator for an input at `norm` (0..1 of its own range). The output is 0..max (127 or 16383). Unidirectional (`zero`) the scale
 * multiplies the value (0 stays 0); bipolar (`centre`) it multiplies the distance from the centre of the range (the centre stays put and a
 * negative scale turns the signal upside down). The order says whether the offset is added after the scale or before it (and so scaled too).
 */
export function attenuate(norm: number, scale: number, offset: number, max: number, around: "zero" | "centre", offsetFirst: boolean): number {
  const centre = around === "centre" ? max / 2 : 0;
  const f = scale / 100;
  const sc = (v: number): number => centre + (v - centre) * f;
  const v = Math.max(0, Math.min(1, norm)) * max;
  const out = offsetFirst ? sc(v + offset) : sc(v) + offset;
  return Math.max(0, Math.min(max, Math.round(out)));
}

/** Convert a cable value to a signed control with exact endpoints and zero at the cable midpoint. */
function bipolarControl(value: number, limit: number): number {
  const delta = value - SIGNAL_HALF;
  return Math.round((delta / (delta < 0 ? SIGNAL_HALF : SIGNAL_MAX - SIGNAL_HALF)) * limit);
}

/** The Attenuator as a node (stage 3 part A): at its place in the strip it writes its output from its inputs. */
export function attenuatorNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const choice = (id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;
  const wide = choice("depth") === 1;
  const max = wide ? SIGNAL_MAX : 127;
  const around = choice("mode") === 1 ? "centre" : "zero";
  const offsetFirst = choice("order") === 1;
  return {
    id: m.id,
    eval: (ctx, write) => {
      const input = liveSlot(c, at, "in", ctx);
      // nothing connected: nothing comes out
      if (!input) return;
      const offsets = liveSlot(c, at, "offset", ctx);
      const scales = liveSlot(c, at, "scale", ctx);
      const offsetKnob = liveKnob(c, at, "offset", ctx);
      const scaleKnob = liveKnob(c, at, "scale", ctx);
      write("out", input.map((voice, i): number => {
        const offset = offsets?.[i];
        const scale = scales?.[i];
        const norm = wide ? voice / SIGNAL_MAX : to7(voice) / max;
        const value = attenuate(
          norm,
          scale === undefined ? scaleKnob : bipolarControl(scale, 200),
          offset === undefined ? offsetKnob : bipolarControl(offset, max),
          max, around, offsetFirst,
        );
        return wide ? value : from7(value);
      }));
    },
  };
}
