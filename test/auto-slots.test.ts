import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, upgradeChain } from "../src/ui/strip.ts";
import { MODULE_KINDS } from "../src/modules/registry.ts";
import { addLane } from "../src/modules/turing/ops.ts";
import { addCountPair } from "../src/modules/count/ops.ts";

const conns = (m: { inputs: { name: string; conn: unknown }[] }, names: string[]): unknown[] => names.map((n) => m.inputs.find((s) => s.name === n)?.conn);

test("every input of a new module starts on auto, except the manual ones and the buttons", () => {
  for (const k of MODULE_KINDS) {
    const c = addModule(emptyChain(), k.type, 0);
    const m = c.modules[0];
    if (!m) continue;
    for (const s of m.inputs) {
      if (s.manual || s.button || s.cc !== undefined || s.publishAs !== undefined) assert.equal(s.conn, k.make("x", 0).inputs.find((x) => x.name === s.name)?.conn, `${k.type} ${s.name} as defined`);
      else assert.notEqual(s.conn, "none", `${k.type} ${s.name} on auto`);
    }
  }
  const m = (type: string) => addModule(emptyChain(), type, 0).modules[0];
  assert.deepEqual(conns(m("funcgen"), ["step", "reset", "gate"]), ["none", "none", "auto"]);
  assert.deepEqual(conns(m("harmony"), ["control", "pitch", "gate", "velocity"]), ["auto", "none", "none", "none"]);
  assert.deepEqual(conns(m("turing"), ["mem", "pos", "in 1"]), ["none", "auto", "auto"]);
  assert.deepEqual(conns(m("mix"), ["mutes", "solos", "volumes", "mem", "load"]), ["none", "none", "none", "none", "auto"]);
  assert.deepEqual(conns(m("midi-out"), ["pan", "velocity"]), ["none", "auto"]);
  assert.deepEqual(conns(m("drums"), ["step", "seed"]), ["none", "auto"]);
  assert.deepEqual(conns(m("cerberus"), ["value", "toggle", "heat"]), ["none", "none", "auto"]);
});

test("a lane added to a module starts on auto; a saved module keeps the connections it was saved with", () => {
  let c = addModule(emptyChain(), "turing", 0);
  c = addLane(c, c.modules[0].id);
  assert.equal(c.modules[0].inputs.find((s) => s.name === "in 3")?.conn, "auto");
  c = addModule(c, "count", 1);
  c = addCountPair(c, c.modules[1].id);
  assert.deepEqual(conns(c.modules[1], ["count 2", "cycles 2", "progress 2"]), ["auto", "auto", "auto"]);
  const saved = { ...c, modules: c.modules.map((m) => ({ ...m, inputs: m.inputs.map((s) => ({ ...s, conn: "none" as const })) })) };
  assert.ok(upgradeChain(saved).modules.every((m) => m.inputs.every((s) => s.conn === "none")));
});
