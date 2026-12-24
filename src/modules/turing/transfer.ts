// The lanes of a lane module (Turing, Sequence, Sequencer) as lane files: one lane for `export lane…`, all of them for `copy lanes`; and all of them into another lane module
// (`paste lanes`), each as `import lane…` takes it: its settings, name, step defaults, master, lead and tail; the tapes and memory go to the engine (the caller).
import { setKnob } from "../../ui/chain.ts";
import type { TuringSaved } from "../../ui/project.ts";
import { applyLaneEdges, laneEdges } from "../sequencer/edges.ts";
import { numberedSlotIds } from "../slots.ts";
import type { Chain, MemorySlot, Module } from "../types.ts";
import { copySettings } from "./core.ts";
import type { SlotSettings } from "./core.ts";
import type { TuringCommand } from "../../web/turingbridge.ts";
import { mapModule } from "../../ui/chain.ts";
import { applyLaneSettings, type LaneFile, laneLength, laneSettings } from "./files.ts";
import { addGroup, addLane, groupCountOf, groupLook, laneCountOf, laneGroup, laneVoice, removeGroup, removeLane, setGroupLook, setTuringTable } from "./ops.ts";

/** Lane `lane` of module `m` as a lane file: its settings and the steps it plays (its length) of the tape and of each memory slot, its locks, master, lead and tail. */
export function laneFileOf(m: Module, saved: TuringSaved, lane: number): LaneFile {
  const used = laneLength(m, lane);
  const master = m.knobs.find((k) => k.id === `master ${numberedSlotIds(m, "in")[lane]}`)?.value;
  const locks = saved.locks?.[lane]?.slice(0, used);
  return { ...laneSettings(m, lane), tape: (saved.lanes[lane] ?? []).slice(0, used), memory: saved.memory.map((slot) => slot?.[lane]?.slice(0, used) ?? null),
    ...(locks ? { locks } : {}), ...(master !== undefined ? { master } : {}),
    ...(saved.memoryLocks ? { memoryLocks: saved.memoryLocks.map((slot) => slot?.[lane]?.slice(0, used) ?? null) } : {}),
    ...(saved.memoryMasters ? { memoryMasters: saved.memoryMasters.map((slot) => slot?.[lane] ?? null) } : {}), ...laneEdges(m, lane) };
}

/** What `copy lanes` takes: every lane as a lane file, and the groups (they belong to the module, not to a lane file): their number, names and colours, each lane's group and voice. */
export interface CopiedLanes {
  lanes: LaneFile[];
  groups: number;
  /** the name and colour of group 0 (`all`) .. `groups` */
  looks: { name: string; hue: number }[];
  group: number[];
  voice: number[];
}

/** All lanes of module `m`, in their order, with its groups. */
export function copyLanes(m: Module, saved: TuringSaved): CopiedLanes {
  const n = Math.min(laneCountOf(m), saved.lanes.length);
  const groups = groupCountOf(m);
  const each = <T>(f: (i: number) => T): T[] => Array.from({ length: n }, (_x, i) => f(i));
  return { lanes: each((i) => laneFileOf(m, saved, i)), groups, looks: Array.from({ length: groups + 1 }, (_x, g) => ({ ...groupLook(m, g) })), group: each((i) => laneGroup(m, i)), voice: each((i) => laneVoice(m, i)) };
}

/**
 * The copied lanes into module `id`: it gets as many lanes (lanes are added at the end, or removed from the last), each lane the settings of its file. A lane that follows the
 * length of its module keeps the length it had where it was copied. `removed`: the places of the lanes removed, in the order they were removed (the engine drops them first);
 * `tapes`: the files whose tapes and memory go to the engine, one for each lane. The module gets the copied groups too (their number, names, colours) and each lane its group and voice.
 */
export function pasteLanes(c: Chain, id: string, copied: CopiedLanes): { chain: Chain; removed: number[]; tapes: LaneFile[] } {
  const files = copied.lanes;
  const start = c.modules.find((x) => x.id === id);
  if (!start || files.length === 0) return { chain: c, removed: [], tapes: [] };
  let next = c;
  const removed: number[] = [];
  const count = (): number => laneCountOf(next.modules.find((x) => x.id === id)!);
  while (count() > files.length) {
    const before = next;
    next = removeLane(next, id, count() - 1);
    if (next === before) break;
    removed.push(count());
  }
  while (count() < files.length) {
    const before = next;
    next = addLane(next, id);
    if (next === before) break;
  }
  const lanes = Math.min(count(), files.length);
  const main = laneLength({ ...start, tables: { ...start.tables, length: [] } }, 0);
  for (let i = 0; i < lanes; i++) {
    const f = files[i];
    const follows = (f.settings.length ?? 0) === 0;
    const settings = follows && f.tape.length !== main ? { ...f.settings, length: f.tape.length } : f.settings;
    next = applyLaneEdges(applyLaneSettings(next, id, i, { ...f, settings }), id, i, f);
    const module = next.modules.find((x) => x.id === id)!;
    const master = `master ${numberedSlotIds(module, "in")[i]}`;
    if (f.master !== undefined && module.knobs.some((k) => k.id === master)) next = setKnob(next, id, master, f.master);
  }
  // the groups: as many as were copied (removed from the last, their cables with them), their names and colours, each lane's group and voice
  while (groupCountOf(next.modules.find((x) => x.id === id)!) > copied.groups) {
    const before = next;
    next = removeGroup(next, id, groupCountOf(next.modules.find((x) => x.id === id)!));
    if (next === before) break;
  }
  while (groupCountOf(next.modules.find((x) => x.id === id)!) < copied.groups) {
    const before = next;
    next = addGroup(next, id);
    if (next === before) break;
  }
  copied.looks.forEach((look, g) => { next = setGroupLook(next, id, g, look); });
  for (let i = 0; i < lanes; i++) next = setTuringTable(setTuringTable(next, id, "group", i, copied.group[i] ?? 0), id, "voice", i, copied.voice[i] ?? i + 1);
  return { chain: next, removed, tapes: files.slice(0, lanes) };
}

/** What `copy slot` takes (a Sequencer's memory button): the slot as a whole, each lane's steps (null: nobody stored into it), locks and master, and the slot's lead and tail. */
export interface CopiedSlot {
  lanes: (number[] | null)[];
  locks: (number[] | null)[];
  masters: (number | null)[];
  /** the slot's own tables (its lead and tail cells and take flags); null: none */
  edges: MemorySlot["tables"] | null;
  /** the slot's loop settings (a Turing's and a Sequence's too); null: none */
  settings: SlotSettings | null;
}

/** Slot `slot` of module `m`, as the engine keeps it (`saved`) and as the module keeps its cells. */
export function copySlot(m: Module, saved: TuringSaved, slot: number): CopiedSlot {
  const n = Math.min(laneCountOf(m), saved.lanes.length);
  const each = <T>(f: (i: number) => T): T[] => Array.from({ length: n }, (_x, i) => f(i));
  const tables = m.memory?.[slot]?.tables;
  return { lanes: each((i) => saved.memory[slot]?.[i]?.slice() ?? null), locks: each((i) => saved.memoryLocks?.[slot]?.[i]?.slice() ?? null),
    masters: each((i) => saved.memoryMasters?.[slot]?.[i] ?? null), edges: tables ? JSON.parse(JSON.stringify(tables)) as MemorySlot["tables"] : null,
    settings: saved.memorySettings?.[slot] ? copySettings(saved.memorySettings[slot]!) : null };
}

/** `clear slot`: slot `slot` of module `id` as nobody stored into it — no steps, locks, masters, cells or loop settings: an empty slot pasted. */
export function clearSlot(c: Chain, id: string, slot: number): { chain: Chain; tapes: TuringCommand[] } {
  const m = c.modules.find((x) => x.id === id);
  const n = m ? laneCountOf(m) : 0;
  const none = <T>(): (T | null)[] => Array.from({ length: n }, () => null);
  return pasteSlot(c, id, slot, { lanes: none(), locks: none(), masters: none(), edges: null, settings: null });
}

/** A copied slot into slot `slot` of the module `id`: the cells go into the chain, the lanes are `slotLane` commands for the engine (lanes past the copy pasted empty, copied lanes past the module's dropped). */
export function pasteSlot(c: Chain, id: string, slot: number, copied: CopiedSlot): { chain: Chain; tapes: TuringCommand[] } {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return { chain: c, tapes: [] };
  const chain = mapModule(c, id, (mod) => {
    const memory: (MemorySlot | null)[] = Array.from({ length: 16 }, (_x, s) => mod.memory?.[s] ?? null);
    // (lead and tail cells only into a module that has them: a Sequencer's slot pasted into a Turing leaves them out)
    memory[slot] = copied.edges && mod.laneSlots?.edges ? { knobs: {}, choices: {}, tables: JSON.parse(JSON.stringify(copied.edges)) as MemorySlot["tables"] } : mod.laneSlots?.edges ? null : mod.memory?.[slot] ?? null;
    return { ...mod, memory };
  });
  const tapes: TuringCommand[] = Array.from({ length: laneCountOf(m) }, (_x, lane) => {
    const master = copied.masters[lane];
    return { op: "slotLane" as const, slot, lane, steps: copied.lanes[lane] ?? null, locks: copied.locks[lane] ?? null, ...(typeof master === "number" ? { master } : {}) };
  });
  // (the loop settings go with the slot: a Sequencer's, a Turing's, a Sequence's)
  tapes.push({ op: "slotSettings", slot, settings: copied.settings ? copySettings(copied.settings) : null });
  return { chain, tapes };
}

/** A lane file into lane `lane` of module `id`: its settings, name and step defaults, its lead and tail, the master of a Sequence lane (if the file has one and the module the knob). */
export function applyLaneFile(c: Chain, id: string, lane: number, l: LaneFile): Chain {
  const settled = applyLaneEdges(applyLaneSettings(c, id, lane, l), id, lane, l);
  const module = settled.modules.find((x) => x.id === id);
  const master = module && `master ${numberedSlotIds(module, "in")[lane]}`;
  return l.master !== undefined && module?.knobs.some((k) => k.id === master) ? setKnob(settled, id, master!, l.master) : settled;
}

/** What a lane takes from another: its settings, not its name (names are unique, they name the outputs) nor `hidden`. */
const asTemplate = <T extends Pick<LaneFile, "settings" | "name">>(l: T): T => ({ ...l, name: "", settings: { ...l.settings, hidden: 0 } });

/** `add lane`: the new lane takes the settings of the last lane (its tables, step defaults and master): set the first lane up, the others follow it. */
export function addLaneLike(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  const last = laneCountOf(m) - 1;
  const next = addLane(c, id);
  if (next === c || last < 0) return next;
  const master = m.knobs.find((k) => k.id === `master ${numberedSlotIds(m, "in")[last]}`)?.value;
  return applyLaneFile(next, id, last + 1, { ...asTemplate(laneSettings(m, last)), tape: [], memory: [], ...(master !== undefined ? { master } : {}) });
}

/** `duplicate lane`: a lane at the end with the settings, lead and tail of lane file `l` (the lane asked on); its tape and memory go to the engine (the caller). */
export function duplicateLane(c: Chain, id: string, l: LaneFile): { chain: Chain; lane: number } {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return { chain: c, lane: -1 };
  const lane = laneCountOf(m);
  const next = addLane(c, id);
  return next === c ? { chain: c, lane: -1 } : { chain: applyLaneFile(next, id, lane, asTemplate(l)), lane };
}
