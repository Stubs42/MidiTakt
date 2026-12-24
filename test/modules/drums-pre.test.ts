// Drums' `pre` output (user's protocol): one value per voice for each step: 127 (high) where a random hit played, 0 where the heat dropped it, 64 (half) where there was
// no random decision (a hit that always plays, velocity 0, no hit). With the `step` cable every step writes every voice; by `gate` only a voice whose gate rises.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { drumsNode } from "../../src/modules/drums/live.ts";
import { defaultTables } from "../../src/modules/drums/tables.ts";
import { from7, pitchOf } from "../../src/platform/signal.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";

const H = 16383;
const RANDOM = 30;
const ALWAYS = 100;
const HALF = 8192;

function rig(heat: number, clocked = false) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 3; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "drums", 3);
  const [kGate, kPitch, kVel, dr] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, dr, { slot: clocked ? "step" : "gate" }, { module: kGate, out });
  c = setConn(c, dr, { slot: "pitch" }, { module: kPitch, out });
  c = setConn(c, dr, { slot: "velocity" }, { module: kVel, out });
  c = setKnob(c, dr, "heat", heat);
  const map = defaultTables().in;
  const runtimes = new Map<string, StageRuntime>();
  let last: Record<string, readonly number[]> = {};
  const run = (gates: boolean[], vels: number[]): void => {
    const values: Record<string, readonly number[]> = {
      [`${kGate}.${out}`]: clocked ? [gates.some((g) => g) ? H : 0] : gates.map((g) => (g ? H : 0)),
      [`${kPitch}.${out}`]: gates.map((_g, i) => pitchOf(map[i])),
      [`${kVel}.${out}`]: vels.map((v) => from7(v)),
    };
    const ctx: LiveContext = { stream: Stream.from(values), now: 0, runtime: <T extends StageRuntime>(id: string, make: () => T): T => (runtimes.get(id) as T) ?? (runtimes.set(id, make()).get(id) as T) };
    last = {};
    drumsNode(c, 3).eval(ctx, writeTo((o, sig) => { last[o] = sig; }));
  };
  /** a hit on each voice whose velocity is given (0: no hit), then the gates low again */
  const hit = (vels: number[], step = false): readonly number[] => {
    run(vels.map((v) => step || v > 0), vels);
    const pre = last.pre ?? [];
    run(vels.map(() => false), vels);
    return pre;
  };
  return { hit, pre: () => last.pre ?? [], drums: () => c.modules[3], runtime: () => runtimes.get(dr) as unknown as { reset(): void } };
}

test("Drums has a pre output", () => {
  assert.ok(rig(127).drums().outputs.includes("pre"));
});

test("a random hit dropped by the heat: 0; played: 127; a sure hit: 64; before any hit: 64", () => {
  assert.deepEqual(rig(0).hit([RANDOM]), [0]);
  assert.deepEqual(rig(127).hit([RANDOM]), [H]);
  assert.deepEqual(rig(127).hit([ALWAYS]), [HALF], "a hit that always plays is no random decision");
  assert.deepEqual(rig(127).hit([0]), [HALF], "before any hit");
});

test("with the step cable every step writes every voice: velocity 0 and sure hits are 64, the random ones 0 or 127", () => {
  const r = rig(0, true);
  assert.deepEqual(r.hit([RANDOM, RANDOM], true), [0, 0]);
  assert.deepEqual(r.hit([ALWAYS, 0], true), [HALF, HALF], "the old decisions are not read again");
  const p = rig(127, true);
  assert.deepEqual(p.hit([RANDOM, ALWAYS], true), [H, HALF]);
});

test("by gate only a voice whose gate rises is written", () => {
  const r = rig(0);
  assert.deepEqual(r.hit([RANDOM, RANDOM]), [0, 0]);
  assert.deepEqual(r.hit([ALWAYS, 0]), [HALF, 0], "voice 2 had no rise: it keeps its value");
});

test("a reset forgets the decisions", () => {
  const r = rig(127);
  r.hit([RANDOM]);
  r.runtime().reset();
  assert.deepEqual(r.hit([0]), [HALF]);
});
