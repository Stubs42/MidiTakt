// The scenes of a project and the morph between two of them. Pure: no browser, no modules.
//
// A scene is a set of stored numbers, one for each widget (a knob, a choice, or the push of a gate button: 1 on, 0 off) that is *in* the scene. A widget is named by its key: Track, module id, kind and id. The Crossfader module morphs
// from the scene at A to the scene at B: only a widget that has a value in both scenes is touched.

/** What a scene stores a value for: a knob, a choice, or the push of a gate button (the `repeat` of a Repeat, the gate of a Fader: 1 is on). */
export type WidgetKind = "knob" | "choice" | "push";

export interface Scene {
  name: string;
  /** the colour of the scene: a hue (one of the hues of the Tracks), or none; a category for the eye (risers, drops, sweeps) on the buttons and the fader of a Crossfader */
  color?: number;
  /** the stored value of each widget that is in the scene, by key */
  values: Record<string, number>;
  /**
   * how a Crossfader takes a knob on this scene's half of its way, by key, where it is not the default of the knob's kind: `fade` moves it along the line to the other scene's value,
   * `switch` holds this scene's value up to the middle. A property of the knob *and* the scene: one knob can fade in one scene and switch in another
   */
  modes?: Record<string, KnobMorph>;
}

/** How a Crossfader takes a knob on the half of its way that belongs to a scene. */
export type KnobMorph = "fade" | "switch";

export interface Scenes {
  scenes: Scene[];
}

/** The most scenes (the numbers A and B of a Crossfader are knobs: 1..MAX_SCENES). */
export const MAX_SCENES = 64;

export const newScenes = (): Scenes => ({ scenes: [] });

const SEP = "\u001f";

/** The key of a widget: the Track (by name), the module (by id), the kind and the id of the knob or choice. */
export const widgetKey = (track: string, moduleId: string, kind: WidgetKind, id: string): string => [track, moduleId, kind, id].join(SEP);

export interface WidgetRef {
  track: string;
  moduleId: string;
  kind: WidgetKind;
  id: string;
}

/** The parts of a key (null: not a key). */
export function parseKey(key: string): WidgetRef | null {
  const p = key.split(SEP);
  if (p.length !== 4 || (p[2] !== "knob" && p[2] !== "choice" && p[2] !== "push")) return null;
  return { track: p[0], moduleId: p[1], kind: p[2], id: p[3] };
}

/** A name for a new scene: `Scene n` with the least n that is free. */
export function freeSceneName(s: Scenes): string {
  const names = new Set(s.scenes.map((x) => x.name));
  for (let n = 1; ; n++) if (!names.has(`Scene ${n}`)) return `Scene ${n}`;
}

/** Add an empty scene at the end (without a name: the next free `Scene n`). Nothing changes at the limit. */
export function addScene(s: Scenes, name?: string): Scenes {
  if (s.scenes.length >= MAX_SCENES) return s;
  return { scenes: [...s.scenes, { name: name?.trim() || freeSceneName(s), values: {} }] };
}

/** A copy of scene `i` as a new scene at the end, with the name `<name> copy` (the next free one), the same colour and the same values. Nothing changes at the limit. */
export function duplicateScene(s: Scenes, i: number): Scenes {
  const from = s.scenes[i];
  if (!from || s.scenes.length >= MAX_SCENES) return s;
  const names = new Set(s.scenes.map((x) => x.name));
  let name = `${from.name} copy`;
  for (let n = 2; names.has(name); n++) name = `${from.name} copy ${n}`;
  return { scenes: [...s.scenes, { name, ...(from.color !== undefined ? { color: from.color } : {}), values: { ...from.values }, ...(from.modes ? { modes: { ...from.modes } } : {}) }] };
}

/** Put values into scene `i` (copy and paste): a widget that is not in the scene is added to it, one that is gets the new value. */
export function pasteValues(s: Scenes, i: number, values: Record<string, number>): Scenes {
  if (i < 0 || i >= s.scenes.length) return s;
  const have = s.scenes[i].values;
  const changed = Object.entries(values).filter(([k, v]) => Number.isFinite(v) && have[k] !== v);
  if (changed.length === 0) return s;
  return { scenes: s.scenes.map((x, k) => (k === i ? { ...x, values: { ...x.values, ...Object.fromEntries(changed) } } : x)) };
}

/** Take scene `i` away (a scene that comes after it moves up one place). */
export function removeScene(s: Scenes, i: number): Scenes {
  if (i < 0 || i >= s.scenes.length) return s;
  return { scenes: s.scenes.filter((_x, k) => k !== i) };
}

/** Rename scene `i` (an empty name changes nothing). */
export function renameScene(s: Scenes, i: number, name: string): Scenes {
  const n = name.trim();
  if (n === "" || i < 0 || i >= s.scenes.length || s.scenes[i].name === n) return s;
  return { scenes: s.scenes.map((x, k) => (k === i ? { ...x, name: n } : x)) };
}

/** Give scene `i` a colour (a hue), or none (`undefined`). */
export function colorScene(s: Scenes, i: number, color: number | undefined): Scenes {
  if (i < 0 || i >= s.scenes.length || s.scenes[i].color === color) return s;
  return { scenes: s.scenes.map((x, k) => {
    if (k !== i) return x;
    const { color: _was, ...rest } = x;
    void _was;
    return color === undefined ? rest : { ...rest, color };
  }) };
}

/** Store `value` for a widget in scene `i` (the widget is in the scene then). Nothing else changes. */
export function storeValue(s: Scenes, i: number, key: string, value: number): Scenes {
  if (i < 0 || i >= s.scenes.length || !Number.isFinite(value) || s.scenes[i].values[key] === value) return s;
  return { scenes: s.scenes.map((x, k) => (k === i ? { ...x, values: { ...x.values, [key]: value } } : x)) };
}

/**
 * Fill a row of the table: the first value that the widget has among the scenes `among` (in their order) goes into every one of them that does not have the widget yet (the others keep their values). Nothing changes
 * when none of them has a value.
 */
export function fillValues(s: Scenes, key: string, among: readonly number[]): Scenes {
  const first = among.map((i) => s.scenes[i]).find((sc) => sc && key in sc.values);
  if (!first) return s;
  let next = s;
  for (const i of among) if (s.scenes[i] && !(key in s.scenes[i].values)) next = storeValue(next, i, key, first.values[key]);
  return next;
}

/** Take a widget out of the scenes `among` (the scenes of the table); the other scenes keep it. */
export function removeFromScenes(s: Scenes, key: string, among: readonly number[]): Scenes {
  let next = s;
  for (const i of among) next = removeValue(next, i, key);
  return next;
}

/** Take a widget out of scene `i` (its fade or switch there too). */
export function removeValue(s: Scenes, i: number, key: string): Scenes {
  if (i < 0 || i >= s.scenes.length || !(key in s.scenes[i].values)) return s;
  return { scenes: s.scenes.map((x, k) => (k === i ? withModes({ ...x, values: Object.fromEntries(Object.entries(x.values).filter(([q]) => q !== key)) }, x.modes ? Object.fromEntries(Object.entries(x.modes).filter(([q]) => q !== key)) : undefined) : x)) };
}

/** A scene with these modes (none: the field goes). */
function withModes(x: Scene, modes: Record<string, KnobMorph> | undefined): Scene {
  const { modes: _m, ...rest } = x;
  void _m;
  return modes && Object.keys(modes).length > 0 ? { ...rest, modes } : rest;
}

/** How a Crossfader takes the knob `key` on the half of scene `i`: what the scene says, else the default of the knob's kind. */
export function sceneMode(s: Scenes, i: number, key: string, kindDefault: KnobMorph): KnobMorph {
  return s.scenes[i]?.modes?.[key] ?? kindDefault;
}

/** Set how a Crossfader takes the knob `key` on the half of scene `i`; the default of the kind is not stored. Only a knob that is in the scene has a mode there. */
export function setSceneMode(s: Scenes, i: number, key: string, mode: KnobMorph, kindDefault: KnobMorph): Scenes {
  const sc = s.scenes[i];
  const stored = mode === kindDefault ? undefined : mode;
  if (!sc || !(key in sc.values) || sc.modes?.[key] === stored) return s;
  const modes = Object.fromEntries(Object.entries(sc.modes ?? {}).filter(([q]) => q !== key));
  if (mode !== kindDefault) modes[key] = mode;
  return { scenes: s.scenes.map((x, k) => (k === i ? withModes(x, modes) : x)) };
}

/** The numbers of the scenes (0 based) that a widget is in. */
export function scenesOf(s: Scenes, key: string): number[] {
  return s.scenes.flatMap((x, i) => (key in x.values ? [i] : []));
}

/** Every widget that is in any scene, in the order it was first stored. */
export function allKeys(s: Scenes): string[] {
  const seen = new Set<string>();
  for (const x of s.scenes) for (const k of Object.keys(x.values)) seen.add(k);
  return [...seen];
}

/**
 * What the morph sets: the widgets that have a value in both scenes, with the value at `position` (0..1). A choice is A's value below `switchAt` and B's from it. A knob: each scene rules its half of the way:
 * a scene that fades it moves it along the line between the two values, one that switches it holds its own value there. Both fade: one line; both switch: a jump in the middle; A fades and B
 * switches: the line up to the middle, then B's value; A switches and B fades: A's value up to the middle, then the line on. `switchByKind` says the default of a knob's kind (a seed switches).
 */
export function morph(s: Scenes, a: number, b: number, position: number, switchAt = 0.5, switchByKind: (key: string) => boolean = () => false): { key: string; kind: WidgetKind; value: number }[] {
  const sa = s.scenes[a];
  const sb = s.scenes[b];
  if (!sa || !sb) return [];
  const p = Math.max(0, Math.min(1, position));
  const out: { key: string; kind: WidgetKind; value: number }[] = [];
  for (const [key, va] of Object.entries(sa.values)) {
    const vb = sb.values[key];
    const ref = parseKey(key);
    // (a push is no value that is written: see `pushesOn`)
    if (vb === undefined || !ref || ref.kind === "push") continue;
    if (ref.kind === "choice") {
      out.push({ key, kind: ref.kind, value: p >= switchAt ? vb : va });
      continue;
    }
    const def: KnobMorph = switchByKind(key) ? "switch" : "fade";
    const half = p >= switchAt ? b : a;
    const held = sceneMode(s, half, key, def) === "switch";
    out.push({ key, kind: ref.kind, value: held ? (half === b ? vb : va) : va + (vb - va) * p });
  }
  return out;
}

/**
 * The pushes that a Crossfader holds now: a push button has no state of its own; the Crossfader presses it while its leading scene (A below `switchAt`, B from it: the switch is in the middle, as
 * for a choice) has the push on. A scene that does not have the push has it off.
 */
export function pushesOn(s: Scenes, a: number, b: number, position: number, switchAt = 0.5): string[] {
  const lead = Math.max(0, Math.min(1, position)) >= switchAt ? s.scenes[b] : s.scenes[a];
  if (!lead || !s.scenes[a] || !s.scenes[b]) return [];
  return Object.entries(lead.values).filter(([key, v]) => v >= 0.5 && parseKey(key)?.kind === "push").map(([key]) => key);
}

/** Take away every value whose widget is gone (`exists` says whether a Track, module and widget are still there): a Track or a module that was removed, a knob that a module does not have any more. */
export function prune(s: Scenes, exists: (ref: WidgetRef) => boolean): Scenes {
  let changed = false;
  const scenes = s.scenes.map((x) => {
    const keep = Object.entries(x.values).filter(([k]) => {
      const r = parseKey(k);
      return !!r && exists(r);
    });
    if (keep.length === Object.keys(x.values).length) return x;
    changed = true;
    const kept = new Set(keep.map(([k]) => k));
    return withModes({ ...x, values: Object.fromEntries(keep) }, x.modes ? Object.fromEntries(Object.entries(x.modes).filter(([k]) => kept.has(k))) : undefined);
  });
  return changed ? { scenes } : s;
}

/** Scenes read from a file: what is valid is kept (a scene needs a name; a value needs to be a finite number), the rest is dropped. */
export function checkScenes(v: unknown): Scenes {
  if (typeof v !== "object" || v === null || !Array.isArray((v as { scenes?: unknown }).scenes)) return newScenes();
  const scenes: Scene[] = [];
  for (const x of (v as { scenes: unknown[] }).scenes.slice(0, MAX_SCENES)) {
    if (typeof x !== "object" || x === null) continue;
    const o = x as { name?: unknown; values?: unknown; color?: unknown; modes?: unknown };
    if (typeof o.name !== "string" || o.name.trim() === "") continue;
    const values: Record<string, number> = {};
    if (typeof o.values === "object" && o.values !== null) for (const [k, n] of Object.entries(o.values as Record<string, unknown>)) if (typeof n === "number" && Number.isFinite(n) && parseKey(k)) values[k] = n;
    const modes: Record<string, KnobMorph> = {};
    if (typeof o.modes === "object" && o.modes !== null) for (const [k, m] of Object.entries(o.modes as Record<string, unknown>)) if ((m === "fade" || m === "switch") && k in values) modes[k] = m;
    scenes.push({ name: o.name.trim(), ...(typeof o.color === "number" && Number.isFinite(o.color) ? { color: o.color } : {}), values, ...(Object.keys(modes).length > 0 ? { modes } : {}) });
  }
  return { scenes };
}
