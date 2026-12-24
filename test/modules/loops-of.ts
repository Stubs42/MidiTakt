// What a test reads of the loops of a Turing, Sequence or Sequencer (stage 3 part D: they are normal modules; the live path shows and keeps them as any module's).

import type { LivePath } from "../../src/platform/live.ts";
import type { LaneStoreView, LiveTuring, LoopRuntime, turingView } from "../../src/modules/turing/loops.ts";
import { turingLive } from "../../src/modules/turing/live.ts";
import type { Chain } from "../../src/modules/types.ts";
import type { TuringSaved } from "../../src/ui/project.ts";

/** The loops as the page sees them (a Sequencer's with what its node shows as `node`). */
export const loopView = (lp: LivePath, id: string) => lp.stageView(id) as ReturnType<typeof turingView>;

/** What the modules keep, as loops. */
export const loopSaves = (lp: LivePath, ids: readonly string[]): Record<string, TuringSaved> => lp.saves(ids) as Record<string, TuringSaved>;

/** The lanes of a loop module as the node that plays them sees them (a Sequencer's editor); the module must have been evaluated. */
export function laneStore(lp: LivePath, id: string): LaneStoreView {
  const rt = lp.liveContext().runtime!(id, (): LoopRuntime => { throw new Error(`${id} was not evaluated`); }) as LoopRuntime & { lanes?: LoopRuntime };
  return (rt.lanes ?? rt).lanesView()!;
}

/** The live settings of the first Turing of a chain (what its node steps with). */
export const turingOf = (c: Chain): LiveTuring => turingLive(c, c.modules.findIndex((m) => m.type === "turing"));
