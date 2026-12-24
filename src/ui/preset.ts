import { upgradeLaneVoices } from "../modules/turing/ops.ts";
import { remapModuleConnections, renameBusRefs, withChoiceRanges } from "./chain.ts";
// The presets of a module: the state of one module as a file, to be loaded into a module of the same kind. A preset holds what the project file holds for the module (its settings, tables, names,
// the slots of a module that has rows, its colour; and for a Turing module its loops and memory, for a Fader where it is), and no cables, no id, no width and no place. Loading it overwrites the module and
// leaves every cable of the module as it was: a slot that the preset adds starts without a cable, a slot that it takes away takes its cables with it. Initialize is the same with the state of a new module.
// Pure: no browser.

import { MODULE_KINDS } from "../modules/registry.ts";
import type { Chain, InSlot, Knob, Module } from "../modules/types.ts";
import { checkModule } from "./project.ts";
import { checkedSave, dropSaves } from "./saves.ts";
import { upgradeChain } from "./strip.ts";
import { fileFormat, isFormat } from "../brand.ts";

export const PRESET_FORMAT = fileFormat("module-preset");
// 2: the module's data as `saved` on the module; 1 had `turing` and `fader` beside it
export const PRESET_VERSION = 2;


export interface Preset {
  type: string;
  name: string;
  module: Module;
  /** what the module keeps over a reload: the loops and memory of a Turing, where a Fader is, an S&H's value */
  saved?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The module without its cables (the connection of every slot and knob, the input scale of a knob and the scaling of a slot: they belong to the cable). */
function withoutCables(m: Module): Module {
  return {
    ...m,
    inputs: m.inputs.map((s) => {
      const { scaling: _scaling, ...rest } = s;
      void _scaling;
      return { ...rest, conn: "none" as const };
    }),
    knobs: m.knobs.map((k) => {
      const { scale: _scale, ...rest } = k;
      void _scale;
      return { ...rest, conn: "none" as const };
    }),
  };
}

/** A preset as the text of a file. */
export function serializePreset(m: Module, saved?: unknown): string {
  const { collapsed: _c, width: _w, hideIns: _hideIns, ...rest } = withoutCables(m);
  void _c;
  void _w;
  return JSON.stringify({ format: PRESET_FORMAT, version: PRESET_VERSION, type: m.type, name: m.title, module: saved !== undefined ? { ...rest, saved } : rest }, null, 1);
}

/** A preset read from the text of a file: or the reason it cannot be one. */
export function parsePreset(text: string): Preset | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "that is not a preset file";
  }
  if (!isObject(data) || !isFormat(data.format, "module-preset")) return "that is not a preset file";
  if (typeof data.version !== "number" || data.version > PRESET_VERSION) return "that preset is from a newer version";
  // (a preset of a Turing of before: its lanes get a group and a voice each)
  const checked = checkModule(data.module);
  const ownSaved = isObject(data.module) ? data.module.saved : undefined;
  const module = checked && upgradeLaneVoices(checked);
  if (!module || typeof data.type !== "string" || module.type !== data.type) return "the preset has no valid module";
  if (!MODULE_KINDS.some((k) => k.type === module.type)) return `the preset is for a module this version does not have (${module.type})`;
  // (a preset of version 1 kept the loops of a Turing and the place of a Fader beside the module)
  const saved = checkedSave(module, ownSaved) ?? checkedSave(module, module.type === "fader" ? data.fader : data.turing);
  const [plain] = dropSaves([module]);
  return { type: module.type, name: typeof data.name === "string" ? data.name : module.title, module: plain, ...(saved !== undefined ? { saved } : {}) };
}

/**
 * `next` in the place of the module `cur`: the settings of `next`, the cables, the id, the width and the ports of `cur`. A slot of `next` that `cur` has keeps its cable, a new one has none; the outputs
 * that `next` does not have any more are cut from the modules that took them.
 */
function replaceModule(c: Chain, cur: Module, next: Module, keepMissingLabel: boolean, ports = false): Chain {
  // a slot keeps its cable and the scaling that belongs to it, as a knob keeps its cable and its scale
  const inputs: InSlot[] = next.inputs.map((s) => {
    const old = cur.inputs.find((x) => x.name === s.name);
    const { scaling: _scaling, ...rest } = s;
    void _scaling;
    return { ...rest, conn: old ? old.conn : ("none" as const), ...(old?.scaling ? { scaling: old.scaling } : {}) };
  });
  // the names that a Publish module publishes stay free in the project: a name that another module has is made free with a number
  const taken = new Set<string>(c.published);
  for (const m of c.modules) if (m.type === "publish" && m.id !== cur.id) for (const s of m.inputs) taken.add(s.publishAs ?? s.name);
  if (cur.type === "publish") {
    for (const s of inputs) {
      if (s.publishAs === undefined) continue;
      let name = s.publishAs;
      for (let n = 2; taken.has(name); n++) name = `${s.publishAs} ${n}`;
      taken.add(name);
      s.publishAs = name;
    }
  }
  const knobs: Knob[] = next.knobs.map((k) => {
    const old = cur.knobs.find((x) => x.id === k.id);
    const { scale: _scale, ...rest } = k;
    void _scale;
    // the id that a module draws its random values from is what the module is, the channel is the setup of the machine
    // (a template brings its channel: module templates)
    const keep = old && (k.id === "id" || (k.id === "ch" && !ports));
    return {
      ...rest,
      ...(keep ? { value: old.value } : {}),
      conn: old ? old.conn : ("none" as const),
      ...(old?.scale !== undefined ? { scale: old.scale } : {}),
      locks: old ? old.locks : 0,
    };
  });
  const choices = next.choices?.map((ch) => {
    // the device of a Clock is the setup of the machine
    const old = cur.choices?.find((x) => x.id === ch.id);
    const base = ch.id === "device" && old && !ports ? { ...ch, options: old.options, value: old.value } : ch;
    // every cable of the module as it was (a choice's too, as a knob's)
    const { conn: _c, listMode: _l, ...plain } = base;
    void _c;
    void _l;
    return ch.connectable && old?.conn !== undefined ? { ...plain, conn: old.conn, ...(old.listMode !== undefined ? { listMode: old.listMode } : {}) } : plain;
  });
  const { device: nextDevice, width: _w, collapsed: _c, label: presetLabel, hideIns: _hideIns, ...rest } = next;
  void _w;
  void _c;
  const label = typeof presetLabel === "string" ? presetLabel : keepMissingLabel ? cur.label : undefined;
  const merged: Module = {
    ...rest,
    id: cur.id,
    inputs,
    knobs,
    ...(choices ? { choices } : {}),
    ...(ports ? (nextDevice !== undefined ? { device: nextDevice } : {}) : cur.device !== undefined ? { device: cur.device } : {}),
    ...(cur.width !== undefined ? { width: cur.width } : {}),
    ...(cur.collapsed !== undefined ? { collapsed: cur.collapsed } : {}),
    ...(cur.hideIns ? { hideIns: true } : {}),
    ...(label !== undefined ? { label } : {}),
  };
  const outputs = new Set(merged.outputs);
  const cut = (conn: InSlot["conn"]): InSlot["conn"] => (typeof conn === "object" && "module" in conn && conn.module === cur.id && !outputs.has(conn.out) ? "none" : conn);
  const modulesNow = c.modules.map((m) => {
    if (m.id === cur.id) return merged;
    return remapModuleConnections(m, cut);
  });
  // a published name that the preset changes: what read the old name follows it, as when a row is renamed
  let out: Chain = { ...c, modules: modulesNow };
  if (cur.type === "publish") {
    for (const s of merged.inputs) {
      const before = cur.inputs.find((x) => x.name === s.name);
      const from = before ? (before.publishAs ?? before.name) : undefined;
      const to = s.publishAs ?? s.name;
      if (from !== undefined && from !== to) out = renameBusRefs(out, from, to);
    }
  }
  return out;
}

/** Load a preset into the module `id`: overwritten with the preset, every cable of the module as it was. A preset of another kind of module changes nothing. `ports`: the preset's
 * device and channel too (a template: the module is new, the template says where it plays); else the module keeps its own (the setup of the machine). */
export function applyPreset(c: Chain, id: string, preset: Module, opts: { ports?: boolean } = {}): Chain {
  const cur = c.modules.find((m) => m.id === id);
  if (!cur || cur.type !== preset.type) return c;
  // the preset is brought up to date with what the module is now (a slot or a knob that came later, a value out of its range)
  const next = upgradeChain({ track: c.track, modules: [{ ...preset, id }], published: [], publishedTypes: {} }).modules[0];
  return replaceModule(c, cur, next, true, opts.ports ?? false);
}

/** Initialize the module `id`: clear its label and restore defaults, with its cables, colour and id. */
export function initializeModule(c: Chain, id: string): Chain {
  const cur = c.modules.find((m) => m.id === id);
  const kind = cur ? MODULE_KINDS.find((k) => k.type === cur.type) : undefined;
  if (!cur || !kind) return c;
  const next = kind.make(cur.id, cur.hue);
  return replaceModule(c, cur, { ...next, knobs: next.knobs.map((knob) => knob.defaultUserRange ? withChoiceRanges([knob], next.choices)[0] : knob) }, false);
}
