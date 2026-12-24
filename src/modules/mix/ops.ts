import { savedKnobSettings } from "../helpers.ts";
// mix: the channels and the memory of the module (pure functions on the strip). A channel is a voice of the five lists and keeps its voice index for its whole life:
// `addVoice` takes the lowest free index (or one past the high-water mark), `removeVoice` frees it and leaves every list as long as it was, and `moveVoice` changes the order of the
// columns only (`tables.order`), never an index. The memory slots are `Module.memory`, as the ones of Progress: `tables.mute`, `tables.solo`, `tables.levels` and `tables.pans`, by
// voice. A channel may wear a colour of its own (`tables.hue`, by voice; -1 is none and the module's own), and the head, its rail and its two buttons take shades of it.

import { mapModule, withUserRange } from "../../ui/chain.ts";
import { copyMemorySlot } from "../memslot.ts";
import type { MemorySlot } from "../types.ts";
import type { Chain, InSlot, Knob, Module } from "../types.ts";
import { MIX_LEVEL_DEF, MIX_LEVEL_MAX, MIX_PAN_DEF, MIX_PAN_MAX, MIX_SLOTS, slotData, slotIsDefault } from "./core.ts";
import type { MixBank, MixSlotData } from "./core.ts";

/** The longest name of a channel. */
export const MIX_NAME_MAX = 10;

/**
 * The `volume` toggle of the memory: on, a store and a load include the fader and the pan of each channel; off, they are not touched at all (a slot keeps the faders it held, a load
 * leaves the hand where it is, and the rails draw no ghost of a slot either).
 */
export const volumeOn = (m: Module): boolean => (m.choices?.find((x) => x.id === "volume")?.value ?? 0) === 1;

const VOICE_SLOT = /^(?:mute|solo) (\d+)$/;
const FADER_KNOB = /^(level|pan) (\d+)$/;

/** The slots the channels add (per voice), in the order they stand in the module. */
export const isVoiceSlot = (name: string): boolean => VOICE_SLOT.test(name);

const muteSlot = (voice: number, name: string): InSlot => ({
  name: `mute ${voice + 1}`, type: "event", conn: "none", button: true, ...(name.trim() !== "" ? { alias: `${name} mute` } : {}),
});
const soloSlot = (voice: number, name: string): InSlot => ({
  name: `solo ${voice + 1}`, type: "event", conn: "none", button: true, ...(name.trim() !== "" ? { alias: `${name} solo` } : {}),
});
/** The fader of a channel: a knob 0 .. 127, not in the layout (its place is the rail of the column). */
export const levelKnob = (voice: number): Knob => ({ id: `level ${voice + 1}`, label: "level", min: 0, max: MIX_LEVEL_MAX, def: MIX_LEVEL_DEF, value: MIX_LEVEL_DEF, connectable: true, conn: "none", locks: 0 });
/** The pan of a channel: a knob 0 .. 127, 64 in the middle, not in the layout (its place is the fader under the button row). */
export const panKnob = (voice: number): Knob => ({ id: `pan ${voice + 1}`, label: "pan", min: 0, max: MIX_PAN_MAX, def: MIX_PAN_DEF, value: MIX_PAN_DEF, connectable: true, conn: "none", locks: 0 });


/** The places of the columns on screen (display place → voice index). */
export const orderOf = (m: Module): number[] => (m.tables?.order ?? []).slice();

/** How many voices the four lists have: the highest index ever used plus one, never less than one channel. */
export const voiceCountOf = (m: Module): number => Math.max(1, Math.round(m.tables?.count?.[0] ?? Math.max(1, orderOf(m).length)));

/**
 * Which channel stands at each voice (`tables.chan`, by voice; -1: none): a number of its own that stays with the channel when its voice index is set (`setMixVoice`), so the runtime
 * moves the channel's mute and solo as they sound along. An older module has none: each channel is its index.
 */
export function chansOf(m: Module): number[] {
  const n = voiceCountOf(m);
  const shown = new Set(orderOf(m));
  const kept = m.tables?.chan;
  return Array.from({ length: n }, (_x, v) => (!shown.has(v) ? -1 : typeof kept?.[v] === "number" && kept[v] >= 0 ? Math.round(kept[v]) : v));
}

/** The highest voice a channel can be set to: 16 voices. */
export const MIX_VOICES_MAX = 16;

/** The voice indices no column shows (the indices from 0 to the high-water mark that `order` does not hold). */
export function freeVoices(m: Module): number[] {
  const used = new Set(orderOf(m));
  return Array.from({ length: voiceCountOf(m) }, (_x, i) => i).filter((i) => !used.has(i));
}

/** The name of a channel (what its two buttons show). */
export const nameOfVoice = (m: Module, voice: number): string => m.names?.[voice] ?? "";

/** The fader of a channel now (a knob; 100 while a voice has none). */
export const levelOf = (m: Module, voice: number): number => m.knobs.find((k) => k.id === `level ${voice + 1}`)?.value ?? MIX_LEVEL_DEF;

/** The pan of a channel now (a knob; 64 — the centre — while a voice has none). */
export const panOf = (m: Module, voice: number): number => m.knobs.find((k) => k.id === `pan ${voice + 1}`)?.value ?? MIX_PAN_DEF;

/** The colour a channel wears (a hue 0 .. 359; -1: none, the colour of the module). */
export const hueOf = (m: Module, voice: number): number => {
  const h = m.tables?.hue?.[voice];
  return typeof h === "number" && h >= 0 ? Math.round(h) % 360 : -1;
};

/** An unstored slot plays the initialized settings for every voice. */
export function slotOf(m: Module, slot: number): MixSlotData {
  return readSlot(m.memory?.[slot], voiceCountOf(m));
}

function readSlot(slot: MemorySlot | null | undefined, voices: number): MixSlotData {
  const tables = slot?.tables;
  return slotData(tables?.mute ?? [], tables?.solo ?? [], tables?.levels ?? [], tables?.pans ?? [], voices);
}

export const slotFilled = (m: Module, slot: number): boolean => m.memory?.[slot] != null;

/** The module with its own arrays of voices as they are now (missing tables of an older project are made). */
function withTables(m: Module): Module {
  const order = orderOf(m);
  const count = voiceCountOf(m);
  return { ...m, tables: { ...(m.tables ?? {}), order, count: [count], hue: withHues(m, count) } };
}

/** The colours of the voices (the array follows the voices; -1 is none). */
function withHues(m: Module, n: number): number[] {
  return Array.from({ length: n }, (_x, i) => {
    const h = m.tables?.hue?.[i];
    return typeof h === "number" && h >= 0 ? Math.round(h) % 360 : -1;
  });
}

/** The names of the voices (the array follows the voices). */
function withNames(m: Module, n: number): string[] {
  return Array.from({ length: n }, (_x, i) => m.names?.[i] ?? "");
}

/** The two buttons of each shown voice, in voice order (the cables the user made stay). */
function voiceOrderSlots(m: Module, voices: readonly number[], names: readonly string[]): InSlot[] {
  return voices.flatMap((v) => {
    const want = [muteSlot(v, names[v] ?? ""), soloSlot(v, names[v] ?? "")];
    return want.map((s) => m.inputs.find((x) => x.name === s.name) ?? s);
  });
}

/** The fader and the pan of each shown voice, in voice order (the value and the cable the user made stay). */
function voiceOrderKnobs(m: Module, voices: readonly number[]): Knob[] {
  return voices.flatMap((v) => [
    m.knobs.find((k) => k.id === `level ${v + 1}`) ?? levelKnob(v),
    m.knobs.find((k) => k.id === `pan ${v + 1}`) ?? panKnob(v),
  ]);
}

/** The memory slots of the module (16, the slots that are not there are empty). */
const memoryOf = (m: Module): (MemorySlot | null)[] => Array.from({ length: MIX_SLOTS }, (_x, s) => m.memory?.[s] ?? null);

/**
 * Add a channel: it takes the lowest free voice index, else one past the high-water mark, and stands at the end of the display (its number says where it is in the lists). It has
 * the default level (100), the centre for its pan (64), no colour and no name (a reused index starts from the defaults).
 */
export function addVoice(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id && x.type === "mix");
  if (!m) return c;
  const free = freeVoices(m);
  const voice = free.length > 0 ? free[0] : voiceCountOf(m);
  return mapModule(c, id, (x) => {
    const base = withTables(x);
    const order = [...orderOf(base), voice];
    const count = Math.max(voiceCountOf(base), voice + 1);
    const names = withNames(base, count);
    const hue = withHues(base, count);
    hue[voice] = -1;
    const chan = Array.from({ length: count }, (_x, v) => chansOf(base)[v] ?? -1);
    chan[voice] = Math.max(count - 1, ...chan) + 1;
    const sorted = [...order].sort((a, b) => a - b);
    return {
      ...base, names,
      inputs: [...base.inputs.filter((s) => !isVoiceSlot(s.name)), ...voiceOrderSlots(base, sorted, names)],
      knobs: [...base.knobs.filter((k) => !FADER_KNOB.test(k.id)), ...voiceOrderKnobs(base, sorted)],
      tables: { ...(base.tables ?? {}), order, count: [count], hue, chan },
    };
  });
}

/** Remove a channel: its index is freed (the lists stay as long as they were) and its own things go with it — the two buttons, the fader, the pan, the colour and the name. The last
 * channel stays. */
export function removeVoice(c: Chain, id: string, voice: number): Chain {
  const m = c.modules.find((x) => x.id === id && x.type === "mix");
  const order = m ? orderOf(m) : [];
  if (!m || order.length <= 1 || !order.includes(voice)) return c;
  return mapModule(c, id, (x) => {
    const base = withTables(x);
    const kept = orderOf(base).filter((v) => v !== voice);
    const count = Math.max(1, voiceCountOf(base));
    const names = withNames(base, count);
    names[voice] = "";
    const hue = withHues(base, count);
    hue[voice] = -1;
    const chan = chansOf(base);
    chan[voice] = -1;
    const sorted = [...kept].sort((a, b) => a - b);
    return {
      ...base, names,
      inputs: [...base.inputs.filter((s) => !isVoiceSlot(s.name)), ...voiceOrderSlots(base, sorted, names)],
      knobs: [...base.knobs.filter((k) => !FADER_KNOB.test(k.id)), ...voiceOrderKnobs(base, sorted)],
      tables: { ...(base.tables ?? {}), order: kept, count: [count], hue, chan },
    };
  });
}

/**
 * Set the voice index of a channel (as a Sequencer lane's voice): voice `from` becomes voice `to` (0 based, below 16), its column stays where it stands. It takes along
 * its two buttons and their cables, its fader and its pan (values, cables), its name, its colour and what each memory slot holds for it; the runtime moves its mute and solo as they
 * sound (`tables.chan`). An index another channel holds is swapped with it; a free one leaves a gap at `from` (the lists keep their length).
 */
export function setMixVoice(c: Chain, id: string, from: number, to: number): Chain {
  const m = c.modules.find((x) => x.id === id && x.type === "mix");
  if (!m || from === to || !Number.isInteger(to) || to < 0 || to >= MIX_VOICES_MAX || !orderOf(m).includes(from)) return c;
  const swap = (v: number): number => (v === from ? to : v === to ? from : v);
  return mapModule(c, id, (x) => {
    const base = withTables(x);
    const count = Math.max(voiceCountOf(base), to + 1);
    const order = orderOf(base).map(swap);
    const moved = <T,>(list: readonly T[]): T[] => { const out = list.slice(); [out[from], out[to]] = [list[to], list[from]]; return out; };
    const names = moved(withNames(base, count));
    const hue = moved(withHues(base, count));
    const chans = chansOf(base);
    const chan = moved(Array.from({ length: count }, (_x, v) => chans[v] ?? -1));
    // the buttons and the knobs of the two voices change their numbers (a button keeps its cable, its alias follows the name)
    const renamed = (name: string): string => name.replace(/^(mute|solo|level|pan) (\d+)$/, (_all, w: string, n: string) => `${w} ${swap(Number(n) - 1) + 1}`);
    const inputs = base.inputs.map((s) => (isVoiceSlot(s.name) ? { ...s, name: renamed(s.name) } : s)).map((s) => {
      const v = /^(mute|solo) (\d+)$/.exec(s.name);
      if (!v) return s;
      const fresh = (v[1] === "mute" ? muteSlot : soloSlot)(Number(v[2]) - 1, names[Number(v[2]) - 1] ?? "");
      const { alias: _a, ...rest } = s;
      return { ...rest, ...(fresh.alias ? { alias: fresh.alias } : {}) };
    });
    const knobs = base.knobs.map((k) => (FADER_KNOB.test(k.id) ? { ...k, id: renamed(k.id) } : k));
    const sorted = [...order].sort((a, b) => a - b);
    const next = { ...base, inputs, knobs };
    // what each memory slot holds for the two voices (a slot shorter than the voices holds the defaults past its end)
    const memory = memoryOf(base).map((slot) => {
      if (!slot) return slot;
      const data = readSlot(slot, count);
      const t: Record<string, number[]> = { ...(slot.tables ?? {}), mute: moved(data.mute.map((b) => (b ? 1 : 0))), solo: moved(data.solo.map((b) => (b ? 1 : 0))) };
      if (slot.tables?.levels) t.levels = moved(data.levels);
      if (slot.tables?.pans) t.pans = moved(data.pans);
      return { ...slot, tables: t };
    });
    return {
      ...next, names, memory,
      inputs: [...next.inputs.filter((s) => !isVoiceSlot(s.name)), ...voiceOrderSlots(next, sorted, names)],
      knobs: [...next.knobs.filter((k) => !FADER_KNOB.test(k.id)), ...voiceOrderKnobs(next, sorted)],
      tables: { ...(base.tables ?? {}), order, count: [count], hue, chan },
    };
  });
}

/** Move a column to another place in the display: `tables.order` only, so no output index changes. */
export function moveVoice(c: Chain, id: string, from: number, to: number): Chain {
  const m = c.modules.find((x) => x.id === id && x.type === "mix");
  const order = m ? orderOf(m) : [];
  if (!m || from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return c;
  const next = [...order];
  const [voice] = next.splice(from, 1);
  next.splice(to, 0, voice);
  return mapModule(c, id, (x) => ({ ...x, tables: { ...(x.tables ?? {}), order: next, count: [voiceCountOf(x)] } }));
}

/** Name a channel (up to ten characters): its two buttons say `<name> mute` and `<name> solo` in their menus and tooltips. */
export function renameVoice(c: Chain, id: string, voice: number, text: string): Chain {
  return mapModule(c, id, (m) => {
    const names = withNames(m, voiceCountOf(m));
    names[voice] = text.trim().slice(0, MIX_NAME_MAX);
    return { ...m, names, inputs: m.inputs.map((s) => (s.name === `mute ${voice + 1}` ? muteSlot(voice, names[voice]) : s.name === `solo ${voice + 1}` ? soloSlot(voice, names[voice]) : s)) };
  });
}

/**
 * Store a channel set into a memory slot: **the mute and the solo of each channel**, and — while the `volume` toggle is on — **its level and its pan** as well. With `volume` off the
 * faders of the slot are left as they were (a slot that never held any keeps holding none), so a store after a load of a bank keeps the faders that load brought.
 */
export function storeSlot(c: Chain, id: string, slot: number, bank: MixBank, levels: readonly number[], pans: readonly number[], withVolume = false): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MIX_SLOTS) return c;
  return mapModule(c, id, (m) => {
    const voices = voiceCountOf(m);
    const tables: Record<string, number[]> = {
      mute: Array.from({ length: voices }, (_x, i) => (bank.mute[i] ? 1 : 0)),
      solo: Array.from({ length: voices }, (_x, i) => (bank.solo[i] ? 1 : 0)),
    };
    if (withVolume) {
      tables.levels = Array.from({ length: voices }, (_x, i) => Math.max(0, Math.min(MIX_LEVEL_MAX, Math.round(levels[i] ?? MIX_LEVEL_DEF))));
      tables.pans = Array.from({ length: voices }, (_x, i) => Math.max(0, Math.min(MIX_PAN_MAX, Math.round(pans[i] ?? MIX_PAN_DEF))));
    } else {
      // (the faders and the pans the slot holds stay: a store of the buttons alone does not throw them away)
      const was = m.memory?.[slot]?.tables ?? {};
      if (was.levels) tables.levels = was.levels.slice();
      if (was.pans) tables.pans = was.pans.slice();
    }
    const data: MemorySlot = { knobs: {}, choices: {}, tables };
    const memory = memoryOf(m);
    memory[slot] = slotIsDefault(readSlot(data, voices)) ? null : data;
    return { ...m, memory };
  });
}

/** `copy slot`: what memory slot `slot` of the Mix holds (a copy of its own), or null for a slot that holds the initialized bank. */
export function copyMixSlot(m: Module, slot: number): MemorySlot | null {
  return copyMemorySlot(m, slot);
}

/** `paste slot`: a copied slot into memory slot `slot` of the Mix `id` (another Mix's too); a copied empty slot empties it. */
export function pasteMixSlot(c: Chain, id: string, slot: number, copied: MemorySlot | null): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MIX_SLOTS) return c;
  const m = c.modules.find((module) => module.id === id && module.type === "mix");
  if (!m) return c;
  const memory = memoryOf(m);
  memory[slot] = copied && !slotIsDefault(readSlot(copied, voiceCountOf(m))) ? JSON.parse(JSON.stringify(copied)) as MemorySlot : null;
  return mapModule(c, id, (module) => ({ ...module, memory }));
}

/** Reset a memory slot to the initialized bank without changing the live controls. */
export function clearSlot(c: Chain, id: string, slot: number): Chain {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MIX_SLOTS) return c;
  const m = c.modules.find((module) => module.id === id && module.type === "mix");
  if (!m || !slotFilled(m, slot)) return c;
  const memory = memoryOf(m);
  memory[slot] = null;
  return mapModule(c, id, (module) => ({ ...module, memory }));
}

/**
 * The level of each voice now (**by voice**, as the memory slots and the `volumes` list have them): what a store keeps while `volume` is on. The order of the columns on screen is
 * the display's alone, so it does not come into it.
 */
export const levelsOf = (m: Module): number[] => Array.from({ length: voiceCountOf(m) }, (_x, v) => levelOf(m, v));

/** The pan of each voice now, by voice (what a store keeps, and what goes out on `pans`). */
export const pansOf = (m: Module): number[] => Array.from({ length: voiceCountOf(m) }, (_x, v) => panOf(m, v));

/** Give a channel a colour: a hue (0 .. 359), or -1 for none (it wears the colour of the module). */
export function setVoiceHue(c: Chain, id: string, voice: number, hue: number): Chain {
  return mapModule(c, id, (m) => {
    const hueNow = withHues(m, voiceCountOf(m));
    if (voice < 0 || voice >= hueNow.length) return m;
    hueNow[voice] = hue < 0 ? -1 : Math.round(hue) % 360;
    return { ...m, tables: { ...(m.tables ?? {}), hue: hueNow } };
  });
}

/**
 * A module brought up to date (an older project, or a preset): the fixed ports and the `sync` knob come from the template with the user's cables and values, the channels from
 * `tables.order` (one button pair, one fader and one pan for each shown voice), and the names, the colours, the memory slots and the choices (hold, on slot change) are kept.
 */
export function upgradeMix(saved: Module, template: Module): Module {
  const base = withTables({ ...saved, names: saved.names ?? template.names, memory: saved.memory ?? template.memory });
  const voices = orderOf(base);
  const count = voiceCountOf(base);
  const names = withNames(base, count);
  const sorted = [...voices].sort((a, b) => a - b);
  const fixed = template.inputs.filter((s) => !isVoiceSlot(s.name)).map((s) => {
    const e = saved.inputs.find((x) => x.name === s.name);
    return e ? { ...s, conn: e.conn, ...(e.alias ? { alias: e.alias } : {}), ...(e.bus !== undefined ? { bus: e.bus } : {}), ...(e.scaling ? { scaling: e.scaling } : {}) } : s;
  });
  const sync = template.knobs.find((k) => k.id === "sync") ?? template.knobs[0];
  const wasSync = saved.knobs.find((k) => k.id === "sync");
  // the choices the module has now, with the values it was saved with (a choice it had and has no more goes; `hold`, `volume` and `on slot change` keep what they stood at)
  const choices = template.choices?.map((x) => {
    const was = saved.choices?.find((y) => y.id === x.id);
    return was ? { ...x, value: Math.max(0, Math.min(x.options.length - 1, Math.round(was.value))) } : x;
  });
  return {
    ...template,
    ...(saved.hideIns ? { hideIns: true } : {}),
    ...(choices ? { choices } : {}),
    names,
    // Older saves could store the default bank as a filled slot.
    memory: memoryOf(base).map((slot) => slot && !slotIsDefault(readSlot(slot, count)) ? slot : null),
    tables: { ...(base.tables ?? {}), order: voices, count: [count] },
    inputs: [...fixed, ...voiceOrderSlots(base, sorted, names)],
    knobs: [wasSync ? withUserRange({ ...sync, ...savedKnobSettings(wasSync), userRange: wasSync.userRange, value: wasSync.value, conn: wasSync.conn, locks: wasSync.locks, scale: wasSync.scale, listMode: wasSync.listMode }, sync.min, sync.max) : sync, ...voiceOrderKnobs(base, sorted)],
  };
}


