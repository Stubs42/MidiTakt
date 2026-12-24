// The line inside a step ("a line cursor running not on div but on step"): how far the head is through its step, from the events counted towards `div`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { liveKnob } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";

const H = 16383;

/** A Sequencer of 4 steps stepped by a knobs module; `cabled`: a second knobs module drives `div` with that signal (the knob's own value stays `div`). */
function rig(div: number, cabled?: number) {
  let c: Chain = { ...emptyChain(), track: "T" };
  c = addModule(c, "knobs", 0);
  c = addModule(c, "knobs", 1);
  c = addModule(c, "sequencer", 2);
  const [kStep, kDiv, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setKnob(setKnob(c, sq, "length", 4), sq, "div", div);
  if (cabled !== undefined) c = setConn(c, sq, { knob: "div" }, { module: kDiv, out });
  const st = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  let level = 0;
  const context = (): LiveContext => ({ stream: Stream.from({ [`${kStep}.${out}`]: [level], [`${kDiv}.${out}`]: [cabled ?? 0] }),
    runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0 })) });
  const run = (): SequencerViewState => {
    sequencerNode(c, 2).eval(context(), writeTo(() => undefined));
    return runtimes.get(sq)!.view!() as SequencerViewState;
  };
  /** one step event (a rise of the step input), then the view */
  const event = (): SequencerViewState => { level = 0; run(); level = H; return run(); };
  /** the div as the knob plays it now (with its cable) */
  const playedDiv = (): number => Math.round(liveKnob(c, 2, "div", context()));
  return { event, playedDiv };
}

test("div 4: the phase moves a quarter of a step with each event and starts again with the next step", () => {
  const { event } = rig(4);
  const seen = Array.from({ length: 9 }, () => { const v = event(); return `${v.pos}:${v.phase}`; });
  assert.deepEqual(seen, ["0:0", "0:0.25", "0:0.5", "0:0.75", "1:0", "1:0.25", "1:0.5", "1:0.75", "2:0"]);
});

test("the view says the div that plays: a cable on div counts, not the knob's own value (the page draws the line by it)", () => {
  const { event, playedDiv } = rig(1, 16383);
  assert.ok(playedDiv() > 1, "the cable makes it more than the knob's 1");
  assert.equal(event().div, playedDiv());
});

test("div 1: no phase (every event is a step)", () => {
  const { event } = rig(1);
  assert.deepEqual([event(), event(), event()].map((v) => v.phase), [0, 0, 0]);
});
