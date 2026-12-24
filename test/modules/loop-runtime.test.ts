// The loops of the Turing, Sequence and Sequencer (stage 3 part D, Task 1): their code lives with the modules; the live path runs it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LivePath } from "../../src/platform/live.ts";
import * as loops from "../../src/modules/turing/loops.ts";
import { addModule, emptyChain, liveRouteOf } from "../../src/ui/strip.ts";

test("the loop code lives with the modules, not in the live path", () => {
  for (const f of ["stepTuring", "turingCommand", "turingView", "turingSnapshot", "restoreTurings", "tapeOf"]) assert.equal(typeof (loops as Record<string, unknown>)[f], "function", f);
  const live = readFileSync(new URL("../../src/platform/live.ts", import.meta.url), "utf8");
  assert.doesNotMatch(live, /private stepTuring\(|private recordLive\(|private guardStep\(/);
});

test("a command, a snapshot and a restore round-trip a Sequence's loops", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "sequence", 0);
  const id = c.modules[0].id;
  const route = liveRouteOf(c);
  const lp = new LivePath();
  lp.frame(route);
  lp.nodeCommand(id, { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 5000 } });
  const snap = lp.saves([id]) as Record<string, { lanes: number[][] }>;
  assert.equal(snap[id].lanes[0][1], 5000);
  const again = new LivePath();
  again.frame(route);
  again.load(snap);
  assert.equal((again.saves([id]) as typeof snap)[id].lanes[0][1], 5000);
});
