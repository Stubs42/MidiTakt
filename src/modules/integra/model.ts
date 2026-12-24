// The saved preset address and control configuration shared by the browser and the engine.
import type { Module } from "../types.ts";
import { isPin, validPins } from "./pins.ts";

export const EXPANSIONS = [
  "", ...Array.from({ length: 12 }, (_, i) => `SRX-${String(i + 1).padStart(2, "0")}`),
  "ExSN1", "ExSN2", "ExSN3", "ExSN4", "ExSN5", "ExSN6", "ExPCM",
];
export const EXPCM = EXPANSIONS.indexOf("ExPCM");
export const PRESET_PORTS = ["program", "bank msb", "bank lsb", "program change"];
export const CONTROL_WIDTH = 3;
export const CONTROL_ROWS = 3;
// Reserve room for the four expansion selectors and their full bank labels.
const MIN_CONTROL_COLUMNS = 10;

export const integraWidth = (controls: readonly unknown[]): number =>
  CONTROL_WIDTH * Math.max(MIN_CONTROL_COLUMNS, Math.ceil(controls.length / CONTROL_ROWS));

export const expansionsOf = (m: Module): number[] =>
  Array.from({ length: 4 }, (_, i) => m.tables?.expansions?.[i] ?? 0);

export function bankAvailable(m: Module, bank: string): boolean {
  const expansion = EXPANSIONS.indexOf(bank);
  return expansion <= 0 || !!m.tables?.expansions?.includes(expansion);
}

export const toneAvailable = (m: Module): boolean => !!m.names?.[0] && bankAvailable(m, m.names[2]);
export const controlAvailable = (m: Module, id: string): boolean => isPin(m, id) || (toneAvailable(m) && hasToneControl(m.names, id));

/** Addresses use displayed Program numbers, with 7-bit bank bytes. */
export type PresetAddress = readonly [msb: number, lsb: number, program: number];

export interface IntegraPreset {
  name: string;
  trigger: PresetAddress;
  destination: PresetAddress;
  toneNames: string[];
  category?: string;
  browserCategory?: string;
  values: Record<string, number>;
}

export interface IntegraRecall {
  revision: number;
  preset: IntegraPreset;
}

export function presetAddress(v: unknown): v is PresetAddress {
  return Array.isArray(v) && v.length === 3 &&
    v.every((n, i) => Number.isInteger(n) && n >= (i === 2 ? 1 : 0) && n <= (i === 2 ? 128 : 127));
}

/** Roland's Studio Set, user, preset, expansion, and GM2 bank pairs. */
export function rolandBank(msb: number, lsb: number): boolean {
  switch (msb) {
    case 85: return lsb === 0;
    case 86: return lsb === 0 || lsb === 64;
    case 87: return lsb <= 1 || lsb >= 64 && lsb <= 70;
    case 88: return [0, 64, 101].includes(lsb);
    case 89: return lsb <= 1 || lsb === 64 || lsb === 65 || lsb >= 96 && lsb <= 100;
    case 92: return [0, 2, 4, 7, 11, 15, 19].includes(lsb);
    case 93: return lsb <= 26;
    case 95: return lsb <= 3 || lsb >= 64 && lsb <= 72;
    case 96: case 120: return lsb === 0;
    case 97: return lsb <= 3;
    case 121: return true;
    default: return false;
  }
}

export function sameAddress(a: PresetAddress, b: PresetAddress): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function presetAvailable(m: Module, p: IntegraPreset): boolean {
  return bankAvailable(m, p.toneNames[2]);
}

export function hasToneControl(names: readonly string[] | undefined, id: string): boolean {
  return /^raw-cc\d{1,3}$/.test(id) || !!names?.slice(3).includes(id);
}

function savedPresets(saved: unknown): IntegraPreset[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  return saved.filter((p): p is IntegraPreset => {
    if (!p || typeof p.name !== "string" || !p.name.trim() || !presetAddress(p.trigger) ||
        !presetAddress(p.destination) || rolandBank(p.trigger[0], p.trigger[1]) ||
        !Array.isArray(p.toneNames) || p.toneNames.length < 3 || !p.toneNames.every((s: unknown) => typeof s === "string") ||
        !p.values || typeof p.values !== "object" || Array.isArray(p.values) ||
        !Object.values(p.values).every((v) => typeof v === "number" && Number.isFinite(v))) return false;
    const key = p.trigger.join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function upgradeIntegra(saved: Module, template: Module): Module {
  return {
    ...saved,
    inputs: template.inputs.map((slot) => saved.inputs.find((s) => s.name === slot.name) ?? slot),
    hideIns: saved.hideIns ?? template.hideIns,
    outTypes: template.outTypes,
    fill: template.fill,
    outputs: [...template.outputs, ...saved.knobs.filter((k) => !isPin(saved, k.id)).map((k) => k.id)],
    ...(saved.integraPins ? { integraPins: validPins(saved) } : {}),
    layout: template.layout,
    ...(saved.integraPresets !== undefined ? { integraPresets: savedPresets(saved.integraPresets) } : {}),
  };
}
