// keys: changes of the keys that are down; pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";

export type KeysTable = "held" | "latched";

/** The keys that are down (MIDI note → velocity): the held ones and the latched ones (a key in both has the velocity of the latched one). */
export function keysDown(m: Module): Map<number, number> {
  const down = new Map<number, number>();
  for (const table of ["held", "latched"] as const) {
    const list = m.tables?.[table] ?? [];
    for (let n = 0; n < 128; n++) if ((list[n] ?? 0) > 0) down.set(n, Math.round(list[n]));
  }
  return down;
}

/** Key `note` is down with velocity `vel` (1..127) in the table, or up (0). */
export function setKey(c: Chain, id: string, table: KeysTable, note: number, vel: number): Chain {
  if (!Number.isInteger(note) || note < 0 || note > 127) return c;
  const v = Math.max(0, Math.min(127, Math.round(vel)));
  return mapModule(c, id, (m) => {
    if (m.type !== "keys") return m;
    const list = Array.from({ length: 128 }, (_x, n) => m.tables?.[table]?.[n] ?? 0);
    if (list[note] === v) return m;
    list[note] = v;
    return { ...m, tables: { ...(m.tables ?? {}), [table]: list } };
  });
}

/** Every latched key up. */
export function clearLatched(c: Chain, id: string): Chain {
  return mapModule(c, id, (m) => (m.type !== "keys" ? m : { ...m, tables: { ...(m.tables ?? {}), latched: new Array<number>(128).fill(0) } }));
}
