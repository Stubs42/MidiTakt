import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, resolve, setConn, upgradeChain } from "../../src/ui/strip.ts";
import { addKnob, knobName, KNOBS_PER_COLUMN, removeKnob, renameKnob, setKnobRange, setKnobBits, setKnobWidget, upgradeKnobs, widgetOf } from "../../src/modules/knobs/ops.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import type { Module } from "../../src/modules/types.ts";

/** three knobs, and a Math module whose knob `a` reads `knob 1` and `b` reads `knob 3` */
const build = () => {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "math", 1);
  const [k, m] = c.modules.map((x) => x.id);
  c = addKnob(addKnob(c, k), k);
  c = setConn(c, m, { slot: "a1" }, { module: k, out: "knob 1" });
  c = setConn(c, m, { slot: "b1" }, { module: k, out: "knob 3" });
  return { c, k, m };
};
// (the Math operands a and b are cabled on their slots a1 and b1)
const conn = (c: ReturnType<typeof build>["c"], m: string, knob: string) => c.modules.find((x) => x.id === m)!.inputs.find((x) => x.name === `${knob}1`)!.conn;

test("knobs: removing a knob keeps the names and the cables of the others; a new knob never takes a name that was given", () => {
  const { c, k, m } = build();
  const without = removeKnob(c, k, "k2");
  const mod = without.modules.find((x) => x.id === k)!;
  assert.deepEqual(mod.outputs, ["knob 1", "knob 3"]);
  assert.deepEqual(conn(without, m, "a"), { module: k, out: "knob 1" });
  assert.deepEqual(conn(without, m, "b"), { module: k, out: "knob 3" });
  assert.deepEqual(resolve(without, 1, "b", conn(without, m, "b")), { module: k, out: "knob 3" });
  // the next one is knob 4 (one more than the largest number), not knob 2 again
  assert.deepEqual(addKnob(without, k).modules[0].outputs, ["knob 1", "knob 3", "knob 4"]);
  // a cable to the removed knob is cut
  const cut = removeKnob(c, k, "k3");
  assert.equal(conn(cut, m, "b"), "none");
  // the last knob cannot be removed
  const one = removeKnob(removeKnob(c, k, "k2"), k, "k3");
  assert.equal(removeKnob(one, k, "k1"), one);
});

test("knobs: a column for every three knobs; a knob is drawn as a knob or as a field", () => {
  let { c, k } = build();
  for (let i = 0; i < 4; i++) c = addKnob(c, k);
  const mod = c.modules[0];
  assert.equal(mod.knobs.length, 7);
  const cols = new Set(mod.layout!.map((it) => it.at[0]));
  assert.equal(cols.size, Math.ceil(7 / KNOBS_PER_COLUMN));
  assert.deepEqual(mod.layout![3].at, [2, 0], "the fourth knob starts the second column");
  c = setKnobWidget(c, k, "k2", "field");
  assert.equal(widgetOf(c.modules[0], "k2"), "field");
  assert.deepEqual(c.modules[0].layout!.find((it) => it.value === "k2"), { at: [0, 2], span: [2, 2], value: "k2", label: true });
  // the field stays a field when another knob is added or removed
  c = removeKnob(addKnob(c, k), k, "k1");
  assert.equal(widgetOf(c.modules[0], "k2"), "field");
  assert.deepEqual(c.modules[0].layout![0], { at: [0, 0], span: [2, 2], value: "k2", label: true }, "it moved up to the first place");
  assert.equal(widgetOf(setKnobWidget(c, k, "k2", "knob").modules[0], "k2"), "knob");
});

test("knobs: a name is trimmed and kept short, an empty name is the default again, it differs from the others, a cable follows it", () => {
  const { c, k, m } = build();
  const a = renameKnob(c, k, "k1", "  cutoff and resonance ");
  assert.equal(knobName(a.modules[0], "k1"), "cutoff and r", "twelve characters at most");
  assert.deepEqual(conn(a, m, "a"), { module: k, out: "cutoff and r" });
  assert.equal(knobName(renameKnob(a, k, "k1", "").modules[0], "k1"), "knob 1");
  assert.equal(renameKnob(a, k, "k2", "cutoff and r"), a, "a name another knob has is refused");
  assert.equal(renameKnob(c, k, "k1", "knob 1"), c, "the same name changes nothing");
  assert.equal(renameKnob(c, k, "k9", "x"), c, "no such knob");
});

test("knobs: the range of a knob is in its numbers (7 or 14 bit) and keeps the value inside", () => {
  let { c, k } = build();
  c = setKnobRange(c, k, "k1", 100, 20);
  assert.deepEqual([c.modules[0].knobs[0].min, c.modules[0].knobs[0].max, c.modules[0].knobs[0].value], [20, 100, 20]);
  assert.equal(setKnobRange(c, k, "k1", 0, 200), c, "200 is not 7 bit");
  assert.equal(setKnobRange(c, k, "k1", 5, 5), c);
  c = setKnobBits(c, k, "k2", 14);
  c = setKnobRange(c, k, "k2", 0, 100);
  assert.equal(c.modules[0].knobs[1].bits14, true, "a 14 bit knob with a small range is still 14 bit");
});

test("knobs: everything is kept over a save and a load", () => {
  let { c, k, m } = build();
  c = removeKnob(c, k, "k2");
  c = renameKnob(c, k, "k3", "mix");
  c = setKnobBits(c, k, "k3", 14);
  c = setKnobWidget(c, k, "k3", "field");
  c = setKnobRange(c, k, "k1", 10, 90);
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c)));
  const mod = loaded.modules.find((x) => x.id === k)!;
  assert.deepEqual(mod, JSON.parse(JSON.stringify(c.modules.find((x) => x.id === k))));
  assert.deepEqual(conn(loaded, m, "b"), { module: k, out: "mix" });
});

test("knobs: a module saved before (three knobs, names in `names`, one depth for all) is brought up to date", () => {
  const template = MODULE_KINDS.find((x) => x.type === "knobs")!.make("knobs", 200);
  const old = {
    ...template,
    outputs: ["cutoff", "knob 2", "knob 3"],
    knobs: [1, 2, 3].map((n) => ({ id: `k${n}`, label: `knob ${n}`, min: 0, max: 16383, def: 0, value: n * 1000, connectable: true, conn: "none", locks: 0, rangeByChoice: { choice: "depth", ranges: [[0, 127], [0, 16383]] } })),
    names: ["cutoff", "", ""],
    choices: [{ id: "depth", label: "depth", options: ["7 bit", "14 bit"], value: 1 }],
  } as unknown as Module;
  const up = upgradeKnobs(old, template);
  assert.deepEqual(up.outputs, ["cutoff", "knob 2", "knob 3"]);
  assert.deepEqual(up.knobs.map((x) => [x.label, x.bits14, x.max, x.value]), [["cutoff", true, 16383, 1000], ["knob 2", true, 16383, 2000], ["knob 3", true, 16383, 3000]]);
  assert.equal("names" in up, false);
  assert.equal("choices" in up, false);
  assert.equal(up.layout!.length, 3);
});

test("knobs: the default of a knob (what a double click sets) can be set inside its range; it follows a change of the range and of 7 / 14 bit, and is kept over a load", async () => {
  const { setKnobDefault } = await import("../../src/modules/knobs/ops.ts");
  const { nextDefault } = await import("../../src/ui/chain.ts");
  let { c, k } = build();
  c = setKnobDefault(c, k, "k1", 64);
  assert.equal(c.modules[0].knobs[0].def, 64);
  assert.equal(nextDefault(c.modules[0].knobs[0]), 64, "a double click goes to it");
  assert.equal(setKnobDefault(c, k, "k1", 200), c, "outside the range");
  assert.equal(setKnobDefault(c, k, "k1", 1.5), c);
  assert.equal(setKnobDefault(c, k, "k1", 64), c, "no change");
  assert.equal(setKnobRange(c, k, "k1", 0, 50).modules[0].knobs[0].def, 50, "a smaller range takes the default with it");
  assert.equal(setKnobBits(c, k, "k1", 14).modules[0].knobs[0].def, 64 * 128, "14 bit: the same default, times 128");
  assert.equal(upgradeChain(JSON.parse(JSON.stringify(c))).modules[0].knobs[0].def, 64);
});
