// slew: what it does in the live path: each voice of `in` slewed by itself on `out`, in time or at a rate, counted in the ticks of `clock` when it is connected.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import { SlewVoice, slewSettings } from "./core.ts";
import { TickTime } from "../../platform/ticktime.ts";
import { ticksOf } from "../../platform/signal.ts";

class SlewRuntime implements StageRuntime {
  voices: SlewVoice[] = [];
  /** the voices count ticks (a clock is connected): a change of that starts them again at their input */
  synced = false;
  /** the ticks of its `clock` input */
  readonly ticks = new TickTime();
  /** a voice that moves needs every step */
  dueAfter(): number | undefined {
    return this.voices.some((v) => v.moving) ? -Infinity : undefined;
  }
  up(): void {
    this.voices = [];
  }
}

export function slewNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const mode = (m.choices?.find((x) => x.id === "mode")?.value ?? 0) === 1 ? "rate" : "time";
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new SlewRuntime());
      const input = liveSlot(c, at, "in", ctx);
      // nothing connected: nothing comes out, and the voices start again at their input
      if (!rt || !input) {
        if (rt) rt.voices = [];
        return;
      }
      const ms = ctx.now ?? 0;
      const clockIn = liveSlot(c, at, "clock", ctx);
      // with a clock the time is its ticks (they stand while the clock stops), else ms
      const synced = clockIn !== null;
      if (synced) rt.ticks.look(ticksOf(clockIn) ?? 0, ms);
      else rt.ticks.clear();
      if (synced !== rt.synced) rt.voices = [];
      rt.synced = synced;
      const s = slewSettings(mode, liveKnob(c, at, "slew", ctx), synced);
      const now = synced ? rt.ticks.time : ms;
      rt.voices.length = Math.min(rt.voices.length, input.length);
      write("out", input.map((v, i) => (rt.voices[i] ??= new SlewVoice()).step(v, now, s, synced ? undefined : ctx.stepBefore)));
    },
  };
}
