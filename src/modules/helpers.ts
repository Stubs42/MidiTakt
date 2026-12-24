// What the module definitions share: the makers of knobs, slots and choices and the `kind` wrapper.

import { KNOB_STYLES, typeOfName } from "./types.ts";
import type { Choice, InSlot, Knob, Module, ModuleKind, Role } from "./types.ts";

export const mkKnob = (id: string, label: string, min: number, max: number, def: number, unit?: string): Knob => ({
  id, label, min, max, def, value: def, unit, connectable: true, conn: "none", locks: 0,
});
/**
 * The id of a module that draws random values: it goes into its draws in place of the names of the Track and the module, so the values stay
 * when a Track is renamed, and two modules with the same id (and the same kind) draw the same values. A new module gets a random one
 * (`addModule`). It is a knob without a connection; only the Seed module shows it, the others have it in their menu. Shown as `salt` (it salts the draws; "id" read like a
 * name); stored as `id`.
 */
export const idKnob = (): Knob => ({ ...mkKnob("id", "salt", 0, 16383, 0), connectable: false, step: 16, fine: 1, morph: "switch" });
/** The id of a module as a number (see `idKnob`). */
export const idOf = (m: { knobs: { id: string; value: number }[] }): number => Math.round(m.knobs.find((k) => k.id === "id")?.value ?? 0);
/** The channel of MIDI in and MIDI out: a field you can type in, not a knob (and nothing to connect). */
export const channelKnob = (): Knob => ({ ...mkKnob("ch", "channel", 1, 16, 1), connectable: false, field: true, fieldUnits: 2, morph: "switch" });
export const mkSlot = (name: string): InSlot => ({ name, type: typeOfName(name), conn: "auto" });
/** Per-control settings that survive reopening a project or preset. */
export function savedKnobSettings(k: Knob): Pick<Knob, "style" | "displayRange" | "displayUnit" | "userDefault" | "userDefaults" | "holdOnChange" | "snap"> {
  const range = k.displayRange;
  return {
    ...(k.style && KNOB_STYLES.includes(k.style) ? { style: k.style } : {}),
    ...(Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) && range[0] !== range[1]
      ? { displayRange: [range[0], range[1]] } : {}),
    ...(typeof k.displayUnit === "string" ? { displayUnit: k.displayUnit } : {}),
    ...(Array.isArray(k.userDefaults) && k.userDefaults.length > 0 && k.userDefaults.every(Number.isFinite) ? { userDefaults: k.userDefaults } : {}),
    ...(typeof k.userDefault === "number" && Number.isFinite(k.userDefault) ? { userDefault: k.userDefault } : {}),
    ...(k.holdOnChange === true ? { holdOnChange: true } : {}),
    ...(k.snap === true ? { snap: true } : {}),
  };
}

export const mkChoice = (id: string, label: string, options: string[], value = 0): Choice => ({ id, label, options, value });
/**
 * every input of a new module tries to find its source (auto: the nearest output of its name on the left), except a slot its definition marks `manual`, a button (it is
 * pressed by hand), a CC row of a MIDI out and a row of a Publish module (they are made for one cable). A module of a saved project keeps the connections it was saved with.
 */
export const autoSlot = <T extends InSlot>(s: T): T => (s.conn === "none" && !s.manual && !s.button && s.cc === undefined && s.publishAs === undefined ? { ...s, conn: "auto" } : s);

export const kind = (type: string, title: string, role: Role, note: string, rest: () => Pick<Module, "inputs" | "outputs" | "knobs"> & Partial<Module>, single = false): ModuleKind => ({
  type, title, role, note, single,
  make: (id, hue) => {
    const definition = rest();
    return { id, type, title, hue, role, ...definition, knobs: definition.knobs.map((k) =>
      k.defaultUserRange ? { ...k, userRange: [...k.defaultUserRange] } : k) };
  },
});

/**
 * The chord window (ms): the keys of a chord are never pressed at exactly the same time. A module that reads a chord (Harmony) takes what comes in as one operation once it has not
 * changed for this long. One constant for now, to be tuned with a real keyboard; later a setting of the app (how sloppy the player may be).
 */
export const CHORD_WINDOW_MS = 10;

export const NO_INPUT = "(no input)";
export const NO_OUTPUT = "(no output)";

/** How the list shows a device that a module remembers while its port is away. */
export const notConnected = (device: string): string => `(${device} — not connected)`;

/** Mark a module as one that only makes values (a Fader, Knobs, a Scale): the notes of a live route do not pass through it. */
export const valuesOnly = (k: ModuleKind): ModuleKind => ({ ...k, valuesOnly: true });
