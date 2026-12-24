import { test } from "node:test";
import assert from "node:assert/strict";
import { copyModules } from "../src/ui/clipboard.ts";
import { parseStrip, serializeStrip } from "../src/ui/project.ts";
import { addModule, emptyChain, setConn } from "../src/ui/strip.ts";

test("a selection of modules exported as a Track file is read back like any Track file: the modules in order, cables inside kept, cables to the rest dropped", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "random", 1), "quantizer", 2), "midi-out", 3);
  const ids = c.modules.map((m) => m.id);
  // the Quantizer's pitch from the Random (inside the selection) and its gate from MIDI in (outside)
  const q = c.modules[2];
  c = setConn(c, q.id, { slot: "pitch" }, { module: ids[1], out: c.modules[1].outputs[0] });
  c = setConn(c, q.id, { slot: "gate" }, { module: ids[0], out: "gate" });
  const clip = copyModules(c, [ids[2], ids[1]]);
  assert.ok(clip);
  const back = parseStrip(serializeStrip({ id: "Track 1", name: "Track 1", chain: { ...c, modules: clip!.modules } }));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  assert.deepEqual(back.chain.modules.map((m) => m.id), [ids[1], ids[2]], "in the order of the strip");
  const qb = back.chain.modules[1];
  assert.deepEqual(qb.inputs.find((s) => s.name === "pitch")?.conn, { module: ids[1], out: c.modules[1].outputs[0] });
  assert.equal(qb.inputs.find((s) => s.name === "gate")?.conn, "none");
});
