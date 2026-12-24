// The server alone keeps the project: what the modules keep that moved by itself (a Fader come to rest, a loop, a Mix memory) makes the host say the
// project changed, looked at every 2 s; nothing moved, nothing is said.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import { openTracks } from "./hostkit.ts";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  let changed = 0;
  let now = 0;
  let step: (() => void) | null = null;
  const host = startEngineHost({ io, post: () => undefined, now: () => now, timeOrigin: 0, every: (fn) => { step = fn; return () => undefined; }, changed: () => { changed++; } });
  t.after(() => host.stop());
  const chain = { ...setKnob(setKnob(addModule(emptyChain(), "fader", 0), "fader", "in", 0), "fader", "out", 0), track: "F" };
  openTracks(host, [{ id: "F", chain }]);
  const run = (ms: number): void => {
    for (let i = 0; i < ms / 10; i++) {
      now += 10;
      step?.();
    }
    t.mock.timers.tick(ms);
  };
  return { host, run, changed: () => changed };
}

test("a Fader that came to rest at a new level makes the host say the project changed, at most every 10 s (a patch that plays is not written all the time)", (t) => {
  const r = rig(t);
  r.run(10000);
  const before = r.changed();
  r.host.receive({ t: "call", m: "press", a: ["F", "fader"] });
  r.run(3000);
  assert.equal(r.changed(), before, "not yet: what moved by itself waits for the next look");
  r.run(7100);
  assert.ok(r.changed() > before, "the project is written");
});

test("nothing moved: the host says nothing", (t) => {
  const r = rig(t);
  r.run(10000);
  const before = r.changed();
  r.run(20100);
  assert.equal(r.changed(), before);
});
