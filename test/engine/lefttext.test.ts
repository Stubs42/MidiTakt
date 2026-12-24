// Undo of one's own: what an undo left is named in the asker's status line: the value, its module and its Track.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leftText } from "../../src/engine/lefttext.ts";
import type { ProjectCore } from "../../src/engine/units.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

const core: ProjectCore = { name: "P", settings: {}, tracks: [{ id: "t1", name: "Bass", chain: { ...addModule(emptyChain(), "math", 0), track: "Bass" } }] };
const math = core.tracks[0].chain.modules[0];

test("a knob is named with its module and Track", () => {
  const k = math.knobs[0];
  assert.equal(leftText(core, ["tracks", { k: "t1" }, "chain", "modules", { k: math.id }, "knobs", { k: k.id }, "value"]), `${k.name ?? k.label ?? k.id} of ${math.title} in Bass`);
});

test("a module and a Track are named", () => {
  assert.equal(leftText(core, ["tracks", { k: "t1" }, "chain", "modules", { k: math.id }]), `${math.title} in Bass`);
  assert.equal(leftText(core, ["tracks", { k: "t1" }]), "Bass");
  assert.equal(leftText(core, ["tracks", { k: "gone" }]), "gone", "a Track that is not there by its id");
});
