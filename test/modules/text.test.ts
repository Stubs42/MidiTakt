import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProject, serializeProject } from "../../src/ui/project.ts";
import { initializeModule, parsePreset, serializePreset } from "../../src/ui/preset.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setModuleWidth, upgradeChain } from "../../src/ui/strip.ts";
import { setText } from "../../src/modules/text/ops.ts";
import { setLabel } from "../../src/ui/chain.ts";
import { TEXT_COLS_MAX } from "../../src/modules/text/definition.ts";

const textChain = () => addModule(emptyChain(), "text", 0);

test("a Text module has no inputs, no outputs and no knobs; it is a comment and no part of the note path", () => {
  const c = textChain();
  const m = c.modules[0];
  assert.equal(m.type, "text");
  assert.equal(m.role, "comment");
  assert.deepEqual([m.inputs.length, m.outputs.length, m.knobs.length], [0, 0, 0]);
  assert.equal(m.text, "");
  assert.deepEqual(m.choices?.map((x) => [x.id, x.value]), [["font", 0], ["size", 2]]);
  // between MIDI in and MIDI out it does not break the route
  const route = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "text", 1), "midi-out", 2);
  assert.ok(liveRouteOf(route));
});

test("the text is kept as typed, with its line breaks and spaces; the same text is no change", () => {
  const c = textChain();
  const id = c.modules[0].id;
  const t = "first note\n\n  indented second note\t!";
  const next = setText(c, id, t);
  assert.equal(next.modules[0].text, t);
  assert.equal(setText(next, id, t), next);
  assert.equal(setText(next, "nope", "x"), next);
});

test("text, label, font, size and width survive an upgrade and a save and load of the project", () => {
  let c = textChain();
  const id = c.modules[0].id;
  c = setText(c, id, "line one\nline two");
  c = setLabel(c, id, "Notes");
  c = setChoice(c, id, "font", 1);
  c = setChoice(c, id, "size", 3);
  c = setModuleWidth(c, id, 30);
  const up = upgradeChain(c).modules[0];
  assert.deepEqual([up.text, up.label, up.width], ["line one\nline two", "Notes", 30]);
  const back = parseProject(serializeProject({ name: "P", strips: [{ id: "Track 1", name: "Track 1", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  const m = back.strips[0].chain.modules[0];
  assert.deepEqual([m.text, m.label, m.width, m.choices?.map((x) => x.value)], ["line one\nline two", "Notes", 30, [1, 3]]);
  assert.equal(setModuleWidth(c, id, 999).modules[0].width, TEXT_COLS_MAX);
});

test("a Text preset keeps its text and label, and initialize clears both", () => {
  let c = textChain();
  const id = c.modules[0].id;
  c = setLabel(setText(c, id, "keep me"), id, "Memo");
  const p = parsePreset(serializePreset(c.modules[0], {}));
  assert.ok(typeof p !== "string", String(p));
  if (typeof p === "string") return;
  assert.deepEqual([p.module.text, p.module.label], ["keep me", "Memo"]);
  const init = initializeModule(c, id).modules[0];
  assert.deepEqual([init.text, init.label], ["", undefined]);
});
