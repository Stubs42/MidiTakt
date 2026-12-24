import { test } from "node:test";
import assert from "node:assert/strict";
import { Session } from "../src/ui/session.ts";
import type { Scope } from "../src/ui/session.ts";

/** A scope that is a text in a box; `volatile` ones are also changed by "the engine" (without a transaction). */
function box(initial: string, volatile = false): Scope & { value: string } {
  const b = {
    value: initial,
    volatile,
    capture: () => b.value,
    restore: (t: string) => { b.value = t; },
  };
  return b;
}

/** A session with a timer that only runs when it is told to. */
function make(limit = 200) {
  const timers = new Map<number, () => void>();
  let n = 0;
  const timer = { set: (fn: () => void) => { timers.set(++n, fn); return n; }, clear: (h: unknown) => { timers.delete(h as number); } };
  const s = new Session({ limit, timer });
  const tick = (): void => { const all = [...timers.values()]; timers.clear(); all.forEach((f) => f()); };
  return { s, tick, timers };
}

test("a change is a step after a moment of quiet; changes that follow each other are one step", () => {
  const { s, tick } = make();
  const chain = box("a");
  s.add("chain", chain);
  s.reset();
  chain.value = "b";
  s.changed(["chain"]);
  chain.value = "c";
  s.changed(["chain"]);
  tick();
  assert.equal(s.size, 1);
  assert.equal(s.undo(), true);
  assert.equal(chain.value, "a", "the whole drag is one step");
  assert.equal(s.redo(), true);
  assert.equal(chain.value, "c");
  assert.equal(s.undo(), true);
  assert.equal(s.undo(), false, "nothing before the loaded state");
});

test("an undo flushes the step that is open", () => {
  const { s } = make();
  const chain = box("a");
  s.add("chain", chain);
  s.reset();
  chain.value = "b";
  s.changed(["chain"]);
  assert.equal(s.canUndo, true);
  s.undo();
  assert.equal(chain.value, "a");
});

test("a new change after an undo ends the redo", () => {
  const { s, tick } = make();
  const chain = box("a");
  s.add("chain", chain);
  s.reset();
  chain.value = "b";
  s.changed(["chain"]);
  tick();
  s.undo();
  assert.equal(s.canRedo, true);
  chain.value = "x";
  s.changed(["chain"]);
  tick();
  assert.equal(s.canRedo, false);
});

test("a step puts back only the scopes it touched: the loops that changed by themselves stay", () => {
  const { s, tick } = make();
  const chain = box("c0");
  const tape = box("t0", true);
  s.add("chain", chain);
  s.add("tape", tape);
  s.reset();
  // the engine changes the tape: no transaction
  tape.value = "t1";
  // the user changes the chain
  chain.value = "c1";
  s.changed(["chain"]);
  tick();
  tape.value = "t2";
  s.undo();
  assert.equal(chain.value, "c0");
  assert.equal(tape.value, "t2", "the undo of a chain change leaves the tape as it is");
});

test("an edit of a volatile scope: the state before is the one when it began, and an undo and a redo put it back", () => {
  const { s, tick } = make();
  const tape = box("t0", true);
  s.add("tape", tape);
  s.reset();
  tape.value = "t1"; // by itself
  s.run(["tape"], () => { tape.value = "t1+edit"; });
  tape.value = "t1+edit+more"; // by itself, after the edit
  tick();
  assert.equal(s.size, 1);
  s.undo();
  assert.equal(tape.value, "t1", "back to what it was when the edit began, not to the loaded state");
  s.redo();
  assert.equal(tape.value, "t1+edit", "the state right after the edit");
});

test("one transaction can touch several scopes: one step for both", () => {
  const { s, tick } = make();
  const chain = box("c0");
  const tape = box("t0", true);
  s.add("chain", chain);
  s.add("tape", tape);
  s.reset();
  s.begin(["chain", "tape"]);
  chain.value = "c1";
  tape.value = "t1";
  s.changed(["chain", "tape"]);
  tick();
  assert.equal(s.size, 1);
  s.undo();
  assert.deepEqual([chain.value, tape.value], ["c0", "t0"]);
});

test("a change that changes nothing is no step", () => {
  const { s, tick } = make();
  const chain = box("a");
  s.add("chain", chain);
  s.reset();
  s.changed(["chain"]);
  tick();
  assert.equal(s.size, 0);
  assert.equal(s.canUndo, false);
});

test("what is put back is no transaction", () => {
  const { s, tick } = make();
  const chain: Scope & { value: string } = { value: "a", capture: () => chain.value, restore: (t) => { chain.value = t; s.changed(["chain"]); } };
  s.add("chain", chain);
  s.reset();
  chain.value = "b";
  s.changed(["chain"]);
  tick();
  s.undo();
  tick();
  assert.equal(s.size, 1);
  assert.equal(s.canRedo, true, "the undo did not make a step of its own");
});

test("the number of steps is limited: the oldest go first", () => {
  const { s, tick } = make(3);
  const chain = box("0");
  s.add("chain", chain);
  s.reset();
  for (const v of ["1", "2", "3", "4"]) {
    chain.value = v;
    s.changed(["chain"]);
    tick();
  }
  assert.equal(s.size, 3);
  s.undo();
  s.undo();
  s.undo();
  assert.equal(chain.value, "1");
  assert.equal(s.undo(), false);
});

test("one snapshot: recall goes back to it as a step, so it can be undone; a reset drops it", () => {
  const { s, tick } = make();
  const chain = box("loaded");
  const tape = box("t0", true);
  s.add("chain", chain);
  s.add("tape", tape);
  s.reset();
  assert.equal(s.recall(), false, "nothing stored yet");
  chain.value = "good";
  s.changed(["chain"]);
  tick();
  s.snapshot();
  assert.equal(s.hasSnapshot, true);
  chain.value = "destroyed";
  s.changed(["chain"]);
  tick();
  tape.value = "t9";
  assert.equal(s.recall(), true);
  assert.deepEqual([chain.value, tape.value], ["good", "t0"], "the snapshot has the loops too");
  s.undo();
  assert.deepEqual([chain.value, tape.value], ["destroyed", "t9"], "an undo goes back to where the recall was made");
  s.redo();
  assert.equal(chain.value, "good");
  s.reset();
  assert.equal(s.hasSnapshot, false);
  assert.equal(s.canUndo, false);
});

test("rebase: what the engine changed by itself is the state that the next step starts from, so an undo does not bring the old state back", () => {
  const { s, state } = (() => {
    const st = { v: "a" };
    const timer = { set: (fn: () => void) => { void fn; return 1; }, clear: () => undefined };
    const se = new Session({ timer });
    se.add("project", { capture: () => st.v, restore: (t) => { st.v = t; } });
    se.reset();
    return { s: se, state: st };
  })();
  // the user changes it: a step
  state.v = "b";
  s.changed(["project"]);
  s.flush();
  // the engine changes it by itself (a morph from a cable)
  state.v = "c";
  s.rebase(["project"]);
  // the user changes it again, and takes that back: it goes to the state the engine made, not to "b"
  state.v = "d";
  s.changed(["project"]);
  s.flush();
  s.undo();
  assert.equal(state.v, "c");
  // a scope with an open change is left alone
  state.v = "e";
  s.changed(["project"]);
  state.v = "f";
  s.rebase(["project"]);
  s.flush();
  s.undo();
  assert.equal(state.v, "c");
});
