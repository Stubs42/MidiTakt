// User docs: reading the sources (docs/user/**/*.md) and the names of the pictures (web/docs/pictures/*.png), for the build and the test.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const SOURCES = "docs/user";
export const OUT = "web/docs";

/** the pages, by their path relative to docs/user/ */
export function readSources(dir = SOURCES): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) out.set(relative(dir, p).split("\\").join("/"), readFileSync(p, "utf8"));
    }
  };
  walk(dir);
  return out;
}

/** the pictures and their widths (a PNG's width is in its header, bytes 16–19) */
export function readPictures(dir = join(OUT, "pictures")): Map<string, number> {
  try {
    return new Map(readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => [f.slice(0, -4), readFileSync(join(dir, f)).readUInt32BE(16)]));
  } catch {
    return new Map();
  }
}
