// The loops of the Turing, Sequence and Sequencer through the generic API (stage 3 part D, Task 3): an own command of the module (`nodeCommand` with `{ op: "own", cmd }`) is confirmed
// with what the module keeps (`commandDone`), a hold is an own command too, and the host sends a module's loops again only when what it keeps counted a change (`savedRev`).

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { STATE_MS, startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";
import { ENGINE_CALLS } from "../../src/engine/protocol.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { stepped, tick } from "../modules/drive.ts";
import { loopSaves } from "../modules/loops-of.ts";
import { openTracks } from "./hostkit.ts";

/** A host whose timer runs with the mocked clock, with one Track "T" holding two Sequences. */
function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let clock = 0;
  const posted: FromEngine[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { posted.push(JSON.parse(JSON.stringify(m))); }, now: () => clock, timeOrigin: 0, every: (fn, ms) => { const h = setInterval(fn, ms); return () => clearInterval(h); } });
  t.after(() => host.stop());
  const chain = { ...addModule(addModule(emptyChain(), "sequence", 0), "sequence", 1), track: "T" };
  const [a, b] = chain.modules.map((m) => m.id);
  openTracks(host, [{ id: "T", chain }]);
  const run = (ms: number): void => {
    for (let k = 0; k < ms; k++) {
      clock++;
      t.mock.timers.tick(1);
    }
  };
  return { host, posted, run, a, b, take: () => posted.splice(0) };
}

test("a loop command through nodeCommand is confirmed with the module's loops", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 2);
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", r.a, { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 4321 } }, "s-1"] });
  const done = r.posted.find((m): m is Extract<FromEngine, { t: "commandDone" }> => m.t === "commandDone");
  assert.ok(done, "confirmed at once");
  assert.equal(done.seq, "s-1");
  assert.equal(done.id, r.a);
  assert.equal((done.kept as { lanes: number[][] }).lanes[0][1], 4321);
  assert.ok(!(ENGINE_CALLS as readonly string[]).includes("turingCommand"), "no command of a kind");
  assert.ok(!(ENGINE_CALLS as readonly string[]).includes("holdTuring"));
});

test("the host sends a module's loops again only when its savedRev changed", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 2);
  const before = r.host.full();
  const tb = before.tracks.T;
  assert.equal("turingRev" in tb, false, "no count of a kind: what a module keeps counts itself");
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", r.a, { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 99 } }, "s-2"] });
  r.run(STATE_MS);
  const after = r.host.full();
  assert.equal((after.tracks.T.saved.turings[r.a] as { lanes: number[][] }).lanes[0][2], 99);
  assert.equal(after.tracks.T.saved.turings[r.b], tb.saved.turings[r.b], "the other module's loops are the same object: not built again");
});

test("a held randomize changes the steps while held", () => {
  let c = addModule(stepped(emptyChain()), "turing", 0);
  c = setKnob(c, "turing", "lock", 127);
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  lp.frame(route);
  const steps = (): number[] => loopSaves(lp, ["turing"]).turing.lanes[0].slice(0, 16);
  for (let i = 0; i < 12; i++) tick(lp, route);
  const still = steps();
  lp.nodeCommand("turing", { op: "own", cmd: { op: "hold", action: "rnd", on: true } });
  for (let i = 0; i < 12; i++) tick(lp, route);
  assert.notDeepEqual(steps(), still, "held: the steps it passes are randomized");
  lp.nodeCommand("turing", { op: "own", cmd: { op: "hold", action: "rnd", on: false } });
  const after = steps();
  for (let i = 0; i < 12; i++) tick(lp, route);
  assert.deepEqual(steps(), after, "let go: lock 100 % keeps them");
});

test("a command before the first evaluation is not lost", () => {
  const c = addModule(stepped(emptyChain()), "sequence", 0);
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  lp.nodeCommand("sequence", { op: "own", cmd: { op: "set", lane: 0, at: 3, value: 777 } });
  lp.frame(route);
  assert.equal(loopSaves(lp, ["sequence"]).sequence.lanes[0][3], 777);
});
