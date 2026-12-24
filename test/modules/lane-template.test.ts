// add lane and duplicate lane: a new lane takes the settings of the last lane (set the first lane up, the others follow it); duplicate lane adds a lane with the
// settings, tape and memory of the lane it was asked on. Neither takes the name (names are unique: they name the outputs) nor `hidden`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { laneCountOf, setLaneStepDefaults, setTuringName, setTuringTable, laneStepDefaults } from "../../src/modules/turing/ops.ts";
import { addLaneLike, duplicateLane } from "../../src/modules/turing/transfer.ts";
import { laneSettings } from "../../src/modules/turing/files.ts";
import type { LaneFile } from "../../src/modules/turing/files.ts";

function setUp(type: string): { c: Chain; id: string } {
  let c = addModule({ ...emptyChain(), track: "T" }, type, 0);
  const id = c.modules[0].id;
  const last = laneCountOf(c.modules[0]) - 1;
  for (const [t, v] of [["fmt", 2], ["low", 36 * 128], ["high", 84 * 128], ["style", 1], ["showvalues", 1], ["length", 8], ["hue", 120], ["hidden", 1], ["snap", 1]] as const) {
    c = setTuringTable(c, id, t, last, v);
  }
  c = setTuringName(c, id, last, "bass");
  c = setLaneStepDefaults(c, id, last, [48 * 128, 60 * 128]);
  return { c, id };
}

for (const type of ["turing", "sequence", "sequencer"]) {
  test(`${type}: a new lane takes the settings of the last lane, not its name or hidden`, () => {
    const { c, id } = setUp(type);
    const n = laneCountOf(c.modules[0]);
    const next = addLaneLike(c, id);
    const m = next.modules[0];
    assert.equal(laneCountOf(m), n + 1);
    const was = laneSettings(c.modules[0], n - 1);
    const got = laneSettings(m, n);
    for (const [t, v] of Object.entries(was.settings)) {
      if (t === "hidden") continue;
      assert.equal(got.settings[t], v, `table ${t}`);
    }
    assert.equal(got.settings.hidden ?? 0, 0, "not hidden");
    assert.equal(got.name, "", "no name");
    assert.deepEqual(laneStepDefaults(m, n), [48 * 128, 60 * 128], "its step defaults");
  });
}

test("a Sequence lane added takes the master of the last lane", () => {
  let { c, id } = setUp("sequence");
  const n = laneCountOf(c.modules[0]);
  c = setKnob(c, id, `master ${n}`, 77 * 128);
  const m = addLaneLike(c, id).modules[0];
  assert.equal(m.knobs.find((k) => k.id === `master ${n + 1}`)?.value, 77 * 128);
});

test("duplicate lane: a lane at the end with the settings of the file, no name; the caller sends its tape", () => {
  const { c, id } = setUp("sequencer");
  const n = laneCountOf(c.modules[0]);
  const file: LaneFile = { ...laneSettings(c.modules[0], 0), tape: [1, 2, 3], memory: [] };
  const r = duplicateLane(c, id, file);
  assert.equal(r.lane, n);
  const m = r.chain.modules[0];
  assert.equal(laneCountOf(m), n + 1);
  assert.deepEqual({ ...laneSettings(m, n).settings }, { ...file.settings, hidden: 0 });
  assert.equal(laneSettings(m, n).name, "");
});

test("a Sequencer's slot pasted into a Turing: its lanes and loop settings, no lead or tail cells", async () => {
  const { pasteSlot } = await import("../../src/modules/turing/transfer.ts");
  const c = addModule({ ...emptyChain(), track: "T" }, "turing", 0);
  const id = c.modules[0].id;
  const r = pasteSlot(c, id, 3, { lanes: [[1, 2], [3]], locks: [null, null], masters: [null, null], edges: { leadOf: [1] } as never, settings: { length: 4, from: 0, to: 0, play: 0, lanes: [] } });
  assert.equal(r.chain.modules[0].memory?.[3] ?? null, null, "no cells");
  assert.deepEqual(r.tapes.map((t) => t.op), ["slotLane", "slotLane", "slotSettings"], "the lanes and the slot settings");
});
