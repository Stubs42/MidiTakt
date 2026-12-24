// Sample & Hold as a normal module (stage 3 part A): it takes and holds its value at its place in the strip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleHoldNode } from "../../src/modules/samplehold/live.ts";
import { addModule, emptyChain, setChoice, setConn } from "../../src/ui/strip.ts";
import { Stream } from "../../src/engine/stream.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { writeTo } from "../write.ts";

const chain = (trigger: boolean, track = false) => {
  let c = { ...addModule(emptyChain(), "samplehold", 0), published: ["In", "Trig"] };
  const id = c.modules[0].id;
  if (track) c = setChoice(c, id, "mode", 1);
  c = setConn(c, id, { slot: "in" }, { bus: "In" });
  if (trigger) c = setConn(c, id, { slot: "trigger" }, { bus: "Trig" });
  return c;
};

/** A run of evaluations with one runtime store, as the live path keeps it. */
function runner(trigger: boolean, track = false) {
  const c = chain(trigger, track);
  const node = sampleHoldNode(c, 0);
  const runtimes = new Map<string, StageRuntime>();
  return (input: number, trig: number): number[] | undefined => {
    let out: number[] | undefined;
    const ctx: LiveContext = { buses: Stream.from({ In: [input], Trig: [trig] }), runtime: <T extends StageRuntime>(id: string, make: () => T): T => {
      let rt = runtimes.get(id) as T | undefined;
      if (!rt) runtimes.set(id, (rt = make()));
      return rt;
    } };
    node.eval(ctx, writeTo((name, v) => { if (name === "out") out = [...v]; }));
    return out;
  };
}

test("Sample & Hold without a trigger follows its input step by step", () => {
  const step = runner(false);
  assert.deepEqual(step(100, 0), [100]);
  assert.deepEqual(step(200, 0), [200]);
});

test("Sample & Hold with a trigger: the first value is taken at once, a trigger already high is no rise; a rise later takes the new value, and it holds in between", () => {
  const step = runner(true);
  assert.deepEqual(step(100, SIGNAL_MAX), [100], "the first value at once");
  assert.deepEqual(step(200, SIGNAL_MAX), [100], "high from the start is no rise");
  assert.deepEqual(step(300, 0), [100]);
  assert.deepEqual(step(400, SIGNAL_MAX), [400], "a rise takes the value");
  assert.deepEqual(step(500, SIGNAL_MAX), [400], "and holds it");
});

test("a new S&H takes no bus: its inputs are connected by hand", () => {
  const m = addModule(emptyChain(), "samplehold", 0).modules[0];
  assert.deepEqual(m.inputs.map((s) => [s.name, s.conn]), [["in", "none"], ["trigger", "none"]]);
});

test("a new Sample & Hold samples: its mode button is sample & hold", () => {
  const m = chain(true).modules[0];
  assert.deepEqual(m.choices?.find((x) => x.id === "mode")?.options, ["sample & hold", "track & hold"]);
  assert.equal(m.choices?.find((x) => x.id === "mode")?.value, 0);
});

test("track & hold: the output follows the input while the gate is high and holds the last value while it is low", () => {
  const step = runner(true, true);
  assert.deepEqual(step(100, 0), [100], "the first value is taken at once");
  assert.deepEqual(step(150, 0), [100], "gate low: held");
  assert.deepEqual(step(200, SIGNAL_MAX), [200], "gate high: follows");
  assert.deepEqual(step(300, SIGNAL_MAX), [300]);
  assert.deepEqual(step(400, 0), [300], "gate low again: the last value while it was high stays");
  assert.deepEqual(step(500, 0), [300]);
});

test("sample & hold still takes the value only at the rise of the gate", () => {
  const step = runner(true, false);
  step(100, 0);
  assert.deepEqual(step(200, SIGNAL_MAX), [200]);
  assert.deepEqual(step(300, SIGNAL_MAX), [200], "a gate that stays high takes nothing more");
});

test("what it holds, every voice of it, is saved with the module and comes back on load: after a reload the output is the last value taken, also in track & hold", () => {
  const c = chain(true, true);
  const node = sampleHoldNode(c, 0);
  let rt: StageRuntime | undefined;
  /** an evaluation; `load`: the runtime is new and gets this saved data first (a reload) */
  const ctx = (input: number[], trig: number, load?: unknown): LiveContext => ({ buses: Stream.from({ In: input, Trig: [trig] }), runtime: <T extends StageRuntime>(_id: string, make: () => T): T => {
    if (!rt || load !== undefined) {
      rt = make();
      if (load !== undefined) rt.load!(load);
      load = undefined;
    }
    return rt as T;
  } });
  let out: number[] | undefined;
  const write = writeTo((name, v) => { if (name === "out") out = [...v]; });
  node.eval(ctx([100, 200, 300], SIGNAL_MAX), write);
  node.eval(ctx([1, 2, 3], 0), write);
  assert.deepEqual(out, [100, 200, 300]);
  const data = JSON.parse(JSON.stringify(rt!.save!()));
  // a reload: a new runtime gets the saved data; the input is something else now and the gate is low
  node.eval(ctx([7, 8], 0, data), write);
  assert.deepEqual(out, [100, 200, 300]);
});
