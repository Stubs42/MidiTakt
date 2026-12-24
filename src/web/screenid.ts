// Undo of one's own: a screen is a browser tab, kept across reloads, so its undo finds its own steps again; what an undo or a redo left is said in its status line.

import { storageKey } from "../brand.ts";

/** Where the tab keeps its screen id (session storage: one per tab, kept over a reload). */
export const SCREEN_KEY = storageKey("screen");

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

const fresh = (): string => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);

/** The tab's screen id: the one it kept when its page went (a reload), else a new one (no storage: a new one each time). The id is taken out of the storage while the page
 *  lives, so a tab duplicated from it (the browser copies the session storage) finds none and is a screen of its own; `keepScreenId` puts it back when the page goes. */
export function tabScreenId(storage: Store | null): string {
  try {
    const had = storage?.getItem(SCREEN_KEY);
    storage?.removeItem(SCREEN_KEY);
    return had || fresh();
  } catch {
    // storage may be blocked: the id lasts as long as the page
    return fresh();
  }
}

/** The page goes (a reload comes): its screen id is kept for the page that comes in this tab. */
export function keepScreenId(storage: Store | null, id: string): void {
  try {
    storage?.setItem(SCREEN_KEY, id);
  } catch {
    // storage may be blocked
  }
}

/** "Undo: 2 values left as they are, changed since on another screen (cutoff of Random in Bass, …)" */
export function leftMessage(kind: "undone" | "redone", left: { count: number; names: string[] }): string {
  const what = left.count === 1 ? "1 value left as it is" : `${left.count} values left as they are`;
  const names = [...left.names, ...(left.count > left.names.length ? ["…"] : [])].join(", ");
  return `${kind === "undone" ? "Undo" : "Redo"}: ${what}, changed since on another screen (${names})`;
}
