// Imports ChoCo, the Chord Corpus v1.0.0 (its parts under CC BY 4.0 that have a key; the three CC BY-NC-SA parts are left out) into the corpus: downloads/corpus/choco.jsonl, one song a line.
// Reads the JAMS files unpacked from the release into downloads/choco. Offline, not part of the app:
//   node --experimental-strip-types scripts/corpus/import-choco.ts

import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chocoKey, harte, leadsheet, normalize, stylesOf } from "./notation.ts";
import type { CorpusSong } from "./notation.ts";

const ROOT = "downloads/choco/smashub-choco-f7dd3ee/partitions";
const PARTS: Record<string, { notation: "harte" | "m21" | "weimar"; genre: string }> = {
  billboard: { notation: "harte", genre: "pop" }, "biab-internet-corpus": { notation: "harte", genre: "jazz" }, "real-book": { notation: "harte", genre: "jazz" },
  isophonics: { notation: "harte", genre: "pop" }, "robbie-williams": { notation: "harte", genre: "pop" }, wikifonia: { notation: "m21", genre: "" }, weimar: { notation: "weimar", genre: "jazz" },
};
const NAMESPACES = new Set(["chord", "chord_harte", "chord_m21_leadsheet", "chord_weimar"]);

const lines: string[] = [];
const count: Record<string, number> = {};
for (const [part, { notation, genre }] of Object.entries(PARTS)) {
  const dir = join(ROOT, part, "choco", "jams");
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".jams")) continue;
    let j: { annotations: { namespace: string; data: { value: unknown }[] }[] };
    try {
      j = JSON.parse(readFileSync(join(dir, f), "utf8"));
    } catch {
      continue;
    }
    // (one key for the whole song only: a song that changes key is left out)
    const keys = j.annotations.filter((a) => a.namespace === "key_mode").flatMap((a) => a.data);
    if (keys.length !== 1) continue;
    const key = chocoKey(String(keys[0].value));
    const ann = j.annotations.find((a) => NAMESPACES.has(a.namespace));
    if (!key || !ann) continue;
    const chords = ann.data.map((d) => (notation === "harte" ? harte(String(d.value)) : leadsheet(String(d.value), notation === "weimar")));
    const { chords: syms } = normalize(chords, key);
    if (syms.length < 2) continue;
    const styles = stylesOf(genre);
    const song: CorpusSong = { src: `choco/${part}`, lic: "CC BY 4.0", ...(genre ? { genre } : {}), ...(styles.length > 0 ? { styles } : {}), minor: key.minor, chords: syms };
    lines.push(JSON.stringify(song));
    count[part] = (count[part] ?? 0) + 1;
  }
}
mkdirSync("downloads/corpus", { recursive: true });
writeFileSync("downloads/corpus/choco.jsonl", lines.join("\n") + "\n");
console.log("choco:", lines.length, "songs", count);
