// The page of a server engine reads the values the engine sent (a record by key) through the same readers as the engine (stage 2a: the readers take a stream).

import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineProxy } from "../../src/web/engineproxy.ts";
import { addModule, emptyChain, setConn } from "../../src/ui/strip.ts";
import { liveSlot } from "../../src/ui/chain.ts";

test("the context the page gets from the engine's message reads the values it carries", () => {
  let c = addModule(addModule(emptyChain(), "random", 0), "attenuator", 1);
  const [rnd, att] = c.modules.map((m) => m.id);
  c = setConn(c, att, { slot: "in" }, { module: rnd, out: "value" });
  const link = { send: () => undefined, close: () => undefined, onMessage: null };
  const proxy = new EngineProxy(link as never, {} as never);
  (proxy as unknown as { tracks: Record<string, unknown> }).tracks = { T: { ctx: { values: { [`${rnd}.value`]: [8192] }, buses: { L: [5] } } } };
  assert.deepEqual(liveSlot(c, 1, "in", proxy.liveContext("T")), [8192]);
});
