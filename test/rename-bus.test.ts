import { test } from "node:test";
import assert from "node:assert/strict";
import { renameBusRefs, resolve } from "../src/ui/chain.ts";
import { addModule, addPublishRow, emptyChain, setConn } from "../src/ui/strip.ts";
import { publishedRows, renamePublishRow } from "../src/modules/publish/ops.ts";

test("renaming a published name: every connection to it (inputs and knobs) follows, the others stay, and a chain without it is the same chain", () => {
  let c = addModule(addModule(emptyChain(), "random", 0), "samplehold", 1);
  c = setConn(c, "random", { knob: "seed" }, { bus: "A.value" });
  c = setConn(c, "random", { slot: "step" }, { bus: "Clock.clock" });
  c = setConn(c, "samplehold", { slot: "trigger" }, { bus: "A.value" });
  const next = renameBusRefs(c, "A.value", "B.value");
  const conn = (x: typeof c, id: string, slot: string, knob = false) => (knob ? x.modules.find((m) => m.id === id)!.knobs.find((k) => k.id === slot)!.conn : x.modules.find((m) => m.id === id)!.inputs.find((i) => i.name === slot)!.conn);
  assert.deepEqual(conn(next, "random", "seed", true), { bus: "B.value" });
  assert.deepEqual(conn(next, "samplehold", "trigger"), { bus: "B.value" });
  assert.deepEqual(conn(next, "random", "step"), { bus: "Clock.clock" }, "another name is left alone");
  // the chain it came from is not touched
  assert.deepEqual(conn(c, "random", "seed", true), { bus: "A.value" });
  assert.equal(renameBusRefs(c, "Nothing.here", "X"), c);
  assert.equal(renameBusRefs(c, "A.value", "A.value"), c);
  // with the new name published above the input is connected again
  const above = { ...next, published: ["B.value"] };
  assert.deepEqual(resolve(above, 0, "seed", { bus: "B.value" }), { module: null, out: "B.value", bus: "B.value" });
});

test("a Publish row keeps its key when it is renamed, so a rename can be seen", () => {
  let c = addModule(addModule(emptyChain(), "random", 0), "publish", 1);
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  const before = publishedRows(c);
  assert.equal(before.size, 1);
  const [key, name] = [...before][0];
  const after = publishedRows(renamePublishRow(c, "publish", "s1", "Beat.value"));
  assert.equal(after.get(key), "Beat.value");
  assert.notEqual(name, "Beat.value");
});
