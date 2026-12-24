// random: a normal module (stage 3 part A): at its place in the strip it counts the events on `step`, makes its value and gives a pulse on `cycle` and `loop`.

import { liveKnob, liveSlot } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import { idOf } from "../helpers.ts";
import { Rise, triggerLevel } from "../../platform/rise.ts";
import type { LiveContext, LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX, ticksOf } from "../../platform/signal.ts";
import { RandomRuntime, randomSettings } from "./runtime.ts";
import type { RandomInputs } from "./runtime.ts";
import type { Chain } from "../types.ts";

/** What a Random keeps between evaluations: its runtime, the levels of its reset, and a start of the sequencer still to be made. */
class RandomStage implements StageRuntime {
  readonly rt = new RandomRuntime();
  readonly rise = new Rise();
  starting = false;
  /** the start of the sequencer: the next evaluation begins the Random again (with the settings it reads then) */
  reset(): void {
    this.starting = true;
  }
  // (a stop, a panic or another route leaves it where it is, as it always did)
  up(): void {}
  view(): ReturnType<RandomRuntime["view"]> {
    return this.rt.view();
  }
}

/**
 * A Random: the rise of its reset starts it again; the events on `step` are its time (each a unit of its `cycle` and `length`; nothing connected: it stands still); a new cycle is a
 * pulse on `cycle`, a new loop one on `loop` (the first step after a start or a reset begins both). A Random seen for the first time makes its first value at once.
 */
export function randomNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const knob = (id: string) => (ctx: LiveContext): number => liveKnob(c, at, id, ctx);
  const inputs: RandomInputs = { key: `random.${idOf(m)}`, cycle: knob("cycle"), length: knob("length"), low: knob("low"), high: knob("high"), seed: knob("seed") };
  const resetOn = triggerOf(c, at, "reset");
  return {
    id: m.id,
    eval: (ctx, write) => {
      let fresh = false;
      const st = ctx.runtime?.(m.id, () => {
        fresh = true;
        return new RandomStage();
      });
      if (!st) return;
      const rt = st.rt;
      if (st.starting) {
        st.starting = false;
        rt.restart(randomSettings(inputs, ctx));
      }
      // (a reset input is a reset; the start of the sequencer begins every Random by itself)
      if (resetOn && st.rise.of(triggerLevel(ctx, resetOn.key))) rt.reset(randomSettings(inputs, ctx));
      // every event of `step` is one unit (the runtime counts in quarters of a quarter note: four to a quarter)
      const events = ticksOf(liveSlot(c, at, "step", ctx));
      // nothing to count: it holds where it is (the first step after a start or a reset counts as step 0 in the runtime)
      if (fresh || (events !== null && events > 0)) {
        const loops = rt.loops;
        if (rt.tick(randomSettings(inputs, ctx), events !== null ? events / 4 : 0) > 0) write("cycle", [SIGNAL_MAX]);
        if (rt.loops !== loops) write("loop", [SIGNAL_MAX]);
      }
      write("value", [rt.value]);
      // where it is: its cycle in the loop from 1, and how many begin in a loop
      write("count", [rt.counted]);
      write("cycles", [rt.cycles()]);
      write("progress", [rt.progress()]);
    },
  };
}
