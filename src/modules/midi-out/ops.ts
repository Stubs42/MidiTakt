// MIDI out: the CC rows, and the controllers that pass through from MIDI in.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";
import { CC_SPACING_MS } from "../../platform/live.ts";

/**
 * The controllers that pass through from MIDI in to MIDI out unchanged: every one that MIDI out
 * has no row for. A row sends its controller from its own source instead.
 */
export function passedThroughCcs(m: Module): number[] {
  const taken = new Set(m.inputs.filter((x) => x.cc !== undefined).map((x) => x.cc));
  return Array.from({ length: 128 }, (_, i) => i).filter((i) => !taken.has(i));
}

// --- MIDI out: CC rows ---------------------------------------------------------------------------

const isMidiOut = (m: Module | undefined): m is Module => !!m && m.type === "midi-out";

/** The rows are named after their controller. */
const ccRowName = (cc: number): string => `cc${cc}`;

/** Add a CC row to a MIDI out module: the lowest controller number no row has yet. It starts unconnected: it blocks that controller until something is connected to it. */
export function addCcIn(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isMidiOut(m)) return c;
  const used = new Set(m.inputs.filter((x) => x.cc !== undefined).map((x) => x.cc));
  let cc = 0;
  while (used.has(cc) && cc < 128) cc++;
  if (cc > 127) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: [...mm.inputs, { name: ccRowName(cc), type: "value", conn: "none", cc }] }));
}

/** Change the controller a row sends; the row is renamed after it. One row per number. */
export function setCcInNumber(c: Chain, id: string, name: string, cc: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const n = Math.round(cc);
  const row = isMidiOut(m) ? m.inputs.find((x) => x.name === name && x.cc !== undefined) : undefined;
  if (!isMidiOut(m) || !row || !Number.isFinite(n) || n < 0 || n > 127 || m.inputs.some((x) => x !== row && x.cc === n) || m.inputs.some((x) => x !== row && x.name === ccRowName(n))) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.map((x) => (x === row ? { ...x, name: ccRowName(n), cc: n } : x)) }));
}

export function removeCcIn(c: Chain, id: string, name: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isMidiOut(m) || !m.inputs.some((x) => x.name === name && x.cc !== undefined)) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.filter((x) => !(x.name === name && x.cc !== undefined)) }));
}

/** The spacing of a MIDI out's CC rows that have none of their own (ms, 0: none; at most 1000). */
export function setCcSpacing(c: Chain, id: string, ms: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isMidiOut(m) || !Number.isFinite(ms)) return c;
  return mapModule(c, id, (mm) => ({ ...mm, ccSpacing: Math.max(0, Math.min(1000, Math.round(ms))) }));
}

/** The spacing of one CC row (ms, 0: none; undefined: that of its MIDI out). */
export function setCcRowSpacing(c: Chain, id: string, name: string, ms: number | undefined): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isMidiOut(m) || (ms !== undefined && !Number.isFinite(ms))) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.map((x) => {
    if (x.name !== name || x.cc === undefined) return x;
    const { spacing: _s, ...rest } = x;
    void _s;
    return ms === undefined ? rest : { ...rest, spacing: Math.max(0, Math.min(1000, Math.round(ms))) };
  }) }));
}

/** Whether one CC row sends a held value at an event on its MIDI out's `sync` (the default: it does). */
export function setCcRowSync(c: Chain, id: string, name: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isMidiOut(m)) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.map((x) => {
    if (x.name !== name || x.cc === undefined) return x;
    const { sync: _s, ...rest } = x;
    void _s;
    return on ? rest : { ...rest, sync: false };
  }) }));
}

/** The spacing a CC row uses (ms): its own, else its MIDI out's, else 40. */
export const ccSpacingOf = (m: Module, row: { spacing?: number }): number => row.spacing ?? m.ccSpacing ?? CC_SPACING_MS;
