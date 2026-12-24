// `record before` / `record after` in a step's menu: like insert, but the new step takes what each lane's input slot carries now (a song Sequencer whose lanes
// read the `mem` outputs of other modules: the slots that play become a new step). A lane whose input is not connected copies the clicked step, as insert does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { loopView } from "./loops-of.ts";

function rig() {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "turing", 1);
  const [kn, tu] = c.modules.map((m) => m.id);
  c = setConn(c, tu, { slot: "in 1" }, { module: kn, out: c.modules[0].outputs[0] });
  c = setKnob(c, kn, "k1", 100);
  const live = new LivePath(() => 0);
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  const cmd = (x: unknown): void => { live.nodeCommand(tu, { op: "own", cmd: x as never }); };
  const lane = (i: number) => loopView(live, tu)!.lanes[i];
  const length = lane(0).length;
  for (const i of [0, 1]) for (let at = 0; at < length; at++) cmd({ op: "set", lane: i, at, value: 1000 + 100 * i + at });
  return { cmd, lane, length, input: 100 * 128 };
}

test("record before: a new step at the clicked one; the connected lane takes its input, the other a copy of the clicked step", () => {
  const r = rig();
  r.cmd({ op: "editClipboard", lanes: [0, 1].map((lane) => ({ lane, edit: { kind: "insert", at: 2, from: 2, record: true } })), length: r.length, fixed: true });
  assert.deepEqual(r.lane(0).steps.slice(0, 4), [1000, 1001, r.input, 1002], "lane 1 reads its input");
  assert.deepEqual(r.lane(1).steps.slice(0, 4), [1100, 1101, 1102, 1102], "lane 2 has no input: the clicked step");
  assert.equal(r.lane(0).length, r.length, "a fixed lane keeps its length (its last step drops out, as insert)");
});

test("record after: the new step after the clicked one; only the lanes named", () => {
  const r = rig();
  r.cmd({ op: "editClipboard", lanes: [{ lane: 0, edit: { kind: "insert", at: 3, from: 2, record: true } }], length: r.length, fixed: true });
  assert.deepEqual(r.lane(0).steps.slice(0, 5), [1000, 1001, 1002, r.input, 1003]);
  assert.deepEqual(r.lane(1).steps.slice(0, 4), [1100, 1101, 1102, 1103], "a lane not named is not changed");
});
