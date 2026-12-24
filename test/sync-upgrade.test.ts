// Sync counts ticks: `clock` replaces `bpm` on the Funcgen, the Fader, the Slew and the Echo; a project saved with `bpm` loads with `clock`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, addPublishRow, emptyChain, renamePublishRow, upgradeChain } from "../src/ui/strip.ts";
import type { Chain, Conn } from "../src/ui/strip.ts";

const KINDS = ["funcgen", "fader", "slew", "echo"];

/** A chain as an old file has it: a Clock, a Knobs, then the module with `bpm` (in place of `clock`) connected as given. */
const old = (type: string, conn: Conn): Chain => {
  const c = addModule(addModule(addModule(emptyChain(), "clock", 0), "knobs", 1), type, 2);
  return { ...c, modules: c.modules.map((m) => (m.type === type ? { ...m, inputs: m.inputs.map((s) => (s.name === "clock" ? { ...s, name: "bpm", conn } : s)) } : m)) };
};
const clockOf = (c: Chain, type: string): Conn | undefined => c.modules.find((m) => m.type === type)?.inputs.find((s) => s.name === "clock")?.conn;

test("sync: a new Funcgen, Fader, Slew and Echo has a clock input and no bpm", () => {
  for (const type of KINDS) {
    const m = addModule(emptyChain(), type, 0).modules[0];
    assert.ok(m.inputs.some((s) => s.name === "clock" && s.type === "event"), type);
    assert.ok(!m.inputs.some((s) => s.name === "bpm"), type);
  }
});

test("sync: bpm cabled to a Clock loads as clock cabled to that Clock's clock", () => {
  for (const type of KINDS) assert.deepEqual(clockOf(upgradeChain(old(type, { module: "clock", out: "bpm" })), type), { module: "clock", out: "clock" }, type);
});

test("sync: bpm on auto keeps the Clock it found: the clock of the module above with a bpm, though a MIDI in's clock is nearer now; with none, none (sync off: it found no tempo before)", () => {
  for (const type of KINDS) {
    const c = old(type, "auto");
    const withMidiIn = { ...addModule(c, "midi-in", 2) };
    assert.deepEqual(clockOf(upgradeChain(withMidiIn), type), { module: "clock", out: "clock" }, type);
    const alone = { ...c, modules: c.modules.filter((m) => m.type !== "clock") };
    assert.equal(clockOf(upgradeChain(alone), type), "none", type);
  }
});

test("sync: bpm cabled to anything else (no ticks) loads as none: sync off", () => {
  for (const type of KINDS) assert.equal(clockOf(upgradeChain(old(type, { module: "knobs", out: "knob 1" })), type), "none", type);
});

test("sync: bpm cabled to the bus another Track publishes from a Clock's bpm loads as clock on the bus of that Clock's clock", async () => {
  const { parseProject, serializeProject } = await import("../src/ui/project.ts");
  let control = addModule(addModule({ ...emptyChain(), track: "Control" }, "clock", 0), "publish", 1);
  control = addPublishRow(addPublishRow(control, "publish", { module: "clock", out: "clock" }), "publish", { module: "clock", out: "bpm" });
  control = renamePublishRow(renamePublishRow(control, "publish", "s1", "Clock"), "publish", "s2", "Bpm");
  assert.deepEqual(control.modules[1].inputs.map((r) => r.publishAs), ["Clock", "Bpm"], "the fixture");
  const text = serializeProject({ name: "P", settings: {}, strips: [{ id: "Control", name: "Control", chain: control }, { id: "T", name: "T", chain: old("funcgen", { bus: "Bpm" }) }] });
  const project = parseProject(text);
  assert.ok(typeof project !== "string", String(project));
  const fg = project.strips[1].chain.modules.find((m) => m.type === "funcgen")!;
  assert.deepEqual(fg.inputs.find((s) => s.name === "clock")?.conn, { bus: "Clock" });
});

test("sync: a strip file alone cannot say what its bus carries: bpm on a bus loads as none", async () => {
  const { parseStrip, serializeStrip } = await import("../src/ui/project.ts");
  const c = old("funcgen", { bus: "Bpm" });
  const strip = parseStrip(JSON.stringify({ ...JSON.parse(serializeStrip({ id: "T", name: "T", chain: c })), chain: { modules: c.modules } }));
  assert.ok(typeof strip !== "string", String(strip));
  assert.equal(clockOf(strip.chain, "funcgen"), "none");
});
