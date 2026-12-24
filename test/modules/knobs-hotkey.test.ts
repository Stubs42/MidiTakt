// a button of a Knobs module played by a key of the computer keyboard. Key down is button down, key up is button up (a toggle switches at the press).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { MODULE_KINDS } from "../../src/ui/strip.ts";
import { addKnob, setKnobButton, setKnobKey, setKnobWidget, upgradeKnobs } from "../../src/modules/knobs/ops.ts";
import { hotkeyButtons, hotkeyOf, hotkeyShown, parseHotkey } from "../../src/ui/hotkeys.ts";

test("hotkeys: the key of a key event (plain keys only: a character, space, F1 to F12)", () => {
  assert.equal(hotkeyOf("q"), "q");
  assert.equal(hotkeyOf("Q"), "q", "the same key with Shift or Caps Lock");
  assert.equal(hotkeyOf("1"), "1");
  assert.equal(hotkeyOf("-"), "-");
  assert.equal(hotkeyOf(" "), "space");
  assert.equal(hotkeyOf("F5"), "f5");
  for (const k of ["Enter", "Escape", "Tab", "PageUp", "Home", "Delete", "Shift", "ArrowLeft", "F13", "Dead"]) assert.equal(hotkeyOf(k), null, k);
});

test("hotkeys: what is typed in the key field", () => {
  assert.deepEqual(parseHotkey("q"), { key: "q" });
  assert.deepEqual(parseHotkey(" Q "), { key: "q" });
  assert.deepEqual(parseHotkey("space"), { key: "space" });
  assert.deepEqual(parseHotkey("F12"), { key: "f12" });
  assert.deepEqual(parseHotkey(""), { key: null }, "empty: no key");
  assert.ok("problem" in parseHotkey("qw"));
  assert.ok("problem" in parseHotkey("f13"));
  assert.equal(hotkeyShown("q"), "Q");
  assert.equal(hotkeyShown("space"), "Space");
  assert.equal(hotkeyShown("f5"), "F5");
});

test("hotkeys: a button keeps its key through a change of mode and a load; a knob that is no button has none", () => {
  let c = setKnobWidget(addModule(emptyChain(), "knobs", 0), "knobs", "k1", "button");
  c = setKnobKey(c, "knobs", "k1", "q");
  assert.deepEqual(c.modules[0].knobs[0].button, { mode: "push", key: "q" });
  c = setKnobButton(c, "knobs", "k1", { mode: "toggle" });
  assert.deepEqual(c.modules[0].knobs[0].button, { mode: "toggle", key: "q" });
  const template = MODULE_KINDS.find((k) => k.type === "knobs")!.make("knobs", 0);
  assert.deepEqual(upgradeKnobs(JSON.parse(JSON.stringify(c.modules[0])), template).knobs[0].button, { mode: "toggle", key: "q" });
  assert.deepEqual(setKnobKey(c, "knobs", "k1", null).modules[0].knobs[0].button, { mode: "toggle" }, "cleared");
  const knob = addModule(emptyChain(), "knobs", 0);
  assert.equal(setKnobKey(knob, "knobs", "k1", "q"), knob, "a knob drawn as a knob takes no key");
});

test("hotkeys: the buttons on a key, every one that has it", () => {
  let c = addKnob(addKnob(addModule(emptyChain(), "knobs", 0), "knobs"), "knobs");
  for (const k of ["k1", "k2", "k3"]) c = setKnobWidget(c, "knobs", k, "button");
  c = setKnobKey(setKnobKey(setKnobKey(c, "knobs", "k1", "q"), "knobs", "k3", "q"), "knobs", "k2", "w");
  assert.deepEqual(hotkeyButtons(c, "q"), [{ moduleId: "knobs", knobId: "k1" }, { moduleId: "knobs", knobId: "k3" }]);
  assert.deepEqual(hotkeyButtons(c, "e"), []);
});
