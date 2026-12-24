// count: the description of the module (what it has and how it looks); its code is next to this file.
// It shows where counts are: up to six rows, each a pair of numbers `count n` / `cycles n` (a Random's `count` and `cycles`, or any numbers) as `5 / 16` and a row of boxes, and gives
// `start n` when a count becomes 1. It counts nothing of its own and reads nothing but its cables.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly } from "../helpers.ts";

/** The most rows of a Count (six rows of half a cell fit the module). */
export const COUNT_PAIRS_MAX = 6;
/** The width of its display in grid columns. */
export const COUNT_WIDTH = 16;

export const countDefinition: ModuleKind = {
  ...valuesOnly(kind("count", "Count", "modulator", "shows where counts are: 5 / 16, a row each", () => ({
    // a pair for each row: `count n` and `cycles n` side by side (slotPairs); the + slot adds a pair, the menu of a pair's slot takes it away
    // (and `progress n`, how far the count is on its way to the next, 0 … 16383: the lit box fills up)
    inputs: [{ name: "count 1", type: "value" as const, conn: "none" as const }, { name: "cycles 1", type: "value" as const, conn: "none" as const }, { name: "progress 1", type: "value" as const, conn: "none" as const }],
    // `start n`: an event when count n becomes 1 (a start, a reset, a new round)
    outputs: ["start 1"],
    outTypes: { "start 1": "event" as const },
    laneSlots: { input: "count", extraInputs: ["cycles", "progress"], output: "start", max: COUNT_PAIRS_MAX, fixedOutputs: [] },
    knobs: [],
    // the colour of each row (-1: the module's); the names of the rows are in `names` (empty: its number), set by the ops: no template here, so a load keeps them as they are
    // (a template's names are cut to 5 characters on a load, the room of a Drums or Turing name; a row's name has 12)
    tables: { hue: new Array<number>(COUNT_PAIRS_MAX).fill(-1) },
    layout: [{ at: [0, 0], span: [COUNT_WIDTH, 6], display: "rows" }],
  }))),
  slotPairs: true,
};
