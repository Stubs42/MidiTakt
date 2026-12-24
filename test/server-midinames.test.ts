import { test } from "node:test";
import assert from "node:assert/strict";
import { chromeName, isOwnPort } from "../src/server/midinames.ts";

test("server MIDI: an ALSA port name becomes the name Chrome gives it (projects keep Chrome's names)", () => {
  assert.equal(chromeName("Synth A:Synth A MIDI 1 24:0"), "Synth A MIDI 1");
  assert.equal(chromeName("Midi Through:Midi Through Port-0 14:0"), "Midi Through Port-0");
  assert.equal(chromeName("INTEGRA-7:INTEGRA-7 MIDI 1 28:0"), "INTEGRA-7 MIDI 1");
  assert.equal(chromeName("a name without ALSA numbers"), "a name without ALSA numbers", "other systems: as it is");
  assert.equal(isOwnPort("RtMidi Input Client:RtMidi Input 128:0"), true);
  assert.equal(isOwnPort("Synth A:Synth A MIDI 1 24:0"), false);
});
