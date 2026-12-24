// drums: editing the tables of the module (pure functions on the strip).

import { mapModule } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import { CHANNELS, DRUM_TABLES, NAME_LENGTH, defaultNames, nextTableDefault } from "./tables.ts";

/** Set one value of a table of a Drums module (channel `i`), kept inside the range of the table. */
export function setDrumTable(c: Chain, id: string, table: string, i: number, value: number): Chain {
  const t = DRUM_TABLES.find((x) => x.id === table);
  if (!t || !Number.isInteger(i) || i < 0 || i >= CHANNELS || !Number.isFinite(value)) return c;
  const v = Math.max(t.min, Math.min(t.max, Math.round(value)));
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const list = [...(rows[table] ?? Array.from({ length: CHANNELS }, (_, k) => t.def(k)))];
    list[i] = v;
    rows[table] = list;
    return { ...m, tables: rows };
  });
}

/** A double click on a value of a table: the next of its default values (a new module's value for a channel that has one). */
export function resetDrumValue(c: Chain, id: string, table: string, i: number): Chain {
  const t = DRUM_TABLES.find((x) => x.id === table);
  const now = c.modules.find((m) => m.id === id)?.tables?.[table]?.[i] ?? t?.def(i) ?? 0;
  return t ? setDrumTable(c, id, table, i, nextTableDefault(t, i, now)) : c;
}

/** The name of a channel: up to 5 characters, an empty name means the note name of its pitch. */
export function setDrumName(c: Chain, id: string, i: number, text: string): Chain {
  if (!Number.isInteger(i) || i < 0 || i >= CHANNELS) return c;
  const name = text.trim().slice(0, NAME_LENGTH);
  return mapModule(c, id, (m) => {
    const names = [...(m.names ?? defaultNames())];
    names[i] = name;
    return { ...m, names };
  });
}

/**
 * Fill the map from its first channel: the pitch in and the pitch out of channel 1 are the start, every channel after it is a semitone higher
 * (separately for in and out), up to 127. A drum sequencer often has its drums on a contiguous range of notes.
 */
export function initMapFromFirst(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  const first = { in: m?.tables?.in?.[0], out: m?.tables?.out?.[0] };
  if (!m || first.in === undefined || first.out === undefined) return c;
  let next = c;
  for (let i = 1; i < CHANNELS; i++) {
    next = setDrumTable(next, id, "in", i, first.in + i);
    next = setDrumTable(next, id, "out", i, first.out + i);
  }
  return next;
}
