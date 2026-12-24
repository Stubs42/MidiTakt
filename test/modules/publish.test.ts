import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addPublishRow,
  publishedNames,
  removePublishRow,
  renamePublishRow,
  demoChain,
} from "../../src/ui/strip.ts";

test("Publish starts empty; a row takes one output on the left and publishes it under an editable name", () => {
  let c = demoChain();
  assert.deepEqual(publishedNames(c), []);
  const pub = () => c.modules.find((m) => m.id === "pub")!;
  c = addPublishRow(c, "pub", { module: "quant", out: "pitch" });
  // the default name is the slot's, but only as a default
  assert.deepEqual(publishedNames(c), ["pitch"]);
  assert.equal(pub().inputs[0].label, "pitch");
  assert.deepEqual(pub().inputs[0].conn, { module: "quant", out: "pitch" });
  // the same output again: the module's name before it; rows have their own ids
  c = addPublishRow(c, "pub", { module: "quant", out: "pitch" });
  const second = `${c.modules.find((m) => m.id === "quant")!.title}.pitch`;
  assert.deepEqual(publishedNames(c), ["pitch", second]);
  assert.notEqual(pub().inputs[0].name, pub().inputs[1].name);
  // rename to any Track-independent name; empty and taken names are refused, also names of Tracks above
  c = renamePublishRow(c, "pub", pub().inputs[0].name, "  bassline ");
  assert.deepEqual(publishedNames(c), ["bassline", second]);
  assert.equal(renamePublishRow(c, "pub", pub().inputs[1].name, "bassline"), c);
  assert.equal(renamePublishRow(c, "pub", pub().inputs[1].name, "  "), c);
  assert.equal(renamePublishRow(c, "pub", pub().inputs[1].name, "lead.notes"), c);
  assert.deepEqual(renamePublishRow(c, "pub", pub().inputs[0].name, "bassline"), c); // its own name is not a clash
  c = removePublishRow(c, "pub", pub().inputs[0].name);
  assert.deepEqual(publishedNames(c), [second]);
});

test("Publish rows only take outputs on their left; other modules have no rows to add", () => {
  const c = demoChain();
  // Random is left of Publish; MIDI out has no outputs and is on the right
  assert.notEqual(addPublishRow(c, "pub", { module: "rnd", out: "value" }), c);
  assert.equal(addPublishRow(c, "pub", { module: "out", out: "pitch" }), c);
  assert.equal(addPublishRow(c, "pub", { module: null, out: "lead.notes", bus: "lead.notes" }), c);
  assert.equal(addPublishRow(c, "quant", { module: "in", out: "pitch" }), c);
});
