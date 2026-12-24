import { test } from "node:test";
import assert from "node:assert/strict";
import { newStrip, parseProject, parseStrip, serializeProject, serializeStrip } from "../src/ui/project.ts";
import { MODULE_KINDS, addModule, emptyChain, setChoice, setKnob, setModuleWidth, upgradeChain } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";

/** every module the app offers */
const live = MODULE_KINDS;

/** a chain with one module of each kind, each knob and each choice moved off its default (the last option, the largest value) */
function everything(): Chain {
  let c: Chain = { ...emptyChain(), track: "All" };
  for (const k of live) c = addModule(c, k.type, c.modules.length);
  for (const m of c.modules) {
    for (const knob of m.knobs) c = setKnob(c, m.id, knob.id, knob.max);
    for (const ch of m.choices ?? []) c = setChoice(c, m.id, ch.id, ch.options.length - 1);
    if (MODULE_KINDS.find((k) => k.type === m.type)?.resize) c = setModuleWidth(c, m.id, 99);
  }
  return upgradeChain(c);
}

/** what a chain looks like after it was saved and read (undefined fields are gone) */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test("every module kind can be added, and a chain of all of them is its own upgrade (nothing drifts on a load)", () => {
  const c = everything();
  assert.equal(c.modules.length, live.length, "one of each kind was added: " + live.map((k) => k.type).filter((t) => !c.modules.some((m) => m.type === t)).join(", "));
  const again = upgradeChain(c);
  for (let i = 0; i < c.modules.length; i++) assert.deepEqual(again.modules[i], c.modules[i], `${c.modules[i].type} changes on a second upgrade`);
});

test("a project with every module kind survives saving and loading, module by module", () => {
  const c = everything();
  const p = { name: "All", strips: [{ id: "All", name: "All", chain: c }, { id: "Two", name: "Two", chain: newStrip("Two").chain }], settings: {} };
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  const got = back.strips[0].chain.modules;
  assert.equal(got.length, c.modules.length);
  for (let i = 0; i < got.length; i++) assert.deepEqual(got[i], plain(c.modules[i]), `${c.modules[i].type} is not the same after a save and a load`);
});

test("a Track file with every module kind survives saving and loading", () => {
  const c = everything();
  const back = parseStrip(serializeStrip({ id: "All", name: "All", chain: c }));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  for (let i = 0; i < c.modules.length; i++) assert.deepEqual(back.chain.modules[i], plain(c.modules[i]), `${c.modules[i].type} (strip file)`);
});

test("the values the user set are the values after a load (knobs, choices, width)", () => {
  const c = everything();
  const back = parseProject(serializeProject({ name: "All", strips: [{ id: "All", name: "All", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  back.strips[0].chain.modules.forEach((m, i) => {
    const was = c.modules[i];
    for (const k of was.knobs) assert.equal(m.knobs.find((x) => x.id === k.id)?.value, k.value, `${m.type}.${k.id}`);
    for (const ch of was.choices ?? []) assert.equal(m.choices?.find((x) => x.id === ch.id)?.value, ch.value, `${m.type}.${ch.id}`);
    assert.equal(m.width, was.width, `${m.type} width`);
  });
});

test("a module saved by an older version (its newest slot missing) is brought up to date on a load, and keeps what it had", () => {
  const c = everything();
  // (the inputs of the Logic, Select and Concat modules and the lanes of a Turing or a Sequence are the user's own: one that is gone stays gone)
  const old: Chain = { ...c, modules: c.modules.map((m) => ({ ...m, inputs: m.inputs.length > 1 && !["logic", "turing", "sequence", "sequencer", "count", "select", "concat"].includes(m.type) ? m.inputs.slice(0, -1) : m.inputs })) };
  const up = upgradeChain(old);
  up.modules.forEach((m, i) => {
    const full = c.modules[i];
    assert.deepEqual(m.inputs.map((s) => s.name).sort(), full.inputs.map((s) => s.name).sort(), `${m.type}: the slots are back`);
    for (const k of full.knobs) assert.equal(m.knobs.find((x) => x.id === k.id)?.value, k.value, `${m.type}.${k.id} keeps its value`);
    for (const ch of full.choices ?? []) assert.equal(m.choices?.find((x) => x.id === ch.id)?.value, ch.value, `${m.type}.${ch.id} keeps its value`);
  });
});

test("a module saved without any choices gets the choices of the module back (at their defaults)", () => {
  const c = everything();
  const old: Chain = { ...c, modules: c.modules.map((m) => ({ ...m, choices: undefined })) };
  const up = upgradeChain(old);
  up.modules.forEach((m, i) => assert.deepEqual((m.choices ?? []).map((x) => x.id), (c.modules[i].choices ?? []).map((x) => x.id), `${m.type}: the choices are back`));
});

test("a Keys module saved while a key was held does not come back with the key stuck; latched keys stay", () => {
  let c = addModule({ ...emptyChain(), track: "K" }, "keys", 0);
  const id = c.modules[0].id;
  const held = new Array<number>(128).fill(0);
  const latched = new Array<number>(128).fill(0);
  held[60] = 100;
  latched[64] = 90;
  c = { ...c, modules: c.modules.map((m) => ({ ...m, tables: { ...(m.tables ?? {}), held, latched } })) };
  const back = parseProject(serializeProject({ name: "K", strips: [{ id: "K", name: "K", chain: c }], settings: {} }));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  const m = back.strips[0].chain.modules.find((x) => x.id === id)!;
  assert.equal(m.tables?.held?.[60], 0);
  assert.equal(m.tables?.latched?.[64], 90);
});
