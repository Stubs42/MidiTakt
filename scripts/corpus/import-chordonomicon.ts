// Imports Chordonomicon (Kantarelis et al. 2024, arXiv 2410.22046; CC BY-NC 4.0: non-commercial) into the corpus: downloads/corpus/chordonomicon.jsonl, one song a line. Its songs have no key:
// the key is estimated from the notes of the chords (estimateKey). Reads downloads/chordonomicon_v2.csv. Offline, not part of the app:
//   node --experimental-strip-types scripts/corpus/import-chordonomicon.ts

import { createReadStream, createWriteStream, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { chordonomicon, estimateKey, normalize, stylesOf } from "./notation.ts";
import type { CorpusSong } from "./notation.ts";

/** The fields of a CSV line (double quotes may hold commas). */
function fields(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

mkdirSync("downloads/corpus", { recursive: true });
const out = createWriteStream("downloads/corpus/chordonomicon.jsonl");
const rl = createInterface({ input: createReadStream("downloads/chordonomicon_v2.csv"), crlfDelay: Infinity });
let header: string[] | null = null;
let songs = 0;
let skipped = 0;
for await (const line of rl) {
  const f = fields(line);
  if (!header) {
    header = f;
    continue;
  }
  const row = Object.fromEntries(header.map((h, i) => [h, f[i] ?? ""]));
  // the section marks (`<verse_1>`) are left out: the chords go on across them
  const chords = row.chords.split(/\s+/).filter((t) => t !== "" && !t.startsWith("<")).map(chordonomicon);
  const known = chords.filter((c): c is { pc: number; iv: number[] } => c !== null);
  const key = estimateKey(known);
  if (!key || known.length < 2) {
    skipped++;
    continue;
  }
  const { chords: syms } = normalize(chords, key);
  if (syms.length < 2) {
    skipped++;
    continue;
  }
  // the styles: its main genre and its detailed tags (`'classic country pop' 'nu metal'`)
  const styles = stylesOf(row.main_genre, [...row.genres.matchAll(/'([^']*)'/g)].map((x) => x[1]));
  const song: CorpusSong = { src: "chordonomicon", lic: "CC BY-NC 4.0", ...(row.main_genre ? { genre: row.main_genre } : {}), ...(styles.length > 0 ? { styles } : {}), minor: key.minor, keyEstimated: true, chords: syms };
  out.write(JSON.stringify(song) + "\n");
  songs++;
}
out.end();
console.log("chordonomicon:", songs, "songs,", skipped, "skipped");
