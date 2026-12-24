// A memory slot of a module that keeps it as a snapshot in `memory` (Progress, Mix): copied, pasted and cleared as a whole. Pure.
import { mapModule } from "../ui/chain.ts";
import type { Chain, MemorySlot, Module } from "./types.ts";

/** Slot `slot` of module `m`, a copy of its own (null: the slot is empty). */
export function copyMemorySlot(m: Module, slot: number): MemorySlot | null {
  const data = m.memory?.[slot];
  return data ? (JSON.parse(JSON.stringify(data)) as MemorySlot) : null;
}

/** `snap` into slot `slot` of module `id`, which has `count` slots (null: the slot empty, `clear slot`). */
export function putMemorySlot(c: Chain, id: string, slot: number, snap: MemorySlot | null, count: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= count) return c;
  return mapModule(c, id, (m) => {
    const memory: (MemorySlot | null)[] = Array.from({ length: count }, (_x, s) => m.memory?.[s] ?? null);
    memory[slot] = snap ? (JSON.parse(JSON.stringify(snap)) as MemorySlot) : null;
    return { ...m, memory };
  });
}
