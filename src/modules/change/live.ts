// change: what it does. It reads its input at every evaluation and keeps what it read; a value that is not what it kept is a change once (the event `change` is high
// in that evaluation only) and is what it keeps from then on. `out` writes what is kept in every evaluation, so a cable that carries nothing any more leaves the value where it
// was. There is no cable at all: the value stays too and nothing is said (an empty list on a cable is a value as any other, so the first key of a gate that was never high is a
// change).

import { liveSlot } from "../../ui/chain.ts";
import type { LiveContext, LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Signal } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";

/** What the module keeps: the last value that came in (`null`: nothing came in yet, so the next value only sets it and is no change). */
export class ChangeRuntime implements StageRuntime {
  held: Signal | null = null;

  /** A start of the sequencer: the next value is what it is, not a change against what was held before. */
  reset(): void {
    this.held = null;
  }

  /** A panic or another route: the same. */
  up(): void {
    this.held = null;
  }
}

/** Whether two lists of values differ: another number of values, or another value in any place. An empty list is a value as any other (a gate that falls, a chord that goes). */
function differs(a: Signal, b: Signal): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}

export function changeNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx: LiveContext, write) => {
      const rt = ctx.runtime?.(m.id, () => new ChangeRuntime());
      if (!rt) return;
      const input = liveSlot(c, at, "in", ctx);
      let change = false;
      // no cable: no value (what is held stays); a cable that carries nothing is a value with no places
      if (input) {
        if (rt.held === null) rt.held = input.slice();
        else if (differs(rt.held, input)) {
          rt.held = input.slice();
          change = true;
        }
      }
      write("out", rt.held ? rt.held.slice() : []);
      write("change", [change ? SIGNAL_MAX : 0]);
    },
  };
}
