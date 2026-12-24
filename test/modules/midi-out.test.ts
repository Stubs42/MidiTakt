import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  liveRouteOf,
  addCcIn,
  setCcInNumber,
  removeCcIn,
  passedThroughCcs,
  emptyChain,
  addModule,
  setConn,
} from "../../src/ui/strip.ts";

test("MIDI out: gate, pitch, velocity, pitch bend, aftertouch, mod wheel, controllers and pan inputs, no dead delay input", () => {
  const c = addModule(emptyChain(), "midi-out", 0);
  assert.deepEqual(c.modules[0].inputs.map((x) => x.name), ["gate", "pitch", "velocity", "pitchbend", "aftertouch", "modwheel", "controllers", "pan", "program", "bank msb", "bank lsb", "program change", "sysex", "system", "clock", "start", "stop", "continue", "sync"]);
  assert.equal(c.modules[0].inputs.every((x) => x.cc === undefined), true);
  // (a new MIDI out connects every input by itself, sysex too)
  assert.equal(c.modules[0].inputs.find((x) => x.name === "sysex")?.conn, "auto");
  // (sync is unconnected: no auto to an output of another name)
  assert.equal(c.modules[0].inputs.find((x) => x.name === "sync")?.conn, "none");
});

test("MIDI out: CC rows are added, numbered and removed; a controller with a row no longer passes through", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  const out = () => c.modules[1];
  assert.equal(passedThroughCcs(out()).length, 128);
  c = addCcIn(c, "midi-out");
  c = addCcIn(c, "midi-out");
  const rows = () => out().inputs.filter((x) => x.cc !== undefined).map((x) => `${x.name}=${x.cc}`);
  assert.deepEqual(rows(), ["cc0=0", "cc1=1"]);
  assert.equal(out().inputs.at(-1)!.conn, "none"); // a new row blocks its controller until it is connected
  assert.equal(passedThroughCcs(out()).length, 126);
  assert.equal(passedThroughCcs(out()).includes(1), false);
  c = setCcInNumber(c, "midi-out", "cc1", 74);
  assert.deepEqual(rows(), ["cc0=0", "cc74=74"]);
  assert.equal(setCcInNumber(c, "midi-out", "cc74", 0), c); // taken by the other row
  assert.equal(setCcInNumber(c, "midi-out", "cc74", 128), c);
  assert.equal(setCcInNumber(c, "midi-out", "gate", 5), c); // not a CC row
  c = removeCcIn(c, "midi-out", "cc0");
  assert.deepEqual(rows(), ["cc74=74"]);
  assert.equal(passedThroughCcs(out()).includes(0), true);
  assert.equal(removeCcIn(c, "midi-out", "gate"), c);
  // only MIDI out has rows
  assert.equal(addCcIn(c, "midi-in"), c);
});

test("live route: what MIDI out has connected decides what it sends", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  const route = () => liveRouteOf(c)!;
  assert.ok(route().notes && route().bend && route().pressure && route().mod && route().controllers);
  assert.equal(route().polyPressure, false);
  assert.equal(route().fixedVelocity, null);
  c = setConn(c, "midi-out", { slot: "aftertouch" }, "none");
  assert.equal(route().pressure, undefined);
  c = setConn(c, "midi-out", { slot: "pitchbend" }, "none");
  assert.equal(route().bend, undefined);
  c = setConn(c, "midi-out", { slot: "controllers" }, "none");
  assert.equal(route().controllers, undefined);
  c = setConn(c, "midi-out", { slot: "velocity" }, "none");
  assert.equal(route().fixedVelocity, 100);
  c = setConn(c, "midi-out", { slot: "gate" }, "none");
  assert.equal(route().notes, undefined);
});

test("live route: a CC row reads a controller row of MIDI in", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  c = addCcIn(c, "midi-out");
  c = setCcInNumber(c, "midi-out", "cc0", 74);
  // a new row is not connected: it blocks the controller and sends nothing
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: null }]);
  // connected to the row of controller 74 of MIDI in
  c = addMidiInRow(addMidiInRow(c, "midi-in", "cc", 74), "midi-in", "cc", 21);
  c = setConn(c, "midi-out", { slot: "cc74" }, { module: "midi-in", out: "cc 74" });
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: "midi-in.cc 74" }]);
  // another controller row: the row sends 74 with the value of controller 21
  c = setConn(c, "midi-out", { slot: "cc74" }, { module: "midi-in", out: "cc 21" });
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: "midi-in.cc 21" }]);
  // disconnected, or connected to something that is no controller: it sends nothing but still blocks the controller
  c = setConn(c, "midi-out", { slot: "cc74" }, "none");
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: null }]);
  c = setConn(c, "midi-out", { slot: "cc74" }, { bus: "nothing.here" });
  assert.deepEqual(liveRouteOf(c)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 74, key: null }]);
});

test("a Track with only a MIDI out is a route: nothing comes in, its CC rows still read values", () => {
  let c = addModule(emptyChain(), "midi-out", 0);
  c = addCcIn(c, "midi-out");
  const r = liveRouteOf(c)!;
  assert.deepEqual([r.listens!.length, r.nodes!.length], [0, 0]);
  assert.deepEqual(r.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 0, key: null }]);
  // modules before it that make no notes do not matter; a processing module without a MIDI in has nothing to process
  assert.ok(liveRouteOf(addModule(c, "quantizer", 0)));
});
