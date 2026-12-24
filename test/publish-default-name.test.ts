// The name a new Publish row gets: the name of the source slot as it is shown; if that is taken, `<module name>.<slot name>`; if that is taken too, with a number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, addPublishRow, emptyChain, setLabel } from "../src/ui/strip.ts";
import { setTuringName } from "../src/modules/turing/ops.ts";
import type { Chain } from "../src/ui/strip.ts";

const names = (c: Chain): string[] => c.modules.filter((m) => m.type === "publish").flatMap((m) => m.inputs.map((r) => r.publishAs ?? ""));

test("publish default name: the source slot's name; taken: module.slot; taken too: a number", () => {
  let c = addModule(addModule(emptyChain(), "random", 0), "publish", 1);
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  assert.deepEqual(names(c), ["value"], "the slot's name");
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  assert.deepEqual(names(c), ["value", "Random.value"], "taken: the module's name before it");
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  assert.deepEqual(names(c), ["value", "Random.value", "Random.value 2"]);
});

test("publish default name: a named lane's output by its shown name; a module with a name of its own by that name", () => {
  let c = addModule(addModule(emptyChain(), "sequencer", 0), "publish", 1);
  const sq = c.modules[0].id;
  c = setLabel(setTuringName(c, sq, 0, "Kick"), sq, "Drums");
  c = addPublishRow(c, "publish", { module: sq, out: "value 1" });
  c = addPublishRow(c, "publish", { module: sq, out: "value 1" });
  assert.deepEqual(names(c), ["Kick", "Drums.Kick"]);
});
