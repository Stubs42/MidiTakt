// Copy, cut and paste of modules of a strip, between strips as well. No DOM here (the page keeps the clipboard: web/clipboard.ts).
// What is copied: the modules with their settings, and the connections between them. A connection to a module that was not copied is dropped (it
// would point nowhere); a connection to a published name or to the Control track stays, an `auto` connection finds its provider again by its place.
// A Publish module can be copied and moved like any other: the names its rows publish must stay unique in the project, so a **cut** (a move) keeps the names (the modules that
// read them keep working) and a **copy** gets new names (`track.output`, numbered if need be).

import { MODULE_KINDS } from "../modules/registry.ts";
import type { Chain, Conn, Module } from "../modules/types.ts";
import { defaultPublishName, isPublish, nameFree } from "../modules/publish/ops.ts";
import { follow, mapModule, remapModuleConnections, removeModule, resolve } from "./chain.ts";
import { dropSaves } from "./saves.ts";

/** What the clipboard holds: the modules in the order of the strip they came from; `move` when they were cut (a Publish module then keeps the names its rows publish). */
export interface ModuleClip {
  modules: Module[];
  move?: boolean;
  /**
   * Where the connections that leave the copied modules went: the Track they were copied from and, for each input slot and knob that was connected to a module that was not
   * copied (or found its provider by auto), the source it really read (`module.output`, followed through modules that pass it on). A paste connects them again where it can.
   */
  from?: { track: string; links: Record<string, string> };
}

/** What the copied modules kept (each clip module's `saved`, as the engine gave it at the copy), by the ids they have now. */
function pastedSaves(modules: readonly Module[], renamed: ReadonlyMap<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const m of modules) {
    const v = (m as Module & { saved?: unknown }).saved;
    const now = renamed.get(m.id);
    if (v !== undefined && now !== undefined) out[now] = deep(v);
  }
  return out;
}

/** A source that a Track publishes: the published name, the Track and the source it reads (`module.output`). */
export interface PublishedSource {
  name: string;
  track: string;
  key: string;
}

/** The key of a slot or a knob of a module in `ModuleClip.from.links`. */
type LinkTarget = { slot: string } | { knob: string } | { choice: string };
const linkKey = (module: string, target: LinkTarget): string => ("slot" in target ? `${module}|slot|${target.slot}` : "choice" in target ? `${module}|choice|${target.choice}` : `${module}|knob|${target.knob}`);

const deep = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * The modules with these ids as a clipboard, in the order of the strip; null when there is nothing to copy. Connections to modules outside the
 * copy are set to none, so the copy can be pasted anywhere.
 */
export function copyModules(c: Chain, ids: readonly string[], move = false): ModuleClip | null {
  const want = new Set(ids);
  const chosen = c.modules.filter((m) => want.has(m.id));
  if (chosen.length === 0) return null;
  const inside = new Set(chosen.map((m) => m.id));
  const cut = (cn: Conn): Conn => (typeof cn !== "string" && "module" in cn && !inside.has(cn.module) ? "none" : cn);
  // where a connection that leaves the copy went: a cable to a module outside it, or an auto that found one
  const links: Record<string, string> = {};
  for (const m of chosen) {
    const mi = c.modules.indexOf(m);
    const note = (target: LinkTarget, name: string, cn: Conn): void => {
      if (cn === "none" || (typeof cn !== "string" && !("module" in cn))) return;
      if (typeof cn !== "string" && inside.has(cn.module)) return;
      const p = follow(c, resolve(c, mi, name, cn));
      if (p && p.module !== null && !inside.has(p.module)) links[linkKey(m.id, target)] = `${p.module}.${p.out}`;
    };
    for (const s of m.inputs) note({ slot: s.name }, s.name, s.conn);
    for (const k of m.knobs) if (k.conn !== "auto") note({ knob: k.id }, k.id, k.conn);
    for (const ch of m.choices ?? []) if (ch.conn !== undefined && ch.conn !== "auto") note({ choice: ch.id }, ch.id, ch.conn);
  }
  return {
    modules: chosen.map((m) => {
      const copy = deep(m);
      return remapModuleConnections(copy, cut);
    }),
    ...(move ? { move: true } : {}),
    ...(Object.keys(links).length > 0 ? { from: { track: c.track, links } } : {}),
  };
}

/** A published name that is free in this strip (and not used by a Track above): the wish, or the wish with a number. */
function freshName(c: Chain, want: string, except: { id: string; slot: string }): string {
  if (nameFree(c, want, except)) return want;
  for (let i = 2; ; i++) if (nameFree(c, `${want} ${i}`, except)) return `${want} ${i}`;
}

/** Why a module of a clipboard cannot be pasted into this strip (a kind that may be there once), or null. */
function refused(c: Chain, m: Module): boolean {
  const kind = MODULE_KINDS.find((k) => k.type === m.type);
  return !kind || !!(kind.single && c.modules.some((x) => x.type === m.type));
}

/**
 * Paste the clipboard into a strip, its modules together at place `at` (in their order, so what was connected stays valid). The ids are made
 * new where they clash and the connections between the pasted modules follow. A module that draws random values keeps its id (the id is what
 * its sequence comes from, so a module that is moved to another Track plays the same) unless another module of that kind has it already in
 * this strip: then it gets a new one. Returns the new strip and the ids of the pasted modules.
 */
export function pasteModules(c: Chain, clip: ModuleClip, at: number, published: readonly PublishedSource[] = []): { chain: Chain; ids: string[]; /** the id each pasted module had in the clipboard → the id it has now */ renamed: Map<string, string>; /** what the pasted modules kept (their `saved` in the clipboard), by their new ids */ saves: Record<string, unknown> } {
  const modules = clip.modules.filter((m) => !refused(c, m));
  if (modules.length === 0) return { chain: c, ids: [], renamed: new Map(), saves: {} };
  const taken = new Set(c.modules.map((m) => m.id));
  const renamed = new Map<string, string>();
  for (const m of modules) {
    let id = m.id;
    for (let n = 2; taken.has(id); n++) id = `${m.type}${n}`;
    taken.add(id);
    renamed.set(m.id, id);
  }
  const follow = (cn: Conn): Conn => {
    if (typeof cn === "string" || !("module" in cn)) return cn;
    const to = renamed.get(cn.module);
    return to === undefined ? "none" : { ...cn, module: to };
  };
  const pasted = modules.map((m) => {
    const [copy] = dropSaves([deep(m)]);
    const followed = remapModuleConnections(copy, follow);
    const idKnob = followed.knobs.find((k) => k.id === "id");
    const clash = !!idKnob && c.modules.some((x) => x.type === copy.type && x.knobs.some((k) => k.id === "id" && Math.round(k.value) === Math.round(idKnob.value)));
    return {
      ...followed,
      id: renamed.get(m.id) as string,
      knobs: followed.knobs.map((k) => (k.id === "id" && clash ? { ...k, value: 1 + Math.floor(Math.random() * 16383) } : k)),
    };
  });
  const index = Math.max(0, Math.min(c.modules.length, at));
  const next = [...c.modules];
  next.splice(index, 0, ...pasted);
  let chain: Chain = { ...c, modules: next };
  // the rows of a Publish module: a moved one keeps its names (if they are free here), a copied one is named for this Track
  const renamedBuses = new Map<string, string>();
  for (const m of pasted) {
    if (!isPublish(m)) continue;
    for (const row of m.inputs) {
      // (a copy: named as a new row is, from its source here)
      const conn = row.conn;
      const name = clip.move ? freshName(chain, row.publishAs ?? row.name, { id: m.id, slot: row.name })
        : typeof conn === "object" && "module" in conn ? defaultPublishName(chain, conn, { id: m.id, slot: row.name }) : freshName(chain, row.label ?? row.name, { id: m.id, slot: row.name });
      renamedBuses.set(row.publishAs ?? row.name, name);
      chain = mapModule(chain, m.id, (mm) => ({ ...mm, inputs: mm.inputs.map((s) => (s.name === row.name ? { ...s, publishAs: name } : s)) }));
    }
  }
  if (renamedBuses.size) {
    for (const m of pasted) chain = mapModule(chain, m.id, (module) => remapModuleConnections(module, (conn) => {
      if (typeof conn === "string" || !("bus" in conn) || !conn.late) return conn;
      const bus = renamedBuses.get(conn.bus);
      return bus ? { ...conn, bus } : conn;
    }));
  }
  // the connections that left the copy: in the Track they came from, to their module again where it is on the left; in another Track, to a published name of that very
  // source this Track can use. An input whose cable was dropped, or whose auto finds nothing here, is connected so; anything else stays as it is
  const links = clip.from?.links ?? {};
  const sameTrack = clip.from?.track === c.track;
  for (const m of modules) {
    const id = renamed.get(m.id) as string;
    const again = (target: LinkTarget): Conn | null => {
      const key = links[linkKey(m.id, target)];
      if (!key) return null;
      const dot = key.indexOf(".");
      const module = key.slice(0, dot);
      const out = key.slice(dot + 1);
      const here = chain.modules.findIndex((x) => x.id === id);
      if (sameTrack) {
        const src = chain.modules.findIndex((x) => x.id === module);
        if (src >= 0 && src < here && chain.modules[src].outputs.includes(out) && !renamed.has(module)) return { module, out };
        return null;
      }
      const bus = published.find((p) => p.key === key && p.track === clip.from?.track && chain.published.includes(p.name));
      return bus ? { bus: bus.name } : null;
    };
    chain = mapModule(chain, id, (x) => {
      const mi = chain.modules.findIndex((y) => y.id === id);
      const lost = (name: string, cn: Conn): boolean => cn === "none" || (cn === "auto" && resolve(chain, mi, name, cn) === null);
      return {
        ...x,
        inputs: x.inputs.map((s) => {
          const to = lost(s.name, s.conn) ? again({ slot: s.name }) : null;
          return to ? { ...s, conn: to } : s;
        }),
        knobs: x.knobs.map((k) => {
          const to = k.conn === "none" ? again({ knob: k.id }) : null;
          return to ? { ...k, conn: to } : k;
        }),
        // (a choice whose cable left the copy: connected again, in offset)
        ...(x.choices ? { choices: x.choices.map((ch) => {
          const to = ch.connectable && (ch.conn === undefined || ch.conn === "none") ? again({ choice: ch.id }) : null;
          return to ? { ...ch, conn: to } : ch;
        }) } : {}),
      };
    });
  }
  return { chain, ids: pasted.map((m) => m.id), renamed, saves: pastedSaves(modules, renamed) };
}

/** The strip without these modules (what is connected to them is disconnected). */
export function removeModules(c: Chain, ids: readonly string[]): Chain {
  return ids.reduce((acc, id) => removeModule(acc, id), c);
}
