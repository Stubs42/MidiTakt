import { test } from "node:test";
import assert from "node:assert/strict";
import { noteName, parseNote } from "../src/ui/edit.ts";
import { Commands, keyString } from "../src/ui/commands.ts";

test("note names", () => {
  assert.equal(noteName(60), "C4");
  assert.equal(noteName(66), "F#4");
  assert.equal(parseNote("c4"), 60);
  assert.equal(parseNote("Bb2"), 46);
  assert.equal(parseNote("x"), null);
});

test("commands: keys resolve most specific context first; a disabled command is skipped; no double binding", () => {
  const c = new Commands();
  const log: string[] = [];
  c.register({ id: "play", label: "Play", keys: [" "], context: "global", run: () => log.push("play") });
  c.register({ id: "toggle", label: "Toggle", keys: [" "], context: "editor", run: () => log.push("toggle") });
  c.register({ id: "off", label: "Off", keys: ["x"], context: "global", run: () => log.push("off"), enabled: () => false });
  assert.equal(c.resolve(["editor"], " ")?.id, "toggle");
  assert.equal(c.resolve([], " ")?.id, "play");
  assert.equal(c.resolve([], "x"), undefined);
  assert.equal(c.run("off"), false);
  c.bind("editor", "x", "toggle");
  assert.equal(c.resolve(["editor"], "x")?.id, "toggle");
  assert.deepEqual(c.conflicts(), []);
  assert.equal(keyString({ key: "z", ctrlKey: true }), "Ctrl+z");
  assert.equal(keyString({ key: "ArrowLeft", shiftKey: true }), "Shift+ArrowLeft");
  assert.equal(keyString({ key: "+", shiftKey: true }), "+");
});

test("Caps Lock does not change a shortcut: Ctrl with a letter is the letter as Shift makes it", () => {
  assert.equal(keyString({ key: "S", ctrlKey: true }), "Ctrl+s", "Caps Lock on, no Shift");
  assert.equal(keyString({ key: "s", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+S", "Caps Lock on, with Shift");
  assert.equal(keyString({ key: "Z", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+Z");
});

test("a command marked for fields is found while an entry field has the focus; the others are not", () => {
  const c = new Commands();
  c.register({ id: "save", label: "save", keys: ["Ctrl+s"], context: "global", inFields: true, run: () => {} });
  c.register({ id: "undo", label: "undo", keys: ["Ctrl+z"], context: "global", run: () => {} });
  assert.equal(c.resolve([], "Ctrl+s", true)?.id, "save");
  assert.equal(c.resolve([], "Ctrl+z", true), undefined, "a field keeps its own undo");
  assert.equal(c.resolve([], "Ctrl+z")?.id, "undo");
});
