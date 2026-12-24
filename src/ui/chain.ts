// The core of the module strip's model: what needs no code of any module. (The functions that look modules up in the
// registry are in strip.ts, which re-exports all of this.)
//
// Model of the module strip (prototype of the Track chain, see the design dialogue of 2026-11):
// modules left to right, named input and output slots that connect automatically to the nearest
// provider on the left, knobs that can take a source, buses published by Tracks above. Pure.
//
// Rules:
//   - an input slot is *auto* (the nearest module to its left that has an output of the same name),
//     *pinned* to one module output, bound to a published *bus* name, or *none* (disconnected);
//   - a module that outputs a name replaces that name for everything to its right, modules to its
//     left still see the original;
//   - a knob has a value and, if connectable, an optional source: any output on its left or a bus.

import { duplicateOutputName, hasLaneOutputs, laneInputName, laneOutputName } from "../modules/turing/output-names.ts";
import { snapKnob } from "./knob-display.ts";
import { SIGNAL_MAX, fraction, from7 } from "../platform/signal.ts";
import type { Signal } from "../platform/signal.ts";
import { handleOf } from "../engine/stream.ts";
import type { Handle } from "../engine/stream.ts";
import { noteName } from "./edit.ts";
import { notConnected } from "../modules/helpers.ts";
import { LIST_MODES, typeOfName } from "../modules/types.ts";
import type { Chain, Choice, Conn, InSlot, Knob, Module, Provider, SlotType } from "../modules/types.ts";
import type { LiveContext } from "../platform/live.ts";

// the types are part of this file's interface as before
export * from "../modules/types.ts";


/**
 * The scale of a knob's input, a signed fraction of the knob's range, -1 .. 1: 0 switches
 * the input off, to the right of 0 the input is unipolar (0 adds nothing, full adds `scale` of the
 * range), to the left it is bipolar (the centre of the input adds nothing, the ends add and subtract
 * `-scale` of the range). A newly connected knob starts at DEFAULT_SCALE.
 */
export const DEFAULT_SCALE = 0;

/**
 * How the cable of a knob is read: as a fraction of its range (a level, an LFO into a cutoff), as a number in its unit (a seed, a result of a Math module: the 14 bits), or
 * (`seven`) as the 7 bit value it carries, as it is (a Knobs knob, a controller, a lane in 7 bit: 16 is 16 /16 of a Repeat; a value is taken as it is when nothing forces a scaling).
 */
export type CableRead = "fraction" | "number" | "seven";
/** the cable is a number (14 or 7 bit), not a share of the range */
const asNumber = (read: CableRead): boolean => read !== "fraction";

/** What the value of a knob is worked out from: its range and how its cable is read and combined (a Knob, or a plain object in a test). */
export type KnobLike = { min: number; max: number; limits?: Knob["limits"]; input?: Knob["input"]; list?: Knob["list"]; listMode?: number; format?: Knob["format"]; displayRange?: Knob["displayRange"]; snap?: boolean };

export const readOf = (k: KnobLike): CableRead => k.input?.read ?? "fraction";

const modeIn = (m: number): number => Math.max(0, Math.min(LIST_MODES.length - 1, Math.round(m)));

/**
 * The mode of a knob (an index of LIST_MODES): of its list input when it has one (its own cable is then added as usual), else of its cable (offset unless the
 * module or the user says otherwise).
 */
export const modeOf = (k: KnobLike): number => (k.list ? modeIn(k.listMode ?? k.list.mode) : modeIn(k.listMode ?? k.input?.mode ?? 1));
const cableModeOf = (k: KnobLike): number => (k.list ? 1 : modeOf(k));

/** The middle of the range of a knob: where a bipolar knob (the mode `relative`) changes nothing. */
export const listCentre = (k: KnobLike): number => Math.ceil((k.min + k.max) / 2);

/**
 * A value `w` (in the unit of the knob) and the knob at `value`, combined by a mode: ignore (`w` alone), offset (`w` and what the knob is above its lowest value), attenuate
 * (the knob a share of `w`), relative (the knob around its middle), center (`w` a bipolar swing around the knob). Inside the range; a number (`read` "number") is a whole number.
 */
export function combine(k: KnobLike, mode: number, w: number, value: number, read: CableRead = "number"): number {
  const range = k.max - k.min;
  const full = read === "number" ? SIGNAL_MAX : read === "seven" ? 127 : Math.max(1, range);
  const out = mode === 1 ? w + (value - k.min) : mode === 2 ? (w * value) / Math.max(1, k.max) : mode === 3 ? w + (value - listCentre(k)) : mode === 4 ? value + ((w - (asNumber(read) ? 0 : k.min)) / full - 0.5) * range : w;
  // what a cable makes of the knob may go past a range of its own, up to the limits of the module
  const [lo, hi] = k.limits ?? [k.min, k.max];
  const v = Math.max(lo, Math.min(hi, out));
  return snapKnob(k, asNumber(read) ? Math.round(v) : v);
}

/** One voice of a list (a number) and the knob at `value`, by the mode. */
export const combineVoice = (k: KnobLike, mode: number, v: number, value: number): number => combine(k, mode, v, value, "number");

/**
 * What a knob comes to with its cable: the one rule for every knob and number field. The cable (`norm`, 0..1 of its 14 bit range) is read as a fraction of the range of the knob
 * (a 0..127 knob reads the high 7 bits: a controller of 100 is 100) or as a number in its unit; the input scale multiplies it (right of 0) or swings it around its middle (left of 0: bipolar,
 * the middle of the input adds nothing, -100 % swings the whole range up and down); the mode combines it with the knob's own value, or the lock of the step, `base`.
 */
export function knobOut(k: KnobLike, base: number, norm: number | null | undefined, scale: number): number {
  if (norm === undefined || norm === null || scale === 0) return snapKnob(k, Math.max(k.min, Math.min(k.max, base)));
  const read = readOf(k);
  const range = k.max - k.min;
  const n = Math.max(0, Math.min(1, norm));
  const u = read === "number" ? n * SIGNAL_MAX : read === "seven" ? Math.round(n * SIGNAL_MAX) >> 7 : (range === 127 ? (Math.round(n * SIGNAL_MAX) >> 7) / 127 : n) * range;
  const full = read === "number" ? SIGNAL_MAX : read === "seven" ? 127 : range;
  const s = scale > 0 ? u * scale : (u - full / 2) * -2 * scale;
  return combine(k, cableModeOf(k), (asNumber(read) ? 0 : k.min) + s, base, read);
}

/** The input scale of a knob: what it was set to, else 100 % for a number and for a value a module makes (a Random's value drives the knob in full), DEFAULT_SCALE for a controller. */
export const inputScaleOf = (k: KnobLike & { scale?: number }, fromModule: boolean): number => k.scale ?? (asNumber(readOf(k)) || fromModule ? 1 : DEFAULT_SCALE);

/**
 * The value of a knob at one instant. `lock` is the parameter lock of the current step, if any: it
 * replaces the knob's own value as the base, and the input works on that base as usual.
 */
export function knobValue(k: KnobLike & { value: number; scale?: number }, input?: Signal | null, lock?: number | null): number {
  return Math.round(knobOut(k, lock ?? k.value, fraction(input), k.scale ?? DEFAULT_SCALE));
}

/** Set the scale of a knob's input (clamped to -1 .. 1, in steps of one percent). */
export function setScale(c: Chain, id: string, knob: string, scale: number): Chain {
  const v = Math.round(Math.max(-1, Math.min(1, scale)) * 100) / 100;
  return mapModule(c, id, (m) => ({ ...m, knobs: m.knobs.map((k) => (k.id === knob ? { ...k, scale: v } : k)) }));
}

export const hueOf = (index: number): number => (200 + index * 47) % 360;
export const colourOf = (hue: number, l = 55): string => `hsl(${hue} 65% ${l}%)`;

export const indexOf = (c: Chain, id: string): number => c.modules.findIndex((m) => m.id === id);

/** Outputs a module at `index` may connect to: every module on its left, nearest first. */
/** The name an input slot shows and `auto` looks for: the one the user gave it, or its own. */
/** The name an input slot shows and `auto` looks for: the one the user gave it, else (with its module) the one its lane gives it, else its own. */
export const slotName = (s: Pick<InSlot, "name" | "alias">, m?: Module): string => s.alias ?? (m && laneInputName(m, s.name)) ?? s.name;
/** The name an output of a module shows and `auto` finds it by: the one the user gave it, or its own. */
export const outName = (m: Module, out: string): string => hasLaneOutputs(m) ? laneOutputName(m, out) : m.outAlias?.[out] ?? out;

export function candidates(c: Chain, index: number, name?: string): Provider[] {
  const out: Provider[] = [];
  for (let i = index - 1; i >= 0; i--) {
    for (const o of c.modules[i].outputs) {
      if (name !== undefined && outName(c.modules[i], o) !== name) continue;
      out.push({ module: c.modules[i].id, out: o });
    }
  }
  return out;
}

const busProvider = (name: string, late = false): Provider => ({
  module: null, out: name, bus: name, ...(late ? { late: true } : {}),
});

/** The Publish row of this Track with the name (the late one first: a name may be published once each way), or with `lateOnly` only a late one. */
function localPublisher(c: Chain, name: string, lateOnly = false) {
  const rows = c.modules.flatMap((m, at) => (m.type === "publish" ? m.inputs.filter((slot) => (slot.publishAs ?? slot.name) === name).map((slot) => ({ at, slot })) : []));
  return rows.find((r) => r.slot.publishLate) ?? (lateOnly ? null : rows[0] ?? null);
}

export function busCandidates(c: Chain, index = c.modules.length): Provider[] {
  // (a name published above both ways is offered once on time)
  const forward = [...new Set(c.published)].map((name) => busProvider(name));
  const backward = c.modules.slice(index + 1).flatMap((m) => m.type === "publish"
    ? m.inputs.filter((slot) => slot.publishLate).map((slot) => busProvider(slot.publishAs ?? slot.name, true)) : []);
  const upward = Object.entries(c.laterPublished ?? {})
    .filter(([, source]) => source.visible)
    .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
    .map(([name]) => busProvider(name, true));
  return [...forward, ...backward, ...upward];
}

/** Internal bus key. The stored connection and its label keep the original published name. */
export const lateBusKey = (name: string): string => `\0late:${name}`;
export const providerKey = (p: Provider): string => p.module === null
  ? p.late ? lateBusKey(p.bus ?? p.out) : p.bus ?? p.out
  : `${p.module}.${p.out}`;

/** Who provides an input slot or knob of the module at `index` right now, or null (grey socket). */
export function resolve(c: Chain, index: number, name: string, conn: Conn): Provider | null {
  if (conn === "none") return null;
  // auto: the nearest matching output on the left, then a name published above, then a late one that is offered (a Publish row to the right or a Track below with late on:
  // what it had in the last pass)
  if (conn === "auto") {
    const s = c.modules[index]?.inputs.find((x) => x.name === name);
    const wanted = s ? slotName(s, c.modules[index]) : name;
    const local = candidates(c, index, wanted)[0];
    if (local) return local;
    if (c.published.includes(wanted)) return { module: null, out: wanted, bus: wanted };
    return busCandidates(c, index).find((p) => p.late && p.out === wanted) ?? null;
  }
  if ("bus" in conn) {
    // (a late cable reads the late name first: a name may be published on time above and late too)
    const late = conn.late && (Object.hasOwn(c.laterPublished ?? {}, conn.bus) || localPublisher(c, conn.bus));
    if (late && (c.laterPublished?.[conn.bus]?.visible || localPublisher(c, conn.bus, true) || !c.published.includes(conn.bus))) return busProvider(conn.bus, true);
    if (c.published.includes(conn.bus)) return busProvider(conn.bus);
    if (late) return busProvider(conn.bus, true);
    return null;
  }
  const at = indexOf(c, conn.module);
  if (at < 0 || at >= index || !c.modules[at].outputs.includes(conn.out)) return null;
  return { module: conn.module, out: conn.out };
}

/**
 * Where a cable really comes from: an output that passes an input on (`Module.thru`) is followed to what that input is connected to, through any number of such modules.
 * A passed-on input that is not connected lets the bus pass by: it is followed as if it were `auto` (the nearest output of its name on the left), so a module that does not take the line
 * itself (a Function, whose `step` plays the curve by steps) does not cut it for the modules after it. Any other provider is itself.
 */
export function follow(c: Chain, p: Provider | null, depth = 0): Provider | null {
  if (!p || p.module === null || depth > 64) return p;
  const at = indexOf(c, p.module);
  const m = c.modules[at];
  const input = m?.thru?.[p.out];
  if (!input) return p;
  const slot = m.inputs.find((x) => x.name === input);
  return slot ? follow(c, resolve(c, at, slot.name, slot.conn === "none" ? "auto" : slot.conn), depth + 1) : null;
}

/**
 * The output whose name (and colour) a reader of `p` shows: `p` followed as the live path does (`follow`), then through outputs that carry the name of an input (`Module.nameFrom`,
 * an Infix) to what that input is connected to. An input that is not connected ends it at the module itself. For what is shown only: the cable goes to `follow(c, p)`.
 */
export function nameSource(c: Chain, p: Provider | null, depth = 0): Provider | null {
  const q = follow(c, p);
  if (!q || q.module === null || depth > 64) return q;
  const at = indexOf(c, q.module);
  const m = c.modules[at];
  const slot = m?.nameFrom?.[q.out] !== undefined ? m.inputs.find((x) => x.name === m.nameFrom![q.out]) : undefined;
  const from = slot ? resolve(c, at, slot.name, slot.conn) : null;
  return from ? nameSource(c, from, depth + 1) : q;
}

/** Where a cable of the live path goes: the value a module of the strip writes (`key`: `module.output`, ready to look up) or the name of a bus. */
export interface Cable {
  key?: string;
  /** the handle of `key` in the stream of the Track, or of `bus` in the stream of the buses */
  h?: Handle;
  bus?: string;
}

/** A knob with what its cable is (null: no cable, or a connection that is not a source). */
export interface KnobCable {
  knob: Knob;
  cable: Cable | null;
}

/** A choice with its cable. */
export interface ChoiceCable {
  choice: Choice;
  cable: Cable | null;
}

/**
 * Where the cables of one chain go, worked out once for that chain. A chain is immutable (every edit makes another one), so what `resolve` says about it stays true until it is replaced:
 * the live path reads its cables at every evaluation, a hundred times a second, and looking for each source again on every read was most of the work of the timer. Everything is worked
 * out when it is first asked for, so a chain that is drawn but never played costs nothing.
 */
export class Wiring {
  private ids = new Map<string, number>();
  private inMaps: (Map<string, Cable | null> | undefined)[] = [];
  private knobMaps: (Map<string, KnobCable | null> | undefined)[] = [];
  private choiceMaps: (Map<string, ChoiceCable | null> | undefined)[] = [];
  private publishList: { name: string; key: string; pulse: boolean; late: boolean }[] | null = null;
  private live: { keys: Set<string>; buses: Set<string> } | null = null;
  private readonly c: Chain;
  constructor(c: Chain) {
    this.c = c;
  }

  private cableOf(p: Provider | null): Cable | null {
    if (!p) return null;
    if (p.module === null) {
      const bus = providerKey(p);
      return { bus, h: handleOf(bus) };
    }
    const key = `${p.module}.${p.out}`;
    return { key, h: handleOf(key) };
  }

  /** The place of the module with this id in the strip (-1: not there). */
  index(id: string): number {
    let at = this.ids.get(id);
    if (at === undefined) {
      at = this.c.modules.findIndex((m) => m.id === id);
      this.ids.set(id, at);
    }
    return at;
  }

  /** What the input slot `name` of the module at `mi` is connected to (null: nothing is, or there is no such slot). */
  input(mi: number, name: string): Cable | null {
    let map = this.inMaps[mi];
    if (!map) {
      map = new Map();
      this.inMaps[mi] = map;
    }
    if (map.has(name)) return map.get(name) ?? null;
    const slot: InSlot | undefined = this.c.modules[mi]?.inputs.find((x) => x.name === name);
    const cable = slot ? this.cableOf(follow(this.c, resolve(this.c, mi, slot.name, slot.conn))) : null;
    map.set(name, cable);
    return cable;
  }

  /** The knob `id` of the module at `mi`, with its cable (null: the module has no such knob). */
  knob(mi: number, id: string): KnobCable | null {
    let map = this.knobMaps[mi];
    if (!map) {
      map = new Map();
      this.knobMaps[mi] = map;
    }
    if (map.has(id)) return map.get(id) ?? null;
    const knob = this.c.modules[mi]?.knobs.find((x) => x.id === id);
    // a knob's cable is a source only: "none" and "auto" are no source (a knob is never found by its name)
    const cable = knob && typeof knob.conn !== "string" ? this.cableOf(follow(this.c, resolve(this.c, mi, knob.id, knob.conn))) : null;
    const entry = knob ? { knob, cable } : null;
    map.set(id, entry);
    return entry;
  }

  /** The choice `id` of the module at `mi`, with its cable (null: the module has no such choice); a cable only on a connectable choice. */
  choice(mi: number, id: string): ChoiceCable | null {
    let map = this.choiceMaps[mi];
    if (!map) {
      map = new Map();
      this.choiceMaps[mi] = map;
    }
    if (map.has(id)) return map.get(id) ?? null;
    const choice = this.c.modules[mi]?.choices?.find((x) => x.id === id);
    const cable = choice && choice.connectable && choice.conn && typeof choice.conn !== "string" ? this.cableOf(follow(this.c, resolve(this.c, mi, choice.id, choice.conn))) : null;
    const entry = choice ? { choice, cable } : null;
    map.set(id, entry);
    return entry;
  }

  /** What the Publish rows of the chain publish, by published name, with the key of the value each reads (a row that reads a bus publishes nothing here). */
  publishes(): { name: string; key: string; pulse: boolean; late: boolean }[] {
    if (this.publishList) return this.publishList;
    const out: { name: string; key: string; pulse: boolean; late: boolean }[] = [];
    this.c.modules.forEach((m, mi) => {
      if (m.type !== "publish") return;
      for (const s of m.inputs) {
        const p = follow(this.c, resolve(this.c, mi, s.name, s.conn));
        if (p && p.module !== null) {
          const type = providerType(this.c, p);
          out.push({ name: s.publishAs ?? s.name, key: providerKey(p),
            pulse: type === "event" || type === "sysex" || type === "midi", late: s.publishLate === true });
        }
      }
    });
    this.publishList = out;
    return out;
  }

  /**
   * The values the page can look at (the arcs of the connected knobs, the probes): the keys and the bus names that a cable of the chain carries. The engine frame sends
   * these with its state, not the whole set (a Turing tape is 128 values for every lane): what no cable reads does not travel thirty times a second.
   */
  liveKeys(): { keys: Set<string>; buses: Set<string> } {
    if (this.live) return this.live;
    const keys = new Set<string>();
    const buses = new Set<string>();
    this.c.modules.forEach((m, mi) => {
      for (const s of m.inputs) this.collect(this.input(mi, s.name), keys, buses);
      for (const k of m.knobs) this.collect(this.knob(mi, k.id)?.cable ?? null, keys, buses);
      for (const ch of m.choices ?? []) this.collect(this.choice(mi, ch.id)?.cable ?? null, keys, buses);
    });
    this.live = { keys, buses };
    return this.live;
  }

  /** The handles the module at `mi` reads (PASSES step 5, stage 2): the cables of its inputs, knobs and choices, outputs of the strip and published names alike. */
  readsOf(mi: number): Handle[] {
    const m = this.c.modules[mi];
    if (!m) return [];
    const out = new Set<Handle>();
    const add = (cable: Cable | null): void => { if (cable?.h !== undefined) out.add(cable.h); };
    for (const s of m.inputs) add(this.input(mi, s.name));
    for (const k of m.knobs) add(this.knob(mi, k.id)?.cable ?? null);
    for (const ch of m.choices ?? []) add(this.choice(mi, ch.id)?.cable ?? null);
    return [...out];
  }

  private collect(cable: Cable | null, keys: Set<string>, buses: Set<string>): void {
    if (!cable) return;
    if (cable.key !== undefined) keys.add(cable.key);
    if (cable.bus !== undefined) buses.add(cable.bus);
  }
}

/**
 * A chain that something is worked out for and kept (its route, its cables) is frozen, all the way down: what is kept is only true while the chain stays as it is.
 * A change in place would leave the kept route playing the chain as it was, with no error anywhere; frozen, the change itself fails at once, where it is made (a module's code
 * runs in strict mode: a write to a frozen object throws). An edit makes another chain (`{ ...c, modules: ... }`), which is not frozen until it is worked out for in its turn.
 */
export function freezeChain(c: Chain): Chain {
  if (!Object.isFrozen(c)) deepFreeze(c);
  return c;
}

function deepFreeze(o: object): void {
  Object.freeze(o);
  for (const v of Object.values(o)) if (v !== null && typeof v === "object" && !Object.isFrozen(v)) deepFreeze(v);
}

const wirings = new WeakMap<Chain, Wiring>();

/** What the cables of a chain are, worked out once for it (an edited chain is another chain: nothing here is shared with it). */
export function wiringOf(c: Chain): Wiring {
  let w = wirings.get(c);
  if (!w) {
    freezeChain(c);
    w = new Wiring(c);
    wirings.set(c, w);
  }
  return w;
}

/** The type of an output of a module. */
export function outputType(c: Chain, m: Module, out: string): SlotType {
  const declared = m.outTypes?.[out];
  if (declared) return declared;
  if (m.type === "delay" && /^out \d+$/.test(out)) {
    const input = m.inputs.find((slot) => slot.name === out.replace("out ", "in "));
    if (input) return providerType(c, follow(c, resolve(c, indexOf(c, m.id), input.name, input.conn)));
  }
  if (m.type === "route" && /^out \d+$/.test(out)) {
    // the outputs of a Route carry what is on its input (their icon only)
    const a = m.inputs.find((s) => s.name === "in");
    if (a) return providerType(c, resolve(c, indexOf(c, m.id), a.name, a.conn));
  }
  if (m.type === "concat" && out === "out") {
    // the output of a Concat is what is on its first connected input (its icon only)
    const a = m.inputs.find((s) => /^in \d+$/.test(s.name) && s.conn !== "none");
    if (a) return providerType(c, resolve(c, indexOf(c, m.id), a.name, a.conn));
  }
  if (m.type === "select" && out === "out") {
    // the output of a Select is what is on its first input (its icon only)
    const a = m.inputs.find((s) => s.name === "in 0");
    if (a) return providerType(c, resolve(c, indexOf(c, m.id), a.name, a.conn));
  }
  if (m.type === "publish") {
    // a Publish row knows the type of its input and gives it to what it publishes
    const row = m.inputs.find((s) => s.publishAs === out);
    if (row) return providerType(c, resolve(c, indexOf(c, m.id), row.name, row.conn));
  }
  // the rows of a MIDI in: a controller is a value, a key is a gate (high while it is held)
  if (m.type === "midi-in") {
    if (/^key \d+$/.test(out)) return "gate";
    if (/^cc \d+$/.test(out)) return "value";
  }
  return typeOfName(out);
}

const resolvingLateTypes = new Set<InSlot>();

/** Whether a slot type is an event (a list for one pass): an event, a SysEx packet, MIDI messages. */
export const isEventType = (t: SlotType | undefined): boolean => t === "event" || t === "sysex" || t === "midi";

/** The type of what a provider offers (the names of the buses carry no type). */
export function providerType(c: Chain, p: Provider | null): SlotType {
  if (!p) return "value";
  if (p.module === null) {
    if (p.late) {
      const source = c.laterPublished?.[p.out];
      if (source) return source.type;
      const local = localPublisher(c, p.out);
      if (local && !resolvingLateTypes.has(local.slot)) {
        resolvingLateTypes.add(local.slot);
        try {
          return providerType(c, resolve(c, local.at, local.slot.name, local.slot.conn));
        } finally {
          resolvingLateTypes.delete(local.slot);
        }
      }
    }
    return c.publishedTypes?.[p.out] ?? typeOfName(p.out);
  }
  const m = c.modules.find((x) => x.id === p.module);
  return m ? outputType(c, m, p.out) : "value";
}

/** The type an input slot shows: the one its module declared, or (rows) the type of what it is connected to. */
export function slotType(c: Chain, mi: number, s: InSlot): SlotType {
  return s.type ?? providerType(c, resolve(c, mi, s.name, s.conn));
}

export function providerHue(c: Chain, p: Provider | null): number | null {
  if (!p) return null;
  if (p.module === null) return 300; // a bus has its own colour
  const m = c.modules.find((x) => x.id === p.module);
  return m ? m.hue : null;
}

export function describe(c: Chain, p: Provider | null): string {
  if (!p) return "not connected";
  if (p.module === null) return `bus ${p.bus}${p.late ? " (late!)" : ""}`;
  const m = c.modules.find((x) => x.id === p.module);
  return `${m?.title ?? "?"} › ${m ? outName(m, p.out) : p.out}`;
}

type Target = { slot: string } | { knob: string } | { choice: string };

/** Remap local cables together when a module's numbered outputs change. */
export function remapModuleConnections(m: Module, remap: (conn: Conn) => Conn): Module {
  return {
    ...m,
    inputs: m.inputs.map((slot) => ({ ...slot, conn: remap(slot.conn) })),
    knobs: m.knobs.map((knob) => ({ ...knob, conn: remap(knob.conn) })),
    ...(m.choices ? { choices: m.choices.map((choice) => {
      if (choice.conn === undefined) return choice;
      const conn = remap(choice.conn);
      if (conn === choice.conn) return choice;
      if (conn !== "none") return { ...choice, conn };
      const { conn: _conn, listMode: _mode, ...rest } = choice;
      return rest;
    }) } : {}),
  };
}

/** Remove outputs and their cable references without changing other output names. */
export function removeSlotOutputs(c: Chain, id: string, outputs: readonly string[]): Chain {
  const removed = new Set(outputs);
  const remap = (conn: Conn): Conn =>
    typeof conn !== "string" && "module" in conn && conn.module === id && removed.has(conn.out) ? "none" : conn;
  const keep = <T>(entries: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(entries).filter(([name]) => !removed.has(name)));
  return { ...c, modules: c.modules.map((m) => {
    const mapped = remapModuleConnections(m, remap);
    if (m.id !== id) return mapped;
    return {
      ...mapped,
      outputs: mapped.outputs.filter((name) => !removed.has(name)),
      ...(mapped.outAlias ? { outAlias: keep(mapped.outAlias) } : {}),
      ...(mapped.outTypes ? { outTypes: keep(mapped.outTypes) } : {}),
    };
  }) };
}

/** The cables on the choices of a module: they count as a knob's do for moves, readers and repairs. */
const choiceConns = (m: Module): Conn[] => (m.choices ?? []).flatMap((x) => (x.conn !== undefined ? [x.conn] : []));

/**
 * The same chain with every connection to the published name `from` pointing at `to`: a Publish row was renamed, what reads the name stays connected. An input or knob on `auto` that
 * read the name (in `before`: the chain as it was before the rename, by default `c`) is connected to the new name by hand, as it found it by its name.
 */
export function renameBusRefs(c: Chain, from: string, to: string, before: Chain = c, only?: boolean): Chain {
  if (from === to) return c;
  let changed = false;
  // `only` (late or not): the name is still published the other way (a late twin), so only the cables of the renamed row's kind follow it
  const kind = (late: boolean | undefined): boolean => only === undefined || !!late === only;
  const fix = (cn: Conn, at = -1, name = ""): Conn => {
    if (typeof cn !== "string" && "bus" in cn && cn.bus === from && kind(cn.late)) {
      changed = true;
      return { ...cn, bus: to };
    }
    if (cn === "auto" && at >= 0) {
      const p = resolve(before, at, name, "auto");
      if (p && p.module === null && p.bus === from && kind(p.late)) {
        changed = true;
        return { bus: to, ...(p.late ? { late: true } : {}) };
      }
    }
    return cn;
  };
  const modules = c.modules.map((m, at) => ({
    ...m,
    inputs: m.inputs.map((x) => {
      const conn = fix(x.conn, at, x.name);
      return conn === x.conn ? x : { ...x, conn };
    }),
    knobs: m.knobs.map((k) => {
      const conn = fix(k.conn, at, k.id);
      return conn === k.conn ? k : { ...k, conn };
    }),
    ...(m.choices ? { choices: m.choices.map((x) => {
      if (x.conn === undefined) return x;
      const conn = fix(x.conn);
      return conn === x.conn ? x : { ...x, conn };
    }) } : {}),
  }));
  return changed ? { ...c, modules } : c;
}

/** The longest label the user can give a module. */
export const LABEL_MAX = 40;

/** The name of a module as its header shows it: `label [title]` when the user gave it a label, else the title of its kind. */
export const shownName = (m: Module): string => (m.label !== undefined ? `${m.label} [${m.title}]` : m.title);

/** Give the module `id` a label (trimmed, at most LABEL_MAX characters); an empty one takes it away. */
export function setLabel(c: Chain, id: string, text: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  const label = text.trim().slice(0, LABEL_MAX);
  if (label === (m.label ?? "")) return c;
  return mapModule(c, id, (x) => {
    const { label: _l, ...rest } = x;
    void _l;
    return label === "" ? rest : { ...rest, label };
  });
}

/** The longest name of a slot. */
export const SLOT_NAME_MAX = 16;

/**
 * Give the input slot `slot` of module `id` a name (trimmed, at most SLOT_NAME_MAX characters; empty: its own name again). The name must differ from the names of the other inputs
 * of the module; the connection stays (auto then looks for the new name). Returns the same chain when the name is not allowed or does not change anything.
 */
export function renameInput(c: Chain, id: string, slot: string, text: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  const s = m?.inputs.find((x) => x.name === slot);
  if (!m || !s) return c;
  const want = text.trim().slice(0, SLOT_NAME_MAX);
  const name = want === "" ? s.name : want;
  if (name === slotName(s, m) || m.inputs.some((x) => x !== s && slotName(x, m) === name)) return c;
  return mapModule(c, id, (x) => ({ ...x, inputs: x.inputs.map((y) => {
    if (y.name !== slot) return y;
    const { alias: _a, ...rest } = y;
    void _a;
    return name === y.name ? rest : { ...rest, alias: name };
  }) }));
}

/** Publish rows route a signal as-is. Gate and event ports default to the same behavior. */
/** An input slot whose values can be scaled where they come in: a value or pitch slot, unless the slot says it cannot (a Publish row: it passes its values on as they are). */
export function inputCanScale(_m: Module, s: InSlot): boolean {
  const type = s.type ?? typeOfName(s.name);
  return s.scalable ?? (type === "value" || type === "pitch");
}

export function setSlotScaling(c: Chain, id: string, name: string, scale: number, offset = 0): Chain {
  if (![scale, offset].every((n) => Number.isInteger(n) && n >= 0 && n <= 127)) return c;
  const m = c.modules.find((x) => x.id === id);
  const slot = m?.inputs.find((s) => s.name === name);
  if (!m || !slot || !inputCanScale(m, slot)) return c;
  if ((slot.scaling?.scale ?? 127) === scale && (slot.scaling?.offset ?? 0) === offset) return c;
  const { scaling: _old, ...rest } = slot;
  const next = scale === 127 && offset === 0 ? rest : { ...rest, scaling: { scale, offset } };
  return mapModule(c, id, (x) => ({ ...x, inputs: x.inputs.map((s) => s === slot ? next : s) }));
}

/** Give output `out` of module `id` a name (empty: its own name again), different from the names of its other outputs. A pinned cable to it stays (it is the address of the output). */
export function renameOutput(c: Chain, id: string, out: string, text: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !m.outputs.includes(out)) return c;
  const want = text.trim().slice(0, SLOT_NAME_MAX);
  const aliases = { ...(m.outAlias ?? {}) };
  if (!want || (want === out && !hasLaneOutputs(m))) delete aliases[out];
  else aliases[out] = want;
  const { outAlias: _old, ...rest } = m;
  const next = Object.keys(aliases).length ? { ...rest, outAlias: aliases } : rest;
  if (hasLaneOutputs(m)) {
    if (duplicateOutputName(next, [out])) return c;
  } else {
    const name = want || out;
    if (m.outputs.some((o) => o !== out && outName(m, o) === name)) return c;
  }
  if (aliases[out] === m.outAlias?.[out]) return c;
  return mapModule(c, id, () => next);
}

export function mapModule(c: Chain, id: string, fn: (m: Module) => Module): Chain {
  return { ...c, modules: c.modules.map((m) => (m.id === id ? fn(m) : m)) };
}

export function connOf(m: Module, t: Target): Conn | undefined {
  return "slot" in t ? m.inputs.find((s) => s.name === t.slot)?.conn : "choice" in t ? m.choices?.find((x) => x.id === t.choice)?.conn : m.knobs.find((k) => k.id === t.knob)?.conn;
}

/** Set the connection of an input slot, a knob or a choice (a choice). */
export function setConn(c: Chain, id: string, t: Target, conn: Conn): Chain {
  if ("choice" in t) return setChoiceConn(c, id, t.choice, conn);
  return mapModule(c, id, (m) =>
    "slot" in t
      ? { ...m, inputs: m.inputs.map((s) => (s.name === t.slot ? { ...s, conn } : s)) }
      : {
        ...m,
        knobs: m.knobs.map((k) => {
          if (k.id !== t.knob || !k.connectable) return k;
          // a knob whose cable is a number goes to what its mode adds nothing with (offset: its lowest value) when a cable comes: cable 32 is then 32
          const comes = !k.holdOnChange && asNumber(readOf(k)) && conn !== "none" && k.conn === "none";
          const d = comes ? listDefault(k, modeOf(k)) : null;
          return { ...k, conn, ...(d !== null ? { value: d } : {}) };
        }),
      },
  );
}

/** The outputs of a module whose number of outputs follows a knob (`seed 1` .. `seed n`), or null for any other module. */
export function outputsOf(m: Pick<Module, "knobs" | "outputsFromKnob">): string[] | null {
  const f = m.outputsFromKnob;
  const n = f ? Math.round(m.knobs.find((k) => k.id === f.knob)?.value ?? 0) : 0;
  return f ? [...(f.fixed ?? []), ...Array.from({ length: Math.max(0, n) }, (_, i) => `${f.prefix} ${i + 1}`)] : null;
}


/** The mode of a knob now (see `modeOf`; the old name). */
export const listModeOf = modeOf;

/** The value a knob goes to when its mode changes (offset: its minimum, attenuate: its maximum, relative: its centre, center: its own default); null for ignore (the value stays). */
export const listDefault = (k: Knob, mode: number): number | null => (mode === 1 ? k.min : mode === 2 ? k.max : mode === 3 ? listCentre(k) : mode === 4 ? k.def : null);

/** The mode of a knob changes: the knob goes to the default of the new mode (the old value would not mean the same). */
export function setListMode(c: Chain, id: string, knob: string, mode: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k) return c;
  const to = modeIn(mode);
  const d = listDefault(k, to);
  return mapModule(c, id, (mm) => ({ ...mm, knobs: mm.knobs.map((x) => (x.id === knob ? { ...x, listMode: to, value: d === null ? x.value : d } : x)) }));
}

/** The default of a knob's kind in a crossfade: fade, or switch (a seed, a channel); a scene can say otherwise for itself (`Scene.modes`). */
export const morphOf = (k: Pick<Knob, "morph">): "fade" | "switch" => k.morph ?? "fade";

export function setKnob(c: Chain, id: string, knob: string, value: number): Chain {
  // a knob with `snap` takes only the values it shows
  const own = c.modules.find((m) => m.id === id)?.knobs.find((k) => k.id === knob);
  if (own?.snap) value = snapKnob(own, value);
  return mapModule(c, id, (m) => {
    const next = { ...m, knobs: m.knobs.map((k) => (k.id === knob ? { ...k, value: Math.max(k.min, Math.min(k.max, value)) } : k)) };
    // a module whose outputs follow a knob has the outputs the knob says (what was connected to one that is gone is disconnected by itself)
    const outs = m.outputsFromKnob?.knob === knob ? outputsOf(next) : null;
    return outs ? { ...next, outputs: outs } : next;
  });
}

/** Store presentation and default settings on one control. */
export function setKnobSettings(c: Chain, id: string, knob: string, settings: Partial<Pick<Knob, "style" | "displayRange" | "displayUnit" | "userDefault" | "userDefaults" | "holdOnChange" | "snap">>): Chain {
  return mapModule(c, id, (m) => ({
    ...m,
    knobs: m.knobs.map((k) => k.id === knob ? { ...k, ...settings } : k),
  }));
}

/** How long after a double click the next one still goes on in the list of the defaults of a knob (ms); after a longer pause a double click starts again with the main default. */
export const DEFAULT_CHAIN_MS = 1000;
/** When a knob had its last double click (ms), by module and knob. */
const lastDefaultAt = new Map<string, number>();

/**
 * A double click on a knob (the menu entry passes `fresh`: always the main default). The first double click, and one after a pause (`DEFAULT_CHAIN_MS`), gives the main default (`def`),
 * unless the knob is on it already: then the next one of the list (nobody double clicks to change nothing); a knob with several defaults goes on in its list with every
 * double click that follows quickly.
 *
 * `defaults` is the list for this knob where the module sets it by what the page shows (the fader of a Mix channel: the selected memory slot's level first while `volume` is on,
 * its own unity second); without it the knob's own `def` and `defaults` are the list. `value` is the value the control had before the click that asks for the default. A fader
 * uses the pre-click value so it can cycle through its defaults without applying the first click.
 */
export function resetKnob(c: Chain, id: string, knob: string, fresh?: boolean, now: number = Date.now(), defaults?: readonly number[], value?: number, incoming?: number): Chain {
  const k = c.modules.find((m) => m.id === id)?.knobs.find((x) => x.id === knob);
  if (!k) return c;
  const key = JSON.stringify([c.track, id, knob]);
  const user = k.userDefaults?.length ? k.userDefaults : k.userDefault !== undefined ? [k.userDefault] : [];
  const hasOverride = incoming !== undefined || user.length > 0;
  const moduleDefaults = k.defaults?.length ? k.defaults : [k.def];
  const values = defaults?.length ? defaults : hasOverride ? [k.def, ...moduleDefaults] : moduleDefaults;
  const ordered = (k.userDefaults?.length ? [...user, incoming, ...values] : [incoming, ...user, ...values]).filter((v): v is number => v !== undefined);
  const list = [...new Set(ordered.map((v) => Math.max(k.min, Math.min(k.max, v))))];
  const pick: Pick<Knob, "def" | "defaults" | "value"> = list.length
    ? { def: hasOverride || defaults?.length ? list[0] : k.def, defaults: list, value: value ?? k.value }
    : value !== undefined ? { ...k, value } : k;
  const first = fresh ?? now - (lastDefaultAt.get(key) ?? -Infinity) > DEFAULT_CHAIN_MS;
  lastDefaultAt.set(key, now);
  // A fresh rail reset starts at its primary default. Other knobs skip a default they already show.
  return setKnob(c, id, knob, nextDefault(pick, first && (hasOverride || !(fresh === undefined && value === undefined && k.value === pick.def))));
}

/**
 * The value a double click gives: with `fresh` (the first one) the main default; else the default; with several defaults the one after the current
 * value, and the first when the value is none of them.
 */
export function nextDefault(k: Pick<Knob, "def" | "defaults" | "value" | "userDefault" | "userDefaults">, fresh = false): number {
  if (fresh) return k.userDefaults?.[0] ?? k.userDefault ?? k.def;
  const list = k.defaults?.length ? k.defaults : [k.def];
  const i = list.indexOf(k.value);
  return list[i < 0 ? 0 : (i + 1) % list.length];
}

export function clearLocks(c: Chain, id: string, knob: string): Chain {
  return mapModule(c, id, (m) => ({ ...m, knobs: m.knobs.map((k) => (k.id === knob ? { ...k, locks: 0 } : k)) }));
}

/**
 * Where a module may stand: anywhere, except that it never passes a module it has a **pinned** connection to or from (a slot or a knob connected to an output of another module by hand): the pin
 * only works while the provider is on the left of its consumer, so the module may not go in front of its providers nor behind its consumers. Auto connections follow the order by themselves and do not hold a module.
 */
export function moveLimits(c: Chain, index: number): [number, number] {
  let lo = 0;
  let hi = Math.max(0, c.modules.length - 1);
  const id = c.modules[index]?.id;
  if (id === undefined) return [lo, hi];
  const pinnedProviders = (i: number): string[] => {
    const m = c.modules[i];
    const out: string[] = [];
    for (const conn of [...m.inputs.map((s) => s.conn), ...m.knobs.map((k) => k.conn), ...choiceConns(m)]) if (typeof conn !== "string" && "module" in conn) out.push(conn.module);
    return out;
  };
  for (const pid of pinnedProviders(index)) lo = Math.max(lo, c.modules.findIndex((m) => m.id === pid) + 1);
  for (let j = index + 1; j < c.modules.length; j++) if (pinnedProviders(j).includes(id)) hi = Math.min(hi, j - 1);
  return [Math.min(lo, index), Math.max(hi, index)];
}

/**
 * Where a module may be dragged while connections are being made: as far as moveLimits allows, and
 * never in front of one of its providers or behind one of its consumers (auto connections count).
 */
export function dependencyLimits(c: Chain, index: number): [number, number] {
  let [lo, hi] = moveLimits(c, index);
  const id = c.modules[index]?.id;
  if (id === undefined) return [lo, hi];
  const providersOf = (i: number): string[] => {
    const m = c.modules[i];
    const out: string[] = [];
    for (const s of m.inputs) {
      const p = resolve(c, i, s.name, s.conn);
      if (p && p.module !== null) out.push(p.module);
    }
    for (const k of m.knobs) {
      const p = resolve(c, i, k.id, k.conn);
      if (p && p.module !== null) out.push(p.module);
    }
    for (const ch of m.choices ?? []) {
      const p = ch.conn !== undefined ? resolve(c, i, ch.id, ch.conn) : null;
      if (p && p.module !== null) out.push(p.module);
    }
    return out;
  };
  for (const pid of providersOf(index)) lo = Math.max(lo, c.modules.findIndex((m) => m.id === pid) + 1);
  for (let j = index + 1; j < c.modules.length; j++) if (providersOf(j).includes(id)) hi = Math.min(hi, j - 1);
  return [Math.min(lo, index), Math.max(hi, index)];
}

/**
 * Move a module to position `to' (clamped by moveLimits). Auto connections follow the new order by
 * themselves; a pinned connection or a knob source whose provider is no longer on the left of its
 * consumer cannot work any more and is repaired: a slot goes back to auto, a knob to none.
 */
/**
 * Where a block of neighbouring modules (`count` from `from`) may go as a whole: the place of its first module among the other modules (0: before all of them), from the first place
 * behind the modules outside the block that it is pinned to, to the last place before a module outside the block that is pinned to one in it. The place it has now is always allowed.
 */
export function blockLimits(c: Chain, from: number, count: number): [number, number] {
  const inBlock = new Set(c.modules.slice(from, from + count).map((m) => m.id));
  const rest = c.modules.filter((m) => !inBlock.has(m.id));
  const pinned = (m: Module): string[] => [...m.inputs.map((s) => s.conn), ...m.knobs.map((k) => k.conn), ...choiceConns(m)].flatMap((cn) => (typeof cn !== "string" && "module" in cn ? [cn.module] : []));
  let lo = 0;
  let hi = rest.length;
  for (const m of c.modules.slice(from, from + count)) for (const p of pinned(m)) if (!inBlock.has(p)) lo = Math.max(lo, rest.findIndex((x) => x.id === p) + 1);
  rest.forEach((m, j) => { if (pinned(m).some((p) => inBlock.has(p))) hi = Math.min(hi, j); });
  return [Math.min(lo, from), Math.max(hi, from)];
}

/** Move a block of neighbouring modules (`count` from `from`) together, so that its first module is at place `to` among the other modules (inside `blockLimits`); the order inside the block stays. */
export function moveBlock(c: Chain, from: number, count: number, to: number): Chain {
  if (count <= 1) return moveModule(c, from, to);
  if (from < 0 || from + count > c.modules.length) return c;
  const [lo, hi] = blockLimits(c, from, count);
  const target = Math.max(lo, Math.min(hi, to));
  if (target === from) return c;
  const mods = [...c.modules];
  const block = mods.splice(from, count);
  mods.splice(target, 0, ...block);
  return { ...c, modules: mods };
}

export function moveModule(c: Chain, from: number, to: number): Chain {
  const [lo, hi] = moveLimits(c, from);
  const target = Math.max(lo, Math.min(hi, to));
  if (from < 0 || from >= c.modules.length || target === from) return c;
  const mods = [...c.modules];
  const [m] = mods.splice(from, 1);
  mods.splice(target, 0, m);
  const pos = new Map(mods.map((x, i) => [x.id, i]));
  const valid = (conn: Conn, at: number) => {
    if (typeof conn === "string" || "bus" in conn) return true;
    const j = pos.get(conn.module);
    return j !== undefined && j < at;
  };
  // a pin that can no longer work (its module is not to the left any more) goes as after a removal: one rule, in repair
  return repair({ ...c, modules: mods }, (conn, at) => !valid(conn, at));
}

/** True if a slot is there: it is not optional, or the choice that switches it on is on. */
export const slotShown = (m: Module, s: { optional?: string }): boolean => !s.optional || (m.choices?.find((x) => x.id === s.optional)?.value ?? 0) === 1;

/** True if a knob or a choice applies at the moment: it has no condition, or the choice it depends on has an allowed option. */
export function knobActive(m: Module, k: { when?: { choice: string; values: number[] } | { knob: string; above: number } }): boolean {
  const w = k.when;
  if (!w) return true;
  if ("knob" in w) {
    const other = m.knobs.find((x) => x.id === w.knob);
    return !other || other.value > w.above;
  }
  const ch = m.choices?.find((x) => x.id === w.choice);
  return !ch || w.values.includes(ch.value);
}

/** Select an option of a choice (the index is clamped to the options). */
/** The knobs whose range follows a choice (see Knob.rangeByChoice) with the range of the option that is selected; the value is kept inside it. */
/**
 * A knob in the range the user gave it, inside the limits the module gives it (`hardMin` .. `hardMax`): its `min` and `max`, and its value and default kept inside them. A range that
 * leaves nothing of the limits (or none) gives the limits.
 */
export function withUserRange(k: Knob, hardMin: number, hardMax: number): Knob {
  const r = k.userRange;
  const lo = r ? Math.max(hardMin, Math.min(r[0], r[1])) : hardMin;
  const hi = r ? Math.min(hardMax, Math.max(r[0], r[1])) : hardMax;
  const [min, max] = lo < hi ? [lo, hi] : [hardMin, hardMax];
  const clamp = (v: number): number => Math.max(min, Math.min(max, v));
  // the limits of the module are kept beside a narrower range (a cable may go past the range of its own, up to them)
  const { limits: _was, ...plain } = k;
  void _was;
  return { ...plain, min, max, value: clamp(k.value), def: clamp(k.def), ...(min > hardMin || max < hardMax ? { limits: [hardMin, hardMax] as [number, number] } : {}) };
}

/** Give a knob a range of its own (null: the module's range again), inside the limits the module gives it (`hard`). An edit of the project. */
export function setUserRange(c: Chain, id: string, knob: string, range: [number, number] | null, hard: [number, number]): Chain {
  const k = c.modules.find((m) => m.id === id)?.knobs.find((x) => x.id === knob);
  if (!k) return c;
  if (range !== null && (!Number.isFinite(range[0]) || !Number.isFinite(range[1]) || range[0] === range[1])) return c;
  const { userRange: _was, ...plain } = k;
  void _was;
  const next = withUserRange(range ? { ...plain, userRange: [Math.min(range[0], range[1]), Math.max(range[0], range[1])] } : plain, hard[0], hard[1]);
  return mapModule(c, id, (m) => ({ ...m, knobs: m.knobs.map((x) => (x.id === knob ? next : x)) }));
}

export function withChoiceRanges(knobs: Knob[], choices: Choice[] | undefined): Knob[] {
  return knobs.map((k) => {
    const f = k.rangeByChoice;
    const r = f ? f.ranges[Math.max(0, Math.min(f.ranges.length - 1, choices?.find((x) => x.id === f.choice)?.value ?? 0))] : undefined;
    const idx = f ? Math.max(0, Math.min(f.ranges.length - 1, choices?.find((x) => x.id === f.choice)?.value ?? 0)) : 0;
    const byChoice = r ? { ...k, min: r[0], max: r[1], value: Math.max(r[0], Math.min(r[1], k.value)), def: f?.defs?.[idx] ?? Math.max(r[0], Math.min(r[1], k.def)) } : k;
    // the range the user gave it stays, inside the limits the choice says now
    const ranged = k.userRange && (r || k.defaultUserRange) ? withUserRange(byChoice, r?.[0] ?? k.min, r?.[1] ?? k.max) : byChoice;
    // the unit text follows a choice too, and so may the name and the format
    const pickOf = <T>(f: { choice: string } | undefined, list: readonly T[] | undefined): T | undefined => (f && list ? list[Math.max(0, Math.min(list.length - 1, choices?.find((x) => x.id === f.choice)?.value ?? 0))] : undefined);
    const u = k.unitByChoice;
    const unit = pickOf(u, u?.units);
    const label = pickOf(k.labelByChoice, k.labelByChoice?.labels);
    const fmt = pickOf(k.formatByChoice, k.formatByChoice?.formats);
    let out: Knob = unit !== undefined ? { ...ranged, unit } : ranged;
    if (label !== undefined) out = { ...out, label };
    if (fmt !== undefined) {
      const { format: _f, ...rest } = out;
      void _f;
      out = fmt === "" ? rest : { ...rest, format: fmt };
    }
    return out;
  });
}

/** The outputs of a module that has optional outputs: the fixed ones, then those whose choice is on (in the order of `optional`). */
export function outputsWithChoices(outputs: readonly string[], optional: Record<string, string>, choices: readonly Choice[] | undefined): string[] {
  const fixed = outputs.filter((o) => !(o in optional));
  return [...fixed, ...Object.entries(optional).filter(([, id]) => (choices?.find((x) => x.id === id)?.value ?? 0) === 1).map(([o]) => o)];
}

export function setChoice(c: Chain, id: string, choice: string, value: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const ch = m?.choices?.find((x) => x.id === choice);
  if (!m || !ch) return c;
  const v = Math.max(0, Math.min(ch.options.length - 1, Math.round(value)));
  // the device choice of MIDI in / MIDI out remembers the port by its name (the list of ports changes); its first entry is "no device",
  // which also clears a name that is remembered while its port is away
  // (the entry of a device that is not connected stands for the device the module remembers: choosing it changes nothing)
  const device = choice === "device" ? (v === 0 ? "" : ch.options[v] === notConnected(m.device ?? "") ? (m.device ?? "") : ch.options[v]) : undefined;
  if (v === ch.value && (device === undefined || device === (m.device ?? ""))) return c;
  return mapModule(c, id, (mm) => {
    const choices = mm.choices!.map((x) => (x.id === choice ? { ...x, value: v } : x));
    // a knob whose largest value is a word (the decay of the function generator: none) stays at its largest when its range changes with the choice
    const atMax = mm.knobs.map((k) => {
      if (k.maxText !== undefined && k.rangeByChoice && k.value >= k.max) return { ...k, value: Number.POSITIVE_INFINITY };
      // a time that is counted in another unit now (steps of a 128th note, ms) is converted: it stays the same time (at 120 bpm; the page does not know a tempo that is connected here)
      const f = k.rangeByChoice;
      return f?.convert && f.choice === choice ? { ...k, value: Math.round((k.value * (f.convert[ch.value] ?? 1)) / (f.convert[v] ?? 1)) } : k;
    });
    // an output that a choice switches on and off is there or not (what was connected to one that is gone is disconnected by itself)
    const outputs = mm.optionalOutputs ? outputsWithChoices(mm.outputs, mm.optionalOutputs, choices) : mm.outputs;
    return { ...mm, ...(device !== undefined ? { device } : {}), choices, outputs, knobs: withChoiceRanges(atMax, choices) };
  });
}

// --- the kinds of module the picker offers, add and remove -----------------------------------------


/**
 * Remove a module. What was pinned to one of its outputs cannot work any more and is
 * repaired: an input goes back to auto (the rows of Publish are disconnected), a knob
 * source to none.
 */
/** Collapse or expand one module (a view setting only: it changes nothing about what the module does). */
/** Hide or show the input socket column. */
export function setHideIns(c: Chain, id: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !!m.hideIns === on) return c;
  return mapModule(c, id, ({ hideIns: _was, ...rest }) => on ? { ...rest, hideIns: true } : rest);
}

/** Show the output slots of a module as a column of their own, or not: a view setting. */
export function setShowOuts(c: Chain, id: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !!m.showOuts === on) return c;
  return mapModule(c, id, (mm) => {
    const { showOuts: _was, ...rest } = mm;
    void _was;
    return on ? { ...rest, showOuts: true } : rest;
  });
}

/** The key of a widget of a module in `Module.frozen`. */
export const frozenKey = (kind: "knob" | "choice" | "slot", id: string): string => `${kind}:${id}`;

/** Whether a widget of a module is locked by hand: it takes no click and no drag, only its menu. */
export const isFrozen = (m: Module, kind: "knob" | "choice" | "slot", id: string): boolean => !!m.frozen?.includes(frozenKey(kind, id));

/** Lock a widget of a module by hand, or unlock it; the last one unlocked takes the field away. */
export function setFrozen(c: Chain, id: string, kind: "knob" | "choice" | "slot", widget: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || isFrozen(m, kind, widget) === on) return c;
  const key = frozenKey(kind, widget);
  return mapModule(c, id, (mm) => {
    const { frozen: was, ...rest } = mm;
    const next = on ? [...(was ?? []), key] : (was ?? []).filter((x) => x !== key);
    return next.length > 0 ? { ...rest, frozen: next } : rest;
  });
}

/** What reads an output of a module in its chain: each input slot and knob whose cable (by name or by auto) comes to it, in the order of the modules. */
export function readersOf(c: Chain, moduleId: string, out: string): { module: string; m: number; target: Target }[] {
  const found: { module: string; m: number; target: Target }[] = [];
  c.modules.forEach((m, mi) => {
    if (m.id === moduleId) return;
    const hit = (name: string, conn: Conn): boolean => {
      const p = resolve(c, mi, name, conn);
      return !!p && p.module === moduleId && p.out === out;
    };
    for (const s of m.inputs) if (hit(s.name, s.conn)) found.push({ module: m.id, m: mi, target: { slot: s.name } });
    for (const k of m.knobs) if (k.conn !== "none" && hit(k.id, k.conn)) found.push({ module: m.id, m: mi, target: { knob: k.id } });
    for (const ch of m.choices ?? []) if (ch.conn !== undefined && ch.conn !== "none" && hit(ch.id, ch.conn)) found.push({ module: m.id, m: mi, target: { choice: ch.id } });
  });
  return found;
}

export function setCollapsed(c: Chain, id: string, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || !!m.collapsed === on) return c;
  return mapModule(c, id, (mm) => {
    const { collapsed: _was, ...rest } = mm;
    void _was;
    return on ? { ...rest, collapsed: true } : rest;
  });
}

/** The colour of a module (its hue, 0..359: the bar on top of its header, its knobs, its curve). A view setting that is saved with the project. */
export function setModuleHue(c: Chain, id: string, hue: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const h = ((Math.round(hue) % 360) + 360) % 360;
  if (!m || m.hue === h) return c;
  return mapModule(c, id, (mm) => ({ ...mm, hue: h }));
}

/** Collapse or expand every module of the strip. */
export function setAllCollapsed(c: Chain, on: boolean): Chain {
  return c.modules.reduce((acc, m) => setCollapsed(acc, m.id, on), c);
}

export function removeModule(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  const without = { ...c, modules: c.modules.filter((x) => x.id !== id) };
  return repair(without, (conn) => typeof conn !== "string" && "module" in conn && conn.module === id);
}

/** What a connection to a row of a MIDI in is called: the pitch of a key row (`C1`), `cc 74` for a controller row; "" for any other connection. */
export function rowLabel(c: Chain, conn: Conn): string {
  if (typeof conn === "string" || !("module" in conn)) return "";
  const src = c.modules.find((x) => x.id === conn.module);
  if (!src || src.type !== "midi-in") return "";
  const hit = /^(cc|key) (\d+)$/.exec(conn.out);
  if (!hit) return "";
  return hit[1] === "key" ? noteName(Number(hit[2])) : `cc ${hit[2]}`;
}

/** A strip with no modules: the raw start, everything is added by the user. (The published names are the fake ones of the prototype.) */
export function emptyChain(): Chain {
  return { track: "bass", modules: [], published: ["lead.notes", "drums.gates", "pad.chords"], publishedTypes: { "lead.notes": "pitch", "drums.gates": "gate", "pad.chords": "pitch" } };
}

/** Connections of a chain that satisfy `gone` cannot work any more (their output was deleted): they are disconnected, an input, a Publish row and a knob alike; a choice loses its cable. */
export function repair(c: Chain, gone: (conn: Conn, at: number) => boolean): Chain {
  return {
    ...c,
    modules: c.modules.map((x, at) => ({
      ...x,
      // a cable whose output is deleted is disconnected, a slot as a knob (it does not go looking for another output of its name)
      inputs: x.inputs.map((s) => (gone(s.conn, at) ? { ...s, conn: "none" as const } : s)),
      knobs: x.knobs.map((k) => (gone(k.conn, at) ? { ...k, conn: "none" as const } : k)),
      ...(x.choices ? { choices: x.choices.map((ch) => (ch.conn !== undefined && gone(ch.conn, at) ? (({ conn: _c, listMode: _l, ...rest }) => rest)(ch) : ch)) } : {}),
    })),
  };
}

/**
 * The value of a knob of the module at `mi` right now: its own value, moved by the controller it is
 * connected to (a CC output of a MIDI in module = the Track's own channel), by the scale of the connection.
 */
export function liveKnob(c: Chain, mi: number, id: string, ctx: LiveContext, base?: number): number {
  const entry = wiringOf(c).knob(mi, id);
  if (!entry) return 0;
  const { knob: k, cable } = entry;
  const sig = readInput(c, mi, "knob", id, ctx) ?? undefined;
  const norm = fraction(sig);
  // a value another module makes (a Random's value) drives the knob in full until the scale is set otherwise
  const value = base ?? k.value;
  const scale = inputScaleOf(k, cable !== null && sig !== undefined);
  if (ctx.runtime && k.holdOnChange) {
    const key = `${c.modules[mi].id}.${id}`;
    const runtime = ctx.runtime(heldKnobRuntimeId(c.modules[mi].id, id), () => new HeldKnobRuntime());
    if (!cable) {
      runtime.up();
      return value;
    }
    const held = runtime.read(cable.key ?? cable.bus ?? "", value, heldKnobInput(k, norm, scale), norm);
    if (ctx.heldKnobs) ctx.heldKnobs[key] = { base: value, ...held };
    return held.value;
  }
  if (k.holdOnChange) return cable ? ctx.heldKnobs?.[`${c.modules[mi].id}.${id}`]?.value ?? value : value;
  return knobOut(k, value, norm === null ? undefined : norm, scale);
}

export const heldKnobRuntimeId = (module: string, knob: string): string => `\0knob:${module}.${knob}`;

class HeldKnobRuntime {
  private previous?: { source: string; base: number; input: number | null; sample: number | null; value: number };

  read(source: string, base: number, input: number | null, sample: number | null): { value: number; sample: number | null } {
    const same = this.previous?.source === source ? this.previous : undefined;
    const changed = input !== null && (!same || input !== same.input || sample !== same.sample);
    const value = changed ? input : same && same.base === base ? same.value : base;
    const lastInput = input ?? same?.input ?? null;
    this.previous = { source, base, input: lastInput, sample: sample ?? same?.sample ?? null, value };
    return { value, sample: lastInput };
  }

  up(): void {
    this.previous = undefined;
  }
}

/** Read an incoming sample in the knob's units, without adding its manual value. */
export function heldKnobInput(k: Knob, norm: number | null, scale: number): number | null {
  return norm === null || scale === 0 ? null : knobOut({ ...k, list: undefined, listMode: 0 }, k.value, norm, scale);
}

/**
 * The option a choice comes to now: without a cable (or before its source says anything) the stored one. A toggle (two options) is on while the cable is above 0; a
 * multivalue button reads the 7 bit value of the cable as the index of an option (above the last: the last). Locked (mode 0): the cable alone picks; offset (1, the default): a toggle
 * flips the own option while the cable is on, a multivalue button adds the index to the own option, round the end.
 */
export function liveChoice(c: Chain, mi: number, id: string, ctx: LiveContext, base?: number): number {
  const entry = wiringOf(c).choice(mi, id);
  if (!entry) return 0;
  const sig = readInput(c, mi, "choice", id, ctx);
  // (`base` in place of the choice's own value: a Sequencer slot's stored `play`)
  const ch = base === undefined ? entry.choice : { ...entry.choice, value: base };
  if (!sig || sig.length === 0) return ch.value;
  const n = ch.options.length;
  const v = sig[0];
  const locked = (ch.listMode ?? 1) === 0;
  if (n === 2) {
    const on = v > 0 ? 1 : 0;
    return locked ? on : on ? 1 - ch.value : ch.value;
  }
  const index = Math.max(0, Math.min(n - 1, Math.floor(v) >> 7));
  return locked ? index : (ch.value + index) % n;
}

/** Connect choice `choice` of module `id` (a source only: "none" takes the cable away); a new cable starts in offset. */
export function setChoiceConn(c: Chain, id: string, choice: string, conn: Conn): Chain {
  return mapModule(c, id, (m) => ({ ...m, choices: (m.choices ?? []).map((x) => (x.id !== choice ? x : conn === "none" ? (({ conn: _c, listMode: _l, ...rest }) => rest)(x) : { ...x, conn, listMode: x.conn && typeof x.conn !== "string" ? (x.listMode ?? 1) : 1 })) }));
}

/** The mode of the cable of choice `choice`: 0 locked, 1 offset. */
export function setChoiceMode(c: Chain, id: string, choice: string, mode: number): Chain {
  return mapModule(c, id, (m) => ({ ...m, choices: (m.choices ?? []).map((x) => (x.id === choice ? { ...x, listMode: mode === 0 ? 0 : 1 } : x)) }));
}

/**
 * The one reader of every input (stage 2a): what the slot, knob or choice `name` of the module at `mi` is connected to gives now. null: not connected (no such input, no cable,
 * a knob or choice on "auto" or "none"); undefined: connected, its source has nothing yet; else the list of 14 bit values as it is. What the input makes of it (the scaling of a slot,
 * the scale and mode of a knob, the option of a choice) is the business of its reader.
 */
export function readInput(c: Chain, mi: number, kind: "slot" | "knob" | "choice", name: string, ctx: LiveContext): Signal | null | undefined {
  const w = wiringOf(c);
  const cable = kind === "slot" ? w.input(mi, name) : kind === "knob" ? (w.knob(mi, name)?.cable ?? null) : (w.choice(mi, name)?.cable ?? null);
  if (cable === null) return null;
  return cable.bus !== undefined ? ctx.buses?.read(cable.h!) : ctx.stream?.read(cable.h!);
}

/**
 * What a knob is connected to gives right now, normalised to 0..1 (14 bit values), or undefined when nothing is connected or
 * the source has no value: a controller of the Track's own MIDI in or of the Control track, or a value another module makes (a Random's
 * value). The page shows it on the knob's arc.
 */
export function knobSource(c: Chain, mi: number, id: string, ctx: LiveContext): number | undefined {
  const f = fraction(readInput(c, mi, "knob", id, ctx) ?? undefined);
  return f === null ? undefined : f;
}

/**
 * The signal that an input slot is connected to right now (a list of 14 bit values), or null when the slot is not connected. A connected slot whose
 * source has no value yet (a Random that did not start) gives 0. The same sources as for a knob: a controller of the Track's own MIDI in or of
 * the Control track, and the values modules make by themselves (a Random's value, 14 bit).
 */
/**
 * The values of a knob with a list input, one for each voice of the list: the list as it is, or with the knob added, as a factor or as an offset around it, as the mode of the knob says.
 * null while the list input is not connected or has nothing on it: the knob is one value then (`liveKnob`).
 */
export function liveVoices(c: Chain, mi: number, id: string, ctx: LiveContext): number[] | null {
  const k = c.modules[mi]?.knobs.find((x) => x.id === id);
  if (!k || !k.list) return null;
  const list = liveSlot(c, mi, k.list.slot, ctx);
  if (!list || list.length === 0) return null;
  const mode = modeOf(k);
  const value = mode === 0 ? 0 : liveKnob(c, mi, id, ctx);
  return list.map((v) => combineVoice(k, mode, v, value));
}

export function liveSlot(c: Chain, mi: number, name: string, ctx: LiveContext): Signal | null {
  const read = readInput(c, mi, "slot", name, ctx);
  if (read === null) return null;
  const signal = read ?? [];
  const m = c.modules[mi];
  const slot = m?.inputs.find((s) => s.name === name);
  const settings = slot?.scaling;
  if (!slot || !settings || !inputCanScale(m, slot) || signal.length === 0) return signal;
  const { scale, offset } = settings;
  if (scale === 127 && offset === 0) return signal;
  const gain = scale / 127;
  const bias = from7(offset);
  return signal.map((v) => Math.max(0, Math.min(SIGNAL_MAX, Math.round(v * gain + bias))));
}
