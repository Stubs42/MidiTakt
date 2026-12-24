import { test } from "node:test";
import { faderLive } from "../../src/modules/fader/live.ts";
import type { FaderState } from "../../src/modules/fader/runtime.ts";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addMidiInRow, removeMidiInRow, rowsOf } from "../../src/modules/midi-in/ops.ts";
import type { MidiInListener } from "../../src/modules/midi-in/live.ts";
import { outputType } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";

const base = (): Chain => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "fader", 1);
  c = addModule(c, "midi-out", 2);
  return { ...c, modules: c.modules.map((m) => (m.type === "midi-in" || m.type === "midi-out" ? { ...m, device: "X" } : m)) };
};

test("the rows of MIDI in: a controller row `cc N` and a key row `key N` are outputs; adding twice or out of range does nothing, removing disconnects", () => {
  let c = addMidiInRow(addMidiInRow(base(), "midi-in", "cc", 74), "midi-in", "key", 24);
  const m = () => c.modules[0];
  assert.deepEqual(rowsOf(m()), { ccs: [74], keys: [24] });
  assert.ok(m().outputs.includes("cc 74") && m().outputs.includes("key 24"));
  assert.equal(addMidiInRow(c, "midi-in", "cc", 74), c, "twice: nothing");
  assert.equal(addMidiInRow(c, "midi-in", "cc", 200), c, "out of range");
  assert.equal(outputType(c, m(), "key 24"), "gate", "a key is a gate");
  assert.equal(outputType(c, m(), "cc 74"), "value");
  c = setConn(c, "fader", { slot: "toggle" }, { module: "midi-in", out: "key 24" });
  assert.deepEqual(faderLive(c, c.modules.findIndex((m) => m.type === "fader")).toggle, { key: "midi-in.key 24" });
  // saved and loaded: the rows are kept
  const back = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(rowsOf(back.modules[0]), { ccs: [74], keys: [24] });
  // removed: what was connected to it is disconnected
  const gone = removeMidiInRow(c, "midi-in", "key 24");
  assert.equal(rowsOf(gone.modules[0]).keys.length, 0);
  assert.notDeepEqual(gone.modules[1].inputs.find((s) => s.name === "toggle")!.conn, { module: "midi-in", out: "key 24" });
});

test("a controller row carries the last value of its controller (nothing before it moved), a key row is high while the key is held, a Fader is toggled by its rise", () => {
  let c = addMidiInRow(addMidiInRow(base(), "midi-in", "cc", 74), "midi-in", "key", 24);
  c = setConn(c, "fader", { slot: "toggle" }, { module: "midi-in", out: "key 24" });
  const route = liveRouteOf(c)!;
  assert.deepEqual([route.listens![0].id, (route.listens![0] as MidiInListener).rows], ["midi-in", { ccs: [74], keys: [24] }]);
  const lp = new LivePath();
  const values = () => lp.liveContext().stream?.record()!;
  lp.handle(route, [0xb0, 5, 5]);
  assert.deepEqual(values()["midi-in.cc 74"], [], "the controller has not moved");
  lp.handle(route, [0xb0, 74, 127]);
  assert.deepEqual(values()["midi-in.cc 74"], [16256]);
  lp.handle(route, [0xb0, 74, 64]);
  assert.deepEqual(values()["midi-in.cc 74"], [8192]);
  assert.deepEqual(values()["midi-in.key 24"], [0]);
  const target = () => (lp.stageView("fader") as FaderState | undefined)?.target ?? 0;
  assert.equal(target(), 0);
  lp.handle(route, [0x90, 24, 100]);
  assert.deepEqual(values()["midi-in.key 24"], [16383], "high while held");
  lp.frame(route);
  assert.equal(target(), 1, "the rise toggles the Fader");
  lp.handle(route, [0x80, 24, 0]);
  assert.deepEqual(values()["midi-in.key 24"], [0]);
  lp.frame(route);
  assert.equal(target(), 1, "the fall does not");
  lp.handle(route, [0x90, 24, 100]);
  lp.frame(route);
  assert.equal(target(), 0, "the next rise turns it round");
  // another key does nothing
  lp.handle(route, [0x90, 30, 100]);
  assert.equal(target(), 0);
});

test("a CC row of MIDI out connected to a controller row of MIDI in sends that controller, and the raw controller no longer passes (the row takes it)", () => {
  let c = addMidiInRow(base(), "midi-in", "cc", 74);
  c = addCcIn(c, "midi-out"); // the row of controller 0
  c = setConn(c, "midi-out", { slot: "cc0" }, { module: "midi-in", out: "cc 74" });
  const route = liveRouteOf(c)!;
  assert.equal(route.ccRows![0].key, "midi-in.cc 74");
  const lp = new LivePath();
  assert.deepEqual(lp.handle(route, [0xb0, 74, 90]).filter((m) => m[1] === 0), [[0xb0, 0, 90]]);
});

test("the pass-through buses of MIDI in carry every controller message of one evaluation as two lists of the same length", () => {
  const p = new LivePath();
  const r = liveRouteOf(base())!;
  const read = () => (p as unknown as { context(): { stream: Stream } }).context().stream.record();
  // three messages before one evaluation (an evaluation shows the controllers since the one before it)
  p.input(r, [0xb0, 21, 10]);
  p.input(r, [0xb0, 22, 127]);
  p.input(r, [0xb0, 21, 0]);
  p.tick(r, 10);
  assert.equal(read()["midi-in.ccnumber"].length, 3);
  assert.deepEqual(read()["midi-in.ccnumber"].map((v) => v >> 7), [21, 22, 21]);
  assert.deepEqual(read()["midi-in.ccvalue"].map((v) => v >> 7), [10, 127, 0]);
  p.endFrame();
  assert.deepEqual(read()["midi-in.ccnumber"], [], "gone with the evaluation");
});

test("the mod wheel has its bus: MIDI in outputs it, MIDI out sends controller 1 only while its modwheel input is connected", () => {
  let c = base();
  const p = new LivePath();
  let r = liveRouteOf(c)!;
  assert.deepEqual(p.handle(r, [0xb0, 1, 50]), [[0xb0, 1, 50]], "connected by name: it passes");
  const read = () => (p as unknown as { context(): { stream: Stream } }).context().stream.record()["midi-in.modwheel"];
  assert.equal(read()[0] >> 7, 50);
  c = setConn(c, "midi-out", { slot: "modwheel" }, "none");
  r = liveRouteOf(c)!;
  assert.deepEqual(new LivePath().handle(r, [0xb0, 1, 60]), [], "not connected: nothing");
  assert.deepEqual(new LivePath().handle(r, [0xb0, 2, 60]), [[0xb0, 2, 60]], "other controllers are not touched");
});
