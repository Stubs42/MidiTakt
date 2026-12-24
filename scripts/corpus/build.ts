// Builds the table of Progress from the whole corpus (downloads/corpus/*.jsonl, every source that was imported): in how many songs each chord and each snippet (a run of chords) was seen, as
// numerals in the key, for major and for minor keys. Writes src/modules/progress/corpus.json (only counts, never songs; with the sources and their licences). Offline, not part of the app:
//   node --experimental-strip-types scripts/corpus/build.ts
// (`--without <src>`: leave a source out, e.g. `--without chordonomicon` for a table without non-commercial data. `--max-length 5`: the longest snippet; `--min-songs 2:1,3:10,4:50,5:150`: a snippet
// of each length is kept when at least that many songs have it (the short ones are few, all of them fit; the number of long ones grows fast, only the common ones).)

import { createReadStream, readdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { CHORD_TYPES } from "../../src/modules/progress/standard.ts";
import { STYLES } from "./notation.ts";
import { countSong } from "./count.ts";
import type { CorpusSong } from "./notation.ts";

const without = new Set(process.argv.flatMap((a, i, all) => (all[i - 1] === "--without" ? [a] : [])));
const arg = (name: string, def: number): number => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
/** the snippets: runs of 2 .. MAX_LENGTH chords, counted once per song that has them, kept when at least MIN_SONGS songs have them */
const MAX_LENGTH = arg("--max-length", 5);
const minArg = process.argv.includes("--min-songs") ? process.argv[process.argv.indexOf("--min-songs") + 1] : "2:1,3:10,4:50,5:150";
const MIN_SONGS: Record<number, number> = Object.fromEntries(minArg.split(",").map((x) => x.split(":").map(Number)));
const minFor = (n: number): number => MIN_SONGS[n] ?? MIN_SONGS[Math.max(...Object.keys(MIN_SONGS).map(Number))];
/** a snippet or a context carries its counts by genre only from this many songs on (below, too few songs of a genre to say anything: `--genre-min`) */
const GENRE_MIN = arg("--genre-min", 300);
/** the styles a snippet is counted for besides all songs: a song counts for each style it has; the last place counts the songs with no style (neutral for every style) */
const GENRES = [...STYLES, "none"];
const genresOf = (styles: string[] | undefined): number[] => (styles && styles.length > 0 ? styles.map((x) => STYLES.indexOf(x)).filter((i) => i >= 0) : [STYLES.length]);
/** a snippet: in how many songs, all and by genre ([all, ...GENRES]) */
const snippets = { major: new Map<string, number[]>(), minor: new Map<string, number[]>() };
/** the contexts: a snippet with one chord left open (`_`), in how many songs (with any chord there), all and by genre: the reference of the shares of the chords in that place */
const contexts = { major: new Map<string, number[]>(), minor: new Map<string, number[]>() };
const bump = (m: Map<string, number[]>, k: string, gs: number[]): void => {
  let v = m.get(k);
  if (!v) m.set(k, (v = new Array<number>(GENRES.length + 1).fill(0)));
  v[0]++;
  for (const g of gs) v[g + 1]++;
};
/** the chords of a key: in how many songs each (songs, not plays), all and by genre */
interface Table { songs: number; uni: Record<string, number>; uniG: Map<string, number[]> }
const fresh = (): Table => ({ songs: 0, uni: {}, uniG: new Map() });
/** the counts of the chords and the steps by genre: kept for a chord or a step seen at least this often (`--genre-min-steps`) */
const GENRE_MIN_STEPS = arg("--genre-min-steps", 30);
const tables = { major: fresh(), minor: fresh() };
const sources: Record<string, { lic: string; songs: number }> = {};

for (const file of readdirSync("downloads/corpus").filter((f) => f.endsWith(".jsonl")).sort()) {
  const rl = createInterface({ input: createReadStream(`downloads/corpus/${file}`), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const s = JSON.parse(line) as CorpusSong;
    const base = s.src.split("/")[0];
    if (without.has(base) || without.has(s.src)) continue;
    const t = s.minor ? tables.minor : tables.major;
    t.songs++;
    sources[base] = { lic: s.lic, songs: (sources[base]?.songs ?? 0) + 1 };
    // the snippets of the song, each once (never across a break)
    const seen = new Set<string>();
    const open = new Set<string>();
    let run: string[] = [];
    const flush = (): void => {
      for (let n = 2; n <= MAX_LENGTH; n++) {
        for (let i = 0; i + n <= run.length; i++) {
          const w = run.slice(i, i + n);
          seen.add(w.join(" "));
          for (let g = 0; g < n; g++) open.add(w.map((c, k) => (k === g ? "_" : c)).join(" "));
        }
      }
      run = [];
    };
    for (const c of s.chords) {
      if (c === "|") flush();
      else run.push(c);
    }
    flush();
    const sm = s.minor ? snippets.minor : snippets.major;
    const gs = genresOf(s.styles);
    for (const g of seen) bump(sm, g, gs);
    const cm = s.minor ? contexts.minor : contexts.major;
    for (const g of open) bump(cm, g, gs);
    countSong(t, s.chords, gs, GENRES.length);
  }
}

// only the chords of at least a few songs (the rest is noise, and the table stays small)
const MIN = 5;
const prune = (r: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(r).filter(([, n]) => n >= MIN).sort((a, b) => b[1] - a[1]));
/** the counts by genre of the chords seen in at least GENRE_MIN_STEPS songs: [...GENRES] without the zeros at the end */
const byGenre = (all: Record<string, number>, m: Map<string, number[]>): Record<string, number[]> =>
  Object.fromEntries([...m.entries()].filter(([k]) => (all[k] ?? 0) >= GENRE_MIN_STEPS).map(([k, v]) => {
    let end = v.length;
    while (end > 0 && v[end - 1] === 0) end--;
    return [k, v.slice(0, end)];
  }).filter(([, v]) => (v as number[]).length > 0));
/** a count as it is written: the number for all songs alone when no genre has it, else the list [all, ...GENRES] without the zeros at its end */
const compact = (v: number[]): number | number[] => {
  if (v[0] < GENRE_MIN) return v[0];
  let end = v.length;
  while (end > 1 && v[end - 1] === 0) end--;
  return end === 1 ? v[0] : v.slice(0, end);
};
const lengthOf = (k: string): number => k.split(" ").length;
/** a snippet or context as a key of the table: each chord one character (code 0x100 + root × the number of types + type), the open place `_` (the table within 5 MB; lossless) */
const TYPES = CHORD_TYPES.length;
const encode = (k: string): string => k.split(" ").map((t) => (t === "_" ? "_" : String.fromCharCode(0x100 + Number(t.split(".")[0]) * TYPES + Number(t.split(".")[1])))).join("");
/** the snippets kept (each length its own minimum), and only the contexts a kept snippet needs; a context carries its genres only where a snippet with genres needs it */
const keep = (snips: Map<string, number[]>, ctx: Map<string, number[]>): { snippets: Record<string, number | number[]>; contexts: Record<string, number | number[]> } => {
  const kept = [...snips.entries()].filter(([k, v]) => v[0] >= minFor(lengthOf(k))).sort((a, b) => b[1][0] - a[1][0]);
  const need = new Set<string>();
  const needGenres = new Set<string>();
  for (const [k, v] of kept) {
    const w = k.split(" ");
    for (let g = 0; g < w.length; g++) {
      const c = w.map((x, i) => (i === g ? "_" : x)).join(" ");
      need.add(c);
      if (v[0] >= GENRE_MIN) needGenres.add(c);
    }
  }
  return {
    snippets: Object.fromEntries(kept.map(([k, v]) => [encode(k), compact(v)])),
    contexts: Object.fromEntries([...need].filter((k) => ctx.has(k)).map((k) => [encode(k), needGenres.has(k) ? compact(ctx.get(k)!) : ctx.get(k)![0]])),
  };
};
const keptMajor = keep(snippets.major, contexts.major);
const keptMinor = keep(snippets.minor, contexts.minor);
const table = {
  sources: {
    ...(sources.choco ? { choco: { ...sources.choco, cite: "ChoCo, the Chord Corpus v1.0.0 (de Berardinis, Poltronieri et al., Scientific Data 10, 2023; doi:10.1038/s41597-023-02410-w); its parts under CC BY 4.0" } } : {}),
    ...(sources.chordonomicon ? { chordonomicon: { ...sources.chordonomicon, cite: "Chordonomicon (Kantarelis, Thomas, Lyberatos, Dervakos, Stamou 2024; arXiv:2410.22046); keys estimated" } } : {}),
  },
  key: "a chord is `root.type`: the root as semitones above the root of the key, the type an index of CHORD_TYPES (src/modules/progress/standard.ts); `uni`: in how many songs a chord is played (at least `min`; `chords`: the songs of the key); a snippet (a key of `snippets`: each chord one character, code 0x100 + root × types + type) is a run of chords: in how many songs (at least `minSongs` of its length, up to `maxLength` chords), a number, or [all, ...genres] by `genres`; a context (`_` for the open chord) is a snippet with one chord open: in how many songs with any chord there (the reference of the shares), written the same way",
  min: MIN,
  types: CHORD_TYPES.map((t) => t.names[0]),
  maxLength: MAX_LENGTH,
  minSongs: MIN_SONGS,
  genres: GENRES,
  genreMin: GENRE_MIN,
  major: { songs: tables.major.songs, chords: tables.major.songs, uni: prune(tables.major.uni), uniG: byGenre(tables.major.uni, tables.major.uniG), ...keptMajor },
  minor: { songs: tables.minor.songs, chords: tables.minor.songs, uni: prune(tables.minor.uni), uniG: byGenre(tables.minor.uni, tables.minor.uniG), ...keptMinor },
};
writeFileSync("src/modules/progress/corpus.json", JSON.stringify(table));
console.log("sources", sources);
console.log("major", tables.major.songs, "songs", tables.major.chords, "chords;", "minor", tables.minor.songs, "songs", tables.minor.chords, "chords");
// the size of each part, by length
for (const mode of ["major", "minor"] as const) {
  for (const what of ["snippets", "contexts"] as const) {
    const by: Record<number, { n: number; bytes: number }> = {};
    for (const [k, v] of Object.entries(table[mode][what])) {
      const l = [...k].length;
      by[l] = by[l] ?? { n: 0, bytes: 0 };
      by[l].n++;
      by[l].bytes += k.length + JSON.stringify(v).length + 4;
    }
    console.log(mode, what, Object.entries(by).map(([l, x]) => `${l}: ${x.n} (${(x.bytes / 1e6).toFixed(2)} MB)`).join("  "));
  }
}
console.log("entries: major", Object.keys(table.major.uni).length, "minor", Object.keys(table.minor.uni).length);
