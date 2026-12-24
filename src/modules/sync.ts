// Sync counts ticks: the `clock` input of the modules that count clock ticks in sync mode (Funcgen, Fader, Slew, Echo), which replaces their `bpm`, and what an old
// file's `bpm` cable becomes.

import type { Conn, InSlot } from "./types.ts";

/** The input: the ticks of a Clock (its `clock` output), an event input; on auto it finds the nearest `clock`. */
export const clockSlot = (conn: InSlot["conn"] = "auto"): InSlot => ({ name: "clock", type: "event", conn });

/** A file saved before keeps its cable on `clock`. */
export const CLOCK_RENAMES: Record<string, string> = { bpm: "clock" };

/**
 * What a saved `bpm` cable becomes on `clock`: a cable to a module's `bpm` goes to its `clock` (a Clock: its ticks), auto and none stay; a bus goes to what `tickBus` says (the bus
 * that publishes the ticks of the Clock whose tempo it published; none when it is not known); a cable to anything else carries no ticks: none (sync off).
 */
export function clockConnOf(old: Conn, outputsOf: (module: string) => readonly string[] | undefined, tickBus?: (bus: string) => string | null): Conn {
  if (old === "auto" || old === "none") return old;
  if ("bus" in old) {
    const bus = tickBus?.(old.bus);
    return bus ? { bus } : "none";
  }
  if (!("module" in old)) return "none";
  return old.out === "bpm" && outputsOf(old.module)?.includes("clock") ? { module: old.module, out: "clock" } : "none";
}
