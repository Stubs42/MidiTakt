// funcgen: changes of the tables of the points; pure.

import { mapModule, resolve, setChoice } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";
import { LEVEL_MAX, POINTS_MAX, SEGMENTS } from "./core.ts";

/** The most a time can be in the two units (1/128 notes, ms): the same as the largest values of the knobs `period` and `decay`. */
export const TIME_MAX = [1024, 10000] as const;

/** The range of a table (the time depends on the unit of the module). */
export const tableRange = (table: string, unit: number): { min: number; max: number } => {
  void unit;
  if (table === "time") return { min: 0, max: 1000 };
  if (table === "level") return { min: 0, max: LEVEL_MAX };
  if (table === "shape") return { min: 0, max: SEGMENTS.length - 1 };
  if (table === "mark") return { min: 0, max: 3 };
  return { min: 1, max: POINTS_MAX };
};

/** Set one value of a table (the `count` table has the number of points at its index 0), kept inside its range. */
export function setFuncTable(c: Chain, id: string, table: "time" | "level" | "shape" | "mark" | "count", i: number, value: number): Chain {
  if (!Number.isInteger(i) || i < 0 || i >= POINTS_MAX || !Number.isFinite(value)) return c;
  return mapModule(c, id, (m) => {
    const r = tableRange(table, m.choices?.find((x) => x.id === "unit")?.value ?? 0);
    const rows = { ...(m.tables ?? {}) };
    const list = Array.from({ length: POINTS_MAX }, (_x, k) => rows[table]?.[k] ?? 0);
    list[table === "count" ? 0 : i] = Math.max(r.min, Math.min(r.max, Math.round(value)));
    rows[table] = list;
    return { ...m, tables: rows };
  });
}

/** The unit of the times: 0 synced (1/128 notes), 1 ms, 2 slow synced (quarter notes), 3 slow (seconds). Even is synced, `slow` is 2 and 3. */
export const unitOf = (m: Module): number => m.choices?.find((x) => x.id === "unit")?.value ?? 0;
export const isSlow = (m: Module): boolean => unitOf(m) >= 2;

/** Slow on or off (the menu of the module): the same time stays the same time (a value of 1000 ms is 1 s, a 1/1 of 128 units is 4 units of a quarter note), only the unit changes. */
export function setFuncSlow(c: Chain, id: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || m.type !== "funcgen") return c;
  return setChoice(c, id, "unit", (unitOf(m) % 2) + (on ? 2 : 0));
}

/** A function generator without a clock (no cable on `clock`) cannot be synced: its times are in ms (or s), converted so that they stay the same time. */
export function fixFuncUnits(c: Chain): Chain {
  let next = c;
  c.modules.forEach((m, mi) => {
    if (m.type !== "funcgen" || unitOf(m) % 2 !== 0) return;
    const slot = m.inputs.find((s) => s.name === "clock");
    // a chain that does not know what is published yet (it was just read from a file: none or an empty list) cannot say whether a published name is there: the cable is taken as it is
    // (also `auto`: it finds its source among the published names)
    if (slot && (slot.conn === "auto" || (typeof slot.conn !== "string" && "bus" in slot.conn)) && (c.published?.length ?? 0) === 0) return;
    if (slot && resolve(c, mi, slot.name, slot.conn) !== null) return;
    next = setChoice(next, m.id, "unit", unitOf(m) + 1);
  });
  return next;
}
