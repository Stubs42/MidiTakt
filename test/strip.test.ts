import { rowLabel } from "../src/ui/chain.ts";
import { Stream } from "../src/engine/stream.ts";
import { addMidiInRow } from "../src/modules/midi-in/ops.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  knobOut,
  liveRouteOf,
  liveKnob,
  addCcIn,
  upgradeChain,
  setCollapsed,
  setModuleHue,
  setAllCollapsed,
  emptyChain,
  addModule,
  removeModule,
  MODULE_KINDS,
  outputType,
  slotType,
  setScale,
  nextDefault,
  setChoice,
  knobValue,
  dependencyLimits,
  moveLimits,
  moveModule,
  busCandidates,
  candidates,
  demoChain,
  resetKnob,
  resolve,
  setConn,
  setKnob,
} from "../src/ui/strip.ts";

const idx = (c: ReturnType<typeof demoChain>, id: string) => c.modules.findIndex((m) => m.id === id);


test("auto connects to the nearest module on the left that outputs the slot's name", () => {
  const c = demoChain();
  // the Transposer's pitch comes from the Quantizer, which replaced the source's pitch
  assert.deepEqual(resolve(c, idx(c, "trans"), "pitch", "auto"), { module: "quant", out: "pitch" });
  // the Quantizer itself still sees the clip's original
  assert.deepEqual(resolve(c, idx(c, "quant"), "pitch", "auto"), { module: "in", out: "pitch" });
  // MIDI out takes gate and velocity from the clip
  assert.deepEqual(resolve(c, idx(c, "out"), "gate", "auto"), { module: "in", out: "gate" });
});

test("a slot without a provider is not connected; candidates are nearest first and never from the right", () => {
  const c = demoChain();
  assert.equal(resolve(c, idx(c, "math"), "nothing", "auto"), null);
  assert.equal(resolve(c, idx(c, "in"), "pitch", "auto"), null);
  assert.deepEqual(candidates(c, idx(c, "trans"), "pitch").map((p) => p.module), ["quant", "in"]);
  assert.ok(candidates(c, idx(c, "quant")).every((p) => p.module === "in"));
});

test("pinning overrides auto; a pin to a module on the right or to a vanished output is disconnected", () => {
  let c = demoChain();
  c = setConn(c, "out", { slot: "pitch" }, { module: "in", out: "pitch" });
  assert.deepEqual(resolve(c, idx(c, "out"), "pitch", c.modules[idx(c, "out")].inputs[1].conn), { module: "in", out: "pitch" });
  assert.equal(resolve(c, idx(c, "quant"), "pitch", { module: "out", out: "pitch" }), null);
  assert.equal(resolve(c, idx(c, "out"), "pitch", { module: "in", out: "nothing" }), null);
  assert.equal(resolve(c, idx(c, "out"), "pitch", "none"), null);
});

test("a bus resolves only while it is published", () => {
  const c = demoChain();
  assert.deepEqual(resolve(c, 3, "x", { bus: "lead.notes" }), { module: null, out: "lead.notes", bus: "lead.notes" });
  assert.equal(resolve(c, 3, "x", { bus: "gone" }), null);
  assert.equal(busCandidates(c).length, 3); // the three fake ones
});

test("knobs: value clamps, reset restores the default, a knob connects to any output on its left", () => {
  let c = demoChain();
  c = setKnob(c, "trans", "steps", 99);
  assert.equal(c.modules[idx(c, "trans")].knobs[0].value, 72);
  c = resetKnob(c, "trans", "steps");
  assert.equal(c.modules[idx(c, "trans")].knobs[0].value, 0);
  c = setConn(c, "trans", { knob: "steps" }, { module: "rnd", out: "value" });
  assert.deepEqual(resolve(c, idx(c, "trans"), "steps", c.modules[idx(c, "trans")].knobs[0].conn), { module: "rnd", out: "value" });
});

test("moving a module: auto connections follow the new order; any module can go anywhere", () => {
  let c = demoChain();
  const order = () => c.modules.map((m) => m.id).join();
  // swap the Quantizer behind the Transposer
  c = moveModule(c, 1, 3);
  assert.equal(order(), "in,rnd,trans,quant,math,att,pub,out");
  // the Transposer now reads the source's pitch, the Quantizer the Transposer's, MIDI out the Quantizer's
  assert.deepEqual(resolve(c, idx(c, "trans"), "pitch", "auto"), { module: "in", out: "pitch" });
  assert.deepEqual(resolve(c, idx(c, "quant"), "pitch", "auto"), { module: "trans", out: "pitch" });
  assert.deepEqual(resolve(c, idx(c, "out"), "pitch", "auto"), { module: "quant", out: "pitch" });
  // there is no fixed source: a module can go in front of the source, and then has nothing to read any more
  const front = moveModule(c, 3, 0);
  assert.equal(front.modules[0].id, "quant");
  assert.equal(resolve(front, 0, "pitch", "auto"), null);
  assert.deepEqual(moveLimits(c, 0), [0, 7]);
  assert.deepEqual(moveLimits(c, 2), [0, 7]);
  assert.equal(moveModule(c, 2, 2), c);
});

test("a module never passes a module it is pinned to: not in front of its provider, not behind its consumer; auto connections do not hold it", () => {
  let c = demoChain();
  c = setConn(c, "out", { slot: "pitch" }, { module: "trans", out: "pitch" });
  c = setConn(c, "math", { slot: "a1" }, { module: "rnd", out: "value" });
  c = setConn(c, "math", { slot: "b1" }, { bus: "lead.notes" });
  const order = () => c.modules.map((m) => m.id).join();
  const before = order();
  // the Transposer feeds the pin of MIDI out: it may not go behind it (it stops in front of it)
  const iTrans = c.modules.findIndex((m) => m.id === "trans");
  const iOut = c.modules.findIndex((m) => m.id === "out");
  assert.equal(moveLimits(c, iTrans)[1], iOut - 1);
  assert.equal(moveModule(c, iTrans, 7).modules.findIndex((m) => m.id === "trans"), iOut - 1);
  assert.equal(moveModule(c, iTrans, 7).modules.find((m) => m.id === "out")!.inputs.find((s) => s.name === "pitch")!.conn instanceof Object, true, "the pin stays");
  // MIDI out may not go in front of the Transposer it is pinned to
  assert.equal(moveLimits(c, iOut)[0], iTrans + 1);
  assert.equal(moveModule(c, iOut, 0).modules.findIndex((m) => m.id === "out"), iTrans + 1);
  // the Random is the source of a knob of the Math module: it may not go behind it, and the Math module not in front of it
  const iRnd = c.modules.findIndex((m) => m.id === "rnd");
  const iMath = c.modules.findIndex((m) => m.id === "math");
  assert.equal(moveLimits(c, iRnd)[1], iMath - 1);
  assert.equal(moveLimits(c, iMath)[0], iRnd + 1);
  const moved = moveModule(c, iRnd, 6);
  assert.deepEqual(moved.modules.find((m) => m.id === "math")!.inputs.find((s) => s.name === "a1")!.conn, { module: "rnd", out: "value" }, "the operand's source stays");
  assert.deepEqual(moved.modules.find((m) => m.id === "math")!.inputs.find((s) => s.name === "b1")!.conn, { bus: "lead.notes" });
  // a module with no pins stays free, and a move that changes nothing returns the same chain
  assert.equal(order(), before);
  assert.equal(moveModule(c, iTrans, iTrans), c);
});

test("dependency limits: a module stays behind its providers and in front of its consumers", () => {
  const c = demoChain();
  assert.deepEqual(dependencyLimits(c, 0), [0, 0]); // the source
  // the Quantizer feeds the Transposer's pitch: it may swap with the Random modulator but not pass the Transposer
  assert.deepEqual(dependencyLimits(c, 1), [1, 2]);
  // the Transposer reads the Quantizer (index 1) and feeds MIDI out (index 7)
  assert.deepEqual(dependencyLimits(c, 3), [2, 6]);
  // a pin counts like an auto connection: MIDI out reading the Random output keeps Random in front of it
  const pinned = setConn(c, "out", { slot: "velocity" }, { module: "rnd", out: "value" });
  // the Attenuator (index 5) reads the Random output, so Random cannot go behind it (nothing holds it back on the left)
  assert.deepEqual(dependencyLimits(pinned, 2), [0, 4]);
  assert.equal(dependencyLimits(c, 99)[0] >= 0, true);
});

test("knob scale: 0 switches the input off, right is unipolar, left is bipolar around the knob's value", () => {
  const k = { min: 0, max: 100, value: 40 };
  const hi = [16383];
  const mid = [8256];
  const lo = [0];
  // no source, or scale 0: the knob's own value
  assert.equal(knobValue(k), 40);
  assert.equal(knobValue(k, null), 40);
  assert.equal(knobValue(k, hi), 40);
  // unipolar: 0 adds nothing, full adds the scale of the range, clamped
  assert.equal(knobValue({ ...k, scale: 0.5 }, lo), 40);
  assert.equal(knobValue({ ...k, scale: 0.5 }, hi), 90);
  assert.equal(knobValue({ ...k, scale: 1 }, hi), 100);
  assert.equal(knobValue({ ...k, scale: 0.2 }, hi), 60);
  // bipolar: the centre adds nothing, the ends swing by the scale of the range either way
  assert.equal(knobValue({ ...k, scale: -0.5 }, mid), 40 + Math.round(((64 / 127) * 2 - 1) * 50));
  assert.equal(knobValue({ ...k, scale: -0.2 }, hi), 60);
  assert.equal(knobValue({ ...k, scale: -0.2 }, lo), 20);
  assert.equal(knobValue({ ...k, scale: -1 }, hi), 100);
  assert.equal(knobValue({ ...k, scale: -1 }, lo), 0);
  // the depth does not matter: the source is normalised
  assert.equal(knobValue({ ...k, scale: 0.5 }, [16383]), 90);
  assert.equal(knobValue({ ...k, scale: -0.2 }, [8192]), 40 + Math.round(((8192 / 16383) * 2 - 1) * 20));
});

test("parameter lock: it replaces the knob's value as the base, the input works on it as usual", () => {
  const k = { min: 0, max: 100, value: 40, scale: 0.5 };
  const hi = [16383];
  assert.equal(knobValue(k, null, 10), 10);
  assert.equal(knobValue(k, hi, 10), 60); // 10 + 50, the input is not silenced
  assert.equal(knobValue(k, hi), 90);
  assert.equal(knobValue({ ...k, scale: -0.2 }, hi, 10), 30);
  assert.equal(knobValue({ ...k, scale: 0 }, hi, 10), 10);
});

test("setScale clamps to -1 .. 1 and rounds to a percent; the value of a knob from a fraction keeps its fraction", () => {
  let c = demoChain();
  c = setScale(c, "quant", "span", 0.456);
  assert.equal(c.modules.find((m) => m.id === "quant")!.knobs[0].scale, 0.46);
  c = setScale(c, "quant", "span", -3);
  assert.equal(c.modules.find((m) => m.id === "quant")!.knobs[0].scale, -1);
  assert.equal(knobOut({ min: 0, max: 10 }, 5, 0.25, 1), 7.5); // not rounded
});

test("choices: select an option by index, clamped; an unknown choice or module changes nothing", () => {
  let c = demoChain();
  const att = () => c.modules.find((m) => m.id === "att")!;
  assert.deepEqual(att().choices!.map((x) => x.value), [0, 0, 0]);
  c = setChoice(c, "att", "order", 1);
  assert.equal(att().choices!.find((x) => x.id === "order")!.value, 1);
  c = setChoice(c, "att", "depth", 9);
  assert.equal(att().choices!.find((x) => x.id === "depth")!.value, 1); // clamped to the last option
  c = setChoice(c, "att", "mode", -4);
  assert.equal(att().choices!.find((x) => x.id === "mode")!.value, 0);
  assert.equal(setChoice(c, "att", "nothing", 1), c);
  assert.equal(setChoice(c, "quant", "order", 1), c);
  assert.equal(setChoice(c, "att", "depth", 1), c); // already selected: the same chain
});

test("a double click gives the default; several defaults are cycled; a value that is none of them starts again", () => {
  assert.equal(nextDefault({ def: 5, value: 9 }), 5);
  assert.equal(nextDefault({ def: 5, value: 5 }), 5);
  const k = { def: 100, defaults: [100, 50, 200], value: 100 };
  assert.equal(nextDefault(k), 50);
  assert.equal(nextDefault({ ...k, value: 50 }), 200);
  assert.equal(nextDefault({ ...k, value: 200 }), 100);
  assert.equal(nextDefault({ ...k, value: 77 }), 100);
});

test("slot types are hints for the icon: declared by the module, by name for outputs, and for rows the type of what they are connected to", () => {
  const c = demoChain();
  const quant = c.modules.find((m) => m.id === "quant")!;
  assert.equal(slotType(c, 1, quant.inputs[0]), "pitch");
  assert.equal(slotType(c, 5, c.modules.find((m) => m.id === "att")!.inputs[0]), "value"); // declared
  const source = c.modules[0];
  assert.equal(outputType(c, source, "gate"), "gate");
  assert.equal(outputType(c, source, "pitch"), "pitch");
  // nothing refuses a connection by type: a pitch input can take a gate output
  const pinned = setConn(c, "quant", { slot: "pitch" }, { module: "in", out: "gate" });
  assert.deepEqual(pinned.modules.find((m) => m.id === "quant")!.inputs[0].conn, { module: "in", out: "gate" });
});

test("add a module: it goes where asked (anywhere), gets a free id and colour; removing repairs what was pinned to it", () => {
  let c = demoChain();
  const n = c.modules.length;
  assert.ok(MODULE_KINDS.length >= 8 && MODULE_KINDS.every((k) => k.make("x", 0).type === k.type));
  c = addModule(c, "math", n); // at the end
  assert.equal(c.modules.length, n + 1);
  assert.equal(c.modules[n].type, "math");
  assert.equal(c.modules[n].id, "math2"); // "math" is taken
  assert.ok(!c.modules.slice(0, n).some((m) => m.hue === c.modules[n].hue));
  c = addModule(c, "quantizer", 0); // in front of everything: there is no fixed source
  assert.equal(c.modules[0].type, "quantizer");
  assert.equal(addModule(c, "nothing", 1), c);
  // its inputs start on auto and find the nearest provider by name
  assert.equal(c.modules[0].inputs[0].conn, "auto");
  const emptied = removeModule(c, "in");
  assert.equal(emptied.modules.some((m) => m.id === "in"), false);
  // an unknown id changes nothing
  assert.equal(removeModule(c, "nope"), c);
  // the raw start: no modules at all, and everything can be added
  const raw = emptyChain();
  assert.equal(raw.modules.length, 0);
  assert.equal(addModule(addModule(raw, "midi-in", 0), "quantizer", 1).modules.map((m) => m.type).join(), "midi-in,quantizer");
  // the Attenuator is pinned to the Random module: removing Random disconnects it, like a knob source
  let d = demoChain();
  d = setConn(d, "trans", { knob: "steps" }, { module: "rnd", out: "value" });
  d = removeModule(d, "rnd");
  assert.equal(d.modules.some((m) => m.id === "rnd"), false);
  assert.equal(d.modules.find((m) => m.id === "att")!.inputs[0].conn, "none");
  assert.equal(d.modules.find((m) => m.id === "trans")!.knobs[0].conn, "none");
});

test("live route: a MIDI in directly followed by a MIDI out passes through, with their channels", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  // (the MIDI in is a node and a listener of its own; the route has no channel or device of an input)
  const all = { outDevice: "", polyPressure: false, fixedVelocity: null, ccRows: [] };
  // (what MIDI out reads from its cables are functions: here only whether it reads them)
  const plain = (r: ReturnType<typeof liveRouteOf>) => ({ ...r, notes: undefined, programChange: undefined, bend: !!r?.bend, pressure: !!r?.pressure, mod: !!r?.mod, controllers: !!r?.controllers, sysex: !!r?.sysex, system: !!r?.system, beat: !!r?.beat, nodes: r?.nodes?.map((n) => n.id), listens: r?.listens?.map((l) => [l.id, l.device, l.channel]), readers: undefined, outIds: r?.outIds, busReads: r?.busReads, eventReads: undefined, eventWaits: undefined });
  const reads = { bend: true, pressure: true, mod: true, controllers: true, sysex: true, system: true, beat: true };
  assert.deepEqual(plain(liveRouteOf(c)), { outChannel: 1, notes: undefined, programChange: undefined, nodes: ["midi-in"], listens: [["midi-in", "", 1]], readers: undefined, outIds: ["midi-out"], busReads: [], eventReads: undefined, eventWaits: undefined, ...reads, ...all });
  assert.ok(liveRouteOf(c)!.notes, "MIDI out plays the note cables");
  assert.ok(liveRouteOf(c)!.programChange, "MIDI out reads the auto-connected preset cables");
  c = setKnob(setKnob(c, "midi-in", "ch", 3), "midi-out", "ch", 10);
  assert.deepEqual(plain(liveRouteOf(c)), { outChannel: 10, notes: undefined, programChange: undefined, nodes: ["midi-in"], listens: [["midi-in", "", 3]], readers: undefined, outIds: ["midi-out"], busReads: [], eventReads: undefined, eventWaits: undefined, ...reads, ...all });
  // pitch modules in between process the notes; any other module has no live meaning yet: no route
  assert.equal(liveRouteOf(addModule(c, "quantizer", 1))?.nodes?.length, 2);
  // one of the two missing, or the wrong way round
  assert.ok(liveRouteOf(addModule(emptyChain(), "midi-in", 0)), "a MIDI in alone puts its keys on its outputs (a Track can publish them)");
  assert.equal(liveRouteOf(addModule(emptyChain(), "midi-out", 0))!.listens!.length, 0); // a MIDI out alone: nothing comes in, rows can still send
  assert.equal(liveRouteOf(addModule(emptyChain(), "midi-out", 0))!.nodes!.length, 0);
  // MIDI in after MIDI out: the MIDI in listens and puts its keys on its outputs; the MIDI out does not get them (a cable goes to the right)
  assert.equal(liveRouteOf(addModule(addModule(emptyChain(), "midi-out", 0), "midi-in", 1))!.listens!.length, 1);
});

test("no names of an old Control track are published; MIDI in has no generic event and cc outputs: its rows are the outputs for keys and controllers", () => {
  const c = emptyChain();
  assert.equal(c.published.some((n) => n.startsWith("control.")), false);
  assert.equal(rowLabel(c, "auto"), "");
  const m = addModule(emptyChain(), "midi-in", 0);
  assert.ok(!m.modules[0].outputs.includes("event") && !m.modules[0].outputs.includes("cc"));
});




test("a knob follows the controller row of the Track's own MIDI in that it is connected to", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "transposer", 1), "midi-out", 2);
  c = setKnob(c, "transposer", "steps", 0);
  c = addMidiInRow(c, "midi-in", "cc", 21);
  const ctx = (own: number | undefined) => ({ own: own === undefined ? {} : ({ 21: own } as Record<number, number>), stream: Stream.from(own === undefined ? { "midi-in.cc 21": [] } : { "midi-in.cc 21": [Math.round((own * 16383) / 127)] }) });
  // not connected: the knob's value
  assert.equal(liveKnob(c, 1, "steps", ctx(127)), 0);
  // the row of controller 21, unipolar scale 0.5 of the range (-72..72 = 144): the full controller adds 72
  c = setConn(c, "transposer", { knob: "steps" }, { module: "midi-in", out: "cc 21" });
  c = { ...c, modules: c.modules.map((m) => (m.id === "transposer" ? { ...m, knobs: m.knobs.map((k) => ({ ...k, scale: 0.5 })) } : m)) };
  assert.equal(Math.round(liveKnob(c, 1, "steps", ctx(127))), 72);
  assert.equal(liveKnob(c, 1, "steps", ctx(undefined)), 0, "no controller seen yet: the knob's own value");
});

test("modules can be collapsed and expanded; it is a view setting that survives an upgrade", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "quantizer", 1), "midi-out", 2);
  assert.equal(c.modules.some((m) => m.collapsed), false);
  c = setCollapsed(c, "quantizer", true);
  assert.deepEqual(c.modules.map((m) => !!m.collapsed), [false, true, false]);
  assert.equal(setCollapsed(c, "quantizer", true), c); // nothing changes
  assert.equal(setCollapsed(c, "nope", true), c);
  // what the module does is untouched
  assert.equal(liveRouteOf(c)!.nodes!.length, 2); // (the MIDI in and the Quantizer)
  assert.deepEqual(upgradeChain(c).modules.map((m) => !!m.collapsed), [false, true, false]);
  const open = setCollapsed(c, "quantizer", false);
  assert.equal("collapsed" in open.modules[1], false); // the flag is gone, not false
  assert.deepEqual(setAllCollapsed(open, true).modules.map((m) => !!m.collapsed), [true, true, true]);
  assert.deepEqual(setAllCollapsed(setAllCollapsed(open, true), false).modules.map((m) => !!m.collapsed), [false, false, false]);
});

test("the colour of a module is its hue: it can be set, wraps into 0..359, survives an upgrade, and the same hue changes nothing", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "quantizer", 1);
  const hue = () => c.modules.find((m) => m.type === "quantizer")!.hue;
  const before = hue();
  const next = setModuleHue(c, "quantizer", 110);
  assert.equal(next.modules.find((m) => m.type === "quantizer")!.hue, 110);
  assert.equal(c.modules.find((m) => m.type === "quantizer")!.hue, before, "the chain is not changed in place");
  c = next;
  assert.equal(setModuleHue(c, "quantizer", 110), c, "the same hue: the same chain");
  assert.equal(setModuleHue(c, "quantizer", 470).modules.find((m) => m.type === "quantizer")!.hue, 110);
  assert.equal(setModuleHue(c, "quantizer", -10).modules.find((m) => m.type === "quantizer")!.hue, 350);
  assert.equal(setModuleHue(c, "nothing", 5), c);
  assert.equal(upgradeChain(c).modules.find((m) => m.type === "quantizer")!.hue, 110);
});

test("a double click on a knob with several defaults: the first (or one after a pause) gives the main default, quick ones go on in the list", () => {
  let c = addModule(emptyChain(), "funcgen", 0);
  const phase = (): number => c.modules.find((m) => m.type === "funcgen")!.knobs.find((k) => k.id === "phase")!.value;
  c = setKnob(c, "funcgen", "phase", 90);
  c = resetKnob(c, "funcgen", "phase", undefined, 10000);
  assert.equal(phase(), 0, "the first double click: the main default, even when the value is another one of the list");
  c = resetKnob(c, "funcgen", "phase", undefined, 10300);
  assert.equal(phase(), 90, "quickly again: the next one in the list");
  c = resetKnob(c, "funcgen", "phase", undefined, 10600);
  assert.equal(phase(), 180);
  c = resetKnob(c, "funcgen", "phase", undefined, 10900);
  assert.equal(phase(), -180, "round the list");
  c = resetKnob(c, "funcgen", "phase", undefined, 20000);
  assert.equal(phase(), 0, "after a pause: the main default again");
  c = setKnob(c, "funcgen", "phase", 45);
  c = resetKnob(c, "funcgen", "phase", true, 20100);
  assert.equal(phase(), 0, "the menu entry always gives the main default");
  c = resetKnob(c, "funcgen", "phase", true, 30000);
  assert.equal(phase(), 0, "the menu entry on the main default: stays");
  c = resetKnob(c, "funcgen", "phase", undefined, 40000);
  assert.equal(phase(), 90, "the first double click on the main default goes on to the next one");
});

test("Swing is gone (its delay is the Delay module's): no such module kind; a saved one is dropped on load, what read it is disconnected (as after a removal by hand)", () => {
  assert.equal(MODULE_KINDS.some((k) => k.type === "swing"), false);
  const swing = { id: "swing", type: "swing", title: "Swing", hue: 0, role: "processor" as const, inputs: [{ name: "gate", type: "gate" as const, conn: "auto" as const }], outputs: ["delay"], knobs: [] };
  let c = addModule(emptyChain(), "attenuator", 0);
  c = { ...c, modules: [swing, ...c.modules] };
  c = { ...c, modules: c.modules.map((m) => (m.type === "attenuator" ? { ...m, inputs: m.inputs.map((s) => (s.name === "in" ? { ...s, conn: { module: "swing", out: "delay" } } : s)) } : m)) };
  const up = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(up.modules.map((m) => m.type), ["attenuator"]);
  assert.equal(up.modules[0].inputs.find((s) => s.name === "in")?.conn, "none");
});
