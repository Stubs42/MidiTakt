// The countdown: the steps until the next cue point, always; the steps until a pending slot lands.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_RESTART } from "../../src/modules/sequencer/core.ts";
import { CUE_STEPS } from "../../src/modules/sequencer/definition.ts";

function rig(set: (c: Chain, sq: string) => Chain, withLeft = false) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 4; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 4);
  const [kStep, kMem, kSync, kLeft, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kSync, out });
  if (withLeft) c = setConn(c, sq, { slot: "left" }, { module: kLeft, out });
  c = setKnob(c, sq, "length", 8);
  c = set(setChoice(c, sq, "slotchange", CUE_RESTART), sq);
  const st = createState(2);
  st.filled[0] = st.filled[1] = true;
  st.memory[0] = [[1], []];
  st.memory[1] = [[2], []];
  const runtimes = new Map<string, StageRuntime>();
  let n = 0;
  const run = (mem = 1, left = 0): SequencerViewState => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [16383], [`${kMem}.${out}`]: [mem], [`${kSync}.${out}`]: [n % 4 === 0 ? 16383 : 0], [`${kLeft}.${out}`]: [left] };
    n++;
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 4).eval(ctx, writeTo(() => undefined));
    return runtimes.get(sq)!.view!() as SequencerViewState;
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command };
}

test("cue at loop end: the steps to the loop end; a pending slot counts the same", () => {
  const r = rig((c) => c);
  const v = [r.run(), r.run(), r.run(2), r.run(2)];
  assert.deepEqual(v.map((x) => x.cueLeft), [8, 7, 6, 5]);
  assert.deepEqual(v.map((x) => x.left), [null, null, 6, 5]);
});

test("cue at steps 4: the steps to the next grid point", () => {
  const r = rig((c, sq) => setChoice(setChoice(c, sq, "cueat", 1), sq, "cuesteps", CUE_STEPS.indexOf(4)));
  assert.deepEqual([r.run(), r.run(), r.run(), r.run(), r.run()].map((x) => x.cueLeft), [4, 3, 2, 1, 4]);
});

test("cue at a sync: unknown (null) until two rises were seen, then its expected rise", () => {
  const r = rig((c, sq) => setChoice(c, sq, "cueat", 2));
  const v = Array.from({ length: 7 }, () => r.run().cueLeft);
  assert.deepEqual(v, [null, null, null, null, 4, 3, 2]);
});

test("left patched: the countdown of the input, in this Sequencer's steps", () => {
  const r = rig((c) => c, true);
  assert.deepEqual([r.run(1, 5).cueLeft, r.run(1, 3).cueLeft, r.run(1, 0).cueLeft], [5, 3, 0]);
});

test("left patched, a right-click cue: the pending slot counts down to cue at (the loop end), the field shows the left input (review)", () => {
  const r = rig((c) => c, true);
  r.run(1, 4);
  r.command({ op: "queue", slot: 1, at: "loopEnd" });
  const v = r.run(1, 3);
  assert.equal(v.pending, 1);
  assert.equal(v.left, 7, "the loop end is 7 steps away");
  assert.equal(v.cueLeft, 3);
});

test("the field counts step events (before div), as the left output does: div 2, cue at loop end", () => {
  const r = rig((c, sq) => setKnob(c, sq, "div", 2));
  assert.deepEqual([r.run(), r.run(), r.run(), r.run()].map((x) => x.cueLeft), [16, 15, 14, 13]);
});

test("the field with left patched: the input's count as it is (step events)", () => {
  const r = rig((c, sq) => setKnob(c, sq, "div", 2), true);
  assert.deepEqual([r.run(1, 5).cueLeft, r.run(1, 4).cueLeft], [5, 4]);
});
