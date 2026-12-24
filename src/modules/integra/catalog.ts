// The runtime only needs the selected address and control IDs; the web browser loads the catalog on demand.
export type CatalogRow = readonly [
  name: string, category: string, type: string, bank: string, msb: number, lsb: number, program: number,
  controls?: readonly (readonly [cc: number, label: string])[],
];

import type { Module } from "../types.ts";
import { bankAvailable, EXPANSIONS } from "./model.ts";

const expansionTitles = [
  "", "Dynamic Drum Kits", "Concert Piano", "Studio SRX", "Symphonique Strings", "Supreme Dance",
  "Complete Orchestra", "Ultimate Keys", "Platinum Trax", "World Collection", "Big Brass Ensemble",
  "Complete Piano", "Classic EPs", "Ethnic", "Wood Winds", "Session", "A.Guitar", "Brass", "SFX", "HQ PCM",
];

export function bankLabel(bank: string): string {
  const expansion = EXPANSIONS.indexOf(bank);
  return expansion > 0 ? `${bank} · ${expansionTitles[expansion]}` : bank;
}

export interface ToneQuery {
  search: string;
  category: string;
  type: string;
  bank: string;
  showUnavailable: boolean;
}

export interface ToneControl {
  id: string;
  cc: number;
  label: string;
  toggle: boolean;
  initial: number;
}

const commonControls = [
  [7, "Volume", 100], [10, "Pan", 64], [11, "Expression", 127],
] as const;

export function toneControls(tone: CatalogRow): ToneControl[] {
  return [...commonControls, ...(tone[7] ?? [])].map(([cc, label, initial]) => {
    const toggle = cc === 65 || (cc >= 80 && cc <= 82) || /\bMute\b/i.test(label);
    return {
      cc,
      id: `cc${cc}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label,
      toggle,
      initial: initial ?? (toggle ? 0 : 64),
    };
  });
}

function searchTerms(catalog: readonly CatalogRow[], search: string): { field: 0 | 1 | 3; text: string }[] {
  const words = search.toLowerCase().match(/\S+/g) ?? [];
  if (!words.length) return [];
  const normalize = (text: string): string => text.toLowerCase().replace(/\s+/g, " ");
  const banks = new Set(catalog.map((row) => normalize(row[3])));
  const categories = new Set(catalog.map((row) => normalize(row[1])));
  const maxWords = Math.max(...[...banks, ...categories].map((label) => label.split(" ").length), 1);
  const terms: { field: 0 | 1 | 3; text: string }[] = [];
  for (let i = 0; i < words.length;) {
    const label = Array.from({ length: Math.min(maxWords, words.length - i) }, (_, j) => j + 1)
      .reverse()
      .map((length) => ({ length, text: words.slice(i, i + length).join(" ") }))
      .find(({ text }) => banks.has(text) || categories.has(text));
    if (label) {
      terms.push({ field: banks.has(label.text) ? 3 : 1, text: label.text });
      i += label.length;
    } else {
      terms.push({ field: 0, text: words[i] });
      i++;
    }
  }
  return terms;
}

export function findTones(catalog: readonly CatalogRow[], m: Module, query: ToneQuery): CatalogRow[] {
  const terms = searchTerms(catalog, query.search);
  return catalog.filter((row) => {
    const [, category, type, bank] = row;
    return (!query.category || category === query.category) &&
      (!query.type || type === query.type) &&
      (!query.bank || bank === query.bank) &&
      (terms.length > 0 || query.bank || query.showUnavailable || bankAvailable(m, bank)) &&
      terms.every(({ field, text }) => field === 0
        ? row[0].toLowerCase().includes(text) || category.toLowerCase().includes(text)
        : row[field].toLowerCase() === text);
  });
}
