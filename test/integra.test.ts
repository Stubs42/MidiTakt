import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ccMeaning, rawCC } from "../src/modules/integra/cc.ts";
import { findTones, toneControls, type CatalogRow } from "../src/modules/integra/catalog.ts";
import { addControl, applyLocalPreset, configureExpansion, selectTone, storeLocalPreset } from "../src/modules/integra/ops.ts";
import { type IntegraRecall, controlAvailable, integraWidth } from "../src/modules/integra/model.ts";
import { LivePath } from "../src/platform/live.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, setCcInNumber, setConn, setKnob, upgradeChain } from "../src/ui/strip.ts";
import { handleOf } from "../src/engine/stream.ts";

const catalog: CatalogRow[] = JSON.parse(readFileSync(new URL("../src/modules/integra/catalog.json", import.meta.url), "utf8"));
const tone = (name: string, type: string) => catalog.find((t) => t[0] === name && t[2] === type)!;
const editor = () => addModule(emptyChain(), "integra", 0);

test("the offline catalog hides unloaded expansions unless a bank is selected", () => {
  assert.ok(catalog.length > 6000);
  assert.equal(new Set(catalog.map((row) => row.slice(4, 7).join(":"))).size, catalog.length);
  assert.deepEqual(tone("Full Grand 1", "SN Acoustic").slice(4, 7), [89, 64, 1]);
  const query = { search: "", category: "", type: "", bank: "SRX-04", showUnavailable: false };
  const c = editor();
  assert.equal(findTones(catalog, c.modules[0], query).length, 128);
  assert.ok(!findTones(catalog, c.modules[0], { ...query, bank: "" }).some((row) => row[3] === "SRX-04"));
  assert.ok(findTones(catalog, c.modules[0], { ...query, bank: "", showUnavailable: true }).some((row) => row[3] === "SRX-04"));
  const unloadedTone = catalog.find((row) => row[3] === "SRX-04")!;
  assert.ok(findTones(catalog, c.modules[0], { ...query, bank: "", search: unloadedTone[0] }).includes(unloadedTone));
  const loaded = configureExpansion(c, c.modules[0].id, 0, "SRX-04");
  assert.equal(findTones(catalog, loaded.modules[0], query).length, 128);
  const pcm = configureExpansion(loaded, loaded.modules[0].id, 3, "ExPCM");
  assert.ok(!findTones(catalog, pcm.modules[0], { ...query, bank: "" }).some((row) => row[3] === "SRX-04"));
});

test("Integra intersects exact bank and category labels with case-insensitive tone-name terms", () => {
  const rows: CatalogRow[] = [
    ["Warm Soft", "Ensemble Strings", "PCM", "SRX-04", 1, 0, 1],
    ["Soft Warm", "Ensemble Strings", "PCM", "SRX-04", 1, 0, 2],
    ["Warm Soft", "Strings", "PCM", "SRX-04", 1, 0, 3],
    ["Warm Soft", "Ensemble Strings", "PCM", "Preset", 1, 0, 4],
    ["Warm Bright", "Ensemble Strings", "PCM", "SRX-04", 1, 0, 5],
    ["Grand Hall", "Ac.Piano", "PCM", "Preset", 1, 0, 6],
    ["Studio Keys", "E.Piano", "PCM", "Preset", 1, 0, 7],
    ["Piano Echo", "FX", "PCM", "Preset", 1, 0, 8],
  ];
  const m = editor().modules[0];
  const search = (text: string) => findTones(rows, m, { search: text, bank: "", type: "", category: "", showUnavailable: false });
  assert.deepEqual(search("sOfT  srx-04  ENSEMBLE  STRINGS   WARM"), rows.slice(0, 2));
  assert.deepEqual(search("Strings"), [rows[2]]);
  assert.deepEqual(search("SRX-04 Preset"), []);
  assert.deepEqual(search("arm brig"), [rows[4]]);
  assert.deepEqual(search("PIANO"), rows.slice(5));
  assert.deepEqual(search("piano hall"), [rows[5]]);
  assert.deepEqual(search("Ac.Piano"), [rows[5]]);
});

test("Integra emits a selected preset only when pressed, using MIDI Out's auto bus", () => {
  let c = addModule(editor(), "midi-out", 1);
  const id = c.modules[0].id;
  c = upgradeChain(selectTone(c, id, tone("Full Grand 1", "SN Acoustic")));
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  assert.deepEqual(path.frame(route), []);
  path.press(id);
  assert.deepEqual(path.frame(route), [[0xb0, 0, 89], [0xb0, 32, 64], [0xc0, 0]]);
  path.endFrame();
  assert.deepEqual(path.frame(route), []);
});

test("added controls persist, go silent on an incompatible tone, and keep their grid positions", () => {
  let c = editor();
  const id = c.modules[0].id;
  const timpani = tone("Timpani", "SN Acoustic");
  c = selectTone(c, id, timpani);
  const roll = toneControls(timpani).find((control) => control.cc === 17)!;
  assert.equal(roll.label, "Roll Speed");
  c = addControl(c, id, roll);
  const output = c.modules[0].knobs[0].id;
  assert.ok(upgradeChain(c).modules[0].outputs.includes(output));
  const path = new LivePath();
  path.frame(liveRouteOf(c));
  assert.deepEqual(path.liveContext().stream?.read(handleOf(`${id}.${output}`)), []);
  path.press(id);
  path.frame(liveRouteOf(c));
  assert.ok(path.liveContext().stream?.read(handleOf(`${id}.${output}`))?.length);
  const changed = selectTone(c, id, tone("Full Grand 1", "SN Acoustic"));
  path.frame(liveRouteOf(changed));
  assert.deepEqual(path.liveContext().stream?.read(handleOf(`${id}.${output}`)), []);
  assert.ok(changed.modules[0].outputs.includes(output));
  assert.ok(integraWidth(Array.from({ length: 40 })) > integraWidth([]));
});

test("Integra reasserts its connected CC rows after the selection, on the MIDI Out channel", () => {
  const timpani = tone("Timpani", "SN Acoustic");
  const roll = toneControls(timpani).find((control) => control.cc === 17)!;
  let c = addModule(editor(), "midi-out", 1);
  const [source, output] = c.modules;
  c = addControl(selectTone(c, source.id, timpani), source.id, roll);
  c = setKnob(c, source.id, roll.id, 99);
  c = addCcIn(c, output.id);
  c = setCcInNumber(c, output.id, "cc0", 17);
  c = setConn(c, output.id, { slot: "cc17" }, { module: source.id, out: roll.id });
  c = setKnob(c, output.id, "ch", 3);
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  assert.deepEqual(path.frame(route), []);
  for (let i = 0; i < 2; i++) {
    path.press(source.id);
    assert.deepEqual(path.frame(route), [[0xb2, 0, 89], [0xb2, 32, 65], [0xc2, 52], [0xb2, 17, 99]]);
    path.endFrame();
  }
});

test("Integra preserves incoming preset selections while browsing and after sending a tone", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "integra", 1), "midi-out", 2);
  const id = c.modules[1].id;
  const path = new LivePath();
  const receive = (bytes: number[]) => {
    const sent = path.handle(liveRouteOf(c), bytes);
    path.endFrame();
    return sent;
  };
  assert.deepEqual(receive([0xc0, 5]), [[0xc0, 5]]);
  c = selectTone(c, id, tone("Full Grand 1", "SN Acoustic"));
  assert.deepEqual(receive([0xb0, 0, 93]), []);
  assert.deepEqual(receive([0xb0, 32, 3]), []);
  assert.deepEqual(receive([0xc0, 6]), [[0xb0, 0, 93], [0xb0, 32, 3], [0xc0, 6]]);
  path.press(id);
  assert.deepEqual(path.frame(liveRouteOf(c)), [[0xb0, 0, 89], [0xb0, 32, 64], [0xc0, 0]]);
  path.endFrame();
  assert.deepEqual(receive([0xc0, 7]), [[0xb0, 0, 93], [0xb0, 32, 3], [0xc0, 7]]);
});

test("general CC controls have Roland labels and stay available across tones", () => {
  const c = editor();
  const id = c.modules[0].id;
  const cutoff = rawCC(74);
  assert.equal(cutoff.label, "Cutoff");
  assert.equal(cutoff.initial, 64);
  assert.equal(ccMeaning(3), undefined);
  assert.equal(rawCC(3).label, "CC 3");
  const withControl = addControl(c, id, cutoff);
  assert.equal(controlAvailable(withControl.modules[0], cutoff.id), false);
  for (const name of ["Full Grand 1", "Timpani"]) {
    const configured = upgradeChain(selectTone(withControl, id, tone(name, "SN Acoustic")));
    assert.equal(controlAvailable(configured.modules[0], cutoff.id), true);
    assert.ok(configured.modules[0].outputs.includes(cutoff.id));
  }
});

test("a local preset translates the address and restores manual CCs after Program Change", () => {
  const timpani = tone("Timpani", "SN Acoustic");
  const roll = toneControls(timpani).find((control) => control.cc === 17)!;
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "integra", 1), "midi-out", 2);
  const [, source, output] = c.modules;
  c = addControl(selectTone(c, source.id, timpani), source.id, roll);
  c = setKnob(c, source.id, roll.id, 99);
  c = storeLocalPreset(c, source.id, "Roll", [127, 0, 3]);
  assert.equal(storeLocalPreset(c, source.id, "Duplicate", [127, 0, 3]), c);
  assert.equal(storeLocalPreset(c, source.id, "Roland address", [89, 65, 3]), c);
  c = selectTone(setKnob(c, source.id, roll.id, 20), source.id, tone("Full Grand 1", "SN Acoustic"));
  c = addCcIn(c, output.id);
  c = setCcInNumber(c, output.id, "cc0", 17);
  c = setConn(c, output.id, { slot: "cc17" }, { module: source.id, out: roll.id });
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  const path = new LivePath();
  const receive = (bytes: number[]) => {
    const out = path.handle(liveRouteOf(c), bytes);
    path.endFrame();
    return out;
  };
  assert.deepEqual(receive([0xb0, 0, 127]), []);
  assert.deepEqual(receive([0xb0, 32, 0]), []);
  assert.deepEqual(receive([0xc0, 2]), [[0xb0, 0, 89], [0xb0, 32, 65], [0xc0, 52], [0xb0, 17, 99]]);
  assert.deepEqual(receive([0xc0, 7]), [], "unused programs in a local bank are not sent to the synth");
  assert.deepEqual(path.frame(liveRouteOf(c)), [], "recall is not repeated on the next frame");
  const recall = path.stageView(source.id) as IntegraRecall;
  c = applyLocalPreset(c, source.id, recall.preset, recall.revision);
  assert.equal(c.modules[1].knobs[0].value, 99);
  c = setKnob(c, source.id, roll.id, 88);
  assert.deepEqual(path.frame(liveRouteOf(c)), [[0xb0, 17, 88]], "manual edits work after recall is reflected in the chain");
  assert.deepEqual(receive([0xb0, 0, 89]), []);
  assert.deepEqual(receive([0xb0, 32, 64]), []);
  assert.deepEqual(receive([0xc0, 0]), [[0xb0, 0, 89], [0xb0, 32, 64], [0xc0, 0]]);
});
