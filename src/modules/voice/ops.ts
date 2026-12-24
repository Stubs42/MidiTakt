// voice: changes to the voicings (pure; they take a chain and give a chain).

import { mapModule } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";
import { TABLE_RANGES, VOICE_ROWS, VOICINGS, defaultVoiceTables } from "./core.ts";

/** A table of the module with the default where the module has none (a module saved before). */
export function voiceTable(m: Module, table: string): number[] {
  const fresh = defaultVoiceTables()[table];
  const r = TABLE_RANGES[table];
  return Array.from({ length: r.length }, (_x, k) => m.tables?.[table]?.[k] ?? fresh[k]);
}

/** Set one value of a table (the row `row` of the voicing `slot`; a place: -1 is no row). */
export function setVoiceRow(c: Chain, id: string, table: "vpos" | "voct", slot: number, row: number, value: number): Chain {
  const r = TABLE_RANGES[table];
  if (!Number.isInteger(slot) || slot < 0 || slot >= VOICINGS || !Number.isInteger(row) || row < 0 || row >= VOICE_ROWS || !Number.isFinite(value)) return c;
  const v = Math.max(r.min, Math.min(r.max, Math.round(value)));
  return mapModule(c, id, (m) => {
    const list = voiceTable(m, table);
    if (list[slot * VOICE_ROWS + row] === v) return m;
    list[slot * VOICE_ROWS + row] = v;
    return { ...m, tables: { ...(m.tables ?? {}), [table]: list } };
  });
}

/** The rows of voicing `slot`: the place (0-based, -1 none) and the octave of each. */
export function voicingRows(m: Module, slot: number): { pos: number; oct: number }[] {
  const pos = voiceTable(m, "vpos");
  const oct = voiceTable(m, "voct");
  return Array.from({ length: VOICE_ROWS }, (_x, r) => ({ pos: pos[slot * VOICE_ROWS + r], oct: oct[slot * VOICE_ROWS + r] }));
}

/** Whether a slot has any row. */
export const voicingUsed = (m: Module, slot: number): boolean => voicingRows(m, slot).some((r) => r.pos >= 0);
