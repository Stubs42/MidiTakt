import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn } from "../src/ui/strip.ts";
import { setSlotScaling } from "../src/ui/chain.ts";
import { addPublishRow } from "../src/modules/publish/ops.ts";
import { applyPreset, parsePreset, serializePreset } from "../src/ui/preset.ts";
import type { Chain } from "../src/modules/types.ts";

// the scaling of an input slot belongs to its cable, as the scale of a knob does
test("a preset keeps no slot scaling, and loading one keeps the module's own", () => {
  let c = addModule(addModule(emptyChain(), "math", 0), "attenuator", 1);
  const slot = c.modules[1].inputs[0].name;
  c = setConn(c, "attenuator", { slot }, { module: "math", out: "r1" });
  c = setSlotScaling(c, "attenuator", slot, 64, 10);
  const text = serializePreset(c.modules[1], {});
  assert.equal((JSON.parse(text).module.inputs as { scaling?: unknown }[])[0].scaling, undefined, "not saved with the preset");
  const preset = parsePreset(text);
  assert.ok(typeof preset !== "string");
  const loaded = applyPreset(c, "attenuator", { ...preset.module, inputs: preset.module.inputs.map((s, i) => (i === 0 ? { ...s, scaling: { scale: 20, offset: 0 } } : s)) });
  assert.deepEqual(loaded.modules[1].inputs[0].scaling, { scale: 64, offset: 10 }, "the module's own scaling stays");
});

test("a preset that changes a published name takes the name's readers along (as renaming a row does)", () => {
  let c: Chain = addModule(addModule(addModule(emptyChain(), "math", 0), "publish", 1), "attenuator", 2);
  c = addPublishRow(c, "publish", { module: "math", out: "r1" });
  const row = c.modules[1].inputs[0];
  const old = row.publishAs!;
  const slot = c.modules[2].inputs[0].name;
  c = { ...setConn(c, "attenuator", { slot }, { bus: old, late: true }), published: [old] };
  const preset = { ...c.modules[1], inputs: c.modules[1].inputs.map((s) => ({ ...s, publishAs: "Lead" })) };
  const next = applyPreset(c, "publish", preset);
  assert.equal(next.modules[1].inputs[0].publishAs, "Lead");
  assert.deepEqual(next.modules[2].inputs[0].conn, { bus: "Lead", late: true });
});
