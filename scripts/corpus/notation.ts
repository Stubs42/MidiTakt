// The notations of the chord corpora (scripts/corpus): reading a chord into its root and intervals, and mapping it to the nearest type of the standard model. Shared by the importers.

import { typeOfIntervals } from "../../src/modules/progress/standard.ts";

export const mod12 = (v: number): number => ((v % 12) + 12) % 12;
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A root at the start of a text: the letter and its accidentals (`flat` is the sign of a flat: `b`, or `-` in music21). Returns the pitch class and the rest. */
export function rootOf(t: string, flat: string): { pc: number; rest: string } | null {
  const m = /^([A-Ga-g])/.exec(t);
  if (!m) return null;
  let pc = LETTER[m[1].toUpperCase()];
  let i = 1;
  while (i < t.length && (t[i] === "#" || t[i] === flat || t[i] === "s")) {
    if (t[i] === "s" && flat === "b" && t.startsWith("sus", i)) break;
    pc += t[i] === "#" || t[i] === "s" ? 1 : -1;
    i++;
  }
  return { pc: mod12(pc), rest: t.slice(i) };
}

/** The intervals of a degree in Harte's notation (`b7`, `#5`, `9`, `11`, `13`). */
export function degree(d: string): number | null {
  const m = /^([b#s]*)(\d+)$/.exec(d.trim());
  if (!m) return null;
  const base: Record<number, number> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11, 9: 2, 11: 5, 13: 9 };
  const b = base[Number(m[2])];
  if (b === undefined) return null;
  return mod12(b + [...m[1]].reduce((s, c) => s + (c === "b" ? -1 : 1), 0));
}

const HARTE: Record<string, number[]> = {
  maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], "7": [0, 4, 7, 10], dim7: [0, 3, 6, 9], hdim7: [0, 3, 6, 10],
  minmaj7: [0, 3, 7, 11], maj6: [0, 4, 7, 9], min6: [0, 3, 7, 9], "9": [0, 4, 7, 10, 2], maj9: [0, 4, 7, 11, 2], min9: [0, 3, 7, 10, 2], sus2: [0, 2, 7], sus4: [0, 5, 7],
  "11": [0, 4, 7, 10, 2, 5], min11: [0, 3, 7, 10, 2, 5], "13": [0, 4, 7, 10, 2, 9], maj13: [0, 4, 7, 11, 2, 9], min13: [0, 3, 7, 10, 2, 9], "1": [0], "5": [0, 7],
};

/** A chord in Harte's notation (`C:maj7`, `G:(3,5,b7)`, `D:min(b7)/5`, `C`): its root and its intervals. */
export function harte(v: string): { pc: number; iv: number[] } | null {
  if (v === "N" || v === "X" || v === "") return null;
  const [main] = v.split("/");
  const [r, quality = "maj"] = main.split(":");
  const root = rootOf(r, "b");
  if (!root || root.rest !== "") return null;
  const m = /^([a-z0-9]*)(?:\(([^)]*)\))?$/.exec(quality);
  if (!m) return null;
  let iv = m[1] ? HARTE[m[1]] : m[2] ? [0] : HARTE.maj;
  if (!iv) return null;
  iv = iv.slice();
  for (const d of (m[2] ?? "").split(",").filter((x) => x.trim() !== "")) {
    if (d.trim().startsWith("*")) {
      const x = degree(d.trim().slice(1));
      if (x !== null) iv = iv.filter((y) => y !== x);
    } else {
      const x = degree(d);
      if (x !== null && !iv.includes(x)) iv.push(x);
    }
  }
  return { pc: root.pc, iv };
}

/** A chord in lead-sheet notation (music21: `E-7` = Eb7, `Cmaj7`, `F#m`, `C7 add b9`; Weimar: `F-` = F minor, `Cj7` = Cmaj7, `Dm7b5`, `C79b`). */
export function leadsheet(v: string, weimar: boolean): { pc: number; iv: number[] } | null {
  if (v === "" || v === "NC" || v === "N" || /pedal|power/.test(v)) return null;
  const root = rootOf(v.split("/")[0].replace(/\s+/g, ""), weimar ? "b" : "-");
  if (!root) return null;
  let s = root.rest;
  if (weimar) s = s.replace(/^-/, "m").replace(/j/g, "maj").replace(/79b/g, "7b9").replace(/79#/g, "7#9");
  s = s.replace(/^min/, "m").replace(/^M7/, "maj7").replace(/^Δ/, "maj").replace(/\+$/, "aug").replace(/^\+/, "aug").replace(/^o7/, "dim7").replace(/^o$/, "dim").replace(/^ø7?/, "m7b5").replace(/add/g, "add");
  const base: [RegExp, number[]][] = [
    [/^m7b5/, [0, 3, 6, 10]], [/^dim7/, [0, 3, 6, 9]], [/^dim/, [0, 3, 6]], [/^aug7/, [0, 4, 8, 10]], [/^aug/, [0, 4, 8]], [/^mmaj7|^mM7/, [0, 3, 7, 11]],
    [/^maj13/, [0, 4, 7, 11, 2, 9]], [/^maj9/, [0, 4, 7, 11, 2]], [/^maj7/, [0, 4, 7, 11]], [/^maj/, [0, 4, 7]], [/^m13/, [0, 3, 7, 10, 2, 9]], [/^m11/, [0, 3, 7, 10, 2, 5]],
    [/^m9/, [0, 3, 7, 10, 2]], [/^m7/, [0, 3, 7, 10]], [/^m6/, [0, 3, 7, 9]], [/^m/, [0, 3, 7]], [/^7sus4?/, [0, 5, 7, 10]], [/^sus2/, [0, 2, 7]], [/^sus4?/, [0, 5, 7]],
    [/^13/, [0, 4, 7, 10, 2, 9]], [/^11/, [0, 4, 7, 10, 2, 5]], [/^9/, [0, 4, 7, 10, 2]], [/^7/, [0, 4, 7, 10]], [/^6\/?9/, [0, 4, 7, 9, 2]], [/^6/, [0, 4, 7, 9]], [/^5/, [0, 7]],
  ];
  let iv: number[] = [0, 4, 7];
  for (const [re, set] of base) {
    const m = re.exec(s);
    if (m) {
      iv = set.slice();
      s = s.slice(m[0].length);
      break;
    }
  }
  // the alterations after it (b9, #9, #11, b13, b5, #5, add9 …)
  for (const m of s.matchAll(/(add\s*)?([b#])?(5|9|11|13)/g)) {
    const x = degree(`${m[2] ?? ""}${m[3]}`);
    if (x === null) continue;
    if (m[3] === "5" && m[2]) iv = iv.filter((y) => y !== 7);
    if (!iv.includes(x)) iv.push(x);
  }
  return { pc: root.pc, iv };
}

/** The nearest type of the standard model: the exact one, else with the fewest notes taken off, the extensions first (9th, 13th, 11th), then the altered ones; a power chord or a single note: none. */
const REMOVABLE = [2, 9, 5, 1, 3, 6, 8];
export function typeOf(iv: number[]): number {
  const set = [...new Set(iv.map(mod12))].sort((a, b) => a - b);
  const exact = typeOfIntervals(set);
  if (exact >= 0) return exact;
  const can = REMOVABLE.filter((x) => set.includes(x));
  // every choice of one, two, three notes to take off, in the order of REMOVABLE; the first that is a type wins
  const choose = (k: number, from: number, picked: number[]): number => {
    if (picked.length === k) {
      const rest = set.filter((x) => !picked.includes(x));
      return rest.length >= 3 ? typeOfIntervals(rest) : -1;
    }
    for (let i = from; i < can.length; i++) {
      const r = choose(k, i + 1, [...picked, can[i]]);
      if (r >= 0) return r;
    }
    return -1;
  };
  for (let k = 1; k <= 3; k++) {
    const r = choose(k, 0, []);
    if (r >= 0) return r;
  }
  return set.length <= 2 ? -2 : -1;
}

/** The key of a song, in the ways the parts write it: `C`, `Dm` (Real Book), `C minor` / `E- major` (music21: `-` is a flat), `A:minor` (Harte), `Bb-min` (Weimar: `-` parts the mode).
 * Billboard and Band-in-a-Box give the tonic only: such a key counts as major. */
export function chocoKey(v: string): { pc: number; minor: boolean } | null {
  const t = v.trim();
  const forms: [RegExp, string][] = [[/^([A-G][b#]?)-(maj|min)$/, "b"], [/^([A-G][-#]*) (major|minor)$/, "-"], [/^([A-G][b#]*)(?::(major|minor))?$/, "b"], [/^([A-G][b#]?)(m)$/, "b"]];
  for (const [re, flat] of forms) {
    const m = re.exec(t);
    if (!m) continue;
    const root = rootOf(m[1], flat);
    if (!root || root.rest !== "") return null;
    return { pc: root.pc, minor: !!m[2] && m[2].startsWith("m") && m[2] !== "maj" && m[2] !== "major" };
  }
  return null;
}


/** A chord as Chordonomicon writes it (`C`, `Amin`, `Fs7`, `Csmin7`, `A/Cs`, `Csus4`, `Dno3d`, `Gadd13`, `Emaj911s`): its root and intervals. `s` is a sharp, except in `sus`. */
export function chordonomicon(v: string): { pc: number; iv: number[] } | null {
  const main = v.split("/")[0];
  const m = /^([A-G])(s(?!us)|b)?(.*)$/.exec(main);
  if (!m) return null;
  const pc = mod12(LETTER[m[1]] + (m[2] === "s" ? 1 : m[2] === "b" ? -1 : 0));
  let q = m[3];
  const sets: [string, number[]][] = [
    ["minmaj7", [0, 3, 7, 11]], ["minmaj9", [0, 3, 7, 11, 2]], ["min13", [0, 3, 7, 10, 2, 9]], ["min11", [0, 3, 7, 10, 2, 5]], ["min9", [0, 3, 7, 10, 2]], ["min7", [0, 3, 7, 10]],
    ["minadd13", [0, 3, 7, 9]], ["minadd11", [0, 3, 7, 5]], ["minadd9", [0, 3, 7, 2]], ["minb9", [0, 3, 7, 1]], ["min", [0, 3, 7]],
    ["augmaj9", [0, 4, 8, 11, 2]], ["augmaj7", [0, 4, 8, 11]], ["aug", [0, 4, 8]], ["dim7", [0, 3, 6, 9]], ["dimb7", [0, 3, 6, 10]], ["dim", [0, 3, 6]],
    ["maj7sus2", [0, 2, 7, 11]], ["maj7sus4", [0, 5, 7, 11]], ["maj13", [0, 4, 7, 11, 2, 9]], ["maj11", [0, 4, 7, 11, 2, 5]], ["maj9", [0, 4, 7, 11, 2]], ["maj7", [0, 4, 7, 11]],
    ["7sus4", [0, 5, 7, 10]], ["7sus2", [0, 2, 7, 10]], ["7b9", [0, 4, 7, 10, 1]], ["7", [0, 4, 7, 10]], ["13b9", [0, 4, 7, 10, 1, 9]], ["13b", [0, 4, 7, 10, 8]], ["13", [0, 4, 7, 10, 2, 9]],
    ["11b9", [0, 4, 7, 10, 1, 5]], ["11", [0, 4, 7, 10, 2, 5]], ["9", [0, 4, 7, 10, 2]], ["sus4", [0, 5, 7]], ["sus2", [0, 2, 7]], ["no3d", [0, 7]], ["add13", [0, 4, 7, 9]],
    ["add11", [0, 4, 7, 5]], ["add9", [0, 4, 7, 2]], ["majs9", [0, 4, 7, 11, 3]], ["maj", [0, 4, 7]], ["", [0, 4, 7]],
  ];
  for (const [name, iv] of sets) {
    if (q.startsWith(name)) {
      const rest = q.slice(name.length);
      const out = iv.slice();
      // what is left: alterations (`11s` = #11, `9`)
      for (const a of rest.matchAll(/(\d+)(s|b)?/g)) {
        const x = degree(`${a[2] === "s" ? "#" : a[2] === "b" ? "b" : ""}${a[1]}`);
        if (x !== null && !out.includes(x)) out.push(x);
      }
      q = "";
      return { pc, iv: out };
    }
  }
  return null;
}

/** Krumhansl & Kessler's key profiles (how well each pitch class fits a major and a minor key, from its tonic). */
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const correlation = (a: number[], b: number[]): number => {
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
};

/**
 * The key of a song that has none written (Chordonomicon): the key whose profile fits the notes of its chords best (each chord counts its notes once, its root twice), with a bonus for the key
 * whose tonic chord ends the song (and a smaller one for the one that begins it).
 */
export function estimateKey(chords: { pc: number; iv: number[] }[]): { pc: number; minor: boolean } | null {
  if (chords.length === 0) return null;
  const hist = new Array<number>(12).fill(0);
  for (const c of chords) {
    for (const i of c.iv) hist[mod12(c.pc + i)] += 1;
    hist[c.pc] += 1;
  }
  const isMinorChord = (c: { iv: number[] }): boolean => c.iv.includes(3) && !c.iv.includes(4);
  const last = chords[chords.length - 1];
  const first = chords[0];
  let best: { pc: number; minor: boolean; score: number } | null = null;
  for (let pc = 0; pc < 12; pc++) {
    for (const minor of [false, true]) {
      const prof = (minor ? KK_MINOR : KK_MAJOR).map((_x, i, p) => p[mod12(i - pc)]);
      let score = correlation(hist, prof);
      if (last.pc === pc && isMinorChord(last) === minor) score += 0.15;
      if (first.pc === pc && isMinorChord(first) === minor) score += 0.05;
      if (!best || score > best.score) best = { pc, minor, score };
    }
  }
  return best ? { pc: best.pc, minor: best.minor } : null;
}

/**
 * The styles of the corpus: the main genres, and styles found in the detailed tags of a song (whole words: `dub` is not `dubstep`). A song may have several, or none (then it is neutral
 * for every style).
 */
export { STYLES } from "../../src/modules/progress/styles.ts";
import { STYLES } from "../../src/modules/progress/styles.ts";
const TAG_RULES: [string, RegExp][] = [
  ["blues", /\bblues\b(?! and)/],
  ["latin", /latin|salsa|bossa|samba|bachata|cumbia|tango|bolero|\bmpb\b|reggaeton|mariachi|ranchera|flamenco|merengue|sertanejo|forro|trova|corrido|norteno|vallenato|urbano/],
  ["reggae", /reggae|\bska\b|dancehall|rocksteady|\bdub\b|lovers rock/],
  ["electronic", /electronic|\bedm\b|\bhouse\b|techno|trance|dubstep|synthpop|synthwave|\belectro|drum and bass|downtempo|trip hop|\bambient\b|\bidm\b|chillwave/],
  ["folk", /\bfolk\b/],
  ["gospel", /gospel|worship|christian/],
  ["funk", /\bfunk\b/],
  ["r&b", /r&b|\brnb\b|rhythm and blues|neo soul/],
  ["jazz", /\bjazz\b|bebop|swing|big band/],
  ["metal", /\bmetal\b/],
  ["punk", /\bpunk\b/],
  ["rap", /\brap\b|hip hop|trap/],
  ["country", /country/],
  ["soul", /\bsoul\b/],
];

/** The styles of a song: its main genre (`pop rock` is pop and rock) and what its tags say. */
export function stylesOf(main: string | undefined, tags: string[] = []): string[] {
  const out = new Set<string>();
  if (main === "pop rock") ["pop", "rock"].forEach((x) => out.add(x));
  else if (main && STYLES.includes(main)) out.add(main);
  const low = tags.map((t) => t.toLowerCase());
  for (const [style, re] of TAG_RULES) if (low.some((t) => re.test(t))) out.add(style);
  return STYLES.filter((x) => out.has(x));
}

/** A song of the corpus, normalized: where it is from (and under what licence), its genre, whether its key is minor, and its chords as `root.type` (the root as semitones above the key's root, the
 * type an index of CHORD_TYPES); `|` breaks a run (no chord between). Repeated chords are one. */
export interface CorpusSong {
  src: string;
  lic: string;
  genre?: string;
  /** its styles (STYLES), none: neutral */
  styles?: string[];
  minor: boolean;
  keyEstimated?: boolean;
  chords: string[];
}

/** The chords of a song as the corpus holds them. */
export function normalize(chords: ({ pc: number; iv: number[] } | null)[], key: { pc: number }): { chords: string[]; unmapped: string[] } {
  const out: string[] = [];
  const unmapped: string[] = [];
  for (const c of chords) {
    if (!c) {
      if (out.length > 0 && out[out.length - 1] !== "|") out.push("|");
      continue;
    }
    const type = typeOf(c.iv);
    if (type < 0) {
      if (out.length > 0 && out[out.length - 1] !== "|") out.push("|");
      continue;
    }
    const sym = `${mod12(c.pc - key.pc)}.${type}`;
    if (out[out.length - 1] !== sym) out.push(sym);
  }
  while (out[out.length - 1] === "|") out.pop();
  return { chords: out, unmapped };
}
