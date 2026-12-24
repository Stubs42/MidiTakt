// the defaults of a widget: values kept with the module that a double-click resets to; repeated double-clicks go through the list in turn.

import type { Chain, Module } from "../modules/types.ts";
import { DEFAULT_CHAIN_MS, mapModule, nextDefault } from "./chain.ts";

export function widgetDefaults(module: Module, key: string): number[] {
  const values = module.widgetDefaults?.[key];
  return Array.isArray(values) && values.every(Number.isFinite) ? values : [];
}

export function setWidgetDefaults(chain: Chain, id: string, key: string, values: readonly number[]): Chain {
  return mapModule(chain, id, (module) => {
    const widgetDefaults = { ...module.widgetDefaults };
    if (values.length) widgetDefaults[key] = [...new Set(values)];
    else delete widgetDefaults[key];
    return { ...module, widgetDefaults: Object.keys(widgetDefaults).length ? widgetDefaults : undefined };
  });
}

export function parseDefaults(text: string, parse: (token: string) => number | null): number[] | null {
  const values = text.trim().split(/\s+/).filter(Boolean).map(parse);
  if (values.some((value) => value === null || !Number.isFinite(value))) return null;
  return [...new Set(values as number[])];
}

/** Remember the last reset rather than the first tap's edit so repeated double-clicks can cycle. */
type Reset = { time: number; value: number; list: string };
const resetHistory = new WeakMap<object, Map<string, Reset>>();

export function cycleWidgetDefault(owner: object, key: string, defaults: readonly number[], now: number): number {
  const list = [...new Set(defaults)];
  const signature = list.join(" ");
  const history = resetHistory.get(owner) ?? new Map<string, Reset>();
  for (const [id, entry] of history) if (now - entry.time > DEFAULT_CHAIN_MS) history.delete(id);
  const last = history.get(key);
  const value = nextDefault({ def: list[0], defaults: list, value: last?.value ?? list[0] }, !last || last.list !== signature);
  history.set(key, { time: now, value, list: signature });
  resetHistory.set(owner, history);
  return value;
}

export function forgetWidgetDefault(owner: object, key: string): void {
  resetHistory.get(owner)?.delete(key);
}
