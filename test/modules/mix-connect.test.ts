import assert from "node:assert/strict";
import { test } from "node:test";
import { LivePath } from "../../src/platform/live.ts";
import { from7, SIGNAL_MAX, type Signal } from "../../src/platform/signal.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, setCcInNumber, setConn, setKnob } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { onBuses } from "../buses.ts";

function patch() {
  const names = ["hits", "notes", "dynamics", "enabled", "levels", "pans"];
  let c = addModule({ ...emptyChain(), published: names }, "mix-connect", 0);
  for (const [index, slot] of ["gate", "pitch", "velocity", "gates", "volumes", "pans"].entries())
    c = setConn(c, "mix-connect", { slot }, { bus: names[index] });
  return c;
}

test("Mix Connect selects one channel across the mixer lists and gates a complete voice stream", () => {
  let c = patch();
  assert.deepEqual(c.modules[0].inputs.map((slot) => slot.name), ["gate", "pitch", "velocity", "gates", "volumes", "pans"]);
  c = setKnob(c, "mix-connect", "channel", 1);
  const path = new LivePath();
  path.buses = Stream.from({ hits: [SIGNAL_MAX, SIGNAL_MAX], notes: [from7(36), from7(42)], dynamics: [from7(45), from7(95)],
    enabled: [0, SIGNAL_MAX], levels: [from7(100), from7(70)], pans: [from7(64), from7(15)] });
  path.frame(liveRouteOf(c));
  const values = path.liveContext().stream?.record()!;
  assert.deepEqual(values["mix-connect.gate"], [SIGNAL_MAX, SIGNAL_MAX]);
  assert.deepEqual(values["mix-connect.volume"], [from7(70)]);
  assert.deepEqual(values["mix-connect.pan"], [from7(15)]);
  c = setKnob(c, "mix-connect", "channel", 2);
  path.frame(liveRouteOf(c));
  assert.deepEqual(path.liveContext().stream?.read(handleOf("mix-connect.gate")), [0, 0]);
  assert.deepEqual(path.liveContext().stream?.read(handleOf("mix-connect.volume")), []);
});

test("Mix Connect releases muted hits and waits for a new hit after unmuting", () => {
  const route = liveRouteOf(patch());
  const path = new LivePath();
  const step = (hits: Signal, notes: Signal, enabled: Signal): Signal => {
    path.buses = Stream.from({ hits, notes, enabled });
    path.frame(route);
    return path.liveContext().stream!.read(handleOf("mix-connect.gate"))!;
  };
  assert.deepEqual(step([SIGNAL_MAX], [from7(36)], [SIGNAL_MAX]), [SIGNAL_MAX]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(36)], [0]), [0]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(36)], [SIGNAL_MAX]), [0]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(42)], [SIGNAL_MAX]), [SIGNAL_MAX], "a new pitch is a new hit");
  assert.deepEqual(step([0], [from7(42)], [0]), [0]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(42)], [0]), [0]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(42)], [SIGNAL_MAX]), [0], "a hit begun during mute stays silent");
  assert.deepEqual(step([0], [from7(42)], [SIGNAL_MAX]), [0]);
  assert.deepEqual(step([SIGNAL_MAX], [from7(42)], [SIGNAL_MAX]), [SIGNAL_MAX]);
});

test("Mix Connect sends volume and pan to MIDI Out while keeping the hit velocity", () => {
  let c = { ...emptyChain(), published: ["mixer gate", "mixer volume", "mixer pan", "voice index"] };
  for (const type of ["midi-in", "mix-connect", "midi-out"]) c = addModule(c, type, c.modules.length);
  c = setConn(c, "mix-connect", { knob: "channel" }, { bus: "voice index" });
  for (const [slot, bus] of [["gates", "mixer gate"], ["volumes", "mixer volume"], ["pans", "mixer pan"]])
    c = setConn(c, "mix-connect", { slot }, { bus });
  c = setCcInNumber(addCcIn(c, "midi-out"), "midi-out", "cc0", 7);
  c = setConn(c, "midi-out", { slot: "cc7" }, { module: "mix-connect", out: "volume" });
  c = setConn(c, "midi-out", { slot: "pan" }, { module: "mix-connect", out: "pan" });
  const route = liveRouteOf(c)!;
  const path = new LivePath();
  path.buses = Stream.from({ "mixer gate": [0, SIGNAL_MAX], "mixer volume": [from7(100), from7(52)], "mixer pan": [from7(64), from7(23)], "voice index": [1] });
  assert.deepEqual(path.frame(route), [[0xb0, 7, 52]]);
  assert.deepEqual(path.handle(route, [0x90, 60, 96]), [[0xb0, 10, 23], [0x90, 60, 96]]);
  onBuses(path).publish(handleOf("mixer gate"), [SIGNAL_MAX, 0]);
  assert.deepEqual(path.frame(route), [[0x80, 60, 0]]);
  onBuses(path).publish(handleOf("mixer gate"), [0, SIGNAL_MAX]);
  assert.deepEqual(path.frame(route), []);
  path.handle(route, [0x80, 60, 0]);
  assert.deepEqual(path.handle(route, [0x90, 60, 77]), [[0x90, 60, 77]]);
});
