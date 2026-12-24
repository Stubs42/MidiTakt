import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, outputType, resolve, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { addRouteOutput, removeLastRouteOutput, routeOutputs } from "../../src/modules/route/ops.ts";

/** A chain: a Math that makes 100, the Route behind it (its input connected), and two Math modules behind the Route that read `out 0` and `out 1` (a + b with b = 0 is not used: they only show what they get). */
function build(): { c: Chain; src: string; rt: string } {
  let c = emptyChain();
  c = addModule(c, "math", 0);
  c = addModule({ ...c, track: "T" }, "route", 1);
  const src = c.modules[0].id;
  const rt = c.modules[1].id;
  c = setKnob(setKnob(setChoice(c, src, "operation", 0), src, "a", 100), src, "b", 0);
  c = setConn(c, rt, { slot: "in" }, { module: src, out: "r1" });
  return { c, src, rt };
}

const values = (c: Chain): Record<string, readonly number[]> => {
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  return lp.liveContext().stream?.record() ?? {};
};
const rt = (c: Chain) => c.modules.find((m) => m.type === "route")!;

test("route: the input goes to the output the knob says, every other output is an empty list", () => {
  const { c, rt: id } = build();
  assert.deepEqual(routeOutputs(rt(c)), ["out 0", "out 1"]);
  let v = values(c);
  assert.deepEqual(v[`${id}.out 0`], [100]);
  assert.deepEqual(v[`${id}.out 1`], []);
  v = values(setKnob(c, id, "select", 1));
  assert.deepEqual(v[`${id}.out 0`], []);
  assert.deepEqual(v[`${id}.out 1`], [100]);
  assert.deepEqual(values(setKnob(addRouteOutput(c, id), id, "select", 99))[`${id}.out 2`], [100], "a value that is too large is the last output");
});

test("route: the + adds an output at the end up to twelve (the selection stays); the last one goes with the menu of the module, never below two, and what was connected to it is disconnected", () => {
  let { c, rt: id } = build();
  const knob = () => rt(c).knobs.find((k) => k.id === "select")!;
  c = setKnob(c, id, "select", 1);
  for (let i = 0; i < 20; i++) c = addRouteOutput(c, id);
  assert.deepEqual(routeOutputs(rt(c)), Array.from({ length: 12 }, (_x, i) => `out ${i}`));
  assert.equal(knob().max, 11);
  assert.equal(knob().value, 1, "the selection stays");
  // a Math behind the Route takes `out 11`
  c = addModule(c, "math", 2);
  const m = c.modules[2].id;
  c = setConn(c, m, { slot: "a1" }, { module: id, out: "out 11" });
  const conn = () => c.modules.find((x) => x.id === m)!.inputs.find((s) => s.name === "a1")!.conn;
  assert.notEqual(conn(), "none");
  c = removeLastRouteOutput(c, id);
  assert.equal(routeOutputs(rt(c)).length, 11);
  assert.equal(knob().max, 10);
  assert.equal(conn(), "none", "what read the output that went is disconnected (a slot)");
  for (let i = 0; i < 20; i++) c = removeLastRouteOutput(c, id);
  assert.deepEqual(routeOutputs(rt(c)), ["out 0", "out 1"]);
});

test("route: it comes back from a file with its outputs and the range of its knob; the outputs have the type of the input", () => {
  let { c, rt: id } = build();
  c = setKnob(addRouteOutput(addRouteOutput(c, id), id), id, "select", 3);
  const up = upgradeChain(JSON.parse(JSON.stringify(c)) as Chain);
  assert.equal(routeOutputs(rt(up)).length, 4);
  assert.equal(rt(up).knobs.find((k) => k.id === "select")!.max, 3);
  assert.equal(rt(up).knobs.find((k) => k.id === "select")!.value, 3);
  assert.equal(outputType(up, rt(up), "out 2"), "value");
  void resolve;
});
