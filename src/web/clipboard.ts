// The clipboard for modules: one for the whole page, so a copy in one Track is pasted in another; kept in localStorage as well (the page is
// reloaded often while working, the app works without it).

import { storageKey } from "../brand.ts";
import type { ModuleClip } from "../ui/clipboard.ts";

const KEY = storageKey("clipboard");

let clip: ModuleClip | null = null;
try {
  const text = localStorage.getItem(KEY);
  const p = text ? (JSON.parse(text) as ModuleClip) : null;
  if (p && Array.isArray(p.modules) && p.modules.length > 0) clip = p;
} catch {
  clip = null;
}

export const getClipboard = (): ModuleClip | null => clip;

export function setClipboard(c: ModuleClip): void {
  clip = c;
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // storage may be blocked: the clipboard then lives in this page only
  }
}
