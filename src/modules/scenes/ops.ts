// scenes: the settings of the module that are kept with it (pure): the scenes that the table shows.

import { mapModule } from "../../ui/chain.ts";
import { MAX_SCENES } from "../../ui/scenes.ts";
import type { Chain, Module } from "../types.ts";

/** The scenes that are on in the table mode (the buttons are toggles there; the widgets mode has its own selection, the knob `scene`). Scene numbers, 0 based. */
export function tableScenes(m: Module): number[] {
  const t = m.tables?.tsel;
  const sel = t ?? defaultTableSelection();
  return sel.flatMap((v, i) => (v > 0 && i < MAX_SCENES ? [i] : []));
}

/** What a new module shows in the table: the first two scenes. */
export const defaultTableSelection = (): number[] => Array.from({ length: MAX_SCENES }, (_x, i) => (i < 2 ? 1 : 0));

/** Switch the scene `i` on or off in the table of the module. */
export function setTableScene(c: Chain, id: string, i: number, on: boolean): Chain {
  if (!Number.isInteger(i) || i < 0 || i >= MAX_SCENES) return c;
  return mapModule(c, id, (m) => {
    const sel = Array.from({ length: MAX_SCENES }, (_x, k) => m.tables?.tsel?.[k] ?? defaultTableSelection()[k]);
    if ((sel[i] > 0) === on) return m;
    sel[i] = on ? 1 : 0;
    return { ...m, tables: { ...(m.tables ?? {}), tsel: sel } };
  });
}
