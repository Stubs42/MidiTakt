// Units (small edits, task 2): the difference of two projects as units keyed by ids, applied and taken back; one knob is one number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, comparable, diff, diffProject, reverse } from "../../src/engine/units.ts";
import type { ProjectCore, Unit } from "../../src/engine/units.ts";
import { edited, everyKind, randomEdits, roundTrip, type M } from "./units-helpers.ts";

const firstWith = (p: M, pred: (m: M) => boolean): M => {
  for (const t of p.tracks) for (const m of t.chain.modules) if (pred(m)) return m;
  throw new Error("no such module");
};

test("every kind of edit round-trips", () => {
  const a = everyKind();
  const cases: [string, (b: M) => void][] = [
    ["a knob value", (b) => { firstWith(b, (m) => m.knobs.length > 0).knobs[0].value += 1; }],
    ["a choice value", (b) => { const m = firstWith(b, (m) => (m.choices ?? []).some((c: M) => c.id !== "device")); const c = m.choices.find((c: M) => c.id !== "device"); c.value = c.value === 0 ? 1 : 0; }],
    ["a cable", (b) => { const m = firstWith(b, (m) => m.inputs.length > 0); m.inputs[0].conn = "none"; }],
    ["a table entry", (b) => { const m = firstWith(b, (m) => m.tables && Object.keys(m.tables).length > 0); const k = Object.keys(m.tables)[0]; m.tables[k][1] = 77; }],
    ["a module added", (b) => { const t = b.tracks[1].chain; t.modules.push({ ...structuredClone(t.modules[0]), id: "zz-new" }); }],
    ["a module added in the middle", (b) => { const t = b.tracks[1].chain; t.modules.splice(1, 0, { ...structuredClone(t.modules[0]), id: "zz-mid" }); }],
    ["a module removed", (b) => { b.tracks[1].chain.modules.splice(1, 1); }],
    ["two modules swapped", (b) => { const ms = b.tracks[1].chain.modules; [ms[0], ms[1]] = [ms[1], ms[0]]; }],
    ["a Track added", (b) => { b.tracks.splice(2, 0, { ...structuredClone(b.tracks[0]), id: "newtrk", name: "New" }); }],
    ["a Track removed", (b) => { b.tracks.splice(2, 1); }],
    ["a Track moved", (b) => { const [t] = b.tracks.splice(0, 1); b.tracks.push(t); }],
    ["a Track renamed", (b) => { b.tracks[1].name = "Other"; b.tracks[1].chain.track = "Other"; }],
    ["a Track recoloured and collapsed", (b) => { b.tracks[1].color = 205; b.tracks[1].collapsed = true; }],
    ["the scenes", (b) => { b.scenes = { ...(b.scenes ?? {}), names: ["one", "two"] }; }],
    ["the project name", (b) => { b.name = "Renamed"; }],
  ];
  for (const [what, fn] of cases) roundTrip(a, edited(a, fn), what);
});

test("one knob turned is one unit with one number", () => {
  const a = everyKind();
  let at: unknown[] = [];
  const b = edited(a, (b) => {
    const t = b.tracks.find((t: M) => t.chain.modules.some((m: M) => m.knobs.length > 0));
    const m = t.chain.modules.find((m: M) => m.knobs.length > 0);
    at = ["tracks", { k: t.id }, "chain", "modules", { k: m.id }, "knobs", { k: m.knobs[0].id }, "value"];
    m.knobs[0].value = m.knobs[0].value + 5;
  });
  const units = diffProject(a, b);
  assert.equal(units.length, 1);
  assert.deepEqual(units[0].at, at);
  assert.ok("set" in units[0] && typeof units[0].set === "number");
});

test("a changed table entry is one cells unit", () => {
  assert.deepEqual(diff({ t: [1, 2, 3, 4] }, { t: [1, 2, 9, 4] }), [{ at: ["t"], cells: [[2, 3, 9]] }]);
  assert.deepEqual(diff({ l: [[1, 2], [3, 4]] }, { l: [[1, 2], [3, 5]] }), [{ at: ["l", 1], cells: [[1, 4, 5]] }]);
});

test("a list of slots (each empty or a table) changes slot by slot (a store into one slot leaves the others to whoever changes them)", () => {
  const a = { memory: [null, [[1, 2]], null] };
  const b = { memory: [[[7, 8]], [[1, 3]], null] };
  const units = diff(a, b);
  assert.deepEqual(units, [{ at: ["memory", 0], was: null, set: [[7, 8]] }, { at: ["memory", 1, 0], cells: [[1, 2, 3]] }]);
  const there = apply(a, units);
  assert.ok("value" in there);
  assert.deepEqual(there.value, b);
  const back = apply(there.value, reverse(units));
  assert.ok("value" in back);
  assert.deepEqual(back.value, a);
});

test("a unit into a module that is gone is refused and nothing changes", () => {
  const root = { modules: [{ id: "a", knobs: [{ id: "k", value: 1 }] }] };
  const r = apply(root, [{ at: ["modules", { k: "b" }, "knobs", { k: "k" }, "value"], was: 1, set: 2 }]);
  assert.ok("refused" in r);
  const r2 = apply(root, [{ at: ["modules", { k: "a" }, "knobs", { k: "k" }, "value"], was: 1, set: 2 }, { at: ["modules", { k: "x" }], was: {} }]);
  assert.ok("refused" in r2, "removing what is gone is refused, the whole edit with it");
  assert.equal(root.modules[0].knobs[0].value, 1);
});

test("apply keeps the identity of what it did not touch, and says what really was there", () => {
  const root = { modules: [{ id: "a", knobs: [{ id: "k", value: 1 }] }, { id: "b", knobs: [] }] };
  const r = apply(root, [{ at: ["modules", { k: "a" }, "knobs", { k: "k" }, "value"], was: 7, set: 2 }]);
  assert.ok("value" in r);
  assert.equal(r.value.modules[1], root.modules[1]);
  assert.notEqual(r.value.modules[0], root.modules[0]);
  assert.deepEqual(r.was, [{ at: ["modules", { k: "a" }, "knobs", { k: "k" }, "value"], was: 1, set: 2 }]);
});

test("an order names what is there; what it does not name stays after it", () => {
  const root = { l: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  const r = apply(root, [{ at: ["l"], order: ["b", "x", "a"], was: ["a", "b"] }]);
  assert.ok("value" in r);
  assert.deepEqual(r.value.l.map((x) => x.id), ["b", "a", "c"]);
});

test("derived fields and device options make no units", () => {
  const a = everyKind();
  const b = edited(a, (b) => {
    for (const t of b.tracks) {
      t.chain.published = ["something"];
      t.chain.publishedTypes = { something: "pitch" };
      t.chain.laterPublished = { other: { type: "gate", visible: true } };
      t.chain.publishedLate = ["late"];
      for (const m of t.chain.modules) for (const c of m.choices ?? []) if (c.id === "device") { c.options = [...c.options, "New port"]; c.value = c.options.length - 1; }
    }
  });
  assert.deepEqual(diffProject(a, b), []);
});

test("random edits of a project with every kind of module round-trip", () => {
  randomEdits(everyKind(), "every kind");
});
