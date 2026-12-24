// Infix: the counterpart of Index. A value goes into one voice of a list: `in` (optional) is the list, `value` the number put at voice `index`
// (counted from 0, as Index), voices filled up to the index get `fill` (7 bit, 0 by default; 64 is "no decision" for a Sequencer's `pre`). Infixes chain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { infixList } from "../../src/modules/infix/live.ts";
import { from7 } from "../../src/platform/signal.ts";
import { listOf } from "./lists.ts";

const run = (c: Chain): Record<string, readonly number[]> => {
  const live = new LivePath();
  const route = liveRouteOf(c)!;
  live.restart(route);
  live.frame(route);
  return live.liveContext().stream?.record() ?? {};
};

test("infix: the list with the value at the index, filled up to it", () => {
  assert.deepEqual(infixList(null, 7, 3, 0), [0, 0, 0, 7], "no list: fill up to the index");
  assert.deepEqual(infixList(null, 7, 0, 0), [7]);
  assert.deepEqual(infixList([1, 2, 3], 7, 1, 0), [1, 7, 3], "the voice is replaced");
  assert.deepEqual(infixList([1, 2], 7, 4, 99), [1, 2, 99, 99, 7], "past the end: filled with fill");
  assert.deepEqual(infixList([1, 2, 3], null, 5, 0), [1, 2, 3], "no value: the list passes unchanged");
  assert.equal(infixList(null, null, 2, 0), null, "nothing connected: nothing");
});

test("infix: the module has in, value, out and the knobs index and fill", () => {
  const m = addModule(emptyChain(), "infix", 0).modules[0];
  assert.deepEqual(m.inputs.map((s) => s.name), ["in", "value"]);
  assert.deepEqual(m.outputs, ["out"]);
  assert.deepEqual(m.knobs.map((k) => [k.id, k.min, k.max, k.value]), [["index", 0, 63, 0], ["fill", 0, 127, 0]]);
});

test("infix: in the live path, chained, with fill 64 for a Sequencer's pre", () => {
  let c = emptyChain();
  const a = listOf(c, 0, [500]);
  const b = listOf(a.c, 2, [900]);
  c = addModule(addModule(b.c, "infix", 4), "infix", 5);
  const [f1, f2] = [c.modules[4].id, c.modules[5].id];
  c = setConn(c, f1, { slot: "value" }, { module: a.id, out: "out" });
  c = setKnob(setKnob(c, f1, "index", 3), f1, "fill", 64);
  let v = run(c);
  assert.deepEqual(v[`${f1}.out`], [from7(64), from7(64), from7(64), 500], "voice 4 the value, the others 64 (no decision)");
  // a second Infix writes voice 2 into the first one's list
  c = setConn(setConn(c, f2, { slot: "in" }, { module: f1, out: "out" }), f2, { slot: "value" }, { module: b.id, out: "out" });
  c = setKnob(c, f2, "index", 1);
  v = run(c);
  assert.deepEqual(v[`${f2}.out`], [from7(64), 900, from7(64), 500]);
});

// an Infix gives the name (and the colour) of what comes into its `in` to the modules it feeds; the cable still goes to the Infix (name only, not the wiring).
test("infix: a reader is told the name of what comes into the Infix", async () => {
  const { nameSource, outName, resolve } = await import("../../src/ui/chain.ts");
  const { setTuringName } = await import("../../src/modules/turing/ops.ts");
  const { rowSource, addPublishRow } = await import("../../src/modules/publish/ops.ts");
  let c = addModule(addModule(addModule(emptyChain(), "turing", 0), "infix", 1), "infix", 2);
  const [tu, f1, f2] = c.modules.map((m) => m.id);
  c = setTuringName(c, tu, 0, "lead");
  c = setConn(c, f1, { slot: "in" }, { module: tu, out: "cv 1" });
  c = setConn(c, f2, { slot: "in" }, { module: f1, out: "out" });
  const named = (id: string) => {
    const p = nameSource(c, { module: id, out: "out" });
    const m = c.modules.find((x) => x.id === p?.module);
    return m && p ? outName(m, p.out) : null;
  };
  assert.equal(named(f1), "lead", "the Infix names the lane on its in");
  assert.equal(named(f2), "lead", "through a chain of Infixes");
  assert.deepEqual(resolve(c, 2, "in", c.modules[2].inputs[0].conn), { module: f1, out: "out" }, "the cable still goes to the Infix");
  // a Publish row shows it: the Infix as the module, the name it passes on
  c = addModule(c, "publish", 3);
  c = addPublishRow(c, c.modules[3].id, { module: f2, out: "out" });
  const pub = c.modules[3];
  assert.equal(rowSource(c, 3, pub.inputs[0].name)?.text, `${c.modules[2].title} › lead`);
  // nothing on in: the Infix's own output
  const lone = addModule(emptyChain(), "infix", 0);
  const id = lone.modules[0].id;
  assert.deepEqual(nameSource(lone, { module: id, out: "out" }), { module: id, out: "out" });
});
