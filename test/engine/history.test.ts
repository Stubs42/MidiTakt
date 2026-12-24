// The history of steps the engine's host keeps for all screens: pure. Undo of one's own: each screen undoes and redoes only its own steps, its redo
// steps go only with its own new step, and a Recall cuts every screen's steps after its snapshot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { History } from "../../src/engine/history.ts";
import type { Unit } from "../../src/engine/units.ts";

const u = (k: string, was: number, set: number): Unit => ({ at: ["settings", k], was, set });
const step = (h: History, screen: string, k: string): void => {
  h.record(screen, { units: [u(k, 0, 1)] });
  h.close(screen);
};
const key = (s: { units: Unit[] } | null): unknown => s?.units[0].at[1];

test("parts of one screen are one step until it closes", () => {
  const h = new History();
  h.record("a", { units: [u("x", 0, 1)] });
  h.record("a", { units: [u("x", 1, 2)] });
  h.record("a", { content: { track: "T", id: "seq", units: [u("y", 0, 1)] } });
  assert.equal(h.canUndo("a"), false, "an open step is not yet in the list");
  h.close("a");
  assert.equal(h.canUndo("a"), true);
  const s = h.undo("a")!;
  assert.equal(s.screen, "a");
  assert.equal(s.units.length, 2);
  assert.equal(s.content.length, 1);
  assert.equal(h.canUndo("a"), false);
});

test("undo takes back the screen's own newest step, not another screen's newer one", () => {
  const h = new History();
  step(h, "a", "a1");
  step(h, "a", "a2");
  step(h, "b", "b1");
  assert.equal(key(h.undo("a")), "a2");
  assert.equal(key(h.undo("a")), "a1");
  assert.equal(h.undo("a"), null);
  assert.equal(key(h.undo("b")), "b1", "B's step is still there for B");
});

test("redo does again the screen's own oldest undone step", () => {
  const h = new History();
  step(h, "a", "a1");
  step(h, "a", "a2");
  h.undo("a");
  h.undo("a");
  assert.equal(h.canRedo("a"), true);
  assert.equal(h.canRedo("b"), false);
  assert.equal(key(h.redo("a")), "a1");
  assert.equal(key(h.redo("a")), "a2");
  assert.equal(h.redo("a"), null);
});

test("a new step of a screen drops only its own redo steps", () => {
  const h = new History();
  step(h, "a", "a1");
  step(h, "b", "b1");
  h.undo("a");
  h.undo("b");
  step(h, "b", "b2");
  assert.equal(h.canRedo("a"), true, "another screen's new step leaves A's redo");
  assert.equal(h.canRedo("b"), false);
  assert.equal(key(h.redo("a")), "a1");
});

test("canUndo and canRedo are per screen; screens lists those with steps", () => {
  const h = new History();
  step(h, "a", "a1");
  assert.equal(h.canUndo("a"), true);
  assert.equal(h.canUndo("b"), false);
  step(h, "b", "b1");
  h.undo("b");
  assert.deepEqual(h.screens().sort(), ["a", "b"]);
  assert.equal(h.canUndo("b"), false);
  assert.equal(h.canRedo("b"), true);
});

test("cutAfter drops every screen's steps after the mark, done and undone, and keeps those before", () => {
  const h = new History();
  step(h, "a", "a1");
  step(h, "b", "b1");
  const mark = h.mark();
  step(h, "a", "a2");
  step(h, "b", "b2");
  h.undo("b");
  h.record("a", { units: [u("open", 0, 1)] });
  h.cutAfter(mark);
  assert.equal(h.canRedo("b"), false);
  assert.equal(h.isOpen("a"), false, "the open steps go too");
  assert.equal(key(h.undo("a")), "a1");
  assert.equal(key(h.undo("b")), "b1");
  assert.equal(h.mark().seq, mark.seq, "the marks of the steps that stay are the same");
});

test("an empty step is not kept", () => {
  const h = new History();
  h.record("a", { units: [] });
  h.record("a", { content: { track: "T", id: "m", units: [] } });
  h.close("a");
  h.close("nobody");
  h.closeAll();
  assert.equal(h.canUndo("a"), false);
  h.record("a", { units: [u("x", 0, 1)] });
  h.clear();
  assert.equal(h.undo("a"), null, "clear drops the open steps too");
});

test("an undo closes only the asker's open step: another screen's drag goes on", () => {
  const h = new History();
  h.record("a", { units: [u("x", 0, 1)] });
  h.record("b", { units: [u("z", 0, 1)] });
  assert.equal(key(h.undo("b")), "z", "B's own open step closed and undone");
  assert.equal(h.isOpen("a"), true);
});

test("the limit drops the oldest steps of any screen", () => {
  const h = new History();
  for (let i = 0; i < 205; i++) {
    h.record(i % 2 === 0 ? "a" : "b", { units: [u("x", i, i + 1)] });
    h.close(i % 2 === 0 ? "a" : "b");
  }
  let n = 0;
  for (const s of ["a", "b"]) while (h.undo(s)) n++;
  assert.equal(n, 200);
  const small = new History(2);
  step(small, "a", "a1");
  step(small, "b", "b1");
  step(small, "a", "a2");
  assert.equal(key(small.undo("a")), "a2");
  assert.equal(small.undo("a"), null, "A's oldest went");
  assert.equal(key(small.undo("b")), "b1");
});

test("cutAfter brings the steps before the mark back as they were at the mark (an undo after it is taken back)", () => {
  const h = new History();
  step(h, "a", "a1");
  const mark = h.mark();
  h.undo("a");
  h.cutAfter(mark);
  assert.equal(h.canUndo("a"), true);
  assert.equal(h.canRedo("a"), false);
  assert.equal(key(h.undo("a")), "a1");
});
