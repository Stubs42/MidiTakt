// Fills the origin of the engine frame into web/index.html, so two deployments of this same folder differ in nothing but their settings: a host takes the frame from the same
// folder as the page, so the two sites only have to serve the same folder. Part of a deployment, not of `npm run build` (a page from a file or from the dev server needs nothing here):
//
//   ENGINE_HOST=berlin-engine.pages.dev npm run build && node scripts/set-engine-host.mjs
//
// It refuses rather than guess: an empty ENGINE_HOST, a name that is not a host, or a page that already names another host (set it back to empty for a fresh deployment to fill in). The
// page's own name is refused by the page itself, not here (a frame from the page's own origin would run on the page's thread).
import { readFileSync, writeFileSync } from "node:fs";

const file = "web/index.html";
const host = (process.env.ENGINE_HOST ?? "").trim();
const meta = /<meta name="(?:miditakt|berlin)-engine" content="([^"]*)">/;

if (!host) {
  console.error("ENGINE_HOST is empty: name the host the engine frame comes from, e.g. ENGINE_HOST=berlin-engine.pages.dev");
  process.exit(1);
}
if (!/^(https?:\/\/)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?(\/.*)?$/i.test(host)) {
  console.error(`ENGINE_HOST "${host}" is not a host[:port] or a URL that ends in "/"`);
  process.exit(1);
}

const html = readFileSync(file, "utf8");
const found = html.match(meta);
if (!found) {
  console.error(`${file}: there is no ${meta.source} to fill in`);
  process.exit(1);
}
if (found[1] === host) {
  console.log(`${file}: the engine frame already comes from ${found[1]}`);
} else if (found[1]) {
  console.error(`${file}: the engine frame already comes from "${found[1]}" — not overwritten (a deployment fills in an empty one; set it back to empty to change it)`);
  process.exit(1);
} else {
  writeFileSync(file, html.replace(meta, `<meta name="miditakt-engine" content="${host}">`));
  console.log(`${file}: the engine frame comes from ${host}`);
}
