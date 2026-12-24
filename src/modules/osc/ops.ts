import { mapModule } from "../../ui/chain.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, Module } from "../types.ts";
import { OSC_INPUTS_MAX, oscInput } from "./definition.ts";

export interface OscTraceSettings {
  hue: number;
  offset: number;
  scale: number;
}

const bounds = { hue: [0, 359], offset: [-100, 100], scale: [1, 400], scroll: [0.25, 8] } as const;
const limit = (n: number | undefined, min: number, max: number, fallback: number): number =>
  n !== undefined && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;

export const oscSlotIndex = (slot: string): number => Number(/^in (\d+)$/.exec(slot)?.[1]) - 1;

/** The settings of input `slot`; `sourceHue`: the colour of what it is connected to (the output's own, else its module's), the colour of an input none was picked for. */
export function oscTrace(m: Module, slot: string, sourceHue: number | null = null): OscTraceSettings {
  const i = oscSlotIndex(slot);
  const storedHue = m.tables?.hue?.[i];
  return {
    hue: storedHue !== undefined && storedHue >= 0 ? limit(storedHue, ...bounds.hue, m.hue) : sourceHue ?? (m.hue + 47 * i) % 360,
    offset: limit(m.tables?.offset?.[i], ...bounds.offset, 0),
    scale: limit(m.tables?.scale?.[i], ...bounds.scale, 100),
  };
}

export const oscScrollStep = (m: Module): number => limit(m.tables?.scroll?.[0], ...bounds.scroll, 1);

function put(tables: Record<string, number[]>, name: string, i: number, value: number): void {
  const values = tables[name].slice();
  values[i] = value;
  tables[name] = values;
}

export function addOscInput(c: Chain, id: string): Chain {
  const m = c.modules.find((item) => item.id === id && item.type === "osc");
  if (!m || !m.tables || m.inputs.length >= OSC_INPUTS_MAX) return c;
  const number = freeSlotId(numberedSlotIds(m, "in"));
  return mapModule(c, id, (item) => {
    const tables = { ...item.tables };
    const token = tables.nextToken[0];
    put(tables, "token", number - 1, token);
    tables.nextToken = [token + 1];
    return { ...item, inputs: [...item.inputs, oscInput(number)], tables };
  });
}

export function removeOscInput(c: Chain, id: string, slot: string): Chain {
  const m = c.modules.find((item) => item.id === id && item.type === "osc");
  if (!m || !m.tables || m.inputs.length <= 1 || !m.inputs.some((input) => input.name === slot)) return c;
  return mapModule(c, id, (item) => {
    const tables = { ...item.tables };
    const i = oscSlotIndex(slot);
    put(tables, "hue", i, -1);
    put(tables, "offset", i, 0);
    put(tables, "scale", i, 100);
    return { ...item, inputs: item.inputs.filter((input) => input.name !== slot), tables };
  });
}

export function setOscTrace(c: Chain, id: string, slot: string, settings: Partial<OscTraceSettings>): Chain {
  return mapModule(c, id, (m) => {
    if (m.type !== "osc" || !m.tables || !m.inputs.some((input) => input.name === slot)) return m;
    const tables = { ...m.tables };
    for (const key of ["hue", "offset", "scale"] as const) {
      const value = settings[key];
      if (value !== undefined && Number.isFinite(value)) put(tables, key, oscSlotIndex(slot), limit(value, bounds[key][0], bounds[key][1], oscTrace(m, slot)[key]));
    }
    return { ...m, tables };
  });
}

export function setOscScrollStep(c: Chain, id: string, px: number): Chain {
  return mapModule(c, id, (m) => m.type === "osc" && Number.isFinite(px)
    ? { ...m, tables: { ...m.tables, scroll: [limit(px, ...bounds.scroll, 1)] } } : m);
}
