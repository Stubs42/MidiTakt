// Module saves in files: the data of each module on its own entry; old strip-level fields converted on reading.

import assert from "node:assert/strict";
import { test } from "node:test";
import { stripSaves } from "../src/ui/saves.ts";
import { addModule, emptyChain } from "../src/ui/strip.ts";

const chain = () => ["midi-in", "sequence", "fader", "mix", "samplehold"].reduce((c, type, at) => addModule(c, type, at), { ...emptyChain(), track: "T" });

test("an old project reads into module data: faders, loops, banks by id, the CC values on the first MIDI in", () => {
  const c = chain();
  const [in1, seq, fader, mix] = c.modules.map((m) => m.id);
  const lanes = [[1, 2, 3], [4]];
  const s = stripSaves({
    chain: c,
    faders: { [fader]: { level: 0.5, target: 1 } },
    turings: { [seq]: { lanes, memory: [], active: 0 } },
    mixes: { [mix]: { bank: { mute: [true], solo: [false] }, selected: 1 } },
    ccs: { "20": 100 },
  });
  assert.deepEqual(s[fader], { level: 0.5, target: 1 });
  assert.deepEqual((s[seq] as { lanes: number[][] }).lanes, lanes);
  assert.deepEqual(s[mix], { bank: { mute: [true], solo: [false] }, selected: 1 });
  assert.deepEqual(s[in1], { ccs: { "20": 100 } });
  assert.equal(Object.keys(s).length, 4);
});

test("a module's own data wins over an old field, and data that is not valid for its kind is dropped", () => {
  const c = chain();
  const [, seq, fader, , sh] = c.modules.map((m) => m.id);
  const modules = c.modules.map((m) => (m.id === fader ? { ...m, saved: { level: 0.25, target: 0 } } : m.id === seq ? { ...m, saved: { lanes: "x" } } : m.id === sh ? { ...m, saved: { held: [5] } } : m));
  const s = stripSaves({ chain: { modules }, faders: { [fader]: { level: 0.5, target: 1 } } });
  assert.deepEqual(s[fader], { level: 0.25, target: 0 });
  assert.equal(s[seq], undefined, "invalid loops: the module starts empty");
  assert.deepEqual(s[sh], { held: [5] }, "a kind without a check here: its load checks it");
});

import { parseProject, parseStrip, serializeProject, serializeStrip, PROJECT_FORMAT, PROJECT_VERSION } from "../src/ui/project.ts";
import { parsePreset, serializePreset } from "../src/ui/preset.ts";
import { copyModules, pasteModules } from "../src/ui/clipboard.ts";
import { readFileSync } from "node:fs";

test("an old project file reads into module data, and the live chain holds no saved data", () => {
  const c = chain();
  const [in1, seq, fader] = c.modules.map((m) => m.id);
  const text = JSON.stringify({ format: PROJECT_FORMAT, version: 1, name: "P", settings: {}, strips: [{ name: "T", chain: { modules: c.modules }, faders: { [fader]: { level: 0.5, target: 1 } }, turings: { [seq]: { lanes: [[7]], memory: [], active: 0 } }, ccs: { "20": 100 } }] });
  const p = parseProject(text);
  assert.notEqual(typeof p, "string", String(p));
  if (typeof p === "string") return;
  const s = p.strips[0];
  assert.deepEqual(s.saves?.[fader], { level: 0.5, target: 1 });
  assert.deepEqual(s.saves?.[in1], { ccs: { "20": 100 } });
  assert.equal((s.saves?.[seq] as { lanes: number[][] }).lanes[0][0], 7);
  assert.ok(s.chain.modules.every((m) => !("saved" in m)));
});

test("a project round-trips through the file: the data is on the module's entry, nothing on the Track", () => {
  const c = chain();
  const [, , fader, , sh] = c.modules.map((m) => m.id);
  const saves = { [fader]: { level: 0.25, target: 0 }, [sh]: { held: [5, 6] } };
  const text = serializeProject({ name: "P", settings: {}, strips: [{ id: "T", name: "T", chain: c, saves }] });
  const raw = JSON.parse(text);
  assert.equal(raw.version, 2);
  assert.equal(raw.strips[0].faders, undefined);
  assert.deepEqual(raw.strips[0].chain.modules.find((m: { id: string }) => m.id === sh).saved, { held: [5, 6] });
  const p = parseProject(text);
  if (typeof p === "string") return assert.fail(p);
  assert.deepEqual(p.strips[0].saves, saves);
  const t = parseStrip(serializeStrip({ id: "T", name: "T", chain: c, saves }));
  if (typeof t === "string") return assert.fail(t);
  assert.deepEqual(t.saves, saves, "a Track file the same");
});

test("a file of a newer version is refused", () => {
  assert.equal(PROJECT_VERSION, 2);
  assert.match(String(parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: 3, strips: [] }))), /newer version/);
});

test("a preset carries its module's data; an old preset's turing or fader reads into it", () => {
  const c = chain();
  const f = c.modules.find((m) => m.type === "fader")!;
  const p = parsePreset(serializePreset(f, { level: 0.75, target: 1 }));
  if (typeof p === "string") return assert.fail(p);
  assert.deepEqual(p.saved, { level: 0.75, target: 1 });
  assert.ok(!("saved" in p.module));
  const s = c.modules.find((m) => m.type === "sequence")!;
  const old = JSON.stringify({ format: "berlin-module-preset", version: 1, type: "sequence", name: "S", module: s, turing: { lanes: [[3]], memory: [], active: 0 } });
  const q = parsePreset(old);
  if (typeof q === "string") return assert.fail(q);
  assert.equal((q.saved as { lanes: number[][] }).lanes[0][0], 3);
});

test("a paste hands the copied modules' data on under their new ids; the pasted chain holds no saved data", () => {
  const c = chain();
  const sh = c.modules.find((m) => m.type === "samplehold")!.id;
  const clip = copyModules(c, [sh])!;
  const withData = { ...clip, modules: clip.modules.map((m) => ({ ...m, saved: { held: [9] } })) };
  const r = pasteModules(c, withData, c.modules.length);
  const now = r.renamed.get(sh)!;
  assert.deepEqual(r.saves[now], { held: [9] });
  assert.ok(r.chain.modules.every((m) => !("saved" in m)));
});
