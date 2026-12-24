// count: adding and removing pairs, a row's name and colour; pure. A pair is `count n` and `cycles n` (inputs) with `start n` (output); the module always has one.
// A pair keeps its name, its colour and its cables when the pairs after a removed one move up, and a cable to a `start n` follows its pair.

import { mapModule, removeSlotOutputs } from "../../ui/chain.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, InSlot, Module } from "../types.ts";
import { COUNT_PAIRS_MAX } from "./definition.ts";

const pairOf = (name: string): number | null => {
  const j = /^(?:count|cycles|progress) (\d+)$/.exec(name);
  return j ? Number(j[1]) : null;
};

/** The number of pairs of a Count. */
export const countPairsOf = (m: { inputs: { name: string }[] }): number => m.inputs.filter((s) => /^count \d+$/.test(s.name)).length;

const isCount = (c: Chain, id: string): Module | undefined => c.modules.find((x) => x.id === id && x.type === "count");

const slot = (name: string): InSlot => ({ name, type: "value", conn: "auto" });

/** Add a pair at the end (its inputs on auto). Not beyond COUNT_PAIRS_MAX. */
export function addCountPair(c: Chain, id: string): Chain {
  const m = isCount(c, id);
  if (!m || countPairsOf(m) >= COUNT_PAIRS_MAX) return c;
  const n = freeSlotId(numberedSlotIds(m, "count"));
  return mapModule(c, id, (x) => ({
    ...x,
    inputs: [...x.inputs, slot(`count ${n}`), slot(`cycles ${n}`), slot(`progress ${n}`)],
    outputs: [...x.outputs, `start ${n}`],
    outTypes: { ...x.outTypes, [`start ${n}`]: "event" },
  }));
}

/** Remove a row by display position, keeping the other row numbers. */
export function removeCountPair(c: Chain, id: string, pair: number): Chain {
  const m = isCount(c, id);
  if (!m || countPairsOf(m) <= 1 || !Number.isInteger(pair) || pair < 0) return c;
  const number = numberedSlotIds(m, "count")[pair];
  if (number === undefined) return c;
  const shift = <T>(list: readonly T[] | undefined, def: T): T[] => Array.from({ length: COUNT_PAIRS_MAX }, (_x, i) => (i < pair ? list?.[i] : list?.[i + 1]) ?? def);
  return mapModule(removeSlotOutputs(c, id, [`start ${number}`]), id, (x) => ({
    ...x,
    inputs: x.inputs.filter((slot) => pairOf(slot.name) !== number),
    names: shift(x.names, ""),
    tables: { ...(x.tables ?? {}), hue: shift(x.tables?.hue, -1) },
  }));
}

/** The name of a row (0 based; empty: its number). */
export function setCountName(c: Chain, id: string, pair: number, text: string): Chain {
  if (!isCount(c, id) || pair < 0 || pair >= COUNT_PAIRS_MAX) return c;
  return mapModule(c, id, (x) => {
    const names = Array.from({ length: COUNT_PAIRS_MAX }, (_x, i) => x.names?.[i] ?? "");
    names[pair] = text.trim().slice(0, 12);
    return { ...x, names };
  });
}

/** The colour of a row (0 based; -1: the module's). */
export function setCountHue(c: Chain, id: string, pair: number, hue: number): Chain {
  if (!isCount(c, id) || pair < 0 || pair >= COUNT_PAIRS_MAX) return c;
  return mapModule(c, id, (x) => {
    const hues = Array.from({ length: COUNT_PAIRS_MAX }, (_x, i) => x.tables?.hue?.[i] ?? -1);
    hues[pair] = hue;
    return { ...x, tables: { ...(x.tables ?? {}), hue: hues } };
  });
}
