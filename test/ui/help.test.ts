// Help in every menu: where the page of what a menu is about is, at its place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { helpUrl } from "../../src/ui/help.ts";

test("a control of a module: its row in the module's reference", () => {
  assert.equal(helpUrl({ module: "turing", name: "cv 2" }), "docs/modules/turing.html#ref-cv-n");
  assert.equal(helpUrl({ module: "midi-in", name: "bank msb" }), "docs/modules/midi-in.html#ref-bank-msb");
});

test("a module: its page; a step: editing, a lane: its settings; a Track: Tracks, the Project: Undo, snapshot and files", () => {
  assert.equal(helpUrl({ module: "turing" }), "docs/modules/turing.html");
  assert.equal(helpUrl({ step: true }), "docs/lanes/editing.html");
  assert.equal(helpUrl({ lane: true }), "docs/lanes/settings.html");
  assert.equal(helpUrl({ track: true }), "docs/working/tracks.html");
  assert.equal(helpUrl({ project: true }), "docs/working/keeping.html");
  assert.equal(helpUrl({}), "docs/index.html");
});

test("an input slot and an output: their rows, not the control of the same name", () => {
  assert.equal(helpUrl({ module: "range", name: "pitch", part: "in" }), "docs/modules/range.html#ref-in-pitch");
  assert.equal(helpUrl({ module: "range", name: "pitch", part: "out" }), "docs/modules/range.html#ref-out-pitch");
});
