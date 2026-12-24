// The engine's host keeps the project and applies the screens' edits (small edits, task 4): played, numbered, sent to every screen with who sent it; a refused edit says why.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import { ENGINE_CALLS } from "../../src/engine/protocol.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";
import { parseProject } from "../../src/ui/project.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { openTracks } from "./hostkit.ts";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const posted: FromEngine[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  let changed = 0;
  const host = startEngineHost({ io, post: (m) => { posted.push(JSON.parse(JSON.stringify(m))); }, now: () => 0, timeOrigin: 0, every: () => () => undefined, changed: () => { changed++; } });
  t.after(() => host.stop());
  const chain = (track: string, low: number) => ({ ...setTuringTable(addModule(addModule(emptyChain(), "sequence", 0), "math", 1), "sequence", "low", 0, low), track });
  const saves = { sequence: { lanes: [new Array<number>(128).fill(50), new Array<number>(128).fill(0)], memory: new Array(16).fill(null), active: 0 } };
  const of = <K extends FromEngine["t"]>(k: K) => posted.filter((m): m is Extract<FromEngine, { t: K }> => m.t === k);
  return { host, posted, chain, saves, of, changed: () => changed };
}

const knobUnit = (track: string, value: number) => ({ at: ["tracks", { k: track }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], set: value });

test("an open plays the project and answers with it at rev 1", (t) => {
  const r = rig(t);
  openTracks(r.host, [{ id: "T", chain: r.chain("T", 50), saves: r.saves }, { id: "U", chain: r.chain("U", 50) }], "s1");
  assert.ok(r.host.playing());
  assert.equal(r.host.rev(), 1);
  const [p] = r.of("project");
  assert.ok(p, "every screen is sent the project");
  assert.equal(p.rev, 1);
  assert.equal(p.screen, "s1");
  const back = parseProject(p.text);
  assert.ok(typeof back !== "string");
  assert.deepEqual(back.strips.map((s) => s.id), ["T", "U"]);
  assert.ok(r.changed() > 0);
});

test("an edit is played: the engine gets the new chain and every screen gets edited with rev and the sender", (t) => {
  const r = rig(t);
  openTracks(r.host, [{ id: "T", chain: r.chain("T", 50) }]);
  r.host.receive({ t: "edit", screen: "s2", seq: 7, units: [knobUnit("T", 3000)] });
  const [e] = r.of("edited");
  assert.deepEqual([e.rev, e.screen, e.seq], [2, "s2", 7]);
  assert.equal(e.units.length, 1);
  assert.ok("was" in e.units[0], "with what the store had");
  const text = r.host.projectText();
  assert.ok(text);
  const p = parseProject(text);
  assert.ok(typeof p !== "string");
  assert.equal(p.strips[0].chain.modules.find((m) => m.id === "math")?.knobs.find((k) => k.id === "a")?.value, 3000);
});

test("a refused edit changes nothing and says why to everyone with the sender's seq", (t) => {
  const r = rig(t);
  openTracks(r.host, [{ id: "T", chain: r.chain("T", 50) }]);
  r.host.receive({ t: "edit", screen: "s2", seq: 3, units: [knobUnit("gone", 1)] });
  const [x] = r.of("refused");
  assert.deepEqual([x.rev, x.screen, x.seq], [1, "s2", 3]);
  assert.match(x.why, /not there/);
  assert.equal(r.of("edited").length, 0);
  assert.equal(r.host.rev(), 1);
});

test("a Track added by an edit is played with its saves; a removed one is gone", (t) => {
  const r = rig(t);
  openTracks(r.host, [{ id: "T", chain: r.chain("T", 50) }]);
  const lanes = [new Array<number>(128).fill(77), new Array<number>(128).fill(0)];
  r.host.receive({ t: "edit", screen: "s", seq: 1, units: [{ at: ["tracks", { k: "V" }], set: { id: "V", name: "V", chain: r.chain("V", 50), saves: { sequence: { ...r.saves.sequence, lanes } } } }] });
  const p = parseProject(r.host.projectText() ?? "");
  assert.ok(typeof p !== "string");
  assert.deepEqual(p.strips.map((s) => s.id), ["T", "V"]);
  assert.equal((p.strips[1].saves?.sequence as { lanes: number[][] }).lanes[0][3], 77, "the engine has its loops");
  r.host.receive({ t: "edit", screen: "s", seq: 2, units: [{ at: ["tracks", { k: "T" }], was: {} }] });
  const q = parseProject(r.host.projectText() ?? "");
  assert.ok(typeof q !== "string");
  assert.deepEqual(q.strips.map((s) => s.id), ["V"]);
});

test("an edit before any project is refused", (t) => {
  const r = rig(t);
  assert.equal(r.host.projectText(), null);
  r.host.receive({ t: "edit", screen: "s", seq: 1, units: [knobUnit("T", 1)] });
  assert.equal(r.of("refused").length, 1);
});

test("whole: the host sends the project it has", (t) => {
  const r = rig(t);
  openTracks(r.host, [{ id: "T", chain: setKnob(r.chain("T", 50), "math", "a", 10) }]);
  r.posted.splice(0);
  r.host.receive({ t: "whole" });
  const [p] = r.of("project");
  assert.equal(p.rev, 1);
  assert.equal(p.screen, undefined);
});

test("the page gives the engine no chains by calls any more", () => {
  for (const m of ["setChain", "setTracks", "addTrack", "removeTrack", "setOrder"]) assert.ok(!(ENGINE_CALLS as readonly string[]).includes(m), m);
});
