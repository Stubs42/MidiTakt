// goto cued like a slot change: `goto now` lands at the head's next step, `goto cue` at the cue point `cue at`
// sets (the loop end, cue steps, a sync, the left input); the Sequencer has no `mode` and no `goto lands`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_STEPS } from "../../src/modules/sequencer/definition.ts";

function rig(set: (c: Chain, sq: string) => Chain = (c) => c, withLeft = false) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 2; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 2);
  const [kStep, kLeft, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  if (withLeft) c = setConn(c, sq, { slot: "left" }, { module: kLeft, out });
  c = setKnob(c, sq, "length", 16);
  // (follow on: the head plays the editor's lanes, the test's)
  c = setChoice(c, sq, "follow", 1);
  c = set(c, sq);
  const st = createState(2);
  st.lanes[0].steps = Array.from({ length: 16 }, (_x, k) => 10 + k);
  const runtimes = new Map<string, StageRuntime>();
  const run = (left = 0): { pos: number; next: readonly number[]; view: SequencerViewState } => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [16383], [`${kLeft}.${out}`]: [left] };
    const got: Record<string, readonly number[]> = {};
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 2).eval(ctx, writeTo((o, v) => { got[o] = [...v]; }));
    const view = runtimes.get(sq)!.view!() as SequencerViewState;
    return { pos: view.pos, next: got["next 0"], view };
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command };
}

test("goto now lands on the next step", () => {
  const r = rig();
  r.run(); r.run(); r.run();
  r.command({ op: "goto", pos: 10, at: "now" });
  assert.equal(r.run().pos, 10);
});

test("goto cue with cue at loop end lands at the loop end", () => {
  const r = rig();
  const pos: number[] = [];
  for (let k = 0; k < 18; k++) {
    if (k === 3) r.command({ op: "goto", pos: 10, at: "cue" });
    pos.push(r.run().pos);
  }
  assert.deepEqual(pos.slice(14, 18), [14, 15, 10, 11]);
});

test("goto cue with cue steps 4 lands on the next grid point", () => {
  const r = rig((c, sq) => setChoice(setChoice(c, sq, "cueat", 1), sq, "cuesteps", CUE_STEPS.indexOf(4)));
  const pos: number[] = [];
  for (let k = 0; k < 7; k++) {
    if (k === 1) r.command({ op: "goto", pos: 12, at: "cue" });
    pos.push(r.run().pos);
  }
  // (asked after step 0: the grid point is the step that would be 4)
  assert.deepEqual(pos, [0, 1, 2, 3, 12, 13, 14]);
});

test("goto cue with left patched lands when left runs out", () => {
  const r = rig((c) => c, true);
  const pos: number[] = [];
  r.run(4);
  r.command({ op: "goto", pos: 9, at: "cue" });
  for (const l of [3, 2, 1, 4]) pos.push(r.run(l).pos);
  assert.deepEqual(pos, [1, 2, 3, 9]);
});

test("a waiting goto that lands on the next step shows its step's values on next 0; the view counts down to it", () => {
  const r = rig();
  r.run(); r.run();
  r.command({ op: "goto", pos: 9, at: "cue" });
  let x = r.run();
  for (let k = 0; k < 20 && x.pos !== 15; k++) x = r.run();
  assert.equal(x.pos, 15);
  assert.deepEqual(x.next, [19, 0]);
  assert.equal(x.view.gotoLeft, 1);
  r.command({ op: "goto", pos: 9, at: "now" });
  assert.deepEqual(r.run().next.length, 2);
});

test("a saved Sequencer with mode and goto lands loads without them; a Head keeps both", () => {
  let c: Chain = addModule(addModule({ ...emptyChain(), track: "T" }, "sequencer", 0), "head", 1);
  const saved = JSON.parse(JSON.stringify(c));
  saved.modules[0].choices.push({ id: "mode", label: "mode", options: ["edit", "goto"], value: 1 }, { id: "gotolands", label: "goto lands", options: ["next step", "loop end"], value: 1 });
  c = upgradeChain(saved);
  const ids = (k: number) => (c.modules[k].choices ?? []).map((x) => x.id);
  assert.ok(!ids(0).includes("mode") && !ids(0).includes("gotolands"));
  assert.ok(ids(1).includes("mode") && ids(1).includes("gotolands"));
});
