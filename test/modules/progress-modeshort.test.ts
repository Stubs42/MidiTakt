import { test } from "node:test";
import assert from "node:assert/strict";
import { modeShort } from "../../src/modules/progress/definition.ts";
import { MODES } from "../../src/modules/progress/standard.ts";

test("progress mode button: names up to 10 characters stay; longer ones are shortened word by word to at most 10", () => {
  assert.equal(modeShort("Mixolydian"), "Mixolydian");
  assert.equal(modeShort("harmonic minor"), "harm min");
  assert.equal(modeShort("Lydian dominant"), "Lydian dom");
  assert.equal(modeShort("Phrygian dominant"), "Phryg dom");
  assert.equal(modeShort("Lydian augmented ♯2"), "Lyd aug ♯2");
  for (const md of MODES) assert.ok([...modeShort(md.name)].length <= 10, md.name);
});
