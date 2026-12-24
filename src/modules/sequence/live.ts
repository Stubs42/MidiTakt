// sequence: its settings for the live path: a Turing module that steps only to record. `step` and `reset` move the head that records (the record action writes the input
// of each lane there, after `delay`); nothing replaces a step (no lock, no chance, no source), there is no `pos`; the memory works from outside by `mem`. The loops are kept as
// a Turing's are (LoopRuntime), so editing, memory, files and saving are the same.

import { numberedSlotIds } from "../slots.ts";
import type { LiveTuring } from "../turing/loops.ts";
import { liveKnob } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import { turingLive } from "../turing/live.ts";

export function sequenceLive(c: Chain, at: number): LiveTuring {
  const base = turingLive(c, at);
  const m = c.modules[at];
  const table = (id: string): boolean[] => Array.from({ length: base.lanes }, (_x, i) => (m.tables?.[id]?.[i] ?? 0) > 0);
  const knobIds = numberedSlotIds(m, "in").map((id) => `master ${id}`);
  return {
    ...base,
    // step locks: the masters' own values, and as they play (the knob with what its cable makes of it; `own`: a slot just loaded, until the knob has it)
    stepLocks: table("steplocks"),
    autoLock: table("autolock"),
    masterValues: knobIds.map((id) => m.knobs.find((k) => k.id === id)?.value ?? 0),
    masters: (ctx, own) => knobIds.map((id, i) => (m.knobs.some((k) => k.id === id) ? liveKnob(c, at, id, ctx, own?.[i]) : 0)),
    stepless: true,
    div: () => 1,
    mutate: () => 0,
    balance: () => 0,
    extOn: () => false,
    setPosOn: null,
    recallOn: null,
    loadOn: null,
    pos: () => null,
    // follow and the cue are the Turing's; freeze is the Head's (a Sequence's steps only record)
    frozen: undefined,
  };
}
