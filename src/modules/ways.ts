// The ways of Select and Route: a module with up to twelve numbered slots (`in 0` .. `in 11` on a Select, `out 0` .. `out 11` on a Route) and one knob `select` (0 to the number of slots less one) that says which
// of them is the way through. The slots are added at the end (the + button of the grid) and taken away from the end (the menu of the module), so no other number ever changes and nothing has to be renamed. Pure.

import { mapModule, repair } from "../ui/chain.ts";
import type { LiveContext, StageRuntime } from "../platform/live.ts";
import type { Chain, InSlot, Knob, Module } from "./types.ts";

/** The most slots (two columns of six). */
export const WAYS_MAX = 12;
/** The least slots: one way is no choice. */
export const WAYS_MIN = 2;

/** Which module and which side the ways are on. */
export interface Ways {
  type: string;
  side: "in" | "out";
  /** the name of the slots before the number */
  prefix: string;
}

const isWay = (w: Ways, name: string): boolean => name.startsWith(`${w.prefix} `) && /^\d+$/.test(name.slice(w.prefix.length + 1));
const numberOf = (w: Ways, name: string): number => Number(name.slice(w.prefix.length + 1));

/** The names of the slots of the ways of a module, by number. */
export const waysOf = (m: Module, w: Ways): string[] =>
  (w.side === "in" ? m.inputs.map((s) => s.name) : m.outputs).filter((n) => isWay(w, n)).sort((a, b) => numberOf(w, a) - numberOf(w, b));

/** The largest value of the knob `select` for `n` slots. */
export const waysMax = (n: number): number => Math.max(1, n - 1);

/** The knob `select` for `n` slots: its range is 0 to n - 1, the value stays inside it. */
export const waysKnob = (k: Knob, n: number): Knob => ({ ...k, max: waysMax(n), value: Math.max(0, Math.min(waysMax(n), k.value)) });

const withKnob = (m: Module, n: number): Module => ({ ...m, knobs: m.knobs.map((k) => (k.id === "select" ? waysKnob(k, n) : k)) });

/** Add a slot at the end, up to twelve; nothing is connected to it, and the selected way stays. */
export function addWay(c: Chain, id: string, w: Ways): Chain {
  const here = c.modules.find((m) => m.id === id);
  if (!here || here.type !== w.type) return c;
  const have = waysOf(here, w);
  if (have.length >= WAYS_MAX) return c;
  const name = `${w.prefix} ${have.length}`;
  return mapModule(c, id, (m) => {
    if (w.side === "in") {
      const slot: InSlot = { name, type: "value", conn: "auto" };
      const last = m.inputs.map((s, i) => (isWay(w, s.name) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
      return withKnob({ ...m, inputs: [...m.inputs.slice(0, last + 1), slot, ...m.inputs.slice(last + 1)] }, have.length + 1);
    }
    const last = m.outputs.map((o, i) => (isWay(w, o) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    return withKnob({ ...m, outputs: [...m.outputs.slice(0, last + 1), name, ...m.outputs.slice(last + 1)] }, have.length + 1);
  });
}

/**
 * Take the last slot away (never below two). What was connected to it goes with it (a cable in an input slot with the slot, the cables of other modules to an output are disconnected). When the selected way was the last
 * one, the knob moves to the new last one.
 */
export function removeLastWay(c: Chain, id: string, w: Ways): Chain {
  const here = c.modules.find((m) => m.id === id);
  if (!here || here.type !== w.type) return c;
  const have = waysOf(here, w);
  if (have.length <= WAYS_MIN) return c;
  const last = have[have.length - 1];
  const next = mapModule(c, id, (m) => withKnob(w.side === "in" ? { ...m, inputs: m.inputs.filter((s) => s.name !== last) } : { ...m, outputs: m.outputs.filter((o) => o !== last) }, have.length - 1));
  return w.side === "out" ? repair(next, (conn) => typeof conn !== "string" && "module" in conn && conn.module === id && conn.out === last) : next;
}

/** The slot that the knob says is the way through: its name, or null. A value that is too large is the last one. */
export function selectedWay(m: Module, w: Ways, value: number): string | null {
  const names = waysOf(m, w);
  return names[Math.max(0, Math.min(names.length - 1, Math.round(value)))] ?? null;
}

/** What the page may show: the number of the way that is selected now (the knob, or what a cable makes of it). */
export interface WaysViewState {
  selected: number;
}

export class WaysRuntime implements StageRuntime {
  selected = 0;
  view(): WaysViewState {
    return { selected: this.selected };
  }
  up(): void {
    this.selected = 0;
  }
}

/** The runtime of a module and the knob `select` as the live path sees it: both for the nodes of Select and Route. */
export function liveWay(ctx: LiveContext, id: string): WaysRuntime | undefined {
  return ctx.runtime?.(id, () => new WaysRuntime());
}
