// Each screen its own view: with the engine in the server, a Track folded, a module folded, its input slots hidden and its output slots shown belong to the screen that
// set them. They are not compared with the server's project (so not sent, not a step of the history), a chain that came from elsewhere keeps this screen's, and the screen remembers its
// own in the browser by the name of the project. The engine never reads them. Pure.

import type { Chain, Module } from "../modules/types.ts";
import type { ProjectCore } from "../engine/units.ts";

/** The settings of a module that are a screen's own. */
const VIEW_KEYS = ["collapsed", "hideIns", "showOuts"] as const;
type ViewKey = (typeof VIEW_KEYS)[number];
type ModuleView = Partial<Record<ViewKey, true>>;

const viewOf = (m: Module): ModuleView => {
  const v: ModuleView = {};
  for (const k of VIEW_KEYS) if (m[k]) v[k] = true;
  return v;
};
const sameView = (a: ModuleView, b: ModuleView): boolean => VIEW_KEYS.every((k) => !!a[k] === !!b[k]);
/** a module with this view (the keys that are off are not there) */
const withView = (m: Module, v: ModuleView): Module => {
  if (sameView(viewOf(m), v)) return m;
  const { collapsed: _c, hideIns: _h, showOuts: _s, ...rest } = m;
  return { ...rest, ...v } as Module;
};

const stripped = new WeakMap<Chain, Chain>();
/** A chain without the view of its modules (the same object for the same chain). */
function chainWithoutView(c: Chain): Chain {
  const known = stripped.get(c);
  if (known) return known;
  const modules = c.modules.map((m) => withView(m, {}));
  const out = modules.every((m, i) => m === c.modules[i]) ? c : { ...c, modules };
  stripped.set(c, out);
  return out;
}

/** The project as it is compared with the server's: without the screen's own view (the Tracks folded, the modules folded, their slots hidden or shown). */
export function withoutView(core: ProjectCore): ProjectCore {
  return {
    ...core,
    tracks: core.tracks.map((t) => {
      const { collapsed: _c, ...rest } = t;
      return { ...rest, chain: chainWithoutView(t.chain) };
    }),
  };
}

/** A chain that came from elsewhere (another screen's edit, the server's project), with this screen's view of the modules it has; a module it does not have stays as it came. */
export function keepView(next: Chain, mine: Chain): Chain {
  const own = new Map(mine.modules.map((m) => [m.id, viewOf(m)]));
  const modules = next.modules.map((m) => {
    const v = own.get(m.id);
    return v ? withView(m, v) : m;
  });
  return modules.every((m, i) => m === next.modules[i]) ? next : { ...next, modules };
}

/** What a screen remembers of its view: of one project, each Track folded or not and the view of each of its modules. */
export interface ViewMemory {
  project: string;
  tracks: Record<string, { collapsed?: true; modules: Record<string, ModuleView> }>;
}

/** The view of these Tracks now, to remember. */
export function viewMemory(project: string, tracks: readonly { id: string; collapsed?: boolean; chain: Chain }[]): ViewMemory {
  const out: ViewMemory = { project, tracks: {} };
  for (const t of tracks) out.tracks[t.id] = { ...(t.collapsed ? { collapsed: true as const } : {}), modules: Object.fromEntries(t.chain.modules.map((m) => [m.id, viewOf(m)])) };
  return out;
}

/** A Track of project `project` with the view remembered for it (none remembered, or another project: as it is). */
export function withMemory(mem: ViewMemory | null, project: string, id: string, chain: Chain, collapsed?: boolean): { collapsed?: boolean; chain: Chain } {
  const t = mem && mem.project === project ? mem.tracks[id] : undefined;
  if (!t) return { ...(collapsed ? { collapsed } : {}), chain };
  const modules = chain.modules.map((m) => (t.modules[m.id] ? withView(m, t.modules[m.id]) : m));
  return { ...(t.collapsed ? { collapsed: true } : {}), chain: modules.every((m, i) => m === chain.modules[i]) ? chain : { ...chain, modules } };
}
