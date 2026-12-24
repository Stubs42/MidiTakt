// The project the engine's host keeps : the screens send edits (units, src/engine/units.ts); the store applies them to its copy in the order
// they come, numbers them, refuses one whose target is gone, and works out what the chains see of each other (the published names). What the modules keep is the engine's, not the store's.
// Pure: the host gives the engine what changed.

import { apply, equal, unchangedSince, withoutDerived } from "./units.ts";
import type { ProjectCore, Unit } from "./units.ts";
import { withDerived } from "../ui/publishing.ts";
import { checkStrip } from "../ui/project.ts";
import type { Project, StripData } from "../ui/project.ts";
import type { Chain } from "../modules/types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** A Track as the store keeps it: without what its modules keep. */
const withoutSaves = (t: Record<string, unknown>): Record<string, unknown> => {
  const { saves: _saves, ...rest } = t;
  return rest;
};
/** Whether the Track at `key` is there and is `was` (both bare). */
const sameTrack = (p: ProjectCore, key: unknown, was: Record<string, unknown>): boolean => {
  const id = isObj(key) ? key.k : undefined;
  const now = p.tracks.find((t) => t.id === id);
  return now !== undefined && equal(undoTrack(now as unknown as Record<string, unknown>), undoTrack(was));
};
/** A whole Track as it is compared for an undo: without what its modules keep and without what is worked out in its chain (the store adds the published names, a screen sends none). */
const undoTrack = (t: Record<string, unknown>): Record<string, unknown> => {
  const rest = withoutSaves(t);
  return isObj(rest.chain) && Array.isArray(rest.chain.modules) ? { ...rest, chain: withoutDerived(rest.chain as unknown as Chain) } : rest;
};

export type { ProjectCore } from "./units.ts";

/** What a screen changed: its units, who sent them (`screen`, with its own number `seq`), and the Tracks to evaluate at once (a CC row sends when its source changed). */
export interface Edit {
  screen: string;
  seq: number;
  units: Unit[];
  evaluate?: string[];
}

/** An edit as it was applied: its number, its units with what the store really had before, and what the engine is to be given. */
export interface Applied {
  rev: number;
  units: Unit[];
  /** the Tracks there before and after whose chain changed (with the derived names), or that are to be evaluated */
  chains: { id: string; chain: Chain; evaluate: boolean }[];
  added: { id: string; chain: Chain; saves: Record<string, unknown> }[];
  removed: string[];
  /** the order of the Tracks, when it is not what the engine has after the removes and the adds (an add goes to the end) */
  order?: string[];
}

type Track = ProjectCore["tracks"][number];

/** A Track as the store keeps it: without what its modules keep. */
const bareTrack = (t: Track & { saves?: unknown }): Track => {
  if (!("saves" in t)) return t;
  const { saves: _s, ...rest } = t;
  return rest;
};

/** The project as the store keeps it: the chains with their derived names. */
function coreOf(p: Project): ProjectCore {
  const chains = withDerived(p.strips.map((s) => s.chain));
  return { name: p.name, settings: p.settings, ...(p.scenes ? { scenes: p.scenes } : {}), tracks: p.strips.map((s, i) => ({ ...bareTrack(s), chain: chains[i] })) };
}

/** Whether a unit can change what a Track is made of (a Track, its chain, a module added or removed) and not only a value in it. */
const structural = (u: Unit): boolean => u.at[0] === "tracks" && u.at.length <= 5;

export class ProjectStore {
  rev = 0;
  private p: ProjectCore;

  constructor(p: Project) {
    this.p = coreOf(p);
  }

  /** A project opened (a file, New): a new baseline; the numbers go on. */
  replace(p: Project): void {
    this.p = coreOf(p);
    this.rev++;
  }

  core(): ProjectCore {
    return this.p;
  }

  /** The project to write down, with what the engine's modules keep (by Track id). */
  project(saves: Record<string, Record<string, unknown>>): Project {
    const { tracks, ...rest } = this.p;
    return { ...rest, strips: tracks.map((t): StripData => ({ ...t, ...(saves[t.id] && Object.keys(saves[t.id]).length > 0 ? { saves: saves[t.id] } : {}) })) };
  }

  /** Apply an edit whole, or refuse it whole (nothing changes, the number stays). */
  apply(e: Edit): Applied | { refused: string } {
    const r = apply(this.p, e.units);
    if ("refused" in r) return r;
    const why = this.check(r.value, e.units);
    if (why !== null) return { refused: why };
    return this.take(r.value, r.was, e);
  }

  /** Apply an edit unit by unit (an undo, a recall): a unit whose target is gone, or that would make the project wrong, is left out; the rest is applied. */
  applyEach(e: Edit): Applied {
    let value = this.p;
    const was: Unit[] = [];
    for (const u of e.units) {
      const r = apply(value, [u]);
      if ("refused" in r || this.check(r.value, [u]) !== null) continue;
      value = r.value;
      was.push(...r.was);
    }
    return this.take(value, was, e);
  }

  /** Apply an edit unit by unit, each only where what it changes is still what it says was there: `left`, the units that changed since
   *  (checked against what the units before them left); a unit whose target is gone or that would make the project wrong is neither applied nor left, as in `applyEach`.
   *  A whole Track is checked without what its modules keep (the store has no saves). `taken`: the units as given that were applied (with what a whole Track's modules keep). */
  applyUnchanged(e: Edit): { applied: Applied; left: Unit[]; taken: Unit[] } {
    let value = this.p;
    const was: Unit[] = [];
    const left: Unit[] = [];
    const taken: Unit[] = [];
    for (const u of e.units) {
      const whole = u.at.length === 2 && u.at[0] === "tracks" && !("order" in u) && !("cells" in u);
      const unchanged = whole && "was" in u && isObj(u.was) ? sameTrack(value, u.at[1], u.was) : unchangedSince(value, u) !== null;
      if (!unchanged) {
        left.push(u);
        continue;
      }
      const take = "cells" in u ? (unchangedSince(value, u) as Unit) : u;
      const r = apply(value, [take]);
      if ("refused" in r || this.check(r.value, [take]) !== null) continue;
      value = r.value;
      was.push(...r.was);
      taken.push(take);
    }
    return { applied: this.take(value, was, e), left, taken };
  }

  /** Why a project the units made is wrong (two Tracks with one id or name, a Track whose make-up changed that a file could not have), or null. */
  private check(next: ProjectCore, units: readonly Unit[]): string | null {
    const ids = next.tracks.map((t) => t.id);
    if (new Set(ids).size !== ids.length) return "two Tracks would have the same id";
    if (new Set(next.tracks.map((t) => t.name)).size !== ids.length) return "two Tracks would have the same name";
    // a Track whose make-up changed is checked as a file's Track is (its chain as it is kept is not replaced by the checked one)
    const checked = new Set(units.filter(structural).map((u) => (u.at[1] as { k: string } | undefined)?.k).filter((k): k is string => k !== undefined));
    for (const t of next.tracks) {
      if (!checked.has(t.id)) continue;
      const ok = checkStrip({ ...t, chain: { modules: t.chain.modules } });
      if (typeof ok === "string") return `${t.name}: ${ok}`;
    }
    return null;
  }

  /** The project the units made is the store's now: numbered, with what the engine is to be given. */
  private take(next: ProjectCore, was: Unit[], e: Edit): Applied {
    const before = this.p;
    // the saves of an added Track go to the engine
    const had = new Map(before.tracks.map((t) => [t.id, t]));
    const savesOf = new Map<string, Record<string, unknown>>();
    for (const t of next.tracks as (Track & { saves?: Record<string, unknown> })[]) if (!had.has(t.id) && t.saves) savesOf.set(t.id, t.saves);
    const ids = next.tracks.map((t) => t.id);
    const chains = withDerived(next.tracks.map((t) => t.chain));
    const tracks = next.tracks.map((t, i) => {
      const bare = bareTrack(t);
      return bare.chain === chains[i] ? bare : { ...bare, chain: chains[i] };
    });
    this.p = { ...next, tracks };
    this.rev++;
    const now = new Set(ids);
    const evaluate = new Set(e.evaluate ?? []);
    const removed = before.tracks.filter((t) => !now.has(t.id)).map((t) => t.id);
    const added = tracks.filter((t) => !had.has(t.id)).map((t) => ({ id: t.id, chain: t.chain, saves: savesOf.get(t.id) ?? {} }));
    const changed = tracks.filter((t) => had.has(t.id) && (had.get(t.id)!.chain !== t.chain || evaluate.has(t.id))).map((t) => ({ id: t.id, chain: t.chain, evaluate: evaluate.has(t.id) }));
    const engineOrder = [...before.tracks.map((t) => t.id).filter((id) => now.has(id)), ...added.map((t) => t.id)];
    const order = engineOrder.every((id, i) => id === ids[i]) ? undefined : ids;
    // (the units as the screens get them: an added Track without what its modules keep, the engine's state brings that)
    const units = was.map((u) => ("set" in u && u.at.length === 2 && u.at[0] === "tracks" && typeof u.set === "object" && u.set !== null && "saves" in u.set ? { ...u, set: bareTrack(u.set as unknown as Track) } : u));
    return { rev: this.rev, units, chains: changed, added, removed, ...(order ? { order } : {}) };
  }
}
