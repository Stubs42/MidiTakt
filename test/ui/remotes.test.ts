// Remote devices: made, renamed and removed in the project; a rename takes the modules on it along, a removal leaves them on it (not connected).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addRemote, removeRemote, renameRemote } from "../../src/ui/remotes.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { ProjectCore } from "../../src/engine/units.ts";

function project(): ProjectCore {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "midi-out", 2), "clock", 0);
  const devices = ["Keys", "Synth", "Out", "Keys"];
  c = { ...c, modules: c.modules.map((m, i) => ({ ...m, device: devices[i] })) };
  return { name: "P", settings: { remotes: ["Keys", "Synth"] }, tracks: [{ id: "T", name: "T", chain: c }] } as ProjectCore;
}
const devicesOf = (p: ProjectCore): (string | undefined)[] => p.tracks[0].chain.modules.map((m) => m.device);

test("add: the name joins the project's remote devices", () => {
  assert.deepEqual(addRemote(project(), " Pads ").settings.remotes, ["Keys", "Synth", "Pads"]);
});

test("rename: the list and every module on it follow; others stay", () => {
  const p = renameRemote(project(), "Keys", "Keys B");
  assert.deepEqual(p.settings.remotes, ["Keys B", "Synth"]);
  assert.deepEqual(devicesOf(p), ["Keys B", "Synth", "Out", "Keys B"]);
});

test("remove: out of the list; the modules keep the name (not connected)", () => {
  const p = removeRemote(project(), "Synth");
  assert.deepEqual(p.settings.remotes, ["Keys"]);
  assert.deepEqual(devicesOf(p), devicesOf(project()));
  assert.deepEqual(removeRemote(removeRemote(p, "Keys"), "Keys").settings, {}, "the last one gone: no list");
});
