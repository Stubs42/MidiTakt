import { rowLabel } from "../../src/ui/chain.ts";
import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyChain,
  addModule,
  setConn,
} from "../../src/ui/strip.ts";

test("MIDI in is a device and a channel: its outputs are always there, no controllers are declared on it", () => {
  const c = addModule(emptyChain(), "midi-in", 0);
  const m = c.modules[0];
  assert.deepEqual(m.outputs, ["gate", "pitch", "velocity", "ccnumber", "ccvalue", "controllers", "pitchbend", "aftertouch", "modwheel", "program", "bank msb", "bank lsb", "program change", "sysex", "system", "clock", "start", "stop", "continue"]);
  assert.equal(m.inputs.length, 0);
  assert.deepEqual(m.choices!.map((x) => x.id), ["device"]);
  assert.deepEqual(m.knobs.map((x) => x.id), ["ch", "voices"]);
  assert.equal(addModule(c, "midi-in", 0).modules.filter((x) => x.type === "midi-in").length, 2); // several per strip
  // a connection to a row is labelled with what the row is: the pitch of a key, cc 74 for a controller
  const q = addMidiInRow(addMidiInRow(addModule(c, "transposer", 1), "midi-in", "cc", 74), "midi-in", "key", 36);
  assert.equal(rowLabel(q, { module: "midi-in", out: "key 36" }), "C2");
  assert.equal(rowLabel(q, { module: "midi-in", out: "cc 74" }), "cc 74");
  assert.equal(rowLabel(q, { module: "midi-in", out: "pitch" }), "");
  assert.equal(rowLabel(q, "auto"), "");
});
