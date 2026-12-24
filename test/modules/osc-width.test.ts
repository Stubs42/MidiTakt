// the Osc comes up two grid columns wider: 3 columns; it can still be made as narrow as 1
import { test } from "node:test";
import assert from "node:assert/strict";
import { OSC_WIDTH, OSC_WIDTH_MIN } from "../../src/modules/osc/definition.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

test("a new Osc is 3 columns wide and can be made 1 column narrow", () => {
  assert.equal(OSC_WIDTH, 3);
  assert.equal(OSC_WIDTH_MIN, 1);
  const m = addModule(emptyChain(), "osc", 0).modules[0];
  assert.equal(m.width ?? OSC_WIDTH, 3);
});
