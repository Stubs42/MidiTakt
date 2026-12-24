// The project store (small edits, task 3): it applies the edits of the screens to its copy, numbers them, refuses those whose target is gone, and works out the published names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ProjectStore } from "../../src/engine/store.ts";
import { diffProject, reverse } from "../../src/engine/units.ts";
import type { Unit } from "../../src/engine/units.ts";
import type { ProjectCore } from "../../src/engine/units.ts";
import type { Project } from "../../src/ui/project.ts";
import { addPublishRow } from "../../src/ui/strip.ts";
import { makeTrack } from "../published.ts";

const project = (): Project => ({
  name: "P",
  settings: {},
  strips: [
    { id: "ta", name: "A", chain: makeTrack("A", "math"), saves: { math: { kept: 1 } } },
    { id: "tb", name: "B", chain: makeTrack("B", "math") },
  ],
});
type M = Record<string, any>;
const edited = (a: ProjectCore, fn: (b: M) => void): ProjectCore => {
  const b = structuredClone(a) as unknown as M;
  fn(b);
  return b as unknown as ProjectCore;
};
const knob = (b: M, track: number, value: number): void => {
  b.tracks[track].chain.modules[0].knobs[0].value = value;
};

test("an edit is applied, numbered and its chains returned", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  const r = s.apply({ screen: "s1", seq: 1, units: diffProject(a, edited(a, (b) => knob(b, 1, 52))) });
  assert.ok(!("refused" in r));
  assert.equal(r.rev, 1);
  assert.equal(s.rev, 1);
  assert.deepEqual(r.chains.map((c) => c.id), ["tb"]);
  assert.equal(s.core().tracks[1].chain.modules[0].knobs[0].value, 52);
  assert.equal(s.core().tracks[0].chain, a.tracks[0].chain, "the Track not touched keeps its chain");
  assert.equal((s.core().tracks[0] as M).saves, undefined, "the store keeps no saves");
});

test("an edit into a removed module is refused whole and rev stays", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  const turn = diffProject(a, edited(a, (b) => { knob(b, 0, 9); knob(b, 1, 52); }));
  assert.ok(!("refused" in s.apply({ screen: "s2", seq: 1, units: diffProject(a, edited(a, (b) => { b.tracks[1].chain.modules = []; })) })));
  const r = s.apply({ screen: "s1", seq: 1, units: turn });
  assert.ok("refused" in r);
  assert.match(r.refused, /not there/);
  assert.equal(s.rev, 1);
  assert.notEqual(s.core().tracks[0].chain.modules[0].knobs[0].value, 9, "nothing of a refused edit is applied");
});

test("two screens on one value: the last wins and its was is the store's", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  s.apply({ screen: "A", seq: 1, units: diffProject(a, edited(a, (b) => knob(b, 1, 52))) });
  const r = s.apply({ screen: "B", seq: 1, units: diffProject(a, edited(a, (b) => knob(b, 1, 60))) });
  assert.ok(!("refused" in r));
  assert.equal((r.units[0] as { was: unknown }).was, 52);
  assert.equal(s.core().tracks[1].chain.modules[0].knobs[0].value, 60);
});

test("a Track added with saves gives them to the engine, not to the store", () => {
  const s = new ProjectStore(project());
  const r = s.apply({ screen: "A", seq: 1, units: [{ at: ["tracks", { k: "tc" }], set: { id: "tc", name: "C", chain: makeTrack("C", "math"), saves: { math: { kept: 2 } } } }] });
  assert.ok(!("refused" in r));
  assert.deepEqual(r.added.map((t) => [t.id, t.saves]), [["tc", { math: { kept: 2 } }]]);
  assert.equal(r.order, undefined, "added at the end: no order");
  assert.equal((s.core().tracks[2] as M).saves, undefined);
  assert.deepEqual(s.project({ tc: { math: { kept: 3 } } }).strips[2].saves, { math: { kept: 3 } });
});

test("a Track added in the middle and one removed: the engine is told the order", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  const r = s.apply({ screen: "A", seq: 1, units: diffProject(a, edited(a, (b) => { b.tracks.splice(0, 1, { id: "tc", name: "C", chain: makeTrack("C", "math") }); })) });
  assert.ok(!("refused" in r));
  assert.deepEqual(r.removed, ["ta"]);
  assert.deepEqual(r.order, ["tc", "tb"], "C replaces A at the top: the engine has B, then C added at the end, and is told the order");
  const r2 = s.apply({ screen: "A", seq: 2, units: diffProject(s.core(), edited(s.core(), (b) => { b.tracks.reverse(); })) });
  assert.ok(!("refused" in r2));
  assert.deepEqual(r2.order, ["tb", "tc"]);
});

test("a Publish row added changes the derived names of the Tracks below", () => {
  const s = new ProjectStore({ name: "P", settings: {}, strips: [{ id: "ta", name: "A", chain: makeTrack("A", "math", "publish") }, { id: "tb", name: "B", chain: makeTrack("B", "math") }] });
  const a = s.core();
  const pub = addPublishRow(a.tracks[0].chain, "publish", { module: "math", out: "r1" });
  const r = s.apply({ screen: "A", seq: 1, units: diffProject(a, { ...a, tracks: [{ ...a.tracks[0], chain: pub }, a.tracks[1]] }) });
  assert.ok(!("refused" in r));
  assert.deepEqual(r.chains.map((c) => c.id).sort(), ["ta", "tb"]);
  assert.equal(s.core().tracks[1].chain.published.length, 1);
});

test("an edit that gives two Tracks one id or one name is refused", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  assert.ok("refused" in s.apply({ screen: "A", seq: 1, units: diffProject(a, edited(a, (b) => { b.tracks[1].name = "A"; b.tracks[1].chain.track = "A"; })) }));
  assert.ok("refused" in s.apply({ screen: "A", seq: 1, units: [{ at: ["tracks", { k: "tb" }, "id"], was: "tb", set: "ta" }] }));
  assert.equal(s.rev, 0);
});

test("evaluate names a Track whose chain did not change: it is given again, evaluated", () => {
  const s = new ProjectStore(project());
  const r = s.apply({ screen: "A", seq: 1, units: [], evaluate: ["ta"] });
  assert.ok(!("refused" in r));
  assert.deepEqual(r.chains.map((c) => [c.id, c.evaluate]), [["ta", true]]);
});

test("applyEach (an undo) leaves out a unit whose target is gone and applies the rest", () => {
  const s = new ProjectStore(project());
  const a = s.core();
  const turn = diffProject(a, edited(a, (b) => { knob(b, 0, 9); knob(b, 1, 52); }));
  s.apply({ screen: "s2", seq: 1, units: diffProject(a, edited(a, (b) => { b.tracks[1].chain.modules = []; })) });
  const r = s.applyEach({ screen: "", seq: 0, units: turn });
  assert.equal(r.rev, 2);
  assert.equal(s.core().tracks[0].chain.modules[0].knobs[0].value, 9, "the knob still there is set");
  assert.equal(r.units.length, 1, "only what was applied");
});

// --- undo of one's own: applyUnchanged takes back only what is still as the step left it
const mathKnob = (track: string) => ["tracks", { k: track }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"];

test("applyUnchanged takes back a module added and its knob turned in one step, newest first", () => {
  const s = new ProjectStore(project());
  const before = s.core();
  const math = (before.tracks[1].chain.modules as unknown as M[]).find((m) => m.id === "math")!;
  const added = { ...math, id: "math2" };
  const at = ["tracks", { k: "tb" }, "chain", "modules", { k: "math2" }];
  // (the step: a module added, then its knob turned; undone newest first, each unit checked against what the units before it left)
  const step: Unit[] = [{ at, set: added }, { at: [...at, "knobs", { k: "a" }, "value"], was: math.knobs[0].value, set: 7 }];
  s.applyEach({ screen: "s", seq: 1, units: step });
  const r = s.applyUnchanged({ screen: "", seq: 0, units: reverse(step) });
  assert.deepEqual(r.left, []);
  assert.deepEqual(s.core(), before);
});

test("applyUnchanged leaves a knob another edit changed and applies the rest", () => {
  const s = new ProjectStore(project());
  const was = s.core().tracks.map((t) => (t.chain.modules as unknown as M[]).find((m) => m.id === "math")!.knobs[0].value);
  const step: Unit[] = [{ at: mathKnob("ta"), was: was[0], set: 7 }, { at: mathKnob("tb"), was: was[1], set: 8 }];
  s.applyEach({ screen: "s", seq: 1, units: step });
  s.applyEach({ screen: "other", seq: 2, units: [{ at: mathKnob("ta"), was: 7, set: 9 }] });
  const r = s.applyUnchanged({ screen: "", seq: 0, units: reverse(step) });
  assert.equal(r.left.length, 1);
  assert.deepEqual(r.left[0].at, mathKnob("ta"));
  const now = s.core().tracks.map((t) => (t.chain.modules as unknown as M[]).find((m) => m.id === "math")!.knobs[0].value);
  assert.deepEqual(now, [9, was[1]]);
});

test("a whole Track's saves are no part of the check", () => {
  const s = new ProjectStore(project());
  const tb = s.core().tracks[1];
  const add: Unit[] = [{ at: ["tracks", { k: "tc" }], set: { ...tb, id: "tc", name: "C", saves: { math: { kept: 3 } } } }];
  s.applyEach({ screen: "s", seq: 1, units: add });
  const r = s.applyUnchanged({ screen: "", seq: 0, units: reverse(add) });
  assert.deepEqual(r.left, []);
  assert.equal(s.core().tracks.length, 2);
});
