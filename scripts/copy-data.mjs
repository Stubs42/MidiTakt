// Copies the data files of the modules (src/**/*.json, e.g. the table of Progress: src/modules/progress/corpus.json) next to their compiled code in web/dist, so the page can load them (tsc only
// copies JSON that is imported, and Progress loads its table only when it needs it). Part of `npm run build`.
import { cpSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith(".json") ? [p] : [];
});
for (const file of walk("src")) {
  const to = join("web/dist", relative("src", file));
  mkdirSync(dirname(to), { recursive: true });
  cpSync(file, to);
}
