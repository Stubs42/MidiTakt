// A song Sequencer runs with a div (its steps last several bars): a goto must not wait for the end of the step. `goto now` lands on the next `step` event and the
// div counts on from there; `goto cue` at a sync lands on the sync's rise (the next `step` event when the rise came without one).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";

function rig(set: (c: Chain, sq: string) => Chain) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 2; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 2);
  const [kStep, kSync, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kSync, out });
  c = setKnob(c, sq, "length", 8);
  c = setKnob(c, sq, "div", 4);
  c = set(c, sq);
  const st = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  let sync = 0;
  // one evaluation: a step event (or none), the sync high or low
  const run = (step = true, syncHigh = false): number => {
    sync = syncHigh ? 16383 : 0;
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [step ? 16383 : 0], [`${kSync}.${out}`]: [sync] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 2).eval(ctx, writeTo(() => undefined));
    return (runtimes.get(sq)!.view!() as SequencerViewState).pos;
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  const view = () => runtimes.get(sq)!.view!() as SequencerViewState;
  return { run, command, view };
}

test("div 4: goto now lands on the next step event, the div counts on from there", () => {
  const r = rig((c) => c);
  r.run(); r.run();
  r.command({ op: "goto", pos: 5, at: "now" });
  const pos = [r.run(), r.run(), r.run(), r.run(), r.run()];
  assert.deepEqual(pos, [5, 5, 5, 5, 6]);
});

test("div 4: goto cue at sync 1 lands on the sync's rise, not at the end of the step", () => {
  const r = rig((c, sq) => setChoice(c, sq, "cueat", 2));
  r.run(); r.run();
  r.command({ op: "goto", pos: 5, at: "cue" });
  assert.equal(r.run(), 0, "no sync yet: it waits");
  assert.equal(r.run(true, true), 5, "the sync rises (with a step event): it lands");
});

test("div 4: a sync that rose without a step event lands the goto on the next step event", () => {
  const r = rig((c, sq) => setChoice(c, sq, "cueat", 2));
  r.run(); r.run();
  r.command({ op: "goto", pos: 5, at: "cue" });
  assert.equal(r.run(false, true), 0);
  assert.equal(r.run(true, false), 5);
});

test("div 4, cue at sync 1 rising every 8 events: the field counts the events to the sync's next rise", () => {
  const r = rig((c, sq) => setChoice(setKnob(c, sq, "div", 16), sq, "cueat", 2));
  const field: (number | null)[] = [];
  for (let e = 0; e < 30; e++) {
    r.run(true, e % 8 === 0);
    field.push(r.view().cueLeft);
  }
  // (known after two rises: from event 8 on; 8 at the rise, down to 1 before the next)
  assert.deepEqual(field.slice(8, 25), [8, 7, 6, 5, 4, 3, 2, 1, 8, 7, 6, 5, 4, 3, 2, 1, 8]);
});
