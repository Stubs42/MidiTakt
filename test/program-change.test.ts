import assert from "node:assert/strict";
import { test } from "node:test";
import { LivePath } from "../src/platform/live.ts";
import { from7, SIGNAL_MAX } from "../src/platform/signal.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../src/ui/strip.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";
import { onBuses } from "./buses.ts";

test("MIDI Out sends Bank Select and Program Change in order on each trigger", () => {
  const c = addModule({ ...emptyChain(), published: ["program", "msb", "lsb", "send"] }, "midi-out", 0);
  const id = c.modules[0].id;
  const wired = [["program", "program"], ["bank msb", "msb"], ["bank lsb", "lsb"], ["program change", "send"]]
    .reduce((chain, [slot, bus]) => setConn(chain, id, { slot }, { bus }), c);
  const route = liveRouteOf(setKnob(wired, id, "ch", 3))!;
  const path = new LivePath();
  path.buses = Stream.from({ program: [from7(0)], msb: [from7(89)], lsb: [from7(64)], send: [] });
  assert.deepEqual(path.frame(route), []);

  const send = () => {
    onBuses(path).publish(handleOf("send"), [SIGNAL_MAX]);
    const out = path.frame(route);
    path.endFrame();
    return out;
  };
  assert.deepEqual(send(), [[0xb2, 0, 89], [0xb2, 32, 64], [0xc2, 0]]);
  assert.deepEqual(send(), [[0xb2, 0, 89], [0xb2, 32, 64], [0xc2, 0]]);

  onBuses(path).publish(handleOf("msb"), []);
  onBuses(path).publish(handleOf("lsb"), [0]);
  onBuses(path).publish(handleOf("program"), [from7(127)]);
  assert.deepEqual(send(), [[0xb2, 32, 0], [0xc2, 127]]);
  onBuses(path).publish(handleOf("program"), []);
  assert.deepEqual(send(), []);
});

test("MIDI In publishes the bank snapshot and a fresh event on every Program Change", () => {
  const c = addModule(emptyChain(), "midi-in", 0);
  const route = liveRouteOf(c)!;
  const id = c.modules[0].id;
  const path = new LivePath();
  const value = (slot: string) => path.liveContext().stream?.read(handleOf(`${id}.${slot}`));
  path.handle(route, [0xb0, 0, 89]);
  assert.deepEqual(value("program change"), []);
  assert.deepEqual(value("bank msb"), []);
  path.handle(route, [0xc0, 0]);
  assert.deepEqual(value("program"), [0]);
  assert.deepEqual(value("bank msb"), [from7(89)]);
  assert.deepEqual(value("bank lsb"), []);
  assert.deepEqual(value("program change"), [SIGNAL_MAX]);
  path.endFrame();
  assert.deepEqual(value("program change"), []);
  path.handle(route, [0xb0, 32, 64]);
  path.handle(route, [0xc1, 5]);
  assert.deepEqual(value("program"), [0]);
  assert.deepEqual(value("program change"), []);
  path.handle(route, [0xc0, 0]);
  assert.deepEqual(value("bank lsb"), [from7(64)]);
  assert.deepEqual(value("program change"), [SIGNAL_MAX]);
});

test("auto-connected preset ports forward one complete selection and disconnect stops it", () => {
  const c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  const id = c.modules[1].id;
  const configured = setKnob(c, id, "ch", 3);
  const route = liveRouteOf(configured)!;
  const path = new LivePath();
  const receive = (message: number[], current = route) => {
    const out = path.handle(current, message);
    path.endFrame();
    return out;
  };
  assert.deepEqual(receive([0xb0, 0, 89]), []);
  assert.deepEqual(receive([0xb0, 32, 64]), []);
  assert.deepEqual(receive([0xb0, 7, 100]), [[0xb2, 7, 100]]);
  assert.deepEqual(receive([0xc0, 0]), [[0xb2, 0, 89], [0xb2, 32, 64], [0xc2, 0]]);
  const disconnected = liveRouteOf(setConn(configured, id, { slot: "program change" }, "none"))!;
  assert.deepEqual(receive([0xc0, 1], disconnected), []);
});
