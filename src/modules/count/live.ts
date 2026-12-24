// count: what it does in the live path. Each evaluation it reads the pairs (`count n`, `cycles n`: the first voice, rounded) and writes `start n`, an event, on the
// evaluation a count becomes 1 (it was something else, or nothing, before). It keeps the last count of each row and what the page shows; it counts nothing of its own.

import { numberedSlotIds } from "../slots.ts";
import { liveSlot } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { COUNT_PAIRS_MAX } from "./definition.ts";

/** What the page shows: each row's count and cycles (null: nothing on the cable). */
export interface CountViewState {
  rows: { count: number | null; cycles: number | null; progress: number | null }[];
}

export class CountRuntime implements StageRuntime {
  /** the count of each row at the evaluation before (null: none) */
  last: (number | null)[] = [];
  shown: CountViewState = { rows: [] };

  view(): CountViewState {
    return this.shown;
  }

  up(): void {
    this.last = [];
  }
}

export function countNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const pairs = numberedSlotIds(m, "count").slice(0, COUNT_PAIRS_MAX);
  return {
    id: m.id,
    events: pairs.map((id) => `start ${id}`),
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new CountRuntime());
      const number = (name: string): number | null => {
        const sig = liveSlot(c, at, name, ctx);
        const v = sig?.[0];
        return v === undefined || !Number.isFinite(v) ? null : Math.round(v);
      };
      const rows: CountViewState["rows"] = [];
      const last: (number | null)[] = [];
      for (const id of pairs) {
        const count = number(`count ${id}`);
        const cycles = number(`cycles ${id}`);
        const progress = number(`progress ${id}`);
        rows.push({ count, cycles, progress });
        const before = rt ? (rt.last[id] ?? null) : null;
        // an event when the count becomes 1 (it was not 1 at the evaluation before)
        write(`start ${id}`, [count === 1 && before !== 1 ? SIGNAL_MAX : 0]);
        last[id] = count;
      }
      if (rt) { rt.shown = { rows }; rt.last = last; }
    },
  };
}
