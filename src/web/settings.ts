// App settings of this browser (kept in localStorage; the app works without it). What belongs to the
// music (devices, the Control track) is saved in the project, not here.

import { storageKey } from "../brand.ts";
import type { KnobMode } from "./widgets/knobmath.ts";

export interface Settings {
  /** vertical: drag up and down; rotary: drag out and around the dial */
  knobMode: KnobMode;
}

const KEY = storageKey("settings");
const defaults: Settings = { knobMode: "vertical" };
let current: Settings = load();
const listeners: (() => void)[] = [];

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { knobMode: raw.knobMode === "rotary" ? "rotary" : defaults.knobMode };
  } catch {
    return { ...defaults };
  }
}

export const settings = (): Readonly<Settings> => current;

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  current = { ...current, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private window or blocked storage: the setting then lasts until the page is closed */
  }
  for (const l of listeners) l();
}

export function onSettings(fn: () => void): void {
  listeners.push(fn);
}
