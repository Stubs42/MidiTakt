import { test } from "node:test";
import assert from "node:assert/strict";
import { LABEL_MAX, setLabel, shownName } from "../src/ui/chain.ts";
import { applyPreset, initializeModule, parsePreset, serializePreset } from "../src/ui/preset.ts";
import { parseProject, serializeProject } from "../src/ui/project.ts";
import { addModule, emptyChain } from "../src/ui/strip.ts";

test("a module can be given a name: shown as name [title]; trimmed, cut to its length, empty takes it away", () => {
  const c = addModule(emptyChain(), "random", 0);
  const id = c.modules[0].id;
  assert.equal(shownName(c.modules[0]), "Random");
  const a = setLabel(c, id, "  Bass ");
  assert.equal(a.modules[0].label, "Bass");
  assert.equal(a.modules[0].title, "Random", "the title stays the name of the kind");
  assert.equal(shownName(a.modules[0]), "Bass [Random]");
  assert.equal(setLabel(a, id, "Bass"), a);
  assert.equal(setLabel(c, id, "x".repeat(99)).modules[0].label?.length, LABEL_MAX);
  assert.equal("label" in setLabel(a, id, " ").modules[0], false);
  assert.equal(setLabel(c, id, ""), c);
  // the name may be the title itself: it is a name like any other
  assert.equal(shownName(setLabel(c, id, "Random").modules[0]), "Random [Random]");
});

test("the name is saved with the project and preset, and initialize clears it", () => {
  let c = addModule(emptyChain(), "random", 0);
  const id = c.modules[0].id;
  c = setLabel(c, id, "Lead");
  const back = parseProject(serializeProject({ name: "P", strips: [{ id: "Track 1", name: "Track 1", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.equal(back.strips[0].chain.modules[0].label, "Lead");
  const p = parsePreset(serializePreset(c.modules[0], {}));
  assert.ok(typeof p !== "string");
  if (typeof p === "string") return;
  assert.equal(p.module.label, "Lead");
  const other = setLabel(c, id, "Pad");
  assert.equal(applyPreset(other, id, p.module).modules[0].label, "Lead");
  const legacyFile = JSON.parse(serializePreset(c.modules[0], {}));
  delete legacyFile.module.label;
  const legacy = parsePreset(JSON.stringify(legacyFile));
  assert.ok(typeof legacy !== "string");
  assert.equal(applyPreset(other, id, legacy.module).modules[0].label, "Pad");
  assert.equal("label" in initializeModule(other, id).modules[0], false);
});
