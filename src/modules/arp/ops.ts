// arp: changes of the module's tables (the user's order); pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import { ORDER_MAX, userTables } from "./core.ts";

/** The ranges of the two tables of the user's order: the number of the note (0 is a rest) and the octave of the step. */
export const ORDER_RANGES: Record<string, { min: number; max: number; def: number }> = {
  order: { min: 0, max: 8, def: 0 },
  octave: { min: -4, max: 4, def: 0 },
};

/** Set one value of user order `user` (1..4): the note number or the octave of step `i`, kept inside its range. */
export function setArpTable(c: Chain, id: string, table: "order" | "octave", i: number, value: number, user = 1): Chain {
  const r = ORDER_RANGES[table];
  if (!Number.isInteger(i) || i < 0 || i >= ORDER_MAX || !Number.isFinite(value)) return c;
  const v = Math.max(r.min, Math.min(r.max, Math.round(value)));
  const name = userTables(user)[table];
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const list = Array.from({ length: ORDER_MAX }, (_x, k) => rows[name]?.[k] ?? (table === "order" ? (k < 8 ? k + 1 : 0) : 0));
    list[i] = v;
    rows[name] = list;
    return { ...m, tables: rows };
  });
}
