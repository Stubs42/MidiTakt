// `clear` clears the condition lanes too (every condition of a lane whose edit is on goes back to none, 0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf } from "../../src/ui/strip.ts";
import { CONDITION_FORMAT, setTuringTable } from "../../src/modules/turing/ops.ts";
import { encodeCondition } from "../../src/modules/sequencer/conditions.ts";
import { laneStore } from "./loops-of.ts";

test("clear: a condition lane whose edit is on goes back to none", () => {
  let c = { ...addModule(emptyChain(), "sequencer", 0), track: "T" };
  const sq = c.modules[0].id;
  c = setTuringTable(setTuringTable(c, sq, "fmt", 0, CONDITION_FORMAT), sq, "edit", 0, 1);
  c = setTuringTable(c, sq, "edit", 1, 1);
  const live = new LivePath(() => 0);
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const PRE = encodeCondition({ kind: 4, length: 1, passes: 0 });
  const cmd = (x: unknown): void => { live.nodeCommand(sq, { op: "own", cmd: x as never }); };
  for (let at = 0; at < 4; at++) { cmd({ op: "set", lane: 0, at, value: PRE }); cmd({ op: "set", lane: 1, at, value: 9000 }); }
  live.frame(route);
  assert.deepEqual(laneStore(live, sq).state.lanes[0].steps.slice(0, 4), [PRE, PRE, PRE, PRE]);
  cmd({ op: "clear" });
  live.frame(route);
  assert.deepEqual(laneStore(live, sq).state.lanes[0].steps.slice(0, 4), [0, 0, 0, 0], "the conditions are none");
  assert.deepEqual(laneStore(live, sq).state.lanes[1].steps.slice(0, 4), [0, 0, 0, 0], "a value lane is cleared too");
});
