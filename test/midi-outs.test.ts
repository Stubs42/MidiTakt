import { test } from "node:test";
import { Stream } from "../src/engine/stream.ts";
import assert from "node:assert/strict";
import { Engine } from "../src/engine/engine.ts";
import { from7, SIGNAL_MAX, type Signal } from "../src/platform/signal.ts";
import { LivePath, type OutMessage } from "../src/platform/live.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, liveRouteProblem, setCcInNumber, setConn, setKnob } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";

/** Two MIDI outs, A (channel 1) and B (channel 2), each with its own buses for pitch and gate. */
function two(): Chain {
  let c: Chain = { ...emptyChain(), published: ["PA", "GA", "PB", "GB"] };
  c = addModule(addModule(c, "midi-out", 0), "midi-out", 1);
  const [a, b] = c.modules.map((m) => m.id);
  for (const [id, x] of [[a, "A"], [b, "B"]]) {
    c = setConn(c, id, { slot: "pitch" }, { bus: `P${x}` });
    c = setConn(c, id, { slot: "gate" }, { bus: `G${x}` });
  }
  c = setKnob(setKnob(c, a, "ch", 1), b, "ch", 2);
  return { ...c, modules: c.modules.map((m, i) => ({ ...m, device: i === 0 ? "DEV A" : "DEV B" })) };
}

const buses = (a: boolean, b: boolean): Record<string, Signal> => ({ PA: [from7(60)], GA: [a ? SIGNAL_MAX : 0], PB: [from7(36)], GB: [b ? SIGNAL_MAX : 0] });
const plain = (msgs: number[][]): [number[], string | undefined][] => msgs.map((m) => [Array.from(m), (m as OutMessage).device]);

test("every MIDI out of a Track plays its own cables on its own channel and device", () => {
  const path = new LivePath();
  const route = liveRouteOf(two())!;
  assert.equal(route.more?.length, 1);
  const run = (a: boolean, b: boolean) => {
    path.buses = Stream.from(buses(a, b));
    const out = path.frame(route, 0);
    path.endFrame();
    return plain(out);
  };
  assert.deepEqual(run(false, false), []);
  assert.deepEqual(run(true, false), [[[0x90, 60, 100], undefined]]);
  assert.deepEqual(run(true, true), [[[0x91, 36, 100], "DEV B"]]);
  assert.deepEqual(run(false, true), [[[0x80, 60, 0], undefined]]);
  assert.deepEqual(plain(path.releaseAll()), [[[0x81, 36, 0], "DEV B"]], "a release ends the notes of every MIDI out, on its port");
});

test("the engine sends each MIDI out to its device, and panic reaches them all", () => {
  const sent: [string, number[]][] = [];
  const engine = new Engine({ sendTo: (port, bytes) => { sent.push([port, Array.from(bytes)]); return true; } }, { sent() {}, received() {}, learned() {}, error: (_t, e) => assert.fail(e), clock() {} }, () => 0);
  let c = two();
  c = addModule(addModule(c, "keys", 0), "keys", 0);
  engine.setTracks([{ id: "T", chain: c }]);
  engine.panic();
  for (const [port, status] of [["DEV A", 0xb0], ["DEV B", 0xb1]] as const) assert.ok(sent.some(([p, m]) => p === port && m[0] === status && m[1] === 123), `all notes off to ${port}`);
});

test("CC rows and what the cables carry go to each MIDI out by its own settings", () => {
  let c = addModule(two(), "midi-in", 0);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "IN" } : m)) };
  const [a, b] = c.modules.filter((m) => m.type === "midi-out").map((m) => m.id);
  const mi = c.modules.find((m) => m.type === "midi-in")!.id;
  // B has a pitch bend cable and a CC row for 74; A has neither
  c = setConn(c, a, { slot: "pitchbend" }, "none");
  c = setConn(c, b, { slot: "pitchbend" }, { module: mi, out: "pitchbend" });
  c = addCcIn(c, b);
  c = setCcInNumber(c, b, "cc0", 74);
  c = setConn(c, b, { slot: "cc74" }, { bus: "PB" });
  const path = new LivePath();
  const route = liveRouteOf(c)!;
  path.buses = Stream.from(buses(false, false));
  assert.deepEqual(plain(path.frame(route, 0)), [[[0xb1, 74, 36], "DEV B"]], "the CC row of B sends on B");
  assert.deepEqual(plain(path.handle(route, [0xe0, 1, 2])), [[[0xe1, 1, 2], "DEV B"]], "only B has a pitch bend cable");
  assert.deepEqual(plain(path.handle(route, [0xc0, 5])), [[[0xc0, 5], undefined], [[0xc1, 5], "DEV B"]], "the auto-connected preset bus sends to both");
  path.endFrame();
  assert.deepEqual(plain(path.handle(route, [0xb0, 74, 9])), [[[0xb0, 74, 9], undefined]], "a controller with a row on B goes from the controllers cable to A only");
});

test("modules between two MIDI outs are no problem", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "attenuator", 2), "midi-out", 3);
  assert.equal(liveRouteProblem(c), null);
  assert.equal(liveRouteOf(c)!.more?.length, 1);
});
