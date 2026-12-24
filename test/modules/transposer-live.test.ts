import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setChoice, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

test("transposer: a module saved before the methods gets the method choice and the new inputs", () => {
  const c = addModule(emptyChain(), "transposer", 0);
  const old: Chain = { ...c, modules: c.modules.map((m) => ({ ...m, choices: undefined, inputs: m.inputs.filter((s) => s.name === "pitch") })) };
  const up = upgradeChain(old);
  const m = up.modules.find((x) => x.type === "transposer")!;
  assert.deepEqual(m.inputs.map((s) => s.name), ["pitch", "gate", "scale", "root", "transpose"]);
  assert.equal(m.choices?.find((x) => x.id === "method")?.value, 0);
  assert.equal(setKnob(setChoice(up, m.id, "method", 2), m.id, "steps", 99).modules[0].knobs[0].value, 72);
});
