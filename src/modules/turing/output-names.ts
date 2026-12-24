// turing and sequence: the names of a lane's outputs: numbered by default, the lane's name once it has one, never the same name twice in a module.

import { numberedSlotIds } from "../slots.ts";
import type { Module } from "../types.ts";

/** The outputs of the module's lanes take the lanes' names (the module says so in its lane slots, a Turing, a Sequence). */
export const hasLaneOutputs = (m: Module): boolean => !!m.laneSlots?.namedOutputs;

/** The outputs of a lane, as the module's lane slots say (a Turing: `cv n`, `tape n`; a Sequence: `tape n`; a Sequencer: `value n`, `tape n`). */
export function laneOutputIds(m: Module, lane: number): string[] {
  const id = numberedSlotIds(m, "in")[lane];
  const s = m.laneSlots;
  return s ? [s.output, ...(s.extraOutputs ?? [])].filter((p) => p !== "").map((p) => `${p} ${id}`) : [];
}

function derivedName(m: Module, out: string): string {
  const group = /^group (\d+)$/.exec(out);
  if (group) return m.groupLooks?.[Number(group[1])]?.name || out;
  const lane = /^(cv|value|tape) (\d+)$/.exec(out);
  if (!lane) return out;
  const i = numberedSlotIds(m, "in").indexOf(Number(lane[2]));
  const name = m.names?.[i];
  // unnamed: the lane's voice, not the number the slot was made with
  const num = i >= 0 ? laneNumber(m, i) : lane[2];
  if (lane[1] === "tape") return `${name || `cv ${num}`} tape`;
  return name || `${lane[1]} ${num}`;
}

/**
 * The number an unnamed lane goes by in its slot and output names: its voice; when another unnamed lane has the same voice (in another group), the lane of a group
 * adds the group: `1.2`.
 */
export function laneNumber(m: Module, i: number): string {
  const voice = (k: number): number => m.tables?.voice?.[k] || k + 1;
  const group = m.tables?.group?.[i] ?? 0;
  const own = (k: number): boolean => (m.names?.[k] ?? "").trim() !== "";
  const shared = numberedSlotIds(m, "in").some((_x, k) => k !== i && !own(k) && voice(k) === voice(i));
  return shared && group > 0 ? `${voice(i)}.${group}` : String(voice(i));
}

const key = (name: string): string => name.toLowerCase();

export function duplicateOutputName(m: Module, changed: readonly string[]): string | null {
  const nameOf = (out: string) => m.outAlias?.[out] ?? derivedName(m, out);
  for (const out of changed) {
    const name = nameOf(out);
    if (m.outputs.some((other) => other !== out && (key(other) === key(name) || key(nameOf(other)) === key(name)))) return name;
  }
  return null;
}

// Older projects can contain conflicting names. Keep each stable port ID available
// as its fallback and give explicit slot aliases priority over derived lane names.
const namesByModule = new WeakMap<Module, Map<string, string>>();

export function laneOutputName(m: Module, out: string): string {
  let names = namesByModule.get(m);
  if (!names) {
    names = new Map();
    const reserved = new Map(m.outputs.map((id) => [key(id), id]));
    for (const id of [...m.outputs.filter((id) => m.outAlias?.[id]), ...m.outputs.filter((id) => !m.outAlias?.[id])]) {
      const name = m.outAlias?.[id] ?? derivedName(m, id);
      const owner = reserved.get(key(name));
      if (owner !== undefined && owner !== id) continue;
      names.set(id, name);
      reserved.set(key(name), id);
    }
    namesByModule.set(m, names);
  }
  return names.get(out) ?? out;
}

/**
 * The name the `in n` slot of a lane goes by when the user gave it none: the lane's name (without `in`; `in <name>` if another slot of the module
 * is called so), else `in <voice>`; an unnamed lane whose voice another unnamed
 * lane has too (in another group) adds its group: `in 1.2`. null: not a lane's slot. The slot's id stays `in n` (cables, files); only the name follows the lane.
 */
export function laneInputName(m: Module, slot: string): string | null {
  if (!m.laneSlots) return null;
  let names = inNamesByModule.get(m);
  if (!names) {
    names = new Map();
    const own = (i: number): string => (m.names?.[i] ?? "").trim();
    // (the names of the module's other slots are taken too: a lane called `step` keeps `in step`)
    const taken = new Set([...m.inputs.filter((s) => s.alias).map((s) => key(s.alias!)), ...m.inputs.filter((s) => !/^in \d+$/.test(s.name)).map((s) => key(s.name))]);
    numberedSlotIds(m, "in").forEach((id, i) => {
      // (a named lane: its name alone; an unnamed one `in <voice>`)
      const named = own(i);
      const name = named && !taken.has(key(named)) ? named : `in ${named || laneNumber(m, i)}`;
      // a name a slot of the module has by the user's hand stays its own: this one keeps its id
      names!.set(`in ${id}`, taken.has(key(name)) ? `in ${id}` : name);
    });
    inNamesByModule.set(m, names);
  }
  return names.get(slot) ?? null;
}
const inNamesByModule = new WeakMap<Module, Map<string, string>>();
