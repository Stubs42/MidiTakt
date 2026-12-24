// The loop settings as a memory slot keeps them, a Sequencer's, a Turing's and a Sequence's (each module the controls it has): read from the module (the editor), put into it
// (a load), compared (red markers, `changed`).

import type { Chain, Module } from "../types.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import { numberedSlotIds } from "../slots.ts";
import { setTuringTable } from "../turing/ops.ts";
import type { SlotSettings } from "../turing/core.ts";

const knob = (m: Module, id: string): number => m.knobs.find((k) => k.id === id)?.value ?? 0;

/** The loop settings the module's knobs, choice and lane tables hold (a knob's own value: what a cable makes of it is not part of them). */
export function settingsOf(m: Module): SlotSettings {
  const t = m.tables ?? {};
  return {
    length: knob(m, "length"),
    from: knob(m, "from"),
    to: knob(m, "to"),
    play: m.choices?.find((ch) => ch.id === "play")?.value ?? 0,
    lengthMode: m.choices?.find((ch) => ch.id === "lengthmode")?.value ?? 0,
    lanes: numberedSlotIds(m, "in").map((_id, i) => ({ length: t.length?.[i] ?? 0, loop: t.freeloop?.[i] ?? 0, from: t.loopfrom?.[i] ?? 0, to: t.loopto?.[i] ?? 0, mode: t.lengthMode?.[i] ?? 0, locks: (t.steplocks?.[i] ?? 0) > 0 ? 1 : 0 })),
  };
}

export { sameSettings } from "../turing/core.ts";

/** The main loop's settings the same (length, from, to, play): the main markers. */
export const sameMain = (a: SlotSettings, b: SlotSettings): boolean => a.length === b.length && a.from === b.from && a.to === b.to && a.play === b.play;

/** The settings put into the module `id` (a lane the settings do not know keeps its own). */
export function settingsInto(c: Chain, id: string, s: SlotSettings): Chain {
  // (only the knobs the module has, and only when they change: a Turing has no `from`, `to` or `play`)
  const knobTo = (ch: Chain, k: string, v: number): Chain => {
    const own = ch.modules.find((x) => x.id === id)?.knobs.find((x) => x.id === k);
    return own && own.value !== v ? setKnob(ch, id, k, v) : ch;
  };
  let next = setChoice(setChoice(knobTo(knobTo(knobTo(c, "length", s.length), "from", s.from), "to", s.to), id, "play", s.play), id, "lengthmode", s.lengthMode ?? 0);
  const m = next.modules.find((x) => x.id === id);
  const n = m ? numberedSlotIds(m, "in").length : 0;
  s.lanes.slice(0, n).forEach((l, i) => {
    next = setTuringTable(next, id, "length", i, l.length);
    next = setTuringTable(next, id, "freeloop", i, l.loop);
    next = setTuringTable(next, id, "loopfrom", i, l.from);
    next = setTuringTable(next, id, "loopto", i, l.to);
    next = setTuringTable(next, id, "lengthMode", i, l.mode ?? 0);
    // (step locks: off takes auto lock with it, as the lane menu does)
    if (l.locks !== undefined) {
      next = setTuringTable(next, id, "steplocks", i, l.locks > 0 ? 1 : 0);
      if (!(l.locks > 0)) next = setTuringTable(next, id, "autolock", i, 0);
    }
  });
  return next;
}
