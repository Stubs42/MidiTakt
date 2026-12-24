// Buttons on keys: a knob drawn as a button can have a key of the computer keyboard; key down is button down, key up button up (a toggle switches at the press).
// A key is a plain key, kept as the browser names it, in lower case (so Shift and Caps Lock do not change it): one character, `space`, or `f1` .. `f12`.

import type { Chain } from "../modules/types.ts";

const F_KEY = /^f([1-9]|1[0-2])$/;

/** The key of a key event (`KeyboardEvent.key`), or null when it cannot be a button's key (Enter, Escape, the arrows, a modifier, a dead key). */
export function hotkeyOf(eventKey: string): string | null {
  if (eventKey === " ") return "space";
  const k = eventKey.toLowerCase();
  if ([...k].length === 1) return k;
  return F_KEY.test(k) ? k : null;
}

/** What is typed in a button's key field: one character, `space` or F1 .. F12 (empty: no key). */
export function parseHotkey(text: string): { key: string | null } | { problem: string } {
  const t = text.trim().toLowerCase();
  if (t === "") return { key: null };
  if (t === "space" || F_KEY.test(t) || [...t].length === 1) return { key: t };
  return { problem: "one key: a letter, a digit or a sign, space, or F1 to F12" };
}

/** A key as a button shows it: `Q`, `Space`, `F5`. */
export function hotkeyShown(key: string): string {
  if (key === "space") return "Space";
  return key.toUpperCase();
}

/** The buttons of a chain on a key, in the order of the modules and their knobs. */
export function hotkeyButtons(c: Chain, key: string): { moduleId: string; knobId: string }[] {
  return c.modules.flatMap((m) => m.knobs.filter((k) => k.button?.key === key).map((k) => ({ moduleId: m.id, knobId: k.id })));
}
