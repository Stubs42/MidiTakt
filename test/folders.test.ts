import { test } from "node:test";
import assert from "node:assert/strict";
import { dialogId, folderFor } from "../src/web/folders.ts";
import type { DirHandle } from "../src/web/folders.ts";

/** A folder in memory: the names of the folders below it. */
function dir(name: string, kids: DirHandle[] = []): DirHandle & { kids: DirHandle[] } {
  const self = {
    name,
    kids,
    async *values() {
      for (const k of self.kids) yield { kind: "directory", name: k.name };
    },
    async getDirectoryHandle(n: string, opts?: { create?: boolean }): Promise<DirHandle> {
      const found = self.kids.find((k) => k.name === n);
      if (found) return found;
      if (!opts?.create) throw new Error("not found");
      const made = dir(n);
      self.kids.push(made);
      return made;
    },
  };
  return self;
}

test("the folders the dialogs start in: projects in the Projects folder, Tracks in Tracks, the presets of a module in Presets/<module>", async () => {
  const scale = dir("Scale");
  const presets = dir("Presets", [dir("Harmony"), scale]);
  const tracks = dir("Tracks");
  const root = dir("Projects", [tracks, presets, dir("Usescases")]);
  assert.equal(await folderFor(root, { kind: "project" }, false), root);
  assert.equal(await folderFor(root, { kind: "track" }, false), tracks);
  assert.equal(await folderFor(root, { kind: "preset", module: "Scale" }, false), scale);
  assert.equal((await folderFor(root, { kind: "preset", module: "Harmony" }, false)).name, "Harmony");
});

test("a folder that is not there: opening goes to the folder above (the Presets folder, or the Projects folder); saving makes it; upper and lower case do not matter", async () => {
  const presets = dir("presets");
  const root = dir("Projects", [presets]);
  assert.equal(await folderFor(root, { kind: "preset", module: "Quantizer" }, false), presets, "no folder for the module: the Presets folder");
  assert.equal(await folderFor(root, { kind: "track" }, false), root, "no Tracks folder: the Projects folder");
  const made = await folderFor(root, { kind: "preset", module: "Quantizer" }, true);
  assert.equal(made.name, "Quantizer", "saving: the folder of the module is made");
  assert.equal(presets.kids.length, 1);
  assert.equal((await folderFor(root, { kind: "track" }, true)).name, "Tracks", "and the Tracks folder");
  assert.equal(await folderFor(dir("Projects"), { kind: "preset", module: "Scale" }, false).then((d) => d.name), "Projects", "nothing below: the Projects folder itself");
});

test("every kind of dialog has an id of its own, so that without a Projects folder the browser starts each where it was last used", () => {
  assert.notEqual(dialogId({ kind: "project" }), dialogId({ kind: "track" }));
  assert.notEqual(dialogId({ kind: "project" }), dialogId({ kind: "preset", module: "Scale" }));
});
