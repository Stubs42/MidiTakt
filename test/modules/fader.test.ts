import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { faderLive } from "../../src/modules/fader/live.ts";
import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Stream } from "../../src/engine/stream.ts";
import {
  liveRouteOf,
  liveRouteProblem,
  addCcIn,
  setCcInNumber,
  emptyChain,
  addModule,
  setConn,
  setKnob,
} from "../../src/ui/strip.ts";

/** The settings of the Fader of a chain, as its node reads them. */
const settingsOf = (c: { modules: { type: string }[] }) => faderLive(c as never, c.modules.findIndex((m) => m.type === "fader"));

test("a Fader module has a toggle event input, three knobs and a level output; it never breaks the route", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "fader", 1), "midi-out", 2);
  const m = () => c.modules[1];
  assert.equal(m().title, "Fader");
  assert.deepEqual(m().inputs.map((x) => [x.name, x.type, x.conn, x.button]), [["toggle", "event", "none", true], ["gate", "gate", "none", true], ["clock", "event", "auto", undefined]]);
  assert.deepEqual(m().outputs, ["level"]);
  assert.deepEqual(m().knobs.map((k) => [k.id, k.min, k.max, k.value]), [["in", 0, 128, 4], ["out", 0, 128, 4], ["max", 0, 127, 100], ["min", 0, 127, 0]]);
  // the widgets are placed on the grid: positions in units (a knob is 2 x 2, the button 2 x 1, the display 2 x 2); nothing overlaps and all fit the 6 rows
  const lay = m().layout!;
  assert.equal(lay.length, 8);
  const size = (i: (typeof lay)[number]): [number, number] => i.span ?? (i.button ? [2, 1] : [2, 2]);
  const taken = new Set<string>();
  for (const it of lay) {
    const [w, h] = size(it);
    assert.ok(it.at[0] >= 0 && it.at[1] >= 0 && it.at[1] + h <= 6);
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
      const key = `${it.at[0] + x},${it.at[1] + y}`;
      assert.ok(!taken.has(key), `overlap at ${key}`);
      taken.add(key);
    }
  }
  assert.deepEqual(lay.map((i) => i.knob ?? i.button ?? i.display).sort(), ["gate", "in", "level", "loop", "max", "min", "out", "toggle"]);
  assert.ok(liveRouteOf(c));
  // not connected: nothing toggles it
  assert.equal(settingsOf(c).toggle, null);
  // connected to a key row of MIDI in: the rise of that key
  c = addMidiInRow(c, "midi-in", "key", 36);
  c = setConn(c, "fader", { slot: "toggle" }, { module: "midi-in", out: "key 36" });
  assert.deepEqual(settingsOf(c).toggle, { key: "midi-in.key 36" });
  // the times are in quarter notes, the maximum may come from a controller
  c = setKnob(setKnob(c, "fader", "in", 16), "fader", "out", 0);
  const f = settingsOf(c);
  assert.deepEqual([f.inBeats, f.outBeats], [16, 0]);
  const ctx = { own: { 7: 127 } as Record<number, number>, stream: Stream.from({ "midi-in.cc 7": [16383] }) };
  assert.equal(f.max(ctx), 100);
  c = addMidiInRow(c, "midi-in", "cc", 7);
  c = setConn(c, "fader", { knob: "max" }, { module: "midi-in", out: "cc 7" });
  c = { ...c, modules: c.modules.map((x) => (x.id === "fader" ? { ...x, knobs: x.knobs.map((k) => (k.id === "max" ? { ...k, scale: 1 } : k)) } : x)) };
  assert.equal(settingsOf(c).max({ ...ctx, stream: Stream.from({ "midi-in.cc 7": [16383] }) }), 127);
  assert.equal(settingsOf(c).max({ ...ctx, stream: Stream.from({ "midi-in.cc 7": [0] }) }), 100);
  // a CC row connected to its level reads the Fader's cable, as any slot
  let d = addModule(addModule(emptyChain(), "fader", 0), "midi-out", 1);
  d = addCcIn(d, "midi-out");
  d = setCcInNumber(d, "midi-out", "cc0", 7);
  d = setConn(d, "midi-out", { slot: "cc7" }, { module: "fader", out: "level" });
  assert.deepEqual(liveRouteOf(d)!.ccRows!.map(({ cc, key }) => ({ cc, key })), [{ cc: 7, key: "fader.level" }]);
});

test("the gate input of a Fader: any key of the Track's MIDI in (its gate output), or one key (a key row)", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "fader", 1), "midi-out", 2);
  c = setConn(c, "fader", { slot: "gate" }, { module: "midi-in", out: "gate" });
  assert.equal(settingsOf(c).gate!.key, "midi-in.gate");
  c = addMidiInRow(c, "midi-in", "key", 36);
  c = setConn(c, "fader", { slot: "gate" }, { module: "midi-in", out: "key 36" });
  assert.deepEqual(settingsOf(c).gate, { key: "midi-in.key 36" });
  assert.equal(settingsOf(c).toggle, null);
});

test("a module that only makes values (Random, Attenuator, Knobs, Scale) does not break the route of a Track with a Fader", () => {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "fader", 1), "midi-out", 2);
  for (const t of ["random", "attenuator", "knobs", "scale"]) {
    const at = c.modules.findIndex((m) => m.type === "fader");
    const withIt = addModule(c, t, at);
    assert.ok(liveRouteOf(withIt), `${t} between MIDI in and MIDI out breaks the route`);
    assert.equal(liveRouteProblem(withIt), null);
    assert.equal(liveRouteOf(withIt)!.nodes!.filter((n) => n.id === "fader").length, 1);
  }
  // (Swing, the last module without live code, is gone)
  // no MIDI in or no MIDI out: nothing that should make a route, nothing to explain
  assert.equal(liveRouteProblem(addModule(emptyChain(), "attenuator", 0)), null);
});

test("every module may stand between MIDI in and MIDI out (each has live code or only makes values), a Publish too", () => {
  for (const k of MODULE_KINDS) {
    if (k.type === "midi-in" || k.type === "midi-out") continue;
    const c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), k.type, 1);
    assert.equal(liveRouteProblem(c), null, k.type);
  }
});
