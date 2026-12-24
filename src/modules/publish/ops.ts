// Publish: the rows of the module (each takes one output on the left and publishes it under a free name).

import { follow, mapModule, nameSource, outName, outputType, providerHue, renameBusRefs, resolve } from "../../ui/chain.ts";
import type { Chain, InSlot, Module, Provider, SlotType } from "../types.ts";

export const isPublish = (m: Module | undefined): m is Module => !!m && m.type === "publish";

/** What row `slot` of the Publish module at `mi` publishes, as its row shows it: the module (its name, else its kind) and the output, in the module's colour; null: not connected.
 * The output is named as a reader sees it: an Infix by what comes into it. */
export function rowSource(c: Chain, mi: number, slot: string): { text: string; hue: number | null } | null {
  const s = c.modules[mi]?.inputs.find((x) => x.name === slot);
  const p = s ? follow(c, resolve(c, mi, s.name, s.conn)) : null;
  if (!p) return null;
  if (p.module === null) return { text: p.bus ?? p.out, hue: providerHue(c, p) };
  const m = c.modules.find((x) => x.id === p.module);
  const n = nameSource(c, p);
  const nm = n && n.module !== null ? c.modules.find((x) => x.id === n.module) : undefined;
  const out = n && n.module === null ? (n.bus ?? n.out) : nm && n ? outName(nm, n.out) : outName(m!, p.out);
  return m ? { text: `${m.label ?? m.title} › ${out}`, hue: m.hue } : null;
}

/** The names the rows of the Publish modules publish, by `module id / row slot` (a row keeps its key when it is renamed: that is how a rename is seen). */
export function publishedRows(c: Chain): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of c.modules.filter(isPublish)) for (const s of m.inputs) out.set(`${m.id}/${s.name}`, s.publishAs ?? s.name);
  return out;
}

/** The names this chain publishes to the Tracks below, in row order. */
export function publishedNames(c: Chain): string[] {
  return c.modules.filter(isPublish).flatMap((m) => m.inputs.map((s) => s.publishAs ?? s.name));
}

/** The names a strip publishes with the type of what each carries (the type of its row's source). */
export function publishedTypes(c: Chain): Record<string, SlotType> {
  const out: Record<string, SlotType> = {};
  for (const m of c.modules.filter(isPublish)) for (const s of m.inputs) out[s.publishAs ?? s.name] = outputType(c, m, s.publishAs ?? s.name);
  return out;
}

/** The names of this chain's late Publish rows, in row order. */
export function publishedLateNames(c: Chain): string[] {
  return c.modules.filter(isPublish).flatMap((m) => m.inputs.filter((s) => s.publishLate).map((s) => s.publishAs ?? s.name));
}

/**
 * A published name is free for a row (late or on time) if it is not empty and no other row of the project publishes it the same way: a name may be published once on time and once
 * late (a song Track publishes `seq-mem` on time for a Sequencer below, which publishes its own `seq-mem` late for the song).
 */
export function nameFree(c: Chain, name: string, except?: { id: string; slot: string }, late = false): boolean {
  if (name.trim() === "") return false;
  // the Tracks above: `published` has every row's name, `publishedLate` the late ones'
  const count = (list: readonly string[] | undefined): number => (list ?? []).filter((n) => n === name).length;
  const aboveLate = count(c.publishedLate);
  if (late ? aboveLate > 0 : count(c.published) > aboveLate) return false;
  // the Tracks below
  const lower = c.laterPublished?.[name];
  if (lower && (late ? lower.visible : (lower.onTime ?? !lower.visible))) return false;
  return !c.modules.some((m) => isPublish(m) && m.inputs.some((s) => (s.publishAs ?? s.name) === name && !!s.publishLate === late && !(except && m.id === except.id && s.name === except.slot)));
}

/** The default published name for an output: `track.slot`, made unique with a number. */
/**
 * The name a new row publishes by default: the name of the source slot as it is shown (a named lane: its name); if another row publishes it already, `<module
 * name>.<slot name>` (the module's own name, else its kind); if that is taken too, with a number. Also what a copied Publish module's rows are called in the Track it is pasted into.
 */
export function defaultPublishName(c: Chain, p: { module: string; out: string }, except?: { id: string; slot: string }): string {
  const m = c.modules.find((x) => x.id === p.module);
  const slot = m ? outName(m, p.out) : p.out;
  if (nameFree(c, slot, except)) return slot;
  const base = m ? `${m.label ?? m.title}.${slot}` : slot;
  if (nameFree(c, base, except)) return base;
  for (let i = 2; ; i++) if (nameFree(c, `${base} ${i}`, except)) return `${base} ${i}`;
}

/** Add a row to a Publish module for an output on its left (the `+` button picks it). */
export function addPublishRow(c: Chain, id: string, p: Provider): Chain {
  const at = c.modules.findIndex((x) => x.id === id);
  const m = c.modules[at];
  if (!isPublish(m) || p.module === null || resolve(c, at, "", { module: p.module, out: p.out }) === null) return c;
  const used = new Set(m.inputs.map((s) => s.name));
  let n = m.inputs.length + 1;
  while (used.has(`s${n}`)) n++;
  // (a row passes its values on as they are: no scaling)
  const row: InSlot = { name: `s${n}`, conn: { module: p.module, out: p.out }, label: p.out, publishAs: defaultPublishName(c, { module: p.module, out: p.out }), scalable: false };
  return mapModule(c, id, (mm) => ({ ...mm, inputs: [...mm.inputs, row] }));
}

/** Rename what a row publishes; refused if empty or already used. */
export function renamePublishRow(c: Chain, id: string, slot: string, name: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  const want = name.trim();
  const row = isPublish(m) ? m.inputs.find((s) => s.name === slot) : undefined;
  if (!row || !nameFree(c, want, { id, slot }, !!row.publishLate)) return c;
  const previous = row.publishAs ?? slot;
  const renamed = mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.map((s) => (s.name === slot ? { ...s, publishAs: want } : s)) }));
  // (a twin of the other kind keeps the old name: only the cables of this row's kind follow)
  return renameBusRefs(renamed, previous, want, c, twinOf(c, previous, { id, slot }, !!row.publishLate));
}

/** Move the row without changing its slot ID, name or connection. */
export function movePublishRow(c: Chain, id: string, slot: string, offset: number): Chain {
  const module = c.modules.find((item) => item.id === id);
  if (!isPublish(module)) return c;
  const from = module.inputs.findIndex((input) => input.name === slot);
  const to = from + offset;
  if (!Number.isInteger(offset) || offset === 0 || from < 0 || to < 0 || to >= module.inputs.length) return c;
  const inputs = [...module.inputs];
  const [row] = inputs.splice(from, 1);
  inputs.splice(to, 0, row);
  return mapModule(c, id, (item) => ({ ...item, inputs }));
}

export function removePublishRow(c: Chain, id: string, slot: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!isPublish(m)) return c;
  return mapModule(c, id, (mm) => ({ ...mm, inputs: mm.inputs.filter((s) => s.name !== slot) }));
}


export function setPublishLate(c: Chain, id: string, slot: string, enabled: boolean): Chain {
  // (refused when another row publishes the name that way already: a name is published at most once on time and once late)
  const row = c.modules.find((x) => x.id === id)?.inputs.find((s) => s.name === slot);
  if (row && !!row.publishLate !== enabled && !nameFree(c, row.publishAs ?? row.name, { id, slot }, enabled)) return c;
  return mapModule(c, id, (m) => ({
    ...m, inputs: m.inputs.map((s) => s.name === slot ? { ...s, publishLate: enabled } : s),
  }));
}

export function publisherInfo(c: Chain, offset = 0): NonNullable<Chain["laterPublished"]> {
  const types = publishedTypes(c);
  const slots = c.modules.filter(isPublish).flatMap((m) => m.inputs);
  // (a name published both ways: one entry, the late row's type and place, with `onTime`)
  const out: NonNullable<Chain["laterPublished"]> = {};
  slots.forEach((slot, index) => {
    const name = slot.publishAs ?? slot.name;
    const late = slot.publishLate === true;
    const had = out[name];
    const entry = { type: types[name], visible: late, order: offset + index };
    if (!had) out[name] = entry;
    else if (late) out[name] = { ...entry, onTime: true };
    else out[name] = { ...had, onTime: true };
  });
  return out;
}

/** The late information of the Tracks below and of one more Track above them: a name both publish is one entry (visible when either row is late, on time when either is). */
export function mergeLater(lower: NonNullable<Chain["laterPublished"]>, upper: NonNullable<Chain["laterPublished"]>): NonNullable<Chain["laterPublished"]> {
  const out = { ...lower };
  for (const [name, e] of Object.entries(upper)) {
    const had = out[name];
    if (!had) { out[name] = e; continue; }
    const onTime = (e.onTime ?? !e.visible) || (had.onTime ?? !had.visible);
    const keep = e.visible ? e : had.visible ? had : e;
    out[name] = { ...keep, visible: e.visible || had.visible, ...(onTime && (e.visible || had.visible) ? { onTime: true } : {}) };
  }
  return out;
}

/** Whether another row publishes `name` the other way than a row that is `late` (its twin): then the row's kind (late or not), else undefined (every cable of the name is its). */
export function twinOf(c: Chain, name: string, except: { id: string; slot: string }, late: boolean): boolean | undefined {
  return nameFree(c, name, except, !late) ? undefined : late;
}
