// User docs: writes web/docs/ from docs/user/ (pages in Markdown, one template; the stylesheet web/docs/docs.css and the pictures web/docs/pictures/ are kept there).
// Run by `npm run build`. It prints what is wrong in the sources and goes on: test/docs/pages.test.ts is the check.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildSite, siteProblems } from "../src/docs/site.ts";
import { OUT, SOURCES, readPictures, readSources } from "../src/docs/files.ts";

const sources = readSources();
const pictures = readPictures();
const site = buildSite(sources, readFileSync(join(SOURCES, "template.html"), "utf8"), pictures);
for (const [p, html] of site) {
  const to = join(OUT, p);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, html);
}
const problems = siteProblems(sources, pictures).filter((x) => !x.endsWith(": no picture"));
console.log(`docs: ${site.size} pages${problems.length ? `, ${problems.length} problems:\n  ${problems.join("\n  ")}` : ""}`);
