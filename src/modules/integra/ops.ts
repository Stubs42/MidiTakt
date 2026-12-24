// integra: the changes of the module's saved state: the expansion slots, the selected tone, the controls on the tone panel, and the local presets (store, edit, copy, apply, remove).

import { mapModule, removeSlotOutputs } from "../../ui/chain.ts";
import { mkKnob } from "../helpers.ts";
import type { Chain } from "../types.ts";
import { toneControls } from "./catalog.ts";
import { EXPCM, EXPANSIONS, expansionsOf, presetAddress, rolandBank, sameAddress, type IntegraPreset, type PresetAddress } from "./model.ts";
import type { CatalogRow, ToneControl } from "./catalog.ts";

export function configureExpansion(c: Chain, id: string, slot: number, bank: string): Chain {
  const expansion = EXPANSIONS.indexOf(bank);
  if (expansion < 0 || !Number.isInteger(slot) || slot < 0 || slot > 3) return c;
  return mapModule(c, id, (m) => {
    const slots = expansionsOf(m);
    const next = expansion === EXPCM ? [EXPCM, EXPCM, EXPCM, EXPCM] : slots.includes(EXPCM) ? [0, 0, 0, 0] : slots.slice();
    if (expansion !== EXPCM) {
      const previous = expansion > 0 ? next.indexOf(expansion) : -1;
      if (previous >= 0) next[previous] = 0;
      next[slot] = expansion;
    }
    return next.every((v, i) => v === slots[i]) ? m : { ...m, tables: { ...m.tables, expansions: next } };
  });
}

export function selectTone(c: Chain, id: string, tone: CatalogRow): Chain {
  const [name, category, type, bank, msb, lsb, program] = tone;
  return mapModule(c, id, (m) => {
    if (!m.tables?.activeLocalPreset?.length && m.tables?.address?.join(":") === `${msb}:${lsb}:${program}`) return m;
    return { ...m, text: category, names: [name, type, bank, ...toneControls(tone).map((control) => control.id)],
      tables: { ...m.tables, address: [msb, lsb, program], activeLocalPreset: [] } };
  });
}

export function addControl(c: Chain, id: string, control: ToneControl): Chain {
  return mapModule(c, id, (m) => {
    if (m.knobs.some((k) => k.id === control.id)) return m;
    const knob = mkKnob(control.id, control.label, 0, 127, control.initial);
    if (control.toggle) knob.button = { mode: "toggle" };
    return { ...m, knobs: [...m.knobs, knob], outputs: [...m.outputs, knob.id] };
  });
}

export function removeControl(c: Chain, id: string, control: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m?.knobs.some((k) => k.id === control)) return c;
  const changed = mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.filter((k) => k.id !== control),
    ...(x.integraPins ? { integraPins: x.integraPins.filter((p) => p.id !== control) } : {}) }));
  return removeSlotOutputs(changed, id, [control]);
}


export function presetConflict(c: Chain, id: string, trigger: PresetAddress, previous?: PresetAddress): string | null {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !presetAddress(m.tables?.address) || !m.names?.[0]) return "Choose a destination tone first";
  if (!presetAddress(trigger)) return "Use Bank MSB and LSB 0–127 and Program 1–128";
  if (rolandBank(trigger[0], trigger[1])) return "That bank is assigned to the INTEGRA-7";
  if (m.integraPresets?.some((p) => sameAddress(p.trigger, trigger) && (!previous || !sameAddress(p.trigger, previous)))) return "A local preset already uses that address";
  return null;
}

export function storeLocalPreset(c: Chain, id: string, name: string, trigger: PresetAddress, previous?: PresetAddress): Chain {
  const title = name.trim();
  if (!title || presetConflict(c, id, trigger, previous)) return c;
  return mapModule(c, id, (m) => {
    const destination = m.tables?.address;
    if (!presetAddress(destination) || !m.names) return m;
    const existing = previous && m.integraPresets?.find((p) => sameAddress(p.trigger, previous));
    const preset: IntegraPreset = {
      ...existing,
      name: title,
      trigger: [...trigger],
      destination: [destination[0], destination[1], destination[2]],
      toneNames: [...m.names],
      category: m.text,
      values: Object.fromEntries(m.knobs.map((k) => [k.id, k.value])),
    };
    return {
      ...m, tables: { ...m.tables, activeLocalPreset: [...trigger] },
      integraPresets: previous
        ? m.integraPresets?.map((p) => sameAddress(p.trigger, previous) ? preset : p)
        : [...m.integraPresets ?? [], preset],
    };
  });
}

export function nextLocalAddress(presets: readonly IntegraPreset[]): PresetAddress | undefined {
  const occupied = new Set(presets.map((p) => p.trigger.join(":")));
  for (let lsb = 0; lsb < 128; lsb++) {
    for (let program = 1; program <= 128; program++) {
      if (!occupied.has(`127:${lsb}:${program}`)) return [127, lsb, program];
    }
  }
}

export function editLocalPreset(c: Chain, id: string, preset: IntegraPreset, name: string, trigger: PresetAddress): Chain {
  return mapModule(c, id, (m) => ({
    ...m,
    tables: { ...m.tables, activeLocalPreset: m.tables?.activeLocalPreset?.join(":") === preset.trigger.join(":")
      ? [...trigger] : m.tables?.activeLocalPreset ?? [] },
    integraPresets: m.integraPresets?.map((p) => sameAddress(p.trigger, preset.trigger) ? { ...p, name, trigger } : p),
  }));
}

export function setLocalPresetCategory(c: Chain, id: string, trigger: PresetAddress, category: string): Chain {
  return mapModule(c, id, (m) => ({
    ...m,
    integraPresets: m.integraPresets?.map((p) => sameAddress(p.trigger, trigger) ? { ...p, browserCategory: category } : p),
  }));
}

export function duplicateLocalPreset(c: Chain, id: string, preset: IntegraPreset, trigger: PresetAddress): Chain {
  const copy = { ...preset, trigger, values: { ...preset.values } };
  const added = mapModule(c, id, (m) => ({ ...m, integraPresets: [...m.integraPresets ?? [], copy] }));
  return applyLocalPreset(added, id, copy);
}

export function applyLocalPreset(c: Chain, id: string, p: IntegraPreset, revision?: number): Chain {
  return mapModule(c, id, (m) => {
    if (revision !== undefined && (m.tables?.presetRecall?.[0] ?? 0) >= revision) return m;
    return {
      ...m,
      names: [...p.toneNames],
      text: p.category,
      tables: { ...m.tables, address: [...p.destination], activeLocalPreset: [...p.trigger], ...(revision === undefined ? {} : { presetRecall: [revision] }) },
      knobs: m.knobs.map((k) => Object.hasOwn(p.values, k.id) ? {
        ...k, value: Math.max(k.min, Math.min(k.max, p.values[k.id])),
      } : k),
    };
  });
}

export function removeLocalPreset(c: Chain, id: string, address: PresetAddress): Chain {
  return mapModule(c, id, (m) => {
    const presets = m.integraPresets?.filter((p) => !sameAddress(p.trigger, address));
    return presets?.length === m.integraPresets?.length ? m : {
      ...m, integraPresets: presets,
      tables: { ...m.tables, activeLocalPreset: m.tables?.activeLocalPreset?.join(":") === address.join(":")
        ? [] : m.tables?.activeLocalPreset ?? [] },
    };
  });
}
