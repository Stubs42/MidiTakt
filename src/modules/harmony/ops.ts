// harmony: changes of the module's tables (the notes of a scale, the weights, the chords); pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import { TABLE_RANGES, defaultTables } from "./core.ts";

/** Set one value of a table, kept inside its range; the table is completed from the defaults first (a module saved without it). */
export function setHarmonyTable(c: Chain, id: string, table: string, i: number, value: number): Chain {
  const r = TABLE_RANGES[table];
  if (!r || !Number.isInteger(i) || i < 0 || i >= r.length || !Number.isFinite(value)) return c;
  const v = Math.max(r.min, Math.min(r.max, Math.round(value)));
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const fresh = defaultTables()[table];
    const list = Array.from({ length: r.length }, (_x, k) => rows[table]?.[k] ?? fresh[k]);
    list[i] = v;
    rows[table] = list;
    return { ...m, tables: rows };
  });
}

/** Set the notes of a scale to a list of on positions (relative to the root; the root is always on). */
export function setHarmonyScale(c: Chain, id: string, scale: number, positions: readonly number[]): Chain {
  if (!Number.isInteger(scale) || scale < 0 || scale >= 12) return c;
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const fresh = defaultTables().notes;
    const list = Array.from({ length: TABLE_RANGES.notes.length }, (_x, k) => rows.notes?.[k] ?? fresh[k]);
    for (let p = 0; p < 12; p++) list[scale * 12 + p] = p === 0 || positions.includes(p) ? 1 : 0;
    rows.notes = list;
    return { ...m, tables: rows };
  });
}

/** Set the notes of a chord slot to a list of places in the scale (0-based) with their octaves; the rest of the 8 notes are off. */
export function setHarmonyChord(c: Chain, id: string, chord: number, notes: readonly { pos: number; oct: number }[]): Chain {
  if (!Number.isInteger(chord) || chord < 0 || chord >= 12) return c;
  return mapModule(c, id, (m) => {
    const rows = { ...(m.tables ?? {}) };
    const fresh = defaultTables();
    const pos = Array.from({ length: TABLE_RANGES.cpos.length }, (_x, k) => rows.cpos?.[k] ?? fresh.cpos[k]);
    const oct = Array.from({ length: TABLE_RANGES.coct.length }, (_x, k) => rows.coct?.[k] ?? fresh.coct[k]);
    for (let n = 0; n < 8; n++) {
      const note = notes[n];
      pos[chord * 8 + n] = note ? Math.max(0, Math.min(TABLE_RANGES.cpos.max, note.pos)) : -1;
      oct[chord * 8 + n] = note ? Math.max(TABLE_RANGES.coct.min, Math.min(TABLE_RANGES.coct.max, note.oct)) : 0;
    }
    rows.cpos = pos;
    rows.coct = oct;
    return { ...m, tables: rows };
  });
}
