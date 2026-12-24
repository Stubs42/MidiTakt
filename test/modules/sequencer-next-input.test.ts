// The `next` input.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

test("the Sequencer has a next input after left", () => {
  const names = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0).modules[0].inputs.map((x) => x.name);
  assert.equal(names.indexOf("next"), names.indexOf("left") + 1);
});
