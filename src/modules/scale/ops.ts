// scale: changes of the keys that are down, and the upgrade of a module saved before the keys were played; pure.

import { mapModule } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";

export type ScaleTable = "held" | "latched";

/** The velocity (1..127) that a key of the Scale has when it is down; the Scale has no velocity of its own. */
export const SCALE_VELOCITY = 100;

/** The keys that are down (pitch class → 1..127): the ones that are held and the ones that are latched. */
export function scaleDown(m: Module): Map<number, number> {
  const down = new Map<number, number>();
  for (const table of ["held", "latched"] as const) {
    const list = m.tables?.[table] ?? [];
    for (let pc = 0; pc < 12; pc++) if ((list[pc] ?? 0) > 0) down.set(pc, Math.round(list[pc]));
  }
  return down;
}

/** Key `pc` (0..11) is down in the table (1..127) or up (0). */
export function setScaleKey(c: Chain, id: string, table: ScaleTable, pc: number, vel: number): Chain {
  if (!Number.isInteger(pc) || pc < 0 || pc > 11) return c;
  const v = Math.max(0, Math.min(127, Math.round(vel)));
  return mapModule(c, id, (m) => {
    if (m.type !== "scale") return m;
    const list = Array.from({ length: 12 }, (_x, i) => m.tables?.[table]?.[i] ?? 0);
    if (list[pc] === v) return m;
    // monophonic: a key that is latched is the only latched key, the one before goes
    if (table === "latched" && v > 0 && scaleMono(m)) list.fill(0);
    list[pc] = v;
    return { ...m, tables: { ...(m.tables ?? {}), [table]: list } };
  });
}

/** Whether the module is monophonic (the choice `mono`): only one key is latched at a time. */
export const scaleMono = (m: Module): boolean => (m.choices?.find((x) => x.id === "mono")?.value ?? 0) === 1;

/** Monophonic on or off. On: of the latched keys only the lowest stays (the root), so that one key is down. */
export function setScaleMono(c: Chain, id: string, on: boolean): Chain {
  return mapModule(c, id, (m) => {
    if (m.type !== "scale" || !m.choices?.some((x) => x.id === "mono")) return m;
    const choices = m.choices.map((x) => (x.id === "mono" ? { ...x, value: on ? 1 : 0 } : x));
    const latched = Array.from({ length: 12 }, (_x, i) => m.tables?.latched?.[i] ?? 0);
    if (on) {
      let seen = false;
      for (let i = 0; i < 12; i++) {
        if (latched[i] > 0 && seen) latched[i] = 0;
        else if (latched[i] > 0) seen = true;
      }
    }
    return { ...m, choices, tables: { ...(m.tables ?? {}), latched } };
  });
}

/** Every latched key up. */
export function clearScaleLatched(c: Chain, id: string): Chain {
  return mapModule(c, id, (m) => (m.type !== "scale" ? m : { ...m, tables: { ...(m.tables ?? {}), latched: new Array<number>(12).fill(0) } }));
}

/** The octave of the lowest key that is shown (the keyboard starts at its C; C4 is MIDI note 60). */
export const scaleOctave = (m: Module): number => Math.max(-1, Math.min(8, Math.round(m.knobs.find((k) => k.id === "octave")?.value ?? 4)));

/**
 * A Scale module saved before its keys were played (a choice `k0`..`k11` for each key that was on or off): the keys that were on are latched, and the weights stay shown (they were always there).
 * Any other module is returned as it is.
 */
export function upgradeScale(m: Module): Module {
  if (m.type !== "scale" || m.tables?.latched || !m.choices?.some((x) => /^k\d+$/.test(x.id))) return m;
  const latched = Array.from({ length: 12 }, (_x, pc) => (m.choices?.find((x) => x.id === `k${pc}`)?.value === 1 ? 100 : 0));
  const choices = [...(m.choices ?? []).filter((x) => !/^k\d+$/.test(x.id)), { id: "weights", label: "weights", options: ["off", "on"], value: 1 }];
  return { ...m, choices, tables: { ...(m.tables ?? {}), latched, held: new Array<number>(12).fill(0) } };
}
