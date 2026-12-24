import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, addPublishRow, emptyChain, setChoice, setConn, setKnob } from "../src/ui/strip.ts";
import { addLane } from "../src/modules/turing/ops.ts";
import { addLogicInput } from "../src/modules/logic/ops.ts";
import { applyPreset, initializeModule, parsePreset, serializePreset } from "../src/ui/preset.ts";
import type { Chain, Module } from "../src/ui/strip.ts";

const mod = (c: Chain, id: string): Module => c.modules.find((m) => m.id === id)!;
const knob = (c: Chain, id: string, k: string): number => mod(c, id).knobs.find((x) => x.id === k)!.value;
const loaded = (text: string): Module => {
  const p = parsePreset(text);
  assert.equal(typeof p, "object", String(p));
  return (p as { module: Module }).module;
};

test("a preset holds the settings of the module and no cables, no width, nothing that is of the patch", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1);
  c = setKnob(setKnob(c, "echo", "count", 5), "echo", "falloff", 40);
  c = setConn(c, "echo", { slot: "pitch" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, "echo", { knob: "pan" }, { module: "midi-in", out: "pitch" });
  const text = serializePreset(mod(c, "echo"), {});
  const m = loaded(text);
  assert.equal(m.knobs.find((k) => k.id === "count")!.value, 5);
  assert.ok(m.inputs.every((s) => s.conn === "none"), "no cable on a slot");
  assert.ok(m.knobs.every((k) => k.conn === "none" && k.scale === undefined), "no cable on a knob");
  assert.equal("width" in m, false);
});

test("loading a preset overwrites the module and keeps every cable of it, its id, its width and its place", () => {
  let src = addModule(emptyChain(), "echo", 0);
  src = setKnob(setKnob(setChoice(src, "echo", "overlap", 2), "echo", "count", 6), "echo", "ms", 900);
  src = { ...src, modules: src.modules.map((m) => ({ ...m, hue: 77 })) };
  const preset = loaded(serializePreset(mod(src, "echo"), {}));
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1), "midi-out", 2);
  c = setConn(c, "echo", { slot: "pitch" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "echo", out: "pitch" });
  c = { ...c, modules: c.modules.map((m) => (m.id === "echo" ? { ...m, width: 12 } : m)) };
  const next = applyPreset(c, "echo", preset);
  assert.equal(knob(next, "echo", "count"), 6);
  assert.equal(knob(next, "echo", "ms"), 900);
  assert.equal(mod(next, "echo").choices!.find((x) => x.id === "overlap")!.value, 2);
  assert.equal(mod(next, "echo").hue, 77, "the colour is the preset's");
  assert.equal(mod(next, "echo").width, 12, "the width stays");
  assert.deepEqual(next.modules.map((m) => m.id), ["midi-in", "echo", "midi-out"], "the place stays");
  assert.deepEqual(mod(next, "echo").inputs.find((s) => s.name === "pitch")!.conn, { module: "midi-in", out: "pitch" }, "the cable into the module stays");
  assert.deepEqual(mod(next, "midi-out").inputs.find((s) => s.name === "pitch")!.conn, { module: "echo", out: "pitch" }, "the cable out of the module stays");
});

test("a preset with more slots than the module has: the new slots start without a cable; with fewer: the slots that are gone take their cables, and the modules that took their outputs are cut", () => {
  let big = addModule(emptyChain(), "logic", 0);
  big = addLogicInput(addLogicInput(big, "logic"), "logic");
  const bigPreset = loaded(serializePreset(mod(big, "logic"), {}));
  let c = addModule(addModule(emptyChain(), "turing", 0), "logic", 1);
  c = setConn(c, "logic", { slot: "in 1" }, { module: "turing", out: "cv 1" });
  const more = applyPreset(c, "logic", bigPreset);
  assert.deepEqual(mod(more, "logic").inputs.map((s) => s.name), ["in 1", "in 2", "in 3", "in 4"]);
  assert.deepEqual(mod(more, "logic").inputs[0].conn, { module: "turing", out: "cv 1" }, "the slot that was there keeps its cable");
  assert.ok(mod(more, "logic").inputs.slice(2).every((s) => s.conn === "none"), "the new slots have no cable");
  // fewer: a Turing module with three lanes, the Logic module takes lane 3; the preset has two lanes
  let t3 = addLane(addModule(emptyChain(), "turing", 0), "turing");
  const lanes = (m: Module): number => m.inputs.filter((s) => /^in \d+$/.test(s.name)).length;
  const two = loaded(serializePreset(mod(addModule(emptyChain(), "turing", 0), "turing"), {}));
  t3 = addModule(t3, "logic", 1);
  const last = `cv ${lanes(mod(t3, "turing"))}`;
  t3 = setConn(t3, "logic", { slot: "in 1" }, { module: "turing", out: last });
  assert.ok(mod(t3, "turing").outputs.includes(last));
  const fewer = applyPreset(t3, "turing", two);
  assert.equal(lanes(mod(fewer, "turing")), lanes(two));
  assert.equal(mod(fewer, "logic").inputs[0].conn, "none", "the lane is gone: its output is cut from the module that took it");
});

test("a preset of another kind of module changes nothing", () => {
  const c = addModule(addModule(emptyChain(), "echo", 0), "logic", 1);
  const echo = loaded(serializePreset(mod(c, "echo"), {}));
  assert.equal(applyPreset(c, "logic", echo), c);
});

test("initialize: the state of a new module, every cable and the colour kept", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "echo", 1);
  const hue = mod(c, "echo").hue;
  c = setConn(c, "echo", { slot: "pitch" }, { module: "midi-in", out: "pitch" });
  c = setKnob(setKnob(setChoice(c, "echo", "overlap", 3), "echo", "count", 7), "echo", "falloff", 5);
  const fresh = initializeModule(c, "echo");
  const born = addModule(emptyChain(), "echo", 0);
  assert.equal(knob(fresh, "echo", "count"), knob(born, "echo", "count"));
  assert.equal(knob(fresh, "echo", "falloff"), knob(born, "echo", "falloff"));
  assert.equal(mod(fresh, "echo").choices!.find((x) => x.id === "overlap")!.value, 0);
  assert.deepEqual(mod(fresh, "echo").inputs.find((s) => s.name === "pitch")!.conn, { module: "midi-in", out: "pitch" }, "no cable is cut");
  assert.equal(mod(fresh, "echo").hue, hue);
  // a module with rows goes back to its two inputs
  const logic = addLogicInput(addLogicInput(addModule(emptyChain(), "logic", 0), "logic"), "logic");
  assert.equal(mod(initializeModule(logic, "logic"), "logic").inputs.length, 2);
});

test("the devices and the channel of a module are the setup of the machine: a preset leaves them alone", () => {
  const withDevice = (device: string, ch: number): Chain => {
    let c = addModule(emptyChain(), "midi-out", 0);
    c = setKnob(c, "midi-out", "ch", ch);
    return { ...c, modules: c.modules.map((m) => ({ ...m, device })) };
  };
  const preset = loaded(serializePreset(mod(withDevice("Synth A", 3), "midi-out"), {}));
  const next = applyPreset(withDevice("Synth B", 9), "midi-out", preset);
  assert.equal(mod(next, "midi-out").device, "Synth B");
  assert.equal(knob(next, "midi-out", "ch"), 9);
});

test("the names that a Publish module publishes stay free: a name that another Track already publishes gets a number", () => {
  let c = addModule(addModule(emptyChain(), "turing", 0), "publish", 1);
  c = addPublishRow(c, "publish", { module: "turing", out: "cv 1" });
  const preset = loaded(serializePreset(mod(c, "publish"), {}));
  const name = mod(c, "publish").inputs[0].publishAs!;
  const other = { ...c, published: [name] };
  const next = applyPreset(other, "publish", preset);
  assert.notEqual(mod(next, "publish").inputs[0].publishAs, name);
  assert.equal(mod(next, "publish").inputs[0].conn, mod(c, "publish").inputs[0].conn, "the row keeps its cable");
});

test("the loops and the memory of a Turing module, and the place of a Fader, go with the preset; something that is not a preset is refused", () => {
  const c = addModule(emptyChain(), "turing", 0);
  const p = parsePreset(serializePreset(mod(c, "turing"), { lanes: [[1, 2, 3]], memory: [null], active: 0 }));
  assert.equal(typeof p, "object");
  assert.deepEqual((p as { saved?: unknown }).saved, { lanes: [[1, 2, 3]], memory: [null], active: 0 });
  const f = parsePreset(serializePreset(mod(addModule(emptyChain(), "fader", 0), "fader"), { level: 0.5, target: 1 }));
  assert.deepEqual((f as { saved?: unknown }).saved, { level: 0.5, target: 1 });
  assert.equal(typeof parsePreset("{}"), "string");
  assert.equal(typeof parsePreset("nonsense"), "string");
  assert.equal(typeof parsePreset(JSON.stringify({ format: "berlin-module-preset", version: 99, type: "echo", module: {} })), "string");
});

test("a template brings its device and channel; its random id stays the module's own", () => {
  let c = addModule(emptyChain(), "midi-out", 0);
  const id = c.modules[0].id;
  const tpl = { ...c.modules[0], device: "Synth", knobs: c.modules[0].knobs.map((k) => (k.id === "ch" ? { ...k, value: 10 } : k)), choices: c.modules[0].choices?.map((x) => (x.id === "device" ? { ...x, options: ["none", "Synth"], value: 1 } : x)) };
  const asPreset = applyPreset(c, id, tpl).modules[0];
  assert.equal(asPreset.knobs.find((k) => k.id === "ch")!.value, 1, "a preset keeps the module's channel");
  const asTemplate = applyPreset(c, id, tpl, { ports: true }).modules[0];
  assert.equal(asTemplate.knobs.find((k) => k.id === "ch")!.value, 10);
  assert.equal(asTemplate.device, "Synth");
  assert.equal(asTemplate.choices?.find((x) => x.id === "device")?.value, 1);
  c = addModule(emptyChain(), "turing", 0);
  const tu = c.modules[0];
  const other = { ...tu, knobs: tu.knobs.map((k) => (k.id === "id" ? { ...k, value: (k.value + 77) % (k.max + 1) } : k)) };
  if (tu.knobs.some((k) => k.id === "id")) assert.equal(applyPreset(c, tu.id, other, { ports: true }).modules[0].knobs.find((k) => k.id === "id")!.value, tu.knobs.find((k) => k.id === "id")!.value);
});
