// Copies the data files of the modules (src/**/*.json, e.g. the table of Progress: src/modules/progress/corpus.json) next to their compiled code in web/dist, so the page can load them (tsc only
// copies JSON that is imported, and Progress loads its table only when it needs it). Part of `npm run build`.
// It also marks the edition: built by Cloudflare Pages (CF_PAGES=1) the page is the demo of the website (src/web/edition.ts).
import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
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

if (process.env.CF_PAGES) writeFileSync("web/dist/web/edition.js", "export const edition = { demo: true };\n");
