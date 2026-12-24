// Sequencer next and left outputs: `next 0` beside `group 0`, `next n` beside each added `group n`, `left`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addGroup, removeGroup } from "../../src/modules/turing/ops.ts";
import { sequencerDefinition } from "../../src/modules/sequencer/definition.ts";

const outs = (c: Chain, type: string) => c.modules.find((m) => m.type === type)!.outputs;

test("a Sequencer has next 0 after group 0 and left after mem", () => {
  const m = sequencerDefinition.make("s", 0);
  assert.deepEqual(m.outputs.slice(0, 8), ["step", "loop", "reset", "landed", "group 0", "next 0", "mem", "left"]);
});

test("addGroup gives group 1 and next 1 on a Sequencer; a Turing gets no next", () => {
  const c = addGroup(addModule(emptyChain(), "sequencer", 0), "sequencer");
  assert.deepEqual(outs(c, "sequencer").filter((o) => /^(group|next) [1-9]/.test(o)), ["group 1", "next 1"]);
  const t = addGroup(addModule(emptyChain(), "turing", 0), "turing");
  assert.ok(!outs(t, "turing").some((o) => o.startsWith("next")));
});

test("removeGroup moves a cable on next 2 to next 1 and drops one on next 1", () => {
  let c = addGroup(addGroup(addModule(emptyChain(), "sequencer", 0), "sequencer"), "sequencer");
  c = addModule(c, "math", 1);
  const math = c.modules[1];
  c = { ...c, modules: c.modules.map((m) => (m.id !== math.id ? m : { ...m, inputs: m.inputs.map((s, k) => (k === 0 ? { ...s, conn: { module: "sequencer", out: "next 2" } } : k === 1 ? { ...s, conn: { module: "sequencer", out: "next 1" } } : s)) })) } as Chain;
  c = removeGroup(c, "sequencer", 1);
  const ins = c.modules[1].inputs;
  assert.deepEqual(ins[0].conn, { module: "sequencer", out: "next 1" });
  assert.equal(ins[1].conn, "none");
  assert.deepEqual(outs(c, "sequencer").filter((o) => /^(group|next) [1-9]/.test(o)), ["group 1", "next 1"]);
});

test("a saved Sequencer without next and left gets them on load, its groups kept", () => {
  const c = addGroup(addModule(emptyChain(), "sequencer", 0), "sequencer");
  const old = JSON.parse(JSON.stringify(c));
  const s = old.modules[0];
  s.outputs = s.outputs.filter((o: string) => !o.startsWith("next") && o !== "left");
  const o = outs(upgradeChain(old), "sequencer");
  assert.ok(o.includes("next 0") && o.includes("left") && o.includes("group 1") && o.includes("next 1"));
  assert.ok(o.indexOf("next 1") === o.indexOf("group 1") + 1);
});
