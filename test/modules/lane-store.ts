// A Sequencer's editor as a test gives it (stage 3 part D: the lanes live in the Sequencer's runtime): the test's own lanes stand in for them, so it can set them and look at them.

import type { StageRuntime } from "../../src/platform/live.ts";
import type { LaneStoreView, LoopRuntime } from "../../src/modules/turing/loops.ts";

/** The `runtime` of a context whose Sequencer `sq` plays the lanes `store` gives (the test's), not lanes of its own. */
export function rigRuntime(runtimes: Map<string, StageRuntime>, sq: string, store: () => LaneStoreView) {
  return <T extends StageRuntime>(id: string, make: () => T): T => {
    let rt = runtimes.get(id) as T | undefined;
    if (!rt) {
      rt = make();
      if (id === sq) (rt as unknown as { lanes: LoopRuntime }).lanes = standIn(store);
      runtimes.set(id, rt);
    }
    return rt;
  };
}

function standIn(store: () => LaneStoreView): LoopRuntime {
  const lanes = { step: () => new Map(), lanesView: store, view: () => undefined, dueAfter: () => undefined, turingRev: 0, savedRev: 0, save: () => undefined, load: () => undefined, reset: () => undefined, command: () => undefined };
  return lanes as unknown as LoopRuntime;
}
