import { test } from "node:test";
import assert from "node:assert/strict";
import {
  liveRouteOf,
  syncDevices,
  emptyChain,
  addModule,
  setChoice,
} from "../../src/ui/strip.ts";

test("devices: MIDI in and MIDI out list their ports after (no input) / (no output), remember the choice by name, and fall back to none while a port is away", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  const dev = (id: string) => c.modules.find((m) => m.id === id)!.choices!.find((x) => x.id === "device")!;
  // the default: no input, no output
  assert.equal(c.modules[0].device, "");
  assert.deepEqual(dev("midi-in").options, ["(no input)"]);
  assert.equal(dev("midi-in").value, 0);
  c = syncDevices(c, ["Keys", "Synth In"], ["Synth Out", "Synth"]);
  assert.deepEqual(dev("midi-in").options, ["(no input)", "Keys", "Synth In"]);
  assert.deepEqual(dev("midi-out").options, ["(no output)", "Synth Out", "Synth"]);
  assert.equal(dev("midi-in").value, 0);
  assert.equal(syncDevices(c, ["Keys", "Synth In"], ["Synth Out", "Synth"]), c); // nothing changed
  c = setChoice(c, "midi-out", "device", 2);
  assert.equal(c.modules[1].device, "Synth");
  assert.equal(liveRouteOf(c)!.outDevice, "Synth");
  // the port goes away: the device stays in the list in brackets as not connected, and stays chosen; the module keeps the name for when the port comes back
  c = syncDevices(c, ["Keys", "Synth In"], ["Synth Out"]);
  assert.deepEqual(dev("midi-out").options, ["(no output)", "Synth Out", "(Synth — not connected)"]);
  assert.equal(dev("midi-out").value, 2);
  assert.equal(c.modules[1].device, "Synth");
  // choosing that entry again changes nothing
  assert.equal(setChoice(c, "midi-out", "device", 2).modules[1].device, "Synth");
  assert.equal(liveRouteOf(c)!.outDevice, "Synth");
  // it comes back and is chosen again by itself
  c = syncDevices(c, ["Keys", "Synth In"], ["Synth Out", "Synth"]);
  assert.equal(dev("midi-out").value, 2);
  // the ports may be unknown at start (the browser is still asking): a saved device is not forgotten
  let early = syncDevices(setChoice(syncDevices(addModule(emptyChain(), "midi-in", 0), ["Keys"], []), "midi-in", "device", 1), [], []);
  assert.equal(early.modules[0].device, "Keys");
  assert.deepEqual(early.modules[0].choices![0].options, ["(no input)", "(Keys — not connected)"]);
  early = syncDevices(early, ["Keys"], []);
  assert.equal(early.modules[0].choices![0].value, 1);
  // choosing (no output) clears the device, also while the remembered port is away
  c = setChoice(c, "midi-out", "device", 0);
  assert.equal(c.modules[1].device, "");
  c = setChoice(c, "midi-in", "device", 1);
  assert.equal(liveRouteOf(c)!.listens![0].device, "Keys");
  const away = syncDevices(c, [], ["Synth Out", "Synth"]);
  assert.equal(away.modules[0].device, "Keys");
  assert.equal(away.modules[0].choices![0].value, 1);
  assert.equal(setChoice(away, "midi-in", "device", 0).modules[0].device, "");
});
