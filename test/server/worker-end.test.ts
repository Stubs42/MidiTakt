// The engine's thread ended: after it ran a while the server is started again (exit 75), the screens connect again; one that ends at once
// (a package that cannot load, a project that fails at every start) ends the server, so it does not start again and again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { workerEndCode } from "../../src/server/engine.ts";

test("an engine thread that ended after it ran a while starts the server again; one that ended at once ends it", () => {
  assert.equal(workerEndCode(6000), 75);
  assert.equal(workerEndCode(5000), 75);
  assert.equal(workerEndCode(400), 1);
});
