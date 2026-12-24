// A Track's out light by the count: with the engine in the server and the Monitor closed a screen is not told the messages that went out, so the light
// follows the Track's sent count; a message this screen was told of (sent or failed) lit the light already, and a red one must stay red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { OutLight } from "../src/web/outlight.ts";

test("the count moved and no message was heard: it lights", () => {
  const l = new OutLight();
  assert.equal(l.look(0), false, "the first look only learns the count");
  assert.equal(l.look(3), true);
  assert.equal(l.look(3), false, "nothing more sent");
});

test("a failed send heard in the same look keeps its red light: the count does not light it green", () => {
  const l = new OutLight();
  l.look(0);
  l.heard();
  assert.equal(l.look(1), false);
});

test("a message heard lit the light already", () => {
  const l = new OutLight();
  l.look(5);
  l.heard();
  assert.equal(l.look(6), false);
  assert.equal(l.look(7), true, "the next look without a message lights by the count again");
});
