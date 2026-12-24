// An answer goes to the screen that asked: what a screen asks for (what the modules keep, a SysEx sent) is answered to it alone, so every other screen
// is spared the answers of the others; what the engine says by itself still goes to every screen.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { openTracks } from "./hostkit.ts";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const posted: { msg: FromEngine; to: unknown }[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (msg, to) => { posted.push({ msg: JSON.parse(JSON.stringify(msg)), to }); }, now: () => 0, timeOrigin: 0, every: () => () => undefined });
  t.after(() => host.stop());
  openTracks(host, [{ id: "T", chain: { ...addModule(emptyChain(), "sequence", 0), track: "T" } }]);
  return { host, posted };
}

test("the answer to a saves request goes to the screen that asked, and only to it", (t) => {
  const r = rig(t);
  const screenA = { name: "A" };
  r.host.receive({ t: "saves", id: "q1", track: "T" }, screenA);
  const answers = r.posted.filter((p) => p.msg.t === "saves-result");
  assert.equal(answers.length, 1);
  assert.equal(answers[0].to, screenA);
});

test("the answer to a SysEx goes to the screen that asked", async (t) => {
  const r = rig(t);
  const screenB = { name: "B" };
  r.host.receive({ t: "sysex", id: "x1", track: "T", module: "nothing", messages: [] }, screenB);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((res) => setImmediate(res));
  const answers = r.posted.filter((p) => p.msg.t === "sysex-result");
  assert.equal(answers.length, 1);
  assert.equal(answers[0].to, screenB);
});

test("what the engine says by itself goes to every screen (no one named)", (t) => {
  const r = rig(t);
  r.host.receive({ t: "saves", id: "q1", track: "T" }, { name: "A" });
  assert.ok(r.posted.some((p) => p.msg.t === "project" && p.to === undefined));
});
