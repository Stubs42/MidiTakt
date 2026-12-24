import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, outputType, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { addSelectInput, removeLastSelectInput, selectInputs } from "../../src/modules/select/ops.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A chain: three Math modules that make numbers (100, 200, 300; operation a + b with b = 0), then the Select with its inputs on the first two. */
function build(): { c: Chain; ids: string[]; sel: string } {
  let c = emptyChain();
  for (let i = 0; i < 3; i++) c = addModule(c, "math", i);
  c = addModule({ ...c, track: "T" }, "select", 3);
  const ids = c.modules.filter((m) => m.type === "math").map((m) => m.id);
  const sel = c.modules[3].id;
  [100, 200, 300].forEach((v, i) => {
    c = setKnob(setKnob(setChoice(c, ids[i], "operation", 0), ids[i], "a", v), ids[i], "b", 0);
  });
  c = setConn(c, sel, { slot: "in 0" }, { module: ids[0], out: "r1" });
  c = setConn(c, sel, { slot: "in 1" }, { module: ids[1], out: "r1" });
  return { c, ids, sel };
}

const out = (c: Chain, sel: string): readonly number[] => {
  const lp = new LivePath();
  lp.frame(liveRouteOf(c));
  return lp.liveContext().stream?.read(handleOf(`${sel}.out`)) ?? [];
};

test("select: the knob says which input goes out; an input that is not connected is an empty list", () => {
  let { c, ids, sel } = build();
  assert.deepEqual(out(c, sel), [100]);
  assert.deepEqual(out(setKnob(c, sel, "select", 1), sel), [200]);
  c = addSelectInput(c, sel);
  assert.deepEqual(out(setKnob(c, sel, "select", 2), sel), [], "nothing is connected to the new input");
  c = setConn(c, sel, { slot: "in 2" }, { module: ids[2], out: "r1" });
  assert.deepEqual(out(setKnob(c, sel, "select", 2), sel), [300]);
});

test("select: a value on a cable to the knob picks the input: the whole range of the value is spread over the inputs", () => {
  let { c, ids, sel } = build();
  c = addSelectInput(c, sel);
  c = setConn(c, sel, { slot: "in 2" }, { module: ids[2], out: "r1" });
  // a fourth Math makes the number that drives the knob
  c = addModule(c, "math", 0);
  const drive = c.modules[0].id;
  c = setKnob(setKnob(setChoice(c, drive, "operation", 0), drive, "b", 0), drive, "a", 0);
  c = setConn(c, sel, { knob: "select" }, { module: drive, out: "r1" });
  assert.deepEqual(out(c, sel), [100], "0: the first input");
  assert.deepEqual(out(setKnob(c, drive, "a", 16383), sel), [300], "the top of the range: the last input");
});

test("select: the + adds an input at the end up to twelve (the selection stays) and the range of the knob follows; taking the last away never goes below two and takes its cable with it", () => {
  let { c, ids, sel } = build();
  const knob = () => c.modules.find((m) => m.id === sel)!.knobs.find((k) => k.id === "select")!;
  assert.equal(knob().max, 1);
  c = setKnob(c, sel, "select", 1);
  c = addSelectInput(c, sel);
  assert.equal(knob().value, 1, "the selection stays");
  for (let i = 0; i < 20; i++) c = addSelectInput(c, sel);
  assert.deepEqual(selectInputs(c, sel), Array.from({ length: 12 }, (_x, i) => `in ${i}`));
  assert.equal(knob().max, 11);
  c = setConn(c, sel, { slot: "in 11" }, { module: ids[2], out: "r1" });
  c = setKnob(c, sel, "select", 11);
  c = removeLastSelectInput(c, sel);
  assert.equal(selectInputs(c, sel).length, 11);
  assert.equal(knob().max, 10);
  assert.equal(knob().value, 10, "the last one was selected: the new last one is");
  assert.equal(c.modules.find((m) => m.id === sel)!.inputs.some((x) => x.name === "in 11"), false);
  assert.notEqual(c.modules.find((m) => m.id === sel)!.inputs.find((x) => x.name === "in 1")!.conn, "none", "the other cables stay");
  for (let i = 0; i < 20; i++) c = removeLastSelectInput(c, sel);
  assert.deepEqual(selectInputs(c, sel), ["in 0", "in 1"]);
  assert.equal(knob().max, 1);
});

test("select: it comes back from a file with its inputs and the range of its knob; the type of its output follows the first input", () => {
  let { c, sel } = build();
  c = setKnob(addSelectInput(addSelectInput(c, sel), sel), sel, "select", 3);
  const up = upgradeChain(JSON.parse(JSON.stringify(c)) as Chain);
  const m = up.modules.find((x) => x.id === sel)!;
  assert.equal(selectInputs(up, sel).length, 4);
  assert.equal(m.knobs.find((k) => k.id === "select")!.max, 3);
  assert.equal(m.knobs.find((k) => k.id === "select")!.value, 3);
  assert.equal(outputType(up, m, "out"), "value");
});

test("select: a Switch from the first version (a, b, events, state) is a Select with two inputs, on the one it started on", () => {
  const { c, ids, sel } = build();
  const old: Chain = {
    ...c,
    modules: c.modules.map((m) => (m.id !== sel ? m : {
      ...m, type: "switch", title: "A/B switch", outputs: ["out", "state"], knobs: [],
      inputs: [
        { name: "a", type: "value", conn: { module: ids[0], out: "r1" } },
        { name: "b", type: "value", conn: { module: ids[1], out: "r1" } },
        { name: "set a", type: "event", conn: "none" },
      ],
      choices: [{ id: "start", label: "starts on", options: ["A", "B"], value: 1 }],
    })),
  };
  const up = upgradeChain(old);
  const m = up.modules.find((x) => x.id === sel)!;
  assert.equal(m.type, "select");
  assert.equal(m.title, "Select");
  assert.deepEqual(m.outputs, ["out"]);
  assert.deepEqual(selectInputs(up, sel), ["in 0", "in 1"]);
  assert.equal(out(up, sel)[0], 200);
});

test("select: a value that is too large is the last input; the selection stays where it is when the inputs change", () => {
  let { c, ids, sel } = build();
  for (let i = 0; i < 3; i++) c = addSelectInput(c, sel);
  c = setConn(c, sel, { slot: "in 4" }, { module: ids[2], out: "r1" });
  assert.deepEqual(out(setKnob(c, sel, "select", 99), sel), [300]);
});
