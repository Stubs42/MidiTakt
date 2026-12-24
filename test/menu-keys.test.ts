// The keys of the menu items: every menu item has a key, a plain string literal in the source (`key: "range…"`),
// so the list in src/ui/menuorder.ts can be checked against every menu of the app.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { FIELDS, menuOrder, OPERATIONS, PATH } from "../src/ui/menuorder.ts";

const SRC = new URL("../src/", import.meta.url).pathname;

/** The files that make menus: the page (src/web) and the views and menus of the modules (other `key`s, of data, are elsewhere). */
const MENU_FILE = /^(web\/|modules\/.*(view|menu)[^/]*\.ts$)/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !p.endsWith("selftest.ts") && MENU_FILE.test(p.slice(SRC.length)) ? [p] : [];
  });
}

/** Every `key: "…"` literal of the source (key → the files it is in), and every `key: \`` (a template, not allowed). */
export function sourceKeys(): { keys: Map<string, string[]>; templated: string[] } {
  const keys = new Map<string, string[]>();
  const templated: string[] = [];
  for (const f of files(SRC)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/\bkey: "([^"\\]+)"/g)) keys.set(m[1], [...(keys.get(m[1]) ?? []), f.slice(SRC.length)]);
    for (const m of text.matchAll(/\bkey: `/g)) templated.push(`${f.slice(SRC.length)}@${m.index}`);
  }
  return { keys, templated };
}

test("every menu item key is a plain literal", () => {
  const { keys, templated } = sourceKeys();
  assert.deepEqual(templated, []);
  assert.ok(keys.size > 200, `only ${keys.size} keys`);
});

// the list (src/ui/menuorder.ts) and the menus agree: every key of a menu stands in the list, once; the list names nothing that no menu has ("---" is a line, not a key)
test("every key of a menu is in the list", () => {
  assert.deepEqual([...sourceKeys().keys.keys()].filter((k) => k !== "---" && !menuOrder.index.has(k)), []);
});

test("every key in the list is used", () => {
  const { keys } = sourceKeys();
  assert.deepEqual([...menuOrder.index.keys()].filter((k) => !keys.has(k)), []);
});

test("no key stands twice in the list", () => {
  assert.deepEqual(menuOrder.repeated, []);
});

// the order rules: in the list, every property stands above every operation (what a menu item does: clear, copy, paste, store, load, import, export, remove, add, …),
// so no menu shows an operation above a property
test("properties stand above operations in the list", () => {
  const props = [...menuOrder.index.keys()].filter((k) => !OPERATIONS.has(k) && !FIELDS.has(k) && !PATH.has(k) && k !== "◂ back");
  const lastProp = Math.max(...props.map((k) => menuOrder.index.get(k)!));
  const firstOp = Math.min(...[...OPERATIONS].map((k) => menuOrder.index.get(k) ?? Infinity));
  assert.ok(lastProp < firstOp, `property ${props.find((k) => menuOrder.index.get(k) === lastProp)} stands below operation ${[...OPERATIONS].find((k) => menuOrder.index.get(k) === firstOp)}`);
  assert.deepEqual([...OPERATIONS, ...FIELDS, ...PATH].filter((k) => !menuOrder.index.has(k)), []);
});

test("the fields stand at the top, the path at the end", () => {
  const at = (k: string) => menuOrder.index.get(k)!;
  const rest = [...menuOrder.index.keys()].filter((k) => !FIELDS.has(k) && !PATH.has(k) && k !== "◂ back");
  assert.ok(Math.max(...[...FIELDS].map(at)) < Math.min(...rest.map(at)));
  assert.ok(Math.max(...rest.map(at)) < Math.min(...[...PATH].map(at)));
});

test("the module's name is a name, not a label", () => {
  assert.ok(!menuOrder.index.has("label"));
});
