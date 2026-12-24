// The menu builder: every menu is ordered, and its lines placed, by one list.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMenu, parseMenuOrder } from "../src/ui/menu.ts";
import type { MenuEntry } from "../src/ui/menu.ts";

interface It { key: string; label: string; sep?: boolean; chain?: boolean; series?: boolean }
const o = parseMenuOrder("# t\nvalue\nname\n---\nsnap\nvoice n\nclear\n---\nmodule\ntrack\nproject");
const line: It = { key: "", label: "", sep: true };
const it = (key: string, label = key, more: Partial<It> = {}): It => ({ key, label, ...more });
const shape = (list: readonly It[]): string[] => list.map((x) => (x.sep ? "---" : x.label));
const run = (items: It[]) => {
  const warned: [string, string][] = [];
  return { got: shape(buildMenu(items, line, o, (k, why) => warned.push([k, why]))), warned };
};

test("parseMenuOrder skips comments and empty lines and reports a key that stands twice", () => {
  assert.deepEqual(parseMenuOrder("# c\n\na\n---\nb\na").repeated, ["a"]);
  assert.ok(o.index.get("value")! < o.lines[0] && o.lines[0] < o.index.get("snap")!);
  assert.equal(o.index.has("# t"), false);
});

test("buildMenu orders by the list, whatever order the items come in", () => {
  assert.deepEqual(run([it("clear"), it("name"), it("value")]).got, ["value", "name", "---", "clear"]);
});

test("a line shows only between items the menu has", () => {
  assert.deepEqual(run([it("snap"), it("clear")]).got, ["snap", "clear"]);
  assert.deepEqual(run([it("name")]).got, ["name"]);
  assert.deepEqual(run([it("value"), it("project")]).got, ["value", "---", "project"]);
});

test("hand-placed lines are dropped, the list's lines stay", () => {
  assert.deepEqual(run([it("name"), { ...line }, it("value")]).got, ["value", "name"]);
  assert.deepEqual(run([it("name"), { ...line }, it("snap")]).got, ["name", "---", "snap"]);
});

test("a run keeps its order and its own lines", () => {
  const v = (n: number) => it("voice n", `voice ${n}`, { series: true });
  const sep: It = { key: "voice n", label: "", sep: true, series: true };
  assert.deepEqual(run([v(3), v(1), sep, v(2)]).got, ["voice 3", "voice 1", "---", "voice 2"]);
  assert.deepEqual(run([{ ...sep }, v(1), v(2)]).got, ["voice 1", "voice 2"]);
});

test("a repeated key shows once and warns", () => {
  const r = run([it("name", "A"), it("name", "B")]);
  assert.deepEqual(r.got, ["A"]);
  assert.deepEqual(r.warned, [["name", "repeated"]]);
});

test("an unlisted key stands before the path, below the list's line above the path", () => {
  const r = run([it("module", "module", { chain: true }), it("odd"), it("value")]);
  assert.deepEqual(r.got, ["value", "---", "odd", "---", "module"]);
  assert.deepEqual(r.warned, [["odd", "unlisted"]]);
  assert.deepEqual(run([it("odd"), it("value")]).got, ["value", "---", "odd"]);
});

// the final review: the real list keeps a choice's options and its cable modes apart, and a Progress step's chords apart from its methods
test("the list: a line between a choice's options and its cable modes", async () => {
  const { menuOrder } = await import("../src/ui/menuorder.ts");
  const line: MenuEntry = { key: "---", sep: true };
  const out = buildMenu([{ key: "option", series: true }, { key: "option", series: true }, { key: "list mode", series: true }, { key: "list mode", series: true }], line, menuOrder);
  assert.deepEqual(out.map((x) => x.key), ["option", "option", "---", "list mode", "list mode"]);
});

test("the list: a Progress step: clear first, its chords, a line, its methods", async () => {
  const { menuOrder } = await import("../src/ui/menuorder.ts");
  const line: MenuEntry = { key: "---", sep: true };
  const out = buildMenu([{ key: "colour chords" }, { key: "empty the step" }, { key: "chord choice", series: true }, { key: "substitute" }, { key: "borrow" }], line, menuOrder);
  assert.deepEqual(out.map((x) => x.key), ["empty the step", "chord choice", "---", "substitute", "colour chords", "borrow"]);
});
