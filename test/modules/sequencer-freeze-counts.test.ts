// freeze keeps counting: a frozen Sequencer does not advance, but its div and its pass go on, so every cue point (the loop end, cue steps, a sync, `left`)
// still comes; each step it would make starts the frozen step again. A goto cued while frozen lands at its cue point and the head stays frozen there (a song Sequencer as a clip
// launcher: hold a row, cue the next one).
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
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_STEPS } from "../../src/modules/sequencer/definition.ts";

function rig(set: (c: Chain, sq: string) => Chain = (c) => c) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 3; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 3);
  const [kStep, kSync, kMem, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kSync, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setKnob(c, sq, "length", 8);
  c = set(c, sq);
  const st = createState(2);
  st.lanes[0].steps = Array.from({ length: 8 }, (_x, k) => 10 + k);
  st.memory[0] = [st.lanes[0].steps.slice(), new Array<number>(128).fill(0)];
  st.memory[1] = [Array.from({ length: 8 }, (_x, k) => 50 + k), new Array<number>(128).fill(0)];
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  const run = (o: { sync?: boolean; step?: boolean } = {}) => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [o.step === false ? 0 : SIGNAL_MAX], [`${kSync}.${out}`]: [o.sync ? SIGNAL_MAX : 0], [`${kMem}.${out}`]: [mem] };
    const got: Record<string, readonly number[]> = {};
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 3).eval(ctx, writeTo((name, v) => { got[name] = [...v]; }));
    const view = runtimes.get(sq)!.view!() as SequencerViewState;
    return { pos: view.pos, value: got["value 1"]?.[0], next: got["next 0"]?.[0], left: got["left"]?.[0], step: got["step"]?.[0] === SIGNAL_MAX, mem: got["mem"]?.[0], view };
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command, set: (f: (c: Chain) => Chain) => { c = f(c); }, sq, mem: (n: number) => { mem = n; } };
}

const freeze = (r: ReturnType<typeof rig>, on: boolean) => r.set((c) => setChoice(c, r.sq, "freeze", on ? 1 : 0));

test("frozen: a goto cued at sync 1 waits for the sync, lands, and the head stays frozen there", () => {
  const r = rig((c, sq) => setChoice(c, sq, "cueat", 2));
  for (let k = 0; k < 3; k++) r.run();
  freeze(r, true);
  r.command({ op: "goto", pos: 6, at: "cue" });
  const before = [r.run(), r.run(), r.run()].map((o) => o.pos);
  assert.deepEqual(before, [2, 2, 2], "no sync yet: the goto waits");
  const landing = r.run({ sync: true });
  assert.equal(landing.pos, 6, "the sync rises: the goto lands");
  assert.equal(landing.step, true, "the head moved: a step event");
  assert.deepEqual([r.run(), r.run(), r.run()].map((o) => o.pos), [6, 6, 6], "the head stays frozen on the goto's step");
  freeze(r, false);
  assert.equal(r.run().pos, 7, "unfrozen: on from there");
});

test("frozen: the div counts on, left counts down; no step event goes out, the head does not step", () => {
  const r = rig((c, sq) => setKnob(c, sq, "div", 4));
  for (let k = 0; k < 6; k++) r.run();
  freeze(r, true);
  const seen = Array.from({ length: 8 }, () => r.run());
  assert.ok(seen.every((o) => o.pos === seen[0].pos), "the head stands");
  const lefts = seen.map((o) => o.left);
  const steps = seen.map((o) => o.step);
  assert.equal(new Set(lefts).size, 4, "left runs through 4, 3, 2, 1");
  assert.deepEqual(steps.filter(Boolean).length, 0, "no step out in eight events at div 4");
});

test("frozen: next shows the step that plays; a goto that lands at the next step shows its step", () => {
  const r = rig();
  for (let k = 0; k < 3; k++) r.run();
  freeze(r, true);
  const o = r.run();
  assert.equal(o.next, o.value, "frozen: next is the step that plays");
  r.command({ op: "goto", pos: 5, at: "now" });
  assert.equal(r.run({ step: false }).next, 15, "a goto now waiting: next is its step");
});

test("frozen: a slot cued on the cue steps grid lands on the grid while the head stays", () => {
  const r = rig((c, sq) => setChoice(setChoice(setChoice(c, sq, "cueat", 1), sq, "cuesteps", CUE_STEPS.indexOf(2)), sq, "slotchange", 2));
  for (let k = 0; k < 2; k++) r.run();
  freeze(r, true);
  r.mem(2);
  const seen = Array.from({ length: 3 }, () => r.run());
  assert.ok(seen.every((o) => o.pos === 1), "the head stays");
  const landedAt = seen.findIndex((o) => o.mem === 2);
  assert.ok(landedAt >= 0 && landedAt <= 1, `the slot lands on the grid (at ${landedAt})`);
  assert.equal(seen[2].value, 51, "the new slot at the frozen step");
});

test("frozen: a slot cued for the loop end lands where the pass would end", () => {
  const r = rig((c, sq) => setChoice(c, sq, "slotchange", 2));
  for (let k = 0; k < 3; k++) r.run();
  freeze(r, true);
  r.mem(2);
  const seen = Array.from({ length: 7 }, () => r.run());
  assert.ok(seen.every((o) => o.pos === 2), "the head stays");
  assert.deepEqual(seen.map((o) => o.mem), [1, 1, 1, 1, 1, 2, 2], "the pass of 8 would end five steps on");
  assert.equal(seen[6].value, 52);
});
