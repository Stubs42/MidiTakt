// Which edition the page is. `demo`: the copy on the website, built by Cloudflare Pages (scripts/copy-data.mjs writes this file's compiled form anew when the build runs there,
// CF_PAGES=1); the engine plays in the page, so the page says it is a demo. An install (served by scripts/serve.mjs) is never the demo.

export const edition = { demo: false };
