// midi-in: the rows it gets. A **controller row** is an output `cc N` that carries the value of controller N (14 bit); a **key row** is an output `key N` that is
// high while the key with the note number N is held, so its rise is the event of that key. The name carries the number: nothing else is saved.

import { mapModule, repair } from "../../ui/chain.ts";
import type { Chain, Conn, Module } from "../types.ts";

export type MidiInRowKind = "cc" | "key";

export const rowName = (kind: MidiInRowKind, n: number): string => `${kind} ${n}`;

/** The controller numbers and the key notes of the rows of a MIDI in module. */
export function rowsOf(m: Pick<Module, "outputs">): { ccs: number[]; keys: number[] } {
  const ccs: number[] = [];
  const keys: number[] = [];
  for (const o of m.outputs) {
    const hit = /^(cc|key) (\d+)$/.exec(o);
    if (!hit) continue;
    (hit[1] === "cc" ? ccs : keys).push(Number(hit[2]));
  }
  return { ccs, keys };
}

/** Is this output name a row of a MIDI in module. */
export const isRowName = (name: string): boolean => /^(cc|key) \d+$/.test(name);

/** Add a row (a controller number or a note number, 0..127); a row that is there is not added twice. */
export function addMidiInRow(c: Chain, id: string, kind: MidiInRowKind, n: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const v = Math.round(n);
  if (!m || m.type !== "midi-in" || !Number.isFinite(v) || v < 0 || v > 127 || m.outputs.includes(rowName(kind, v))) return c;
  return mapModule(c, id, (x) => ({ ...x, outputs: [...x.outputs, rowName(kind, v)] }));
}

/** Remove a row; what was connected to it is disconnected. */
export function removeMidiInRow(c: Chain, id: string, name: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !isRowName(name) || !m.outputs.includes(name)) return c;
  const gone = (conn: Conn): boolean => typeof conn !== "string" && "module" in conn && conn.module === id && conn.out === name;
  return repair(mapModule(c, id, (x) => ({ ...x, outputs: x.outputs.filter((o) => o !== name) })), gone);
}
