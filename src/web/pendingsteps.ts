// The steps this page drew that the engine has not done yet (the light link).
// With the engine elsewhere its views come a moment later, and one made before the engine had a step edit would draw the old bars again: the waiting steps are
// drawn over every view until the engine says, by the command's number in a patch's `done`, that its state has them. Then the engine's value is shown, whatever it made of the edit.

import type { TuringCommand } from "./turingbridge.ts";

interface Waiting {
  track: string;
  id: string;
  lane: number;
  values: readonly (readonly [number, number])[];
  /** the edit locks the steps it writes (a setSteps with auto lock) */
  locks: boolean;
}

interface LaneView {
  steps: number[];
  locks?: number[] | null;
}

export class PendingSteps {
  /** by the command's number, in the order they were given */
  private waiting = new Map<string, Waiting>();

  /** A command this page gave: a step drawn by hand (`set`) or steps written at once (`setSteps`) wait; other commands are the engine's to show. */
  add(seq: string, track: string, id: string, cmd: TuringCommand): void {
    if (cmd.op === "set") this.waiting.set(seq, { track, id, lane: cmd.lane, values: [[cmd.at, cmd.value]], locks: false });
    else if (cmd.op === "setSteps") this.waiting.set(seq, { track, id, lane: cmd.lane, values: cmd.values.filter(([at]) => at < cmd.length), locks: cmd.mode === "auto" });
  }

  /** These commands are in the engine's state now (numbers of other screens are not here and change nothing). */
  done(seqs: readonly string[]): void {
    for (const s of seqs) this.waiting.delete(s);
  }

  /** Nothing waits any more (a new link: what was on its way is lost). */
  clear(): void {
    this.waiting.clear();
  }

  /** The view with the waiting steps drawn into its lanes: a copy of what it changes; the same view when nothing waits for this module. */
  over(track: string, id: string, view: unknown): unknown {
    const lanesOf = (view as { lanes?: unknown } | undefined)?.lanes;
    if (!Array.isArray(lanesOf)) return view;
    let lanes: LaneView[] | null = null;
    const copied = new Set<number>();
    for (const w of this.waiting.values()) {
      if (w.track !== track || w.id !== id) continue;
      const lane = (lanes ?? lanesOf)[w.lane] as LaneView | undefined;
      if (!lane?.steps) continue;
      lanes ??= (lanesOf as LaneView[]).slice();
      if (!copied.has(w.lane)) {
        copied.add(w.lane);
        lanes[w.lane] = { ...lane, steps: lane.steps.slice(), ...(lane.locks ? { locks: lane.locks.slice() } : {}) };
      }
      const out = lanes[w.lane];
      if (w.locks) out.locks ??= new Array<number>(out.steps.length).fill(0);
      for (const [at, value] of w.values) {
        if (at < 0 || at >= out.steps.length) continue;
        out.steps[at] = value;
        if (w.locks) out.locks![at] = 1;
      }
    }
    return lanes ? { ...(view as object), lanes } : view;
  }
}
