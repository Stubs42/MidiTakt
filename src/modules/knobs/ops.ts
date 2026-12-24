// knobs: the knobs of the module (pure),. The module has any number of knobs (one when it is new; the menu of the module adds one, the menu of a knob removes it). Each knob is a value output
// named as the knob: `knob n` when it is made (n: one more than the largest number the knobs have, so a name is never given twice), or the name the user gave it. Removing a knob never renames the others:
// the cables to them stay; what was connected to the removed one is cut. Each knob has its own settings (the menu of the knob): drawn as a knob or as a number field, its name, its range, and 7 or 14 bit.
// The output is the value of the knob: as it is in 14 bit, times 128 in 7 bit (the value 2 sends 2, or 256).

import { mapModule } from "../../ui/chain.ts";
import { parseHotkey } from "../../ui/hotkeys.ts";
import { mkKnob, savedKnobSettings } from "../helpers.ts";
import type { Chain, Conn, Knob, LayoutItem, Module } from "../types.ts";

/** The longest name of a knob (its label and its slot are small). */
export const KNOB_NAME_MAX = 12;
/** The most knobs a module can have. */
export const KNOBS_MAX = 48;
/** The knobs of a column: the module is a column wider for every three. */
export const KNOBS_PER_COLUMN = 3;
/** The largest value of a knob in 7 bit and in 14 bit. */
export const MAX7 = 127;
export const MAX14 = 16383;

/** How a knob is drawn: a knob, a number field (drag it, or type a number), or a button. */
export const KNOB_WIDGETS = ["knob", "field", "button"] as const;
/** How a knob drawn as a button acts. */
export const BUTTON_MODES = ["click", "push", "toggle"] as const;
export type ButtonMode = (typeof BUTTON_MODES)[number];
export type KnobWidget = (typeof KNOB_WIDGETS)[number];

/** The number in the id of a knob (`k3`: 3), 0 for anything else. */
const numberOf = (k: { id: string }): number => Number(/^k(\d+)$/.exec(k.id)?.[1] ?? 0);

/** Whether a knob of a Knobs module is 14 bit. */
export const isFine = (k: Knob): boolean => !!k.bits14;

/** A new knob of a Knobs module: 7 bit, 0..127, drawn as a knob. */
export function makeKnob(n: number, name = `knob ${n}`): Knob {
  return { ...mkKnob(`k${n}`, name, 0, MAX7, 0) };
}

/** How knob `knob` is drawn: a button when the knob says so (`Knob.button`), a field when the layout of the module has it as a number field (`knobsLayout`), else a knob. */
export const widgetOf = (m: Module, knob: string): KnobWidget => (m.knobs.find((k) => k.id === knob)?.button ? "button" : m.layout?.some((it) => it.value === knob) ? "field" : "knob");

/** The layout of the knobs: columns of three, top to bottom; a field or a button takes the cell of a knob. `fields`: the ids of the knobs drawn as fields. */
export function knobsLayout(knobs: readonly Knob[], fields: ReadonlySet<string>): LayoutItem[] {
  return knobs.map((k, i): LayoutItem => {
    const at: [number, number] = [Math.floor(i / KNOBS_PER_COLUMN) * 2, (i % KNOBS_PER_COLUMN) * 2];
    return k.button ? { at, span: [2, 2], knobButton: k.id } : fields.has(k.id) ? { at, span: [2, 2], value: k.id, label: true } : { at, knob: k.id };
  });
}

/** Whether a knob drawn as a button is on: its value in the upper half of its range. */
export const buttonOn = (k: Pick<Knob, "value" | "min" | "max">): boolean => k.value >= (k.min + k.max) / 2;

/** The module with its outputs (one for each knob, by name) and its layout made from its knobs. */
function settle(m: Module, fields: ReadonlySet<string> = new Set(m.layout?.flatMap((it) => (it.value ? [it.value] : [])) ?? [])): Module {
  return { ...m, outputs: m.knobs.map((k) => k.label), layout: knobsLayout(m.knobs, fields) };
}

/** Every cable in the chain to output `out` of module `id` is cut (an input goes back to none, as a knob). */
function cutOutput(c: Chain, id: string, out: string): Chain {
  const cut = <T extends { conn: Conn }>(s: T): T => (typeof s.conn !== "string" && "module" in s.conn && s.conn.module === id && s.conn.out === out ? { ...s, conn: "none" } : s);
  return { ...c, modules: c.modules.map((x) => ({ ...x, inputs: x.inputs.map(cut), knobs: x.knobs.map(cut) })) };
}

/** Every cable in the chain to output `was` of module `id` goes to `now` (a knob that was renamed: what sends it goes on sending it). */
function moveOutput(c: Chain, id: string, was: string, now: string): Chain {
  const fix = <T extends { conn: Conn }>(s: T): T => (typeof s.conn !== "string" && "module" in s.conn && s.conn.module === id && s.conn.out === was ? { ...s, conn: { module: id, out: now } } : s);
  return { ...c, modules: c.modules.map((x) => ({ ...x, inputs: x.inputs.map(fix), knobs: x.knobs.map(fix) })) };
}

const knobsOf = (c: Chain, id: string): Module | null => {
  const m = c.modules.find((x) => x.id === id);
  return m && m.type === "knobs" ? m : null;
};

/** Add a knob at the end: `knob n`, n one more than the largest number of the knobs there are (and a name no knob has). */
export function addKnob(c: Chain, id: string): Chain {
  const m = knobsOf(c, id);
  if (!m || m.knobs.length >= KNOBS_MAX) return c;
  let n = Math.max(0, ...m.knobs.map(numberOf)) + 1;
  while (m.knobs.some((k) => k.label === `knob ${n}` || k.id === `k${n}`)) n++;
  return mapModule(c, id, (x) => settle({ ...x, knobs: [...x.knobs, makeKnob(n)] }));
}

/** Remove a knob (not the last one): its output is gone and what was connected to it is cut; the other knobs keep their names and their cables. */
export function removeKnob(c: Chain, id: string, knob: string): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k || m.knobs.length <= 1) return c;
  return cutOutput(mapModule(c, id, (x) => settle({ ...x, knobs: x.knobs.filter((y) => y.id !== knob) })), id, k.label);
}

/** The name of a knob (its label and its output). */
export const knobName = (m: Module, knob: string): string => m.knobs.find((k) => k.id === knob)?.label ?? "";

/**
 * Give a knob a name (an empty name is `knob n` of its id again). The name must be different from the names of the other knobs. Its label and its output change, and so does every connection to the output
 * (a CC row of MIDI out that sends the knob goes on sending it). Returns the same chain when the name is not allowed or does not change anything.
 */
export function renameKnob(c: Chain, id: string, knob: string, name: string): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k) return c;
  const now = name.trim().slice(0, KNOB_NAME_MAX) || `knob ${numberOf(k)}`;
  if (now === k.label || m.knobs.some((x) => x.id !== knob && x.label === now)) return c;
  const renamed = mapModule(c, id, (x) => settle({ ...x, knobs: x.knobs.map((y) => (y.id === knob ? { ...y, label: now } : y)) }));
  return moveOutput(renamed, id, k.label, now);
}

/** Draw a knob as a knob, as a number field or as a button (a push button, half high, to begin with; it goes to off, the bottom of its range, unless it is at the top). */
export function setKnobWidget(c: Chain, id: string, knob: string, widget: KnobWidget): Chain {
  const m = knobsOf(c, id);
  if (!m || !m.knobs.some((k) => k.id === knob) || widgetOf(m, knob) === widget) return c;
  const fields = new Set(m.layout?.flatMap((it) => (it.value ? [it.value] : [])) ?? []);
  if (widget === "field") fields.add(knob);
  else fields.delete(knob);
  const knobs = m.knobs.map((k) => {
    if (k.id !== knob) return k;
    const { button: _b, ...rest } = k;
    void _b;
    return widget === "button" ? { ...rest, button: { mode: "push" as const }, value: k.value >= k.max ? k.max : k.min } : rest;
  });
  return mapModule(c, id, (x) => settle({ ...x, knobs }, fields));
}

/** The most characters of the unit of a knob. */
export const KNOB_SUFFIX_MAX = 8;

/** The unit a knob's number is followed by, exactly as typed (`/16`, ` ms`); empty: none. */
export function setKnobSuffix(c: Chain, id: string, knob: string, text: string): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  const suffix = text.slice(0, KNOB_SUFFIX_MAX);
  if (!m || !k || (k.suffix ?? "") === suffix) return c;
  return mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.map((y) => {
    if (y.id !== knob) return y;
    const { suffix: _s, ...rest } = y;
    void _s;
    return suffix === "" ? rest : { ...rest, suffix };
  }) }));
}

/** How a knob drawn as a button acts. A toggle keeps its state; a push or a click button is off when it is set. */
export function setKnobButton(c: Chain, id: string, knob: string, next: { mode?: ButtonMode }): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k?.button) return c;
  const mode = next.mode ?? k.button.mode;
  if (mode === k.button.mode) return c;
  return mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.map((y) => (y.id === knob ? { ...y, button: { ...y.button, mode }, value: mode === "toggle" ? y.value : y.min } : y)) }));
}

/** A key read from a file is one a button can have (a file edited by hand may hold anything). */
const hotkeySaved = (key: string): boolean => { const p = parseHotkey(key); return "key" in p && p.key === key; };

/** The key of the computer keyboard that plays a button; null: none. A knob that is not a button takes none. */
export function setKnobKey(c: Chain, id: string, knob: string, key: string | null): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k?.button || (k.button.key ?? null) === key) return c;
  return mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.map((y) => {
    if (y.id !== knob || !y.button) return y;
    const { key: _old, ...rest } = y.button;
    void _old;
    return { ...y, button: key === null ? rest : { ...rest, key } };
  }) }));
}

/**
 * The range of a knob, in the numbers it shows (0..127 in 7 bit, 0..16383 in 14 bit): the lowest and the highest value it can have (min may be above max: the knob turns the other way).
 * The value is kept inside it. Returns the same chain for a range that is not whole numbers inside the depth of the knob.
 */
export function setKnobRange(c: Chain, id: string, knob: string, min: number, max: number): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k || !Number.isInteger(min) || !Number.isInteger(max) || min === max) return c;
  const top = isFine(k) ? MAX14 : MAX7;
  if (min < 0 || max < 0 || min > top || max > top) return c;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.map((y) => (y.id === knob ? { ...y, min: lo, max: hi, def: Math.max(lo, Math.min(hi, y.def)), value: Math.max(lo, Math.min(hi, y.value)) } : y)) }));
}

/** The default of a knob: the value a double click (and `reset to default`) sets; a whole number inside its range. Returns the same chain for a value that is not one. */
export function setKnobDefault(c: Chain, id: string, knob: string, value: number): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k || !Number.isInteger(value) || value < k.min || value > k.max || value === k.def) return c;
  return mapModule(c, id, (x) => ({ ...x, knobs: x.knobs.map((y) => (y.id === knob ? { ...y, def: value } : y)) }));
}

/**
 * A knob in 7 bit (its values 0..127 are sent times 128) or in 14 bit (0..16383, sent as they are). The value and the range are converted so that the knob sends the same: 7 → 14 bit times 128 (127 is 16256,
 * the top of the range 127 is 16383), 14 → 7 bit divided by 128.
 */
export function setKnobBits(c: Chain, id: string, knob: string, bits: 7 | 14): Chain {
  const m = knobsOf(c, id);
  const k = m?.knobs.find((x) => x.id === knob);
  if (!m || !k || (bits === 14) === isFine(k)) return c;
  const up = (v: number): number => Math.min(MAX14, Math.round(v) * 128);
  const down = (v: number): number => Math.max(0, Math.min(MAX7, Math.round(v) >> 7));
  const conv = bits === 14 ? up : down;
  return mapModule(c, id, (x) => ({
    ...x,
    knobs: x.knobs.map((y) => {
      if (y.id !== knob) return y;
      const { bits14: _b, ...rest } = y;
      void _b;
      return { ...rest, ...(bits === 14 ? { bits14: true } : {}), min: conv(y.min), max: bits === 14 && y.max === MAX7 ? MAX14 : conv(y.max), def: conv(y.def), value: conv(y.value), ...(y.userDefault !== undefined ? { userDefault: conv(y.userDefault) } : {}), ...(y.userDefaults ? { userDefaults: y.userDefaults.map(conv) } : {}), ...(y.defaults ? { defaults: y.defaults.map(conv) } : {}) };
    }),
  }));
}

/**
 * A Knobs module as it was saved, brought up to date (what a load does; the template has one knob). The knobs it was saved with stay, with their names, ranges, values and cables; a module of the time
 * before (three knobs `k1`..`k3`, names in `names`, one depth for all in the choice `depth`) gets its names on the knobs and the depth on each knob.
 */
export function upgradeKnobs(saved: Module, template: Module): Module {
  const depth = saved.choices?.find((x) => x.id === "depth")?.value ?? 0;
  const raw = saved.knobs.filter((k) => numberOf(k) > 0);
  const knobs: Knob[] = (raw.length > 0 ? raw : template.knobs).slice(0, KNOBS_MAX).map((k) => {
    const n = numberOf(k);
    const oldName = saved.names?.[n - 1]?.trim();
    const label = (oldName || k.label || `knob ${n}`).slice(0, KNOB_NAME_MAX);
    const fine = depth === 1 || !!k.bits14;
    const top = fine ? MAX14 : MAX7;
    const clamp = (v: number, d: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(top, Math.round(v))) : d);
    let min = clamp(k.min, 0);
    let max = clamp(k.max, top);
    if (min === max) [min, max] = [0, top];
    if (min > max) [min, max] = [max, min];
    const base = makeKnob(n, label);
    return {
      ...base,
      ...savedKnobSettings(k),
      ...(k.listMode !== undefined ? { listMode: k.listMode } : {}),
      ...(fine ? { bits14: true } : {}),
      min,
      max,
      def: Math.max(min, Math.min(max, clamp(k.def, min))),
      value: Math.max(min, Math.min(max, clamp(k.value, min))),
      conn: k.conn ?? "none",
      locks: k.locks ?? 0,
      ...(k.scale !== undefined ? { scale: k.scale } : {}),
      // the unit after its number, as it was typed
      ...(typeof k.suffix === "string" && k.suffix !== "" ? { suffix: k.suffix.slice(0, KNOB_SUFFIX_MAX) } : {}),
      // drawn as a button: what it was saved with, if it is one of the modes
      ...(k.button && (BUTTON_MODES as readonly string[]).includes(k.button.mode) ? { button: { mode: k.button.mode, ...(typeof k.button.key === "string" && hotkeySaved(k.button.key) ? { key: k.button.key } : {}) } } : {}),
    };
  });
  // a name used twice (a file edited by hand): the second one gets its default
  const seen = new Set<string>();
  for (const k of knobs) {
    if (seen.has(k.label)) k.label = `knob ${numberOf(k)}`;
    seen.add(k.label);
  }
  const { names: _n, choices: _c, ...rest } = saved;
  void _n;
  void _c;
  const fields = new Set((saved.layout ?? []).flatMap((it) => (it.value ? [it.value] : [])));
  return settle({ ...rest, title: template.title, role: template.role, inputs: [], knobs }, fields);
}
