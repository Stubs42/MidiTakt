// Scale and Keys take notes in: the notes that come in are keys played, joined with the keys down on the screen, and shown lit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import { clearScaleLatched, setScaleKey } from "../../src/modules/scale/ops.ts";

/** A Keys module `keys` (the source, keys latched on it) on the left and the module under test on its right, cabled by hand. */
const chainWith = (type: "keys" | "scale"): { c: Chain; id: string } => {
  let c: Chain = addModule(addModule({ ...emptyChain(), track: "T" }, "keys", 0), type, 1);
  const id = c.modules[1].id;
  for (const slot of ["pitch", "gate", "velocity"]) c = setConn(c, id, { slot }, { module: "keys", out: slot });
  return { c, id };
};
const run = (c: Chain, id: string) => {
  const live = new LivePath();
  live.frame(liveRouteOf(c));
  const v = live.liveContext().stream?.record() ?? {};
  const note = (x: number): number => x >> 7;
  return {
    gate: v[`${id}.gate`] ?? [],
    pitch: (v[`${id}.pitch`] ?? []).map(note),
    velocity: (v[`${id}.velocity`] ?? []).map(note),
    view: live.stageView(id) as { incoming: number[] } | undefined,
  };
};

test("a new Keys and a new Scale have the inputs pitch, gate and velocity, connected by hand (not on auto); the Scale has a velocity output", () => {
  const c = addModule(addModule({ ...emptyChain(), track: "T" }, "keys", 0), "scale", 1);
  for (const m of c.modules) assert.deepEqual(m.inputs.map((s) => [s.name, s.conn]), [["pitch", "none"], ["gate", "none"], ["velocity", "none"]], m.type);
  assert.deepEqual(c.modules[1].outputs, ["gate", "pitch", "velocity"]);
});

test("keys: the notes that come in join the keys down on the screen, each with its velocity, lowest first; a note down on both counts once", () => {
  let { c, id } = chainWith("keys");
  c = setKey(setKey(c, "keys", "latched", 64, 90), "keys", "latched", 48, 70);
  c = setKey(setKey(c, id, "held", 60, 100), id, "held", 64, 30);
  const o = run(c, id);
  assert.deepEqual(o.pitch, [48, 60, 64]);
  assert.deepEqual(o.gate, [16383, 16383, 16383]);
  assert.deepEqual(o.velocity, [70, 100, 30], "a key down on the screen keeps its own velocity");
  assert.deepEqual(o.view?.incoming, [48, 64], "the page is told which notes come in");
});

test("keys: only the voices whose gate is high come in", () => {
  const { c, id } = chainWith("keys");
  const o = run(c, id);
  assert.deepEqual(o.pitch, []);
  assert.deepEqual(o.view?.incoming ?? [], []);
});

test("scale: a note that comes in is the key of its name, in the octave of the Scale, with its velocity; the keys down on the screen have 100", () => {
  let { c, id } = chainWith("scale");
  c = clearScaleLatched(c, id);
  c = setScaleKey(c, id, "latched", 0, 100);
  c = setKey(setKey(c, "keys", "latched", 43, 80), "keys", "latched", 76, 50);
  const o = run(c, id);
  assert.deepEqual(o.pitch, [60, 64, 67], "C on the screen, E and G come in (from other octaves)");
  assert.deepEqual(o.velocity, [100, 50, 80]);
  assert.deepEqual(o.view?.incoming, [4, 7], "the page is told the keys (pitch classes) that are down by the notes that come in");
});

test("a Scale saved before it had a velocity output: a velocity on auto to its right keeps reading what it read before", () => {
  let c: Chain = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "scale", 1), "midi-out", 2);
  const saved: Chain = { ...c, modules: c.modules.map((m) => (m.type === "scale" ? { ...m, inputs: [], outputs: ["gate", "pitch"] } : m)) };
  c = upgradeChain(saved);
  const scale = c.modules.find((m) => m.type === "scale")!;
  assert.deepEqual(scale.inputs.map((s) => s.name), ["pitch", "gate", "velocity"]);
  const out = c.modules.find((m) => m.type === "midi-out")!;
  const vel = out.inputs.find((s) => s.name === "velocity")!;
  assert.deepEqual(vel.conn, { module: c.modules[0].id, out: "velocity" });
});
