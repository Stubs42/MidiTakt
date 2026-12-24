// What a Track sees of the other Tracks' published names (the fields of a chain worked out from the Tracks above and below it), worked out in one place: the page shows them and the
// project store of the engine (small edits) gives them to the engine. Pure.

import { mergeLater, publishedLateNames, publishedNames, publishedTypes, publisherInfo } from "../modules/publish/ops.ts";
import type { Chain, SlotType } from "../modules/types.ts";

/** The fields of a chain that are worked out from the other Tracks, never edited. */
export const DERIVED_FIELDS = ["published", "publishedTypes", "laterPublished", "publishedLate"] as const;

export interface Derived {
  published: string[];
  publishedTypes: Record<string, SlotType>;
  laterPublished?: NonNullable<Chain["laterPublished"]>;
  publishedLate?: string[];
}

/** What each chain (in Track order) sees: the names the Tracks above publish (on time and late), their types, and what the Tracks below publish (for late cables). */
export function derivedOf(chains: readonly Chain[]): Derived[] {
  const lower: NonNullable<Chain["laterPublished"]>[] = [];
  let later: NonNullable<Chain["laterPublished"]> = {};
  for (let i = chains.length - 1; i >= 0; i--) {
    lower[i] = later;
    later = mergeLater(later, publisherInfo(chains[i], Object.keys(later).length));
  }
  const above: string[] = [];
  const aboveLate: string[] = [];
  const types: Record<string, SlotType> = {};
  return chains.map((c, i) => {
    const d: Derived = { published: [...above], publishedTypes: { ...types } };
    if (Object.keys(lower[i]).length) d.laterPublished = lower[i];
    if (aboveLate.length) d.publishedLate = [...aboveLate];
    for (const n of publishedNames(c)) above.push(n);
    for (const n of publishedLateNames(c)) aboveLate.push(n);
    Object.assign(types, publishedTypes(c));
    return d;
  });
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether a chain has these derived fields already. */
export function hasDerived(c: Chain, d: Derived): boolean {
  return (c.published as string[] | undefined) !== undefined && c.published.join("\u0000") === d.published.join("\u0000") && same(c.publishedTypes, d.publishedTypes) && same(c.laterPublished, d.laterPublished) &&
    (c.publishedLate ?? []).join("\u0000") === (d.publishedLate ?? []).join("\u0000");
}

/** The chains with their derived fields worked out; a chain that has them already is the same object. */
export function withDerived(chains: readonly Chain[]): Chain[] {
  const ds = derivedOf(chains);
  return chains.map((c, i) => {
    const d = ds[i];
    if (hasDerived(c, d)) return c;
    const { laterPublished: _l, publishedLate: _p, ...rest } = c;
    return { ...rest, ...d };
  });
}

/** A chain without the port lists of its `device` choices (each screen's view of the ports, never an edit). */
export function withoutPortLists(c: Chain): Chain {
  return { ...c, modules: c.modules.map((m) => (m.choices?.some((x) => x.id === "device") ? { ...m, choices: m.choices.map((x) => (x.id === "device" ? { ...x, options: [] } : x)) } : m)) };
}
