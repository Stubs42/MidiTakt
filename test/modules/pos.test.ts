import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { setKnobBits } from "../../src/modules/knobs/ops.ts";
import { headNode } from "../../src/modules/head/live.ts";
import { tick, stepped as clocked } from "./drive.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";

// `pos` and `set pos` of the Turing and the Head: a step number (0 the first), round the length. Alone it places the heads and every new number is a step; with `set pos`
// the module steps as always and a rise of `set pos` is the current step, at `pos` (0 without a pos cable): played at once, the next step goes on from it.

/** Knobs (14 bit: the number as it is) → `pos`; a second Knobs that turns makes, through a Change, the events of `set pos`; a Turing with the loop 100 200 300 400 (nothing is replaced). */
function turingRig(withSet: boolean, withPos = true) {
  let c = addModule(addModule(addModule(addModule(clocked({ ...emptyChain(), track: "T" }), "knobs", 0), "knobs", 1), "change", 2), "turing", 3);
  const [posK, beatK, change, tur] = c.modules.map((m) => m.id);
  c = setKnobBits(setKnobBits(c, posK, "k1", 14), beatK, "k1", 14);
  c = setConn(c, change, { slot: "in" }, { module: beatK, out: "knob 1" });
  if (withPos) c = setConn(c, tur, { slot: "pos" }, { module: posK, out: "knob 1" });
  if (withSet) c = setConn(c, tur, { slot: "set pos" }, { module: change, out: "change" });
  c = setKnob(setKnob(c, tur, "lock", 127), tur, "length", 4);
  const lp = new LivePath();
  let beat = 0;
  const route = () => liveRouteOf(c)!;
  [100, 200, 300, 400].forEach((value, at) => lp.nodeCommand(tur, { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  const cv = (): number => lp.liveContext().stream?.read(handleOf(`${tur}.cv 1`))?.[0] ?? -1;
  const stepped = (): boolean => (lp.liveContext().stream?.read(handleOf(`${tur}.step`))?.[0] ?? 0) >= 8192;
  const once = (): void => {
    tick(lp, route());
  };
  return {
    cv,
    stepped,
    /** the number on `pos` (an evaluation without a step event) */
    pos(p: number): void {
      c = setKnob(c, posK, "k1", p);
      lp.frame(route());
    },
    /** a rise of `set pos` (with `pos` at p first): the second Knobs turns, the Change pulses */
    set(p: number): void {
      c = setKnob(c, posK, "k1", p);
      beat++;
      c = setKnob(c, beatK, "k1", beat * 10);
      lp.frame(route());
    },
    /** a rise of `set pos` in the same evaluation as a step event (both from one clock): that step is the jump */
    setWithStep(p: number): void {
      c = setKnob(c, posK, "k1", p);
      beat++;
      c = setKnob(c, beatK, "k1", beat * 10);
      for (let i = 0; i < 6; i++) {
        once();
        lp.endFrame();
      }
    },
    /** six ticks of the stand-in clock: one step event (the first of them) */
    step(): void {
      for (let i = 0; i < 6; i++) {
        once();
        lp.endFrame();
      }
    },
    prime(): void {
      lp.frame(route());
      lp.endFrame();
    },
  };
}

test("Turing with set pos: it steps as always; set pos is the current step, at pos, played at once; the next step goes on from it", () => {
  const r = turingRig(true);
  r.prime();
  r.set(0);
  assert.equal(r.cv(), 100, "set pos 0: there at once");
  r.step();
  assert.equal(r.cv(), 200, "the next step goes on from it");
  r.step();
  assert.equal(r.cv(), 300);
  r.set(3);
  assert.equal(r.cv(), 400, "set pos 3: played now, as the current step");
  r.step();
  assert.equal(r.cv(), 100, "the next step goes on from it (round the length), it does not play 3 again");
  r.setWithStep(1);
  assert.equal(r.cv(), 200, "with a step event in the same evaluation: that step is the jump (1, not 2)");
  r.step();
  assert.equal(r.cv(), 300);
  r.set(6);
  assert.equal(r.cv(), 300, "6 round a length of 4 is the step 2");
});

test("Turing with set pos and no pos cable: set pos goes to the first step (a reset), the next step goes on", () => {
  const r = turingRig(true, false);
  r.prime();
  r.step();
  r.step();
  r.step();
  assert.equal(r.cv(), 300);
  r.set(0);
  assert.equal(r.cv(), 100, "the first step, at once");
  r.step();
  assert.equal(r.cv(), 200);
});

test("Turing with pos alone: it does not step by itself; the first number places the heads, every new number is a step there (with a step pulse)", () => {
  const r = turingRig(false);
  r.pos(2);
  assert.equal(r.cv(), 300, "placed");
  assert.equal(r.stepped(), false, "the first number is no step: it only places the heads");
  r.step();
  r.step();
  assert.equal(r.cv(), 300, "the step events do nothing");
  r.pos(5);
  assert.equal(r.cv(), 200, "5 round 4: step 1");
  assert.equal(r.stepped(), true, "a new number is a step");
  r.pos(5);
  assert.equal(r.stepped(), false, "the same number again is none");
  r.pos(7);
  assert.equal(r.cv(), 400, "7 round 4 is the last step");
});

/** The Head node by itself, its cables given by hand: the tape 100 200 300 400 on `tape 1`, the number on `pos`, the event on `set pos`, a step event on `step`. */
function headRig(over: (c: Chain) => Chain) {
  let c = addModule(addModule(clocked(emptyChain()), "turing", 0), "head", 1);
  c = setConn(setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" }), "head", { slot: "step" }, { module: "turing", out: "step" });
  c = over(c);
  const node = headNode(c, 1);
  const runtimes = new Map<string, StageRuntime>();
  let last: Record<string, readonly number[]> = {};
  const run = (v: { pos?: number; set?: boolean; step?: boolean }): void => {
    const values: Record<string, readonly number[]> = { "turing.tape 1": [100, 200, 300, 400], "turing.cv 1": v.pos === undefined ? [] : [v.pos], "turing.cv 2": [v.set ? 16383 : 0], "turing.step": [v.step ? 16383 : 0] };
    const ctx: LiveContext = { stream: Stream.from(values), runtime: <T extends StageRuntime>(id: string, make: () => T): T => (runtimes.get(id) as T) ?? (runtimes.set(id, make()).get(id) as T) };
    last = {};
    node.eval(ctx, writeTo((out, sig) => { last[out] = sig; }));
  };
  return { run, value: () => last["value 1"]?.[0], stepped: () => (last.step?.[0] ?? 0) >= 8192 };
}

test("Head with pos alone: the head is where the number says (round the loop range), a new number is a step, the step events do nothing", () => {
  const h = headRig((c) => setConn(c, "head", { slot: "pos" }, { module: "turing", out: "cv 1" }));
  h.run({ pos: 1 });
  assert.equal(h.value(), 200);
  assert.equal(h.stepped(), false, "the first number only places it");
  h.run({ pos: 1, step: true });
  assert.equal(h.value(), 200, "a step event does not move it");
  h.run({ pos: 6 });
  assert.equal(h.value(), 300, "6 round 4");
  assert.equal(h.stepped(), true);
});

test("Head with pos and set pos: it steps as always; set pos is the current step, at pos; the next step goes on from it", () => {
  const h = headRig((c) => setConn(setConn(c, "head", { slot: "pos" }, { module: "turing", out: "cv 1" }), "head", { slot: "set pos" }, { module: "turing", out: "cv 2" }));
  h.run({ pos: 0 });
  h.run({ pos: 0, step: true });
  h.run({ pos: 0 });
  h.run({ pos: 0, step: true });
  assert.equal(h.value(), 200, "it steps by itself (the first step confirms the start)");
  h.run({ pos: 3, set: true });
  assert.equal(h.value(), 400, "set pos: there at once");
  assert.equal(h.stepped(), true, "it is a step");
  h.run({ pos: 3 });
  h.run({ pos: 3, step: true });
  assert.equal(h.value(), 100, "the next step goes on from it");
  h.run({ pos: 1 });
  h.run({ pos: 1, set: true, step: true });
  assert.equal(h.value(), 200, "a step event in the same evaluation is that step: 1, not 2");
});
