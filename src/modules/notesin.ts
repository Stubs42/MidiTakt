// The notes a Scale or a Keys module takes in: its inputs `pitch`, `gate` and `velocity` (connected by hand). A voice whose gate is high is a key played: it joins the keys
// down on the screen and the page shows it lit. Shared by both modules.

import type { LiveContext, StageRuntime } from "../platform/live.ts";
import { SIGNAL_HALF, noteOf, to7, type Signal } from "../platform/signal.ts";
import { liveSlot } from "../ui/chain.ts";
import { mkSlot } from "./helpers.ts";
import type { Chain, InSlot } from "./types.ts";

/** The three inputs, none of them on auto: a Scale or a Keys right of a sequencer goes on doing what it did. */
export const noteInputs = (): InSlot[] => ["pitch", "gate", "velocity"].map((n) => ({ ...mkSlot(n), conn: "none" as const, manual: true }));

/** The notes that come in: [note, velocity] for each voice whose gate is high (velocity 100 without a velocity cable), in the order of the voices. */
export function notesIn(c: Chain, mi: number, ctx: LiveContext): [number, number][] {
  const gate = liveSlot(c, mi, "gate", ctx);
  const pitch = liveSlot(c, mi, "pitch", ctx);
  if (!gate || !pitch) return [];
  const velocity: Signal | null = liveSlot(c, mi, "velocity", ctx);
  const out: [number, number][] = [];
  gate.forEach((g, i) => {
    if (g < SIGNAL_HALF) return;
    const p = pitch[i] ?? pitch[pitch.length - 1];
    if (p === undefined) return;
    const v = velocity && velocity.length > 0 ? to7(velocity[Math.min(i, velocity.length - 1)]) : 100;
    out.push([noteOf(p), Math.max(1, v)]);
  });
  return out;
}

/** What the page is shown: the keys that are down by the notes that come in (notes for Keys, pitch classes for a Scale), lowest first. */
export interface NotesInView {
  incoming: number[];
}

export class NotesInRuntime implements StageRuntime {
  shown: NotesInView = { incoming: [] };
  /** the keys down by the notes that come in now; a new object only when they changed (the page repaints then) */
  show(keys: Iterable<number>): void {
    const next = [...new Set(keys)].sort((a, b) => a - b);
    if (next.length !== this.shown.incoming.length || next.some((k, i) => k !== this.shown.incoming[i])) this.shown = { incoming: next };
  }
  view(): NotesInView {
    return this.shown;
  }
  up(): void {
    this.shown = { incoming: [] };
  }
}
