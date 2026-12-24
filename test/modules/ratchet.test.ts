import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { from7, SIGNAL_MAX, type Signal } from "../../src/platform/signal.ts";
import { hitMs, rampOfSeven, rampVelocity } from "../../src/modules/ratchet/core.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";

const ON = SIGNAL_MAX;

function patch(knobs: Record<string, number> = {}, slots: string[] = []) {
  let chain: Chain = { ...addModule(emptyChain(), "ratchet", 0), published: ["P", "G", "V", "Counts", "Ratchets"] };
  chain = setConn(chain, "ratchet", { slot: "pitch" }, { bus: "P" });
  chain = setConn(chain, "ratchet", { slot: "gate" }, { bus: "G" });
  chain = setConn(chain, "ratchet", { slot: "velocity" }, { bus: "V" });
  for (const s of slots) chain = setConn(chain, "ratchet", { slot: s }, { bus: "Counts" });
  for (const [id, v] of Object.entries(knobs)) chain = setKnob(chain, "ratchet", id, v);
  return chain;
}

function player(chain: Chain) {
  let now = 0;
  const path = new LivePath(() => now);
  const route = liveRouteOf(chain)!;
  const at = (time: number, buses: Record<string, Signal>) => {
    now = time;
    path.buses = Stream.from(buses);
    path.tick(route, time);
    const values = path.liveContext().stream?.record() ?? {};
    const out = { gate: values["ratchet.gate"] ?? [], velocity: values["ratchet.velocity"] ?? [] };
    path.endFrame();
    return out;
  };
  return { at, deadline: () => path.nextDeadline(route) };
}

const note = (gate: number[], extra: Record<string, Signal> = {}): Record<string, Signal> => ({ P: gate.map((_g, i) => from7(60 + i)), G: gate.map((g) => (g ? ON : 0)), V: gate.map(() => from7(100)), ...extra });

/** the times (every ms) at which the gate of voice `i` goes high */
function onsets(at: ReturnType<typeof player>["at"], from: number, to: number, buses: Record<string, Signal>, i = 0): number[] {
  const out: number[] = [];
  // (the first hit sounds already when this begins)
  let was = true;
  for (let t = from; t <= to; t++) {
    const high = (at(t, buses).gate[i] ?? 0) > 0;
    if (high && !was) out.push(t);
    was = high;
  }
  return out;
}

test("0 ratchets pass the note as it is", () => {
  const { at } = player(patch());
  at(0, note([0]));
  assert.deepEqual(at(10, note([1])).gate, [ON]);
  assert.deepEqual(at(900, note([1])).gate, [ON]);
  assert.deepEqual(at(901, note([0])).gate, [0]);
});

test("1 ratchet: two hits in the length, each the share of its slot", () => {
  const { at, deadline } = player(patch({ length: 2, ratchets: 1, glen: 64 }));
  at(0, note([0]));
  assert.deepEqual(at(10, note([1])).gate, [ON]);
  assert.ok(Math.abs(deadline()! - (10 + 125 * (64 / 127))) < 0.01);
  assert.deepEqual(at(74, note([1])).gate, [0]);
  assert.equal(deadline(), 135);
  assert.deepEqual(at(135, note([1])).gate, [ON]);
  assert.deepEqual(at(199, note([1])).gate, [0]);
  assert.equal(deadline(), undefined);
  assert.deepEqual(at(500, note([1])).gate, [0], "a note that is still held stays silent");
});

test("the hits all play when the note ends early; a full gate length still separates them", () => {
  const { at } = player(patch({ length: 2, ratchets: 3, glen: 127 }));
  at(0, note([0]));
  at(10, note([1]));
  assert.deepEqual([10, ...onsets(at, 11, 400, note([0]))], [10, 73, 135, 198]);
});

test("a new note starts again, with a low pass when a hit was sounding", () => {
  const { at } = player(patch({ length: 2, ratchets: 1, glen: 127 }));
  at(0, note([0]));
  at(10, note([1]));
  at(20, note([0]));
  assert.deepEqual(at(30, note([1])).gate, [0]);
  assert.deepEqual(at(31, note([1])).gate, [ON]);
});

test("counts gives each voice its own number by voice index; the knob is for all without it", () => {
  const { at } = player(patch({ length: 2, glen: 64 }, ["counts"]));
  const counts = { Counts: [from7(1), from7(3)] };
  at(0, note([0, 0], counts));
  at(10, note([1, 1], counts));
  const times = (i: number) => {
    const p = player(patch({ length: 2, glen: 64 }, ["counts"]));
    p.at(0, note([0, 0], counts));
    p.at(10, note([1, 1], counts));
    return [10, ...onsets(p.at, 11, 400, note([1, 1], counts), i)];
  };
  assert.deepEqual(times(0), [10, 135]);
  assert.deepEqual(times(1), [10, 73, 135, 198]);
});

test("a cable on the knob is the 7 bit number, one value for all voices", () => {
  let chain = patch({ length: 2, glen: 64 });
  chain = setConn(chain, "ratchet", { knob: "ratchets" }, { bus: "Ratchets" });
  const { at } = player(chain);
  const cable = { Ratchets: [from7(3), from7(1)] };
  at(0, note([0, 0], cable));
  at(10, note([1, 1], cable));
  assert.deepEqual([10, ...onsets(at, 11, 400, note([1, 1], cable), 1)], [10, 73, 135, 198]);
});

test("the ramp rises to or falls from the velocity that comes in", () => {
  assert.deepEqual([0, 1, 2].map((j) => rampVelocity(100, 0.5, j, 3)), [50, 75, 100]);
  assert.deepEqual([0, 1, 2].map((j) => rampVelocity(100, -0.5, j, 3)), [100, 75, 50]);
  assert.equal(rampVelocity(100, 1, 0, 3), 1);
  assert.equal(rampOfSeven(64), 0);
  assert.equal(rampOfSeven(0), -100);
  assert.equal(rampOfSeven(127), 100);
  assert.equal(hitMs(20, 1), 19);
});

test("lengths gives each voice its own time in 1/16, and the tempo sets how long a sixteenth is", () => {
  let chain = patch({ ratchets: 1, glen: 64 }, ["lengths"]);
  chain = { ...chain, published: [...chain.published!, "Tempo"] };
  chain = setConn(chain, "ratchet", { slot: "bpm" }, { bus: "Tempo" });
  // 300 bpm: a sixteenth is 50 ms
  const buses = { Counts: [from7(2), from7(4)], Tempo: [SIGNAL_MAX] };
  for (const [voice, second] of [[0, 60], [1, 110]]) {
    const { at } = player(chain);
    at(0, note([0, 0], buses));
    at(10, note([1, 1], buses));
    assert.deepEqual(onsets(at, 11, 400, note([1, 1], buses), voice), [second]);
  }
});

test("every wake-up at its own time moves on, whatever the rounding (a hit is not left for the next tick)", () => {
  // 3 and 7 hits of a slot that is no whole number of ms, at times where the division comes out a hair below the hit
  for (const ratchets of [2, 6]) {
    for (const from of [10, 137.3, 1000.1, 123456.7]) {
      const { at, deadline } = player(patch({ length: 4, ratchets, glen: 64 }));
      at(0, note([0]));
      at(from, note([1]));
      let highs = 1;
      let was = true;
      for (let i = 0; i < 40 && deadline() !== undefined; i++) {
        const t = deadline()!;
        const high = (at(t, note([1])).gate[0] ?? 0) > 0;
        if (high && !was) highs++;
        was = high;
        assert.ok(deadline() === undefined || deadline()! > t, `the deadline ${deadline()} did not move on from ${t}`);
      }
      assert.equal(highs, ratchets + 1);
    }
  }
});
