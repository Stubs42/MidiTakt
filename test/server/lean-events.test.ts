// What a screen with its Monitor closed is sent of what happened: the messages that went out are left out (its out light follows the Track's sent
// count) and so is what came in at a port (the Monitor alone shows it); what could not go out stays (the red light), and what a Track received (its in light).
import { test } from "node:test";
import assert from "node:assert/strict";
import { leanEvents } from "../../src/engine/protocol.ts";
import type { EngineEvent } from "../../src/engine/protocol.ts";

const sent = (ok: boolean, quiet: boolean): EngineEvent => ({ e: "sent", track: "T", port: "P", bytes: [0x90, 60, 100], ok, why: ok ? "sent" : "not sent", quiet, at: 0 });

test("a closed Monitor is sent the failed sends and what a Track received, not what went out or what came in at a port", () => {
  const received: EngineEvent = { e: "received", track: "T", bytes: [0x90, 60, 100], outs: [] };
  const atPort: EngineEvent = { e: "in", bytes: [0x90, 60, 100], port: "P", at: 0 };
  const events = [sent(true, false), sent(false, false), sent(false, true), atPort, received];
  assert.deepEqual(leanEvents(events), [sent(false, false), received]);
});

test("nothing to leave out: the same list", () => {
  const events = [sent(false, false)];
  assert.equal(leanEvents(events), events);
});
