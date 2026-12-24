// the Head's lanes as the lane modules': add lane takes the settings of the last lane, duplicate lane a lane with the settings and the cable of the lane (the
// same tape), and show values ("as lane": the Turing lane's switch).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn } from "../../src/ui/strip.ts";
import { addHeadLaneLike, duplicateHeadLane, laneCountOf, setHeadLaneTable } from "../../src/modules/head/ops.ts";
import { laneShow } from "../../src/modules/head/lanes.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";

function rig() {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "turing", 0), "head", 1);
  const [tu, hd] = c.modules.map((m) => m.id);
  c = setConn(c, hd, { slot: "tape 1" }, { module: tu, out: "tape 1" });
  return { c, tu, hd };
}

test("Head: a new lane takes the settings of the last lane, not hidden", () => {
  let { c, hd } = rig();
  const last = laneCountOf(c.modules[1]) - 1;
  for (const [t, v] of [["fmt", 2], ["style", 1], ["bipolar", 1], ["showvalues", 1], ["hidden", 1]] as const) c = setHeadLaneTable(c, hd, t, last, v);
  const m = addHeadLaneLike(c, hd).modules[1];
  const n = last + 1;
  assert.equal(laneCountOf(m), n + 1);
  for (const t of ["fmt", "style", "bipolar", "showvalues"]) assert.equal(m.tables?.[t]?.[n], m.tables?.[t]?.[last], t);
  assert.equal(m.tables?.hidden?.[n] ?? 0, 0);
});

test("Head: duplicate lane: the settings and the cable of the lane (the same tape)", () => {
  let { c, hd } = rig();
  c = setHeadLaneTable(c, hd, "fmt", 0, 2);
  const m = duplicateHeadLane(c, hd, 0).modules[1];
  const n = laneCountOf(m) - 1;
  const tapes = m.inputs.filter((x) => /^tape \d+$/.test(x.name));
  assert.deepEqual(tapes[n].conn, tapes[0].conn);
  assert.equal(m.tables?.fmt?.[n], 2);
});

test("Head: show values as the Turing lane says, or its own", () => {
  let { c, tu, hd } = rig();
  assert.equal(laneShow(c, c.modules[1], 0).values, false);
  c = setTuringTable(c, tu, "showvalues", 0, 1);
  assert.equal(laneShow(c, c.modules[1], 0).values, true, "as lane");
  c = setHeadLaneTable(c, hd, "showvalues", 0, 0);
  assert.equal(laneShow(c, c.modules[1], 0).values, false, "its own: off");
});
