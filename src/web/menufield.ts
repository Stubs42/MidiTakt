// A field in a menu: a value typed in place instead of an entry window. Its own file: the module views use it,
// and src/web/moduleviews.ts imports the module views.

import type { MenuItem, PopupItem } from "./moduleviews.ts";

/**
 * A field in a menu: the value is typed where the menu is, Enter takes it. `commit` returns a problem to show under the field, or null (taken; it closes the menu when it
 * is done). What used to open an entry window from a menu item.
 */
export function fieldItem({ key, label }: { key: string; label: string }, value: string, hint: string, commit: (text: string) => string | null): PopupItem & MenuItem {
  return { key, label, enabled: true, run: () => undefined, input: { value, hint, commit } };
}
