// samplehold: a normal module (stage 3 part A): at its place in the strip it takes the value of its input and holds it.

import { liveSlot } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import { Rise, triggerLevel } from "../../platform/rise.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_HALF, type Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

/** What a Sample & Hold keeps between evaluations: the value it took and the levels of its trigger. */
class SampleHoldRuntime implements StageRuntime {
  held: Signal | null = null;
  readonly rise = new Rise();
  // (a stop, a panic or another route keeps the value: what is held stays held, as it always did)
  up(): void {}
  /** the value held is kept over a reload */
  save(): unknown {
    return this.held ? { held: [...this.held] } : undefined;
  }
  load(data: unknown): void {
    const h = (data as { held?: unknown } | null)?.held;
    if (!Array.isArray(h) || h.length === 0 || h.length > 128 || !h.every((x) => typeof x === "number" && Number.isFinite(x))) return;
    this.held = h.map((x) => Math.max(0, Math.min(16383, Math.round(x))));
  }
}

/**
 * A Sample & Hold: the first value is taken at once (so there is something to read); then the rise of its trigger takes the value of the input (sample & hold), or the input is
 * taken at every evaluation while the trigger is high (track & hold); without a trigger it follows its input. A value is taken only while the input has one. `out` is
 * the value held.
 */
export function sampleHoldNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const trigger = triggerOf(c, at, "trigger");
  const track = (m.choices?.find((x) => x.id === "mode")?.value ?? 0) === 1;
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new SampleHoldRuntime());
      if (!rt) return;
      // (the trigger is looked at every evaluation, so a level is never counted twice)
      const level = trigger === null ? undefined : triggerLevel(ctx, trigger.key);
      const rose = trigger !== null && rt.rise.of(level);
      const high = track && (level ?? []).some((v) => v >= SIGNAL_HALF);
      if (trigger === null || rose || high || rt.held === null) {
        const v = liveSlot(c, at, "in", ctx);
        if (v) rt.held = v.slice();
      }
      if (rt.held) write("out", rt.held);
    },
  };
}
