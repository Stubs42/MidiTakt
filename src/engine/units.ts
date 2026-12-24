// The small edits a screen sends: the difference of two plain JSON values as units, each one addressing
// one value by a path of keys and fixed ids, never by the place of a thing in a list. Generic: no module and no field of a module is known here (the derived fields of a chain apart). Pure.

import { DERIVED_FIELDS } from "../ui/publishing.ts";
import type { Chain } from "../modules/types.ts";
import type { RackSettings, StripData } from "../ui/project.ts";
import type { Scenes } from "../ui/scenes.ts";

/** A step of a path: a key of an object, an index of a list of lists of the same length (a table of numbers), or an item of a keyed list by its id (or its name). */
export type Seg = string | number | { k: string };
export type Unit =
  /** a value; no `set`: removed; no `was`: added (into a keyed list: at its end, an order unit puts it in place) */
  | { at: Seg[]; set?: unknown; was?: unknown }
  /** the order of a keyed list: the items it names first, in this order, the others after them as they were */
  | { at: Seg[]; order: string[]; was: string[] }
  /** numbers changed in a list of numbers of the same length: [index, was, set] */
  | { at: Seg[]; cells: [number, number, number][] };

/** The project as the store keeps it and the screens compare it: the Tracks without what their modules keep (the engine has that). */
export interface ProjectCore {
  name: string;
  settings: RackSettings;
  scenes?: Scenes;
  tracks: Omit<StripData, "saves">[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Deep equality of plain JSON (a key whose value is undefined is a key that is not there). */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (!equal(a[k], b[k])) return false;
    for (const k of Object.keys(b)) if (!(k in a) && b[k] !== undefined) return false;
    return true;
  }
  return false;
}

/** The field a list is keyed by: every item an object with a string `id` (or else `name`), none twice. */
function keyField(items: readonly unknown[]): "id" | "name" | null {
  for (const f of ["id", "name"] as const) {
    const seen = new Set<string>();
    if (items.every((x) => isObj(x) && typeof x[f] === "string" && !seen.has(x[f] as string) && seen.add(x[f] as string))) return f;
  }
  return null;
}

/** The key of an item of a keyed list. */
const keyOf = (x: unknown): string => {
  const o = x as Obj;
  return typeof o.id === "string" ? o.id : (o.name as string);
};
const isNumbers = (xs: readonly unknown[]): boolean => xs.every((x) => typeof x === "number");
const valueUnit = (at: Seg[], was: unknown, set: unknown): Unit => ({ at, ...(was !== undefined ? { was } : {}), ...(set !== undefined ? { set } : {}) });

/** The units that turn `before` into `after` (the orders of keyed lists last). */
export function diff(before: unknown, after: unknown, at: Seg[] = []): Unit[] {
  const out: Unit[] = [];
  const orders: Unit[] = [];
  walk(before, after, at, out, orders);
  return [...out, ...orders];
}

function walk(a: unknown, b: unknown, at: Seg[], out: Unit[], orders: Unit[]): void {
  if (equal(a, b)) return;
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], [...at, k], out, orders);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const f = keyField(a.length ? a : b);
    if (f && keyField(b.length ? b : a) === f) {
      const was = a.map(keyOf);
      const now = b.map(keyOf);
      const inA = new Map(a.map((x) => [keyOf(x), x]));
      const inB = new Set(now);
      for (const k of was) if (!inB.has(k)) out.push({ at: [...at, { k }], was: inA.get(k) });
      for (const x of b) {
        const k = keyOf(x);
        if (inA.has(k)) walk(inA.get(k), x, [...at, { k }], out, orders);
        else out.push({ at: [...at, { k }], set: x });
      }
      // the order, unless the only change is items added at the end (an undo of a removal puts the item back in its place by this unit)
      const kept = was.filter((k) => inB.has(k));
      const appended = kept.length === was.length && now.slice(0, kept.length).every((k, i) => k === kept[i]);
      if (!appended) orders.push({ at, order: now, was });
      return;
    }
    if (a.length === b.length && a.length > 0 && isNumbers(a) && isNumbers(b)) {
      const cells: [number, number, number][] = [];
      a.forEach((x, i) => {
        if (x !== b[i]) cells.push([i, x as number, b[i] as number]);
      });
      out.push({ at, cells });
      return;
    }
    // (a list of lists, or of slots each empty or a list: by index)
    const slots = (xs: readonly unknown[]): boolean => xs.every((x) => x === null || Array.isArray(x));
    if (a.length === b.length && a.length > 0 && slots(a) && slots(b) && (a.some(Array.isArray) || b.some(Array.isArray))) {
      a.forEach((x, i) => walk(x, b[i], [...at, i], out, orders));
      return;
    }
  }
  out.push(valueUnit(at, a, b));
}

class Refused extends Error {}

const segText = (s: Seg): string => (typeof s === "object" ? s.k : String(s));

/** The child of a node at a step, or undefined. */
function child(node: unknown, s: Seg): unknown {
  if (typeof s === "object") return Array.isArray(node) ? node.find((x) => isObj(x) && keyOf(x) === s.k) : undefined;
  if (typeof s === "number") return Array.isArray(node) ? node[s] : undefined;
  return isObj(node) ? node[s] : undefined;
}

/** A copy of `node` with the child at `s` replaced by `next` (undefined: removed). */
function withChild(node: unknown, s: Seg, next: unknown, path: Seg[]): unknown {
  if (typeof s === "object") {
    if (!Array.isArray(node)) throw new Refused(`${path.map(segText).join(" › ")} is not there`);
    const i = node.findIndex((x) => isObj(x) && keyOf(x) === s.k);
    if (next === undefined) return i < 0 ? node : [...node.slice(0, i), ...node.slice(i + 1)];
    return i < 0 ? [...node, next] : node.map((x, j) => (j === i ? next : x));
  }
  if (typeof s === "number") {
    if (!Array.isArray(node) || s >= node.length) throw new Refused(`${path.map(segText).join(" › ")} is not there`);
    return node.map((x, j) => (j === s ? next : x));
  }
  if (!isObj(node)) throw new Refused(`${path.map(segText).join(" › ")} is not there`);
  if (next === undefined) {
    const { [s]: _gone, ...rest } = node;
    return rest;
  }
  return { ...node, [s]: next };
}

/** Change what is at `path` under `node` by `fn` (given what is there now); copies only along the path. */
function update(node: unknown, path: Seg[], fn: (here: unknown, there: boolean) => unknown, done: Seg[] = []): unknown {
  if (path.length === 0) return fn(node, true);
  const [s, ...rest] = path;
  const here = child(node, s);
  const there = here !== undefined;
  if (rest.length > 0 && !there) throw new Refused(`${[...done, s].map(segText).join(" › ")} is not there`);
  const next = rest.length === 0 ? fn(here, there) : update(here, rest, fn, [...done, s]);
  if (next === here) return node;
  return withChild(node, s, next, [...done, s]);
}

/** Apply units in order to a copy of `root` (what is not touched keeps its identity); `was`: the units with what really was there. Refused whole: nothing changes. */
export function apply<T>(root: T, units: readonly Unit[]): { value: T; was: Unit[] } | { refused: string } {
  let value: unknown = root;
  const was: Unit[] = [];
  try {
    for (const u of units) {
      if ("order" in u) {
        value = update(value, u.at, (here) => {
          if (!Array.isArray(here)) throw new Refused(`${u.at.map(segText).join(" › ")} is no list`);
          const byKey = new Map(here.map((x) => [keyOf(x), x]));
          const named = u.order.filter((k) => byKey.has(k));
          const set = new Set(named);
          const next = [...named.map((k) => byKey.get(k)), ...here.filter((x) => !set.has(keyOf(x)))];
          was.push({ at: u.at, order: u.order, was: here.map(keyOf) });
          return next.every((x, i) => x === here[i]) ? here : next;
        });
      } else if ("cells" in u) {
        value = update(value, u.at, (here) => {
          if (!Array.isArray(here)) throw new Refused(`${u.at.map(segText).join(" › ")} is no list`);
          const cells: [number, number, number][] = [];
          const next = [...here];
          for (const [i, , set] of u.cells) {
            if (i >= here.length) throw new Refused(`${u.at.map(segText).join(" › ")} has no ${i}`);
            cells.push([i, here[i] as number, set]);
            next[i] = set;
          }
          was.push({ at: u.at, cells });
          return next;
        });
      } else {
        const adds = !("was" in u) && "set" in u;
        const last = u.at[u.at.length - 1];
        value = update(value, u.at, (here, there) => {
          // (something gone into a keyed list that is gone already, or an item to change that is gone: the target is not there)
          if (!there && typeof last === "object" && !adds) throw new Refused(`${u.at.map(segText).join(" › ")} is not there`);
          was.push(valueUnit(u.at, here, "set" in u ? u.set : undefined));
          return "set" in u ? u.set : undefined;
        });
      }
    }
  } catch (e) {
    if (e instanceof Refused) return { refused: e.message };
    throw e;
  }
  return { value: value as T, was };
}

/** What is at `path` under `node`, and whether it is there. */
function valueAt(node: unknown, path: readonly Seg[]): { there: boolean; value: unknown } {
  let here = node;
  for (const s of path) {
    here = child(here, s);
    if (here === undefined) return { there: false, value: undefined };
  }
  return { there: true, value: here };
}

/** The part of `u` that may be applied because what it changes is still what it says was there (approach B), or null: changed since, by
 *  anyone or anything, it is left. A value: deep equal to `was` (no `was`: it must not be there). Cells: those whose number is still `was`. An order: the keys of `was` that
 *  are still there stand as in `was`. */
export function unchangedSince(root: unknown, u: Unit): Unit | null {
  const { there, value } = valueAt(root, u.at);
  if ("order" in u) {
    if (!Array.isArray(value)) return null;
    const keys = value.map(keyOf);
    const present = u.was.filter((k) => keys.includes(k));
    const now = keys.filter((k) => present.includes(k));
    return present.every((k, i) => now[i] === k) ? u : null;
  }
  if ("cells" in u) {
    if (!Array.isArray(value)) return null;
    const cells = u.cells.filter(([i, was]) => value[i] === was);
    return cells.length === 0 ? null : cells.length === u.cells.length ? u : { at: u.at, cells };
  }
  if (!("was" in u)) return there ? null : u;
  return there && equal(value, u.was) ? u : null;
}

/** Apply units one by one: one whose target is gone is left out, the rest applied (another screen's units on a page, an undo of what the modules keep). */
export function applyEach<T>(root: T, units: readonly Unit[]): T {
  let value = root;
  for (const u of units) {
    const r = apply(value, [u]);
    if ("value" in r) value = r.value;
  }
  return value;
}

/** The units that take back `units` (the orders last, after the items they place are back). */
export function reverse(units: readonly Unit[]): Unit[] {
  const back = [...units].reverse().map((u): Unit => {
    if ("order" in u) return { at: u.at, order: u.was, was: u.order };
    if ("cells" in u) return { at: u.at, cells: u.cells.map(([i, w, s]) => [i, s, w]) };
    return valueUnit(u.at, u.set, u.was);
  });
  return [...back.filter((u) => !("order" in u)), ...back.filter((u) => "order" in u)];
}

/** A chain without what is worked out and never edited: the published names of the other Tracks, the port lists (the choice `device`: its options and its place in them). */
export function withoutDerived(c: Chain): Chain {
  // (the same chain gives the same object: a Track that did not change compares by identity, so a screen compares only what changed)
  const had = bare.get(c);
  if (had) return had;
  const out = { ...c } as Obj;
  for (const f of DERIVED_FIELDS) delete out[f];
  out.modules = c.modules.map((m) => (m.choices?.some((x) => x.id === "device") ? { ...m, choices: m.choices.map((x) => (x.id === "device" ? { ...x, options: [], value: 0 } : x)) } : m));
  bare.set(c, out as unknown as Chain);
  return out as unknown as Chain;
}
const bare = new WeakMap<Chain, Chain>();

/** A project as it is compared: the chains without what is worked out. */
export function comparable(p: ProjectCore): ProjectCore {
  return { name: p.name, settings: p.settings, ...(p.scenes !== undefined ? { scenes: p.scenes } : {}), tracks: p.tracks.map((t) => {
    // (what the modules keep is the engine's, never compared)
    const { saves: _s, ...rest } = t as typeof t & { saves?: unknown };
    return { ...rest, chain: withoutDerived(t.chain) };
  }) };
}

/** The units of the project: a Track added, removed, moved, renamed, its colour, collapsed, any edit inside a chain, the scenes, the settings, the name. */
export function diffProject(before: ProjectCore, after: ProjectCore): Unit[] {
  return diff(comparable(before), comparable(after));
}
