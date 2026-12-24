// Undo of one's own: a screen is a browser tab, kept across reloads (its id in the tab's session storage); what an undo left is said in its status line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepScreenId, leftMessage, SCREEN_KEY, tabScreenId } from "../src/web/screenid.ts";

const storage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

test("the tab's id is kept: the same storage gives the same id after the page went", () => {
  const s = storage();
  const id = tabScreenId(s);
  keepScreenId(s, id);
  assert.equal(tabScreenId(s), id);
  assert.ok(id.length >= 8);
});

test("no storage gives an id that is new each time", () => {
  assert.notEqual(tabScreenId(null), tabScreenId(null));
});

test("two tabs (two storages) have two ids", () => {
  assert.notEqual(tabScreenId(storage()), tabScreenId(storage()));
});

test("the left message reads as the spec says", () => {
  assert.equal(leftMessage("undone", { count: 2, names: ["cutoff of Random in Bass"] }), "Undo: 2 values left as they are, changed since on another screen (cutoff of Random in Bass, …)");
  assert.equal(leftMessage("undone", { count: 1, names: ["cutoff of Random in Bass"] }), "Undo: 1 value left as it is, changed since on another screen (cutoff of Random in Bass)");
  assert.equal(leftMessage("redone", { count: 3, names: ["a in T", "b in T", "c in T"] }), "Redo: 3 values left as they are, changed since on another screen (a in T, b in T, c in T)");
});

test("a duplicated tab (its storage copied while the first tab is open) gets a new id; a reload keeps it", () => {
  const s = storage();
  const id = tabScreenId(s);
  const copy = storage();
  const had = s.getItem(SCREEN_KEY);
  if (had) copy.setItem(SCREEN_KEY, had);
  assert.notEqual(tabScreenId(copy), id, "the duplicate is another screen");
  keepScreenId(s, id);
  assert.equal(tabScreenId(s), id, "the first tab reloaded is the same screen");
});
