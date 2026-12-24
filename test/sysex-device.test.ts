import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../src/ui/strip.ts";
import { isSysExDevice } from "../src/modules/types.ts";

test("a SysEx device has a SysEx input and a SysEx output: Integra is one, MIDI in and MIDI out are not", () => {
  const c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "integra", 1), "midi-out", 2);
  assert.deepEqual(c.modules.map((m) => [m.type, isSysExDevice(m)]), [["midi-in", false], ["integra", true], ["midi-out", false]]);
});
