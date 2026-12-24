import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, upgradeChain } from "../src/ui/strip.ts";
import { moveModule, moveLimits, readersOf, removeModule, renameBusRefs, setChoiceConn } from "../src/ui/chain.ts";
import { copyModules, pasteModules } from "../src/ui/clipboard.ts";
import { applyPreset, initializeModule } from "../src/ui/preset.ts";
import type { Chain } from "../src/modules/types.ts";

// the review: a cable on a choice is kept and repaired as a knob's is
const wired = (): Chain => setChoiceConn(addModule(addModule(emptyChain(), "math", 0), "arp", 1), "arp", "direction", { module: "math", out: "r1" });
const connOf = (c: Chain, id: string, choice: string) => c.modules.find((m) => m.id === id)?.choices?.find((x) => x.id === choice)?.conn;

test("the Clock's run keeps its cable through a reload (it starts off, its cable stays)", () => {
  const c = setChoiceConn(addModule(addModule(emptyChain(), "math", 0), "clock", 1), "clock", "play", { module: "math", out: "r1" });
  const up = upgradeChain(JSON.parse(JSON.stringify(c)) as Chain);
  assert.deepEqual(connOf(up, "clock", "play"), { module: "math", out: "r1" });
});

test("a pasted module's choice follows the pasted source, as a knob does", () => {
  const c = wired();
  const clip = copyModules(c, ["math", "arp"])!;
  const { chain, ids } = pasteModules(c, clip, 2);
  const arp2 = ids.find((x) => x.startsWith("arp"))!;
  const math2 = ids.find((x) => x.startsWith("math"))!;
  assert.deepEqual(connOf(chain, arp2, "direction"), { module: math2, out: "r1" });
});

test("a choice whose source is removed loses its cable", () => {
  assert.equal(connOf(removeModule(wired(), "math"), "arp", "direction"), undefined);
});

test("a choice on a published name follows its renaming", () => {
  const c = setChoiceConn(addModule(emptyChain(), "arp", 0), "arp", "direction", { bus: "A" });
  assert.deepEqual(connOf(renameBusRefs(c, "A", "B"), "arp", "direction"), { bus: "B" });
});

test("a choice's cable holds its module behind its source; a move that would break it is refused", () => {
  const c = wired();
  assert.equal(moveLimits(c, 1)[0], 1);
  assert.equal(moveModule(c, 1, 0), c);
});

test("an output that only feeds a choice has it as a reader", () => {
  assert.deepEqual(readersOf(wired(), "math", "r1").map((r) => r.target), [{ choice: "direction" }]);
});

test("initialize and a preset keep the module's own choice cables", () => {
  const c = wired();
  assert.deepEqual(connOf(initializeModule(c, "arp"), "arp", "direction"), { module: "math", out: "r1" });
  const preset = addModule(emptyChain(), "arp", 0).modules[0];
  assert.deepEqual(connOf(applyPreset(c, "arp", preset), "arp", "direction"), { module: "math", out: "r1" });
});
