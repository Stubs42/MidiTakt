import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setModuleWidth, upgradeChain } from "../src/ui/strip.ts";
import { newProject, parseProject, serializeProject } from "../src/ui/project.ts";

test("the width of a module that can be resized: set inside the limits of its kind, and back to the layout", () => {
  let c = addModule(emptyChain(), "turing", 0);
  const w = (): number | undefined => c.modules[0].width;
  assert.equal(w(), undefined);
  c = setModuleWidth(c, "turing", 30);
  assert.equal(w(), 30);
  c = setModuleWidth(c, "turing", 1000);
  assert.equal(w(), 96, "the most");
  c = setModuleWidth(c, "turing", 2);
  assert.equal(w(), 16, "the least: the width of the layout, it is only made wider");
  c = setModuleWidth(c, "turing", undefined);
  assert.equal(w(), undefined);
});

test("a module that cannot be resized keeps no width", () => {
  const c = addModule(emptyChain(), "transposer", 0);
  assert.equal(setModuleWidth(c, "transposer", 40), c);
});

test("the width is saved with the module: it survives an upgrade and a save and load of the project", () => {
  const c = setModuleWidth(addModule(emptyChain(), "turing", 0), "turing", 40);
  assert.equal(upgradeChain(c).modules[0].width, 40);
  const text = serializeProject({ ...newProject(), strips: [{ id: "Track", name: "Track", chain: c }] });
  const back = parseProject(text);
  assert.equal(typeof back, "object");
  assert.equal(typeof back === "object" ? back.strips[0].chain.modules[0].width : -1, 40);
});
