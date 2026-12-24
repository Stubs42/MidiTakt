// Module templates: the store of a screen's templates, Templates/<type>.json below its Projects folder, with a folder in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { templateStore } from "../../src/web/templates.ts";
import { memoryFolder as fakeDir } from "../../src/web/memfolder.ts";
import type { Tree } from "../../src/web/memfolder.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { serializePreset } from "../../src/ui/preset.ts";

const made = (type: string) => MODULE_KINDS.find((k) => k.type === type)!.make("t", 0);
function midiOut(channel: number): string {
  const m = made("midi-out");
  return serializePreset({ ...m, knobs: m.knobs.map((k) => (k.id === "ch" ? { ...k, value: channel } : k)) });
}

test("a template file of the kind is read; others are left out", async () => {
  const tree: Tree = { Templates: { "midi-out.json": midiOut(10), "turing.json": "no json", "clock.json": serializePreset(made("turing")) } };
  const s = templateStore(async () => fakeDir(tree));
  await s.read();
  assert.ok(s.has("midi-out"));
  assert.equal(s.of("midi-out")!.module.knobs.find((k) => k.id === "ch")!.value, 10);
  assert.ok(!s.has("turing"));
  assert.ok(!s.has("clock"));
});

test("save writes Templates/<type>.json (made when missing) and the cache has it", async () => {
  const tree: Tree = {};
  const s = templateStore(async () => fakeDir(tree));
  const text = midiOut(5);
  assert.equal(await s.save("midi-out", text), null);
  assert.equal((tree.Templates as Tree)["midi-out.json"], text);
  assert.ok(s.has("midi-out"));
});

test("remove deletes the file and the cache entry", async () => {
  const tree: Tree = { Templates: { "midi-out.json": midiOut(10) } };
  const s = templateStore(async () => fakeDir(tree));
  await s.read();
  assert.equal(await s.remove("midi-out"), true);
  assert.ok(!s.has("midi-out"));
  assert.ok(!("midi-out.json" in (tree.Templates as Tree)));
});

test("no folder: read once, nothing, save says why", async () => {
  let reads = 0;
  const s = templateStore(async (mode) => { if (mode === "read") reads++; return null; });
  await s.read();
  await s.read();
  assert.equal(reads, 1);
  assert.ok(!s.has("midi-out"));
  assert.equal(typeof (await s.save("midi-out", midiOut(1))), "string");
});

test("warm reads without asking; it is ready when allowed or when there is no folder, not when the folder waits for a permission", async () => {
  const tree: Tree = { Templates: { "midi-out.json": midiOut(10) } };
  const asks: boolean[] = [];
  const allowed = templateStore(async (_m, ask) => { asks.push(ask); return fakeDir(tree); });
  await allowed.warm();
  assert.ok(allowed.ready() && allowed.has("midi-out") && asks.every((a) => !a));
  const none = templateStore(async () => null, async () => false);
  await none.warm();
  assert.ok(none.ready());
  const waits = templateStore(async (_m, ask) => (ask ? fakeDir(tree) : null), async () => true);
  await waits.warm();
  assert.ok(!waits.ready());
  await waits.read();
  assert.ok(waits.ready() && waits.has("midi-out"));
});
