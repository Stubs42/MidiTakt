// The project of the rack: the Track strips and the global data (clock device, Control
// track). A single strip can be saved on its own as a template. Plain JSON; pure.

import { dropSaves, stripSaves, withSaves } from "./saves.ts";
import { addModule, addPublishRow, emptyChain, publishedNames, upgradeChain } from "./strip.ts";
import { addMidiInRow } from "../modules/midi-in/ops.ts";
import { LANES_MAX } from "../modules/turing/core.ts";
import type { SlotSettings } from "../modules/turing/core.ts";
import type { Chain, Conn, Module } from "./strip.ts";
import { checkScenes, widgetKey } from "./scenes.ts";
import type { Scenes } from "./scenes.ts";
import { fileFormat, isFormat } from "../brand.ts";

export const PROJECT_FORMAT = fileFormat("rack");
export const STRIP_FORMAT = fileFormat("strip");
// 2: what the modules keep is on each module's entry (`saved`), not on the Track; an older app refuses such a file instead of losing it
export const PROJECT_VERSION = 2;

/** One Track: its id, its name (the prefix of what it publishes) and its strip of modules. */
export interface StripData {
  /** what the engine, the scenes and the screens know the Track by: a rename or a move never changes it; a file without ids gives each Track its name */
  id: string;
  name: string;
  chain: Chain;
  /** the hue (0..359) of the name column of the Track */
  color?: number;
  /** the Track is shown as one line (its name column), without its modules */
  collapsed?: boolean;
  /** what the modules keep over a reload, by module id: in the file on each module's entry as `saved`; old files kept Faders, loops, banks and CC values on the Track */
  saves?: Record<string, unknown>;
}

export interface TuringSaved {
  lanes: number[][];
  memory: (number[][] | null)[];
  active: number;
  /** a Sequencer: the slot that plays (missing: the one `active` names) */
  playing?: number;
  /** the step locks of each lane (a Sequence); missing: none locked */
  locks?: number[][];
  /** the step locks of each slot's lanes; missing or null: none locked */
  memoryLocks?: (number[][] | null)[];
  /** the masters' own values of each slot's lanes; missing or null: the slot holds none */
  memoryMasters?: (number[] | null)[];
  /** a Sequencer: each slot's loop settings; missing or null: none */
  memorySettings?: (SlotSettings | null)[];
}

/** The bank of a Mix module and the memory slot that is selected: the mutes and solos as they sound, by voice. The memory slots themselves are the module's (`Module.memory`). */
export interface MixSaved {
  bank: { mute: boolean[]; solo: boolean[] };
  selected: number;
}

/** The colours the menu of a Track offers (hues; the name column paints them dark enough for white text). */
export const STRIP_HUES = [10, 40, 70, 110, 150, 180, 205, 230, 265, 295, 325, 350];

/** A colour for a new Track: the first of the palette no Track has, then round again. */
export function freeHue(strips: readonly StripData[]): number {
  const used = new Set(strips.map((s) => s.color));
  return STRIP_HUES.find((h) => !used.has(h)) ?? STRIP_HUES[strips.length % STRIP_HUES.length];
}

/** The names of other Tracks (not the Control track's) that a strip's inputs and knobs are connected to. */
export function busesUsed(c: Chain): string[] {
  const out = new Set<string>();
  const add = (cn: Conn) => {
    if (typeof cn !== "string" && "bus" in cn && !cn.late && !cn.bus.startsWith("control.")) out.add(cn.bus);
  };
  for (const m of c.modules) {
    for (const s of m.inputs) add(s.conn);
    for (const k of m.knobs) add(k.conn);
    for (const choice of m.choices ?? []) if (choice.conn !== undefined) add(choice.conn);
  }
  return [...out];
}

/**
 * The order rule of the Tracks: a Track sees only what the Tracks above it publish, so a Track that uses a
 * name must stay below the Track that publishes it. Null if the order is fine, else what is wrong.
 */
export function orderProblem(strips: readonly { name: string; chain: Chain }[]): string | null {
  const above = new Set<string>();
  for (const s of strips) {
    for (const bus of busesUsed(s.chain)) {
      if (above.has(bus)) continue;
      const owner = strips.find((o) => o !== s && publishedNames(o.chain).includes(bus));
      if (owner) return `${s.name} uses ${bus} of ${owner.name}, so it has to stay below ${owner.name}`;
    }
    for (const n of publishedNames(s.chain)) above.add(n);
  }
  return null;
}

/** The global data of the project: nothing at the moment (the clock and the devices belong to the modules that use them). */
export interface RackSettings {
  /** the remote devices of the project: named devices the screens play, with the engine in the server */
  remotes?: string[];
}

/** The settings as a file has them: the remote devices a list of distinct names (the rest dropped). */
function checkRackSettings(x: unknown): RackSettings {
  const r = isObject(x) && Array.isArray(x.remotes) ? [...new Set(x.remotes.filter((n): n is string => typeof n === "string" && n.trim() !== "").map((n) => n.trim()))] : [];
  return r.length > 0 ? { remotes: r } : {};
}

export interface Project {
  name: string;
  strips: StripData[];
  settings: RackSettings;
  /** the scenes of the project and the values they store for knobs and choices; none: no scene */
  scenes?: Scenes;
}

export const defaultSettings = (): RackSettings => ({});

/** A project with one empty strip. */
export function newProject(): Project {
  return { name: "Untitled", strips: [newStrip("Track 1", STRIP_HUES[0])], settings: defaultSettings() };
}

/** A new Track; `id`: the page gives a new one (`newTrackId`), a new project's first Track is known by its name. */
export function newStrip(name: string, color?: number, id = name): StripData {
  return { id, name, chain: { ...emptyChain(), track: name, published: [], publishedTypes: {} }, ...(color !== undefined ? { color } : {}) };
}

/** An id for a new Track: 6 characters of 0-9 and a-z, none the project has (`taken`). */
export function newTrackId(taken: Iterable<string>): string {
  const used = new Set(taken);
  for (;;) {
    let id = "";
    for (let i = 0; i < 6; i++) id += Math.floor(Math.random() * 36).toString(36);
    if (!used.has(id)) return id;
  }
}

/** "Track 3": the first name of that kind that no strip has yet. */
export function freeStripName(strips: readonly StripData[]): string {
  const used = new Set(strips.map((s) => s.name));
  for (let n = strips.length + 1; ; n++) if (!used.has(`Track ${n}`)) return `Track ${n}`;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** A module as it was saved, if it has the shape the strip needs; null otherwise. */
export function checkModule(m: unknown): Module | null {
  if (!isObject(m)) return null;
  if (typeof m.id !== "string" || typeof m.type !== "string" || typeof m.title !== "string" || typeof m.hue !== "number") return null;
  if (!Array.isArray(m.inputs) || !Array.isArray(m.outputs) || !Array.isArray(m.knobs)) return null;
  if (!m.inputs.every((s) => isObject(s) && typeof s.name === "string")) return null;
  if (!m.outputs.every((o) => typeof o === "string")) return null;
  if (!m.knobs.every((k) => isObject(k) && typeof k.id === "string" && typeof k.value === "number" && typeof k.min === "number" && typeof k.max === "number")) return null;
  return m as unknown as Module;
}

function checkChain(c: unknown, name: string, tickBus?: (bus: string) => string | null, playing = false): Chain | string {
  if (!isObject(c) || !Array.isArray(c.modules)) return `the strip ${name} has no modules list`;
  const modules: Module[] = [];
  for (const m of c.modules) {
    const ok = checkModule(m);
    if (!ok) return `the strip ${name} has a module that is not valid`;
    modules.push(ok);
  }
  if (new Set(modules.map((m) => m.id)).size !== modules.length) return `the strip ${name} has two modules with the same id`;
  return upgradeChain({ track: name, modules: dropSaves(modules), published: [], publishedTypes: {} }, tickBus, playing);
}

/**
 * The bus that publishes the ticks of the Clock whose tempo the bus `bus` publishes, in the strips of a file as they were saved (a saved `bpm` cable on a bus moves to
 * it): the row that publishes a module's `bpm` as `bus`, and the row of the same Track that publishes that module's `clock`. Null when there is none.
 */
function tickBusOf(strips: unknown[]): (bus: string) => string | null {
  const rows = strips.flatMap((s, si) => (isObject(s) && isObject(s.chain) && Array.isArray(s.chain.modules) ? s.chain.modules : [])
    .filter((m) => isObject(m) && m.type === "publish" && Array.isArray(m.inputs))
    .flatMap((m) => (m.inputs as unknown[]).filter(isObject).map((r) => ({ si, name: typeof r.publishAs === "string" ? r.publishAs : String(r.name), conn: r.conn }))));
  return (bus) => {
    const from = rows.find((r) => r.name === bus && isObject(r.conn) && r.conn.out === "bpm");
    if (!from || !isObject(from.conn)) return null;
    const module = from.conn.module;
    return rows.find((r) => r.si === from.si && isObject(r.conn) && r.conn.module === module && r.conn.out === "clock")?.name ?? null;
  };
}

const numbers = (v: unknown): number[] | null => (Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? v.slice(0, 128).map((x) => Math.max(0, Math.min(16383, Math.round(x as number)))) : null);

/** The loops and memory of the Turing modules, as far as they are valid (what is not is dropped: the module then starts empty). */
/** A slot's loop settings as a file has them (whole numbers in range), or null. */
function checkSettings(v: unknown): SlotSettings | null {
  const o = v as Partial<SlotSettings> | null;
  const n = (x: unknown, lo: number, hi: number): number | null => (typeof x === "number" && Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : null);
  if (!o || typeof o !== "object" || !Array.isArray(o.lanes) || o.lanes.length > LANES_MAX) return null;
  const length = n(o.length, 1, 128), from = n(o.from, 0, 128), to = n(o.to, 0, 128), play = n(o.play, 0, 1);
  if (length === null || from === null || to === null || play === null) return null;
  const lanes = o.lanes.map((l) => ({ length: n(l?.length, 0, 128) ?? 0, loop: n(l?.loop, 0, 1) ?? 0, from: n(l?.from, 0, 128) ?? 0, to: n(l?.to, 0, 128) ?? 0, mode: n(l?.mode, 0, 1) ?? 0, ...(n(l?.locks, 0, 1) !== null ? { locks: n(l?.locks, 0, 1)! } : {}) }));
  return { length, from, to, play, lengthMode: n(o.lengthMode, 0, 1) ?? 0, lanes };
}

export function checkTurings(v: unknown): Record<string, TuringSaved> {
  const out: Record<string, TuringSaved> = {};
  if (!isObject(v)) return out;
  for (const [id, t] of Object.entries(v)) {
    if (!isObject(t) || !Array.isArray(t.lanes) || !Array.isArray(t.memory)) continue;
    const lanes = t.lanes.map(numbers);
    // (up to LANES_MAX lanes: the limit was 8 here when the modules had 8, so a module with more lost its loops when a project was opened)
    if (lanes.length > LANES_MAX || lanes.some((l) => l === null)) continue;
    const lists = (m: unknown): number[][] | null => {
      if (!Array.isArray(m) || m.length > LANES_MAX) return null;
      const ls = m.map(numbers);
      return ls.some((l) => l === null) ? null : (ls as number[][]);
    };
    const memory = t.memory.slice(0, 16).map(lists);
    // the step locks and the masters: kept as far as they are valid, left out when there are none
    const flags = (l: number[][] | null): number[][] | null => (l ? l.map((x) => x.map((v) => (v > 0 ? 1 : 0))) : null);
    const locks = flags(lists(t.locks));
    const memoryLocks = Array.isArray(t.memoryLocks) ? t.memoryLocks.slice(0, 16).map((m) => flags(lists(m))) : undefined;
    const memoryMasters = Array.isArray(t.memoryMasters) ? t.memoryMasters.slice(0, 16).map((m) => (Array.isArray(m) && m.length <= LANES_MAX ? numbers(m) : null)) : undefined;
    const memorySettings = Array.isArray(t.memorySettings) ? t.memorySettings.slice(0, 16).map(checkSettings) : undefined;
    out[id] = { lanes: lanes as number[][], memory, active: typeof t.active === "number" ? Math.max(0, Math.min(15, Math.round(t.active))) : 0,
      ...(locks ? { locks } : {}), ...(memoryLocks ? { memoryLocks } : {}), ...(memoryMasters ? { memoryMasters } : {}), ...(memorySettings ? { memorySettings } : {}) };
  }
  return out;
}

/** The bank and the selected slot of the Mix modules, as far as they are valid (what is not is dropped: the module then starts with its bank empty). */
export function checkMixes(v: unknown): Record<string, MixSaved> {
  const out: Record<string, MixSaved> = {};
  if (!isObject(v)) return out;
  const flags = (x: unknown): boolean[] | null => (Array.isArray(x) && x.every((b) => typeof b === "boolean") ? x.slice(0, 256).map((b) => b === true) : null);
  for (const [id, m] of Object.entries(v)) {
    if (!isObject(m) || !isObject(m.bank)) continue;
    const mute = flags(m.bank.mute);
    const solo = flags(m.bank.solo);
    if (mute === null || solo === null) continue;
    out[id] = { bank: { mute, solo }, selected: typeof m.selected === "number" ? Math.max(0, Math.min(15, Math.round(m.selected))) : 0 };
  }
  return out;
}

/** The controller values of a Track, as far as they are valid (a number 0..127 under a controller number 0..127); the rest is dropped. */
export function checkCcs(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObject(v)) return out;
  for (const [n, x] of Object.entries(v)) if (/^\d+$/.test(n) && Number(n) <= 127 && typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 127) out[String(Number(n))] = x;
  return out;
}

export function checkStrip(s: unknown, tickBus?: (bus: string) => string | null, playing = false): StripData | string {
  if (!isObject(s) || typeof s.name !== "string" || s.name.trim() === "") return "a strip has no name";
  const chain = checkChain(s.chain, s.name, tickBus, playing);
  if (typeof chain === "string") return chain;
  const color = typeof s.color === "number" && s.color >= 0 && s.color < 360 ? s.color : undefined;
  // what the modules keep: each module's `saved` (checked against the module as the chain has it now), and the fields old files kept on the Track
  const raw = new Map((isObject(s.chain) && Array.isArray(s.chain.modules) ? s.chain.modules : []).filter(isObject).map((m) => [m.id, m.saved]));
  const saves = stripSaves({ chain: { modules: chain.modules.map((m) => ({ ...m, saved: raw.get(m.id) })) }, faders: s.faders, turings: s.turings, mixes: s.mixes, ccs: s.ccs });
  return { id: typeof s.id === "string" && s.id !== "" ? s.id : s.name, name: s.name, chain, ...(color !== undefined ? { color } : {}), ...(s.collapsed === true ? { collapsed: true } : {}), ...(Object.keys(saves).length > 0 ? { saves } : {}) };
}

export function serializeProject(p: Project): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, name: p.name, settings: p.settings, ...(p.scenes && p.scenes.scenes.length > 0 ? { scenes: p.scenes } : {}), strips: p.strips.map((s) => ({ id: s.id, name: s.name, color: s.color, ...(s.collapsed ? { collapsed: true } : {}), chain: { modules: withSaves(s.chain.modules, s.saves) } })) }, null, 1);
}

/** Read a project file: the project, or the reason it cannot be read. `playing`: the text is the project that plays now (the server's, given to a screen): the run of a Clock stays as it is. */
export function parseProject(text: string, opts: { playing?: boolean } = {}): Project | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "this file is not JSON";
  }
  if (!isObject(data) || !isFormat(data.format, "rack")) return "this file is not a project of this app";
  if (typeof data.version !== "number" || data.version > PROJECT_VERSION) return "this project was saved by a newer version of the app";
  if (!Array.isArray(data.strips)) return "the project has no strips";
  const strips: StripData[] = [];
  const tickBus = tickBusOf(data.strips);
  for (const s of data.strips) {
    const ok = checkStrip(s, tickBus, opts.playing);
    if (typeof ok === "string") return ok;
    strips.push(ok);
  }
  if (new Set(strips.map((s) => s.name)).size !== strips.length) return "two strips have the same name";
  if (new Set(strips.map((s) => s.id)).size !== strips.length) return "two strips have the same id";
  const scenes = keepSceneOptions(checkScenes(data.scenes), data.strips, strips);
  return {
    name: typeof data.name === "string" && data.name.trim() !== "" ? data.name : "Untitled",
    strips,
    settings: checkRackSettings(data.settings),
    ...(scenes.scenes.length > 0 ? { scenes } : {}),
  };
}

/**
 * A choice whose options changed since the project was saved keeps its option by name (as `upgradeChain` does for the module): the values the scenes hold for it too (`cue at` sync 2
 * stays sync 2 after `steps` came before it).
 */
function keepSceneOptions(scenes: Scenes, saved: unknown[], strips: StripData[]): Scenes {
  const moves = new Map<string, (v: number) => number>();
  saved.forEach((raw, k) => {
    const strip = strips[k];
    const mods = isObject(raw) && isObject(raw.chain) && Array.isArray(raw.chain.modules) ? raw.chain.modules : [];
    for (const m of mods) {
      if (!isObject(m) || !Array.isArray(m.choices)) continue;
      const now = strip?.chain.modules.find((x) => x.id === m.id);
      for (const e of m.choices) {
        if (!isObject(e) || !Array.isArray(e.options) || typeof e.id !== "string" || e.id === "device") continue;
        const x = now?.choices?.find((c) => c.id === e.id);
        if (!x || x.options.length === e.options.length) continue;
        const old = e.options as unknown[];
        moves.set(widgetKey(strip.id, String(m.id), "choice", e.id), (v) => { const i = x.options.indexOf(String(old[v])); return i >= 0 ? i : v; });
      }
    }
  });
  if (moves.size === 0) return scenes;
  return { ...scenes, scenes: scenes.scenes.map((sc) => ({ ...sc, values: Object.fromEntries(Object.entries(sc.values).map(([key, v]) => [key, moves.get(key)?.(v) ?? v])) })) };
}

export function serializeStrip(s: StripData): string {
  // a Track as a file: its modules (each with what it keeps) and its colour
  return JSON.stringify({ format: STRIP_FORMAT, version: PROJECT_VERSION, name: s.name, color: s.color, chain: { modules: withSaves(s.chain.modules, s.saves) } }, null, 1);
}

/** Read a strip template: the strip, or the reason it cannot be read. */
export function parseStrip(text: string): StripData | string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "this file is not JSON";
  }
  if (!isObject(data) || !isFormat(data.format, "strip")) return "this file is not a strip of this app";
  if (typeof data.version !== "number" || data.version > PROJECT_VERSION) return "this strip was saved by a newer version of the app";
  return checkStrip({ name: data.name, chain: data.chain, color: data.color, faders: data.faders, turings: data.turings, mixes: data.mixes, ccs: data.ccs });
}
