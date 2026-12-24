// The old short guide (web/docs.html) became a page that sends to the docs: old links keep working.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("web/docs.html sends to the docs' start page", () => {
  const html = readFileSync("web/docs.html", "utf8");
  assert.match(html, /<meta http-equiv="refresh" content="0; url=docs\/index\.html">/);
  assert.match(html, /<a href="docs\/index\.html">/);
});
