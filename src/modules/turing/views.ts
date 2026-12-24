// The views of a Turing or Sequence module: eight ways to look at its lanes. They change what is shown and in which order, never outputs or cables. Pure.

import { mapModule } from "../../ui/chain.ts";
import { numberedSlotIds } from "../slots.ts";
import type { Chain, LaneView, Module } from "../types.ts";
import { keepsLoops } from "./core.ts";

export const VIEWS = 8;
export const VIEW_NAME_LENGTH = 5;

const choice = (m: Module, id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;
const laneIdsOf = (m: Module): number[] => numberedSlotIds(m, "in");
const groupsOf = (m: Module): number => m.outputs.filter((o) => /^group [1-9]\d*$/.test(o)).length;

/** What a view is before anything was changed in it: all groups, not sorted, the lanes as they stand, and what the module said before there were views (hidden lanes, lanes in view). */
export function defaultView(m: Module): LaneView {
  const ids = laneIdsOf(m);
  return {
    name: "", hue: -1, off: [], sort: false, common: false, order: [], groupOrder: [], voiceOrder: {},
    hidden: ids.filter((_id, i) => (m.tables?.hidden?.[i] ?? 0) > 0),
    showHidden: choice(m, "showhidden") === 1,
    inView: choice(m, "lanesview"),
    start: 0,
  };
}

/** The number (0 based) of the view that is shown. */
export const viewIndex = (m: Module): number => Math.max(0, Math.min(VIEWS - 1, Math.round(m.views?.at ?? 0)));

/** View `i` as it is (one that was never changed: the default). */
export const viewOf = (m: Module, i: number = viewIndex(m)): LaneView => ({ ...defaultView(m), ...(m.views?.list[i] ?? {}) });

/** All views of a module, written out. */
const allViews = (m: Module): LaneView[] => Array.from({ length: VIEWS }, (_x, i) => viewOf(m, i));

const withViews = (c: Chain, id: string, at: (m: Module) => number, list: (m: Module) => LaneView[]): Chain => {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !keepsLoops(m)) return c;
  return mapModule(c, id, (x) => ({ ...x, views: { at: at(x), list: list(x) } }));
};

/** Show view `i`. */
export const selectView = (c: Chain, id: string, i: number): Chain =>
  Number.isInteger(i) && i >= 0 && i < VIEWS ? withViews(c, id, () => i, allViews) : c;

/** Change what view `i` (default: the one shown) says. */
export const setView = (c: Chain, id: string, patch: Partial<LaneView>, i?: number): Chain =>
  withViews(c, id, viewIndex, (m) => allViews(m).map((v, k) => (k === (i ?? viewIndex(m)) ? { ...v, ...patch } : v)));

/** Put a copy of `view` (name and colour too) in the place of view `i`. */
export const pasteView = (c: Chain, id: string, i: number, view: LaneView): Chain =>
  setView(c, id, JSON.parse(JSON.stringify(view)) as LaneView, i);

/** The name of a view: up to 5 characters; empty shows its number. */
export const setViewName = (c: Chain, id: string, i: number, text: string): Chain => setView(c, id, { name: text.trim().slice(0, VIEW_NAME_LENGTH) }, i);

/** The groups 0 .. n of a module in the order of a list; those it does not name follow by their number. */
const arranged = (list: readonly number[], groups: number): number[] => {
  const all = Array.from({ length: groups + 1 }, (_x, g) => g);
  return [...list.filter((g, i) => all.includes(g) && list.indexOf(g) === i), ...all.filter((g) => !list.includes(g))];
};

/** The order of the groups within voice `voice` in a sorted view: the common one, or the voice's own. */
export const groupOrderOf = (m: Module, view: LaneView, voice: number): number[] => arranged(view.common ? view.groupOrder : (view.voiceOrder[voice] ?? []), groupsOf(m));

const groupOf = (m: Module, lane: number): number => m.tables?.group?.[lane] ?? 0;
const voiceOf = (m: Module, lane: number): number => m.tables?.voice?.[lane] || lane + 1;

/** All lanes (their places, 0 based) in the order of a view: by hand, or sorted by voice and within a voice by group. */
export function orderedLanes(m: Module, view: LaneView = viewOf(m)): number[] {
  const ids = laneIdsOf(m);
  const lanes = ids.map((_id, i) => i);
  if (view.sort) {
    const rank = (i: number): number => groupOrderOf(m, view, voiceOf(m, i)).indexOf(groupOf(m, i));
    return lanes.sort((a, z) => voiceOf(m, a) - voiceOf(m, z) || rank(a) - rank(z) || a - z);
  }
  // by hand: the lanes the view has an order for, then the others (new ones) at the end
  const placed = view.order.map((id) => ids.indexOf(id)).filter((i, k, all) => i >= 0 && all.indexOf(i) === k);
  return [...placed, ...lanes.filter((i) => !placed.includes(i))];
}

/** The lanes a view shows, in its order: those of the groups that are on, and the hidden ones only when asked. */
export function shownLanes(m: Module, view: LaneView = viewOf(m)): number[] {
  const ids = laneIdsOf(m);
  return orderedLanes(m, view).filter((i) => !view.off.includes(groupOf(m, i)) && (view.showHidden || !view.hidden.includes(ids[i])));
}

/** Show group `g` in the view that is shown, or hide it. */
export function toggleViewGroup(c: Chain, id: string, g: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  const off = viewOf(m).off;
  return setView(c, id, { off: off.includes(g) ? off.filter((x) => x !== g) : [...off, g] });
}

/** Hide lane `lane` in the view that is shown, or show it again. */
export function setViewHidden(c: Chain, id: string, lane: number, hidden: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  const slot = m ? laneIdsOf(m)[lane] : undefined;
  if (!m || slot === undefined) return c;
  const rest = viewOf(m).hidden.filter((x) => x !== slot);
  return setView(c, id, { hidden: hidden ? [...rest, slot] : rest });
}

/** Put the entry `from` of a list in the place of the entry `to`. */
const moved = (list: readonly number[], from: number, to: number): number[] => {
  const out = list.filter((x) => x !== from);
  out.splice(list.indexOf(to), 0, from);
  return out;
};

/**
 * Move lane `from` to the place of lane `to` in the view that is shown (the module itself is not touched). By hand: any lane to any place. Sorted: only among the lanes of its voice, where it
 * moves its group (with `common voice order` for every voice). The chain stays as it is when that cannot be done.
 */
export function moveInView(c: Chain, id: string, from: number, to: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || from === to) return c;
  const ids = laneIdsOf(m);
  if (ids[from] === undefined || ids[to] === undefined) return c;
  const view = viewOf(m);
  if (!view.sort) return setView(c, id, { order: moved(orderedLanes(m, view).map((i) => ids[i]), ids[from], ids[to]) });
  const voice = voiceOf(m, from);
  if (voiceOf(m, to) !== voice || groupOf(m, from) === groupOf(m, to)) return c;
  const order = moved(groupOrderOf(m, view, voice), groupOf(m, from), groupOf(m, to));
  return setView(c, id, view.common ? { groupOrder: order } : { voiceOrder: { ...view.voiceOrder, [voice]: order } });
}

/** A lane is gone: no view remembers it (its number may be used for a new lane). */
export function forgetViewLane(m: Module, slot: number): Module {
  if (!m.views) return m;
  return { ...m, views: { ...m.views, list: m.views.list.map((v) => ({ ...v, order: v.order.filter((x) => x !== slot), hidden: v.hidden.filter((x) => x !== slot) })) } };
}

/** Group `g` is gone: the ones after it have a number less. */
export function forgetViewGroup(m: Module, g: number): Module {
  if (!m.views) return m;
  const shift = (list: readonly number[]): number[] => list.filter((x) => x !== g).map((x) => (x > g ? x - 1 : x));
  return { ...m, views: { ...m.views, list: m.views.list.map((v) => ({ ...v, off: shift(v.off), groupOrder: shift(v.groupOrder), voiceOrder: Object.fromEntries(Object.entries(v.voiceOrder).map(([k, list]) => [k, shift(list)])) })) } };
}

/** Two voices changed places: their orders go with them. */
export function swapViewVoices(m: Module, a: number, b: number): Module {
  if (!m.views) return m;
  const list = m.views.list.map((v) => {
    const voiceOrder = { ...v.voiceOrder };
    const [x, y] = [v.voiceOrder[a], v.voiceOrder[b]];
    delete voiceOrder[a];
    delete voiceOrder[b];
    if (x) voiceOrder[b] = x;
    if (y) voiceOrder[a] = y;
    return { ...v, voiceOrder };
  });
  return { ...m, views: { ...m.views, list } };
}
