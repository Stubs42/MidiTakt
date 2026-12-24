// PASSES step 5, stage 2: the route knows which modules read each output and each published name (a change marks them).

import assert from "node:assert/strict";
import { test } from "node:test";
import { handleOf } from "../../src/engine/stream.ts";
import { addModule, emptyChain, liveRouteOf, setConn } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";
import { twoMaths } from "../published.ts";

test("the route knows the modules that read an output", () => {
  const { chain, second } = twoMaths(9);
  let c = addModule(chain, "midi-out", 2);
  const out = c.modules[2].id;
  c = setConn(c, out, { slot: "gate" }, { module: second, out: "r1" });
  const route = liveRouteOf(c)!;
  assert.deepEqual(route.readers?.get(handleOf("math.r1")), [second]);
  assert.ok(route.readers?.get(handleOf(`${second}.r1`))?.includes(out));
  assert.deepEqual(route.outIds, [out]);
});

test("the route knows the modules that read a published name", () => {
  let c: Chain = { ...addModule(emptyChain(), "math", 0), track: "T", published: ["x"], publishedTypes: { x: "value" } };
  c = setConn(c, "math", { slot: "a1" }, { bus: "x" });
  assert.deepEqual(liveRouteOf(c)!.readers?.get(handleOf("x")), ["math"]);
});
