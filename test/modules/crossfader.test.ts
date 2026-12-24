import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("crossfader: its position goes out as a value; a cable on the position is the number", () => {
  let c = addModule({ ...emptyChain(), track: "T" }, "crossfader", 0);
  const id = c.modules[0].id;
  assert.deepEqual(c.modules[0].outputs, ["position"]);
  assert.deepEqual(c.modules[0].knobs.map((k) => k.id), ["position", "a", "b"]);
  c = setKnob(c, id, "position", 8192);
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  assert.deepEqual(lp.liveContext().stream?.read(handleOf(`${id}.position`)), [8192]);
  assert.equal((lp.stageView(id) as { position: number }).position, 8192);
  assert.equal((lp.stageView(id) as { a: number; b: number }).a, 1);
  assert.equal((lp.stageView(id) as { a: number; b: number }).b, 2);
  // another module's value drives it: a Math that makes 1000
  let d = addModule(addModule({ ...emptyChain(), track: "T" }, "math", 0), "crossfader", 1);
  const mid = d.modules[0].id;
  const xid = d.modules[1].id;
  d = setKnob(setKnob(d, mid, "a", 10), mid, "b", 100);
  d = setConn(d, xid, { knob: "position" }, { module: mid, out: "r1" });
  const lp2 = new LivePath();
  lp2.frame(liveRouteOf(d));
  assert.deepEqual(lp2.liveContext().stream?.read(handleOf(`${xid}.position`)), [1000]);
});
