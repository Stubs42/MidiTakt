// A stand-in for a Clock module and a Div of 6 in tests of Turing, Head and Random modules: `tick` gives the modules of the route one tick (a 24th of a quarter note) in an evaluation,
// and every 6th tick, the first one included, is a `step` event for them (a 1/16 clock, what the Control track makes of the Clock with a Div of 6). So a module with `div` 1 steps every 6 ticks, as the
// step of 1/16 did before. (The real path is tested with a Clock module in clock.test.ts.)

import type { LivePath, LiveRoute } from "../../src/platform/live.ts";
import type { Chain } from "../../src/modules/types.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { onBuses } from "../buses.ts";

/**
 * A chain whose Randoms get their steps from `tick` (stage 3 part A: a Random is a normal module and counts the events on its `step` cable): it reads the name `step` as if a Track
 * above published it, which is where an auto `step` input looks when nothing in its own Track gives one.
 */
export const stepped = <C extends Chain>(c: C): C => ({ ...c, published: [...(c.published ?? []), "step"], publishedTypes: { ...(c.publishedTypes ?? {}), step: "event" } });

const counts = new WeakMap<LivePath, number>();

/** One tick of a clock for every Turing and Random module of the route, in one evaluation: a step event on every 6th tick (the first is one). Returns what the CC rows send. */
export function tick(live: LivePath, route: LiveRoute | null, nowMs: number | null = null): number[][] {
  const n = counts.get(live) ?? 0;
  counts.set(live, n + 1);
  const step = n % 6 === 0 ? 1 : 0;
  // (a Random since stage 3 part A, a Turing since part D, is a normal module: it counts the events on its `step` cable; tests connect one, or read the published `step`)
  onBuses(live).publish(handleOf("step"), Array<number>(step).fill(SIGNAL_MAX));
  try {
    return live.frame(route, nowMs);
  } finally {
    onBuses(live).publish(handleOf("step"), []);
  }
}

const clocks = new WeakMap<LivePath, { last: number | null; carry: number }>();

/**
 * The timer step of the page at `nowMs` with a clock behind it: the time since the last step makes ticks (24 to a quarter note at `bpm`), each one an evaluation, then the timer step
 * itself. For tests that used to let the timer move the Randoms and Turing modules.
 */
export function driveTo(live: LivePath, route: LiveRoute | null, nowMs: number, bpm = 120): number[][] {
  const st = clocks.get(live) ?? { last: null, carry: 0 };
  clocks.set(live, st);
  const out: number[][] = [];
  if (st.last !== null) {
    st.carry += (Math.min(1000, Math.max(0, nowMs - st.last)) * 24 * bpm) / 60000;
    while (st.carry >= 1) {
      st.carry -= 1;
      out.push(...tick(live, route, nowMs));
    }
  }
  st.last = nowMs;
  out.push(...live.tick(route, nowMs));
  return out;
}
