// The page takes the engine's patches (the light link): its copy stays the engine's state, a gap in the revs asks
// for the whole state again, and a step drawn by hand is drawn over every view until the engine says the command is done (in place of the 3 s hold of ).

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { EngineProxy } from "../../src/web/engineproxy.ts";
import { HEARTBEAT_MS, STATE_MS, startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine, TrackState } from "../../src/engine/protocol.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { setStepLocks, setTuringTable } from "../../src/modules/turing/ops.ts";
import { fakePage } from "./pagekit.ts";

type View = { lanes: { steps: number[] }[] };

/**
 * A real engine host behind a link that delivers only when told (`toPage` / `toHost`, `pump` both), its state timer driven by `run`, a proxy on it with one Track "T" holding a
 * Sequence (lane 1 low 50, its steps 50).
 */
function rig(t: TestContext, edit: (c: Chain) => Chain = (c) => c) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let clock = 0;
  const toEngine: ToEngine[] = [];
  const toPage: FromEngine[] = [];
  const link = { send: (m: ToEngine) => { toEngine.push(m); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null };
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { toPage.push(m); }, now: () => clock, timeOrigin: 0, every: (fn, ms) => { const h = setInterval(fn, ms); return () => clearInterval(h); } });
  t.after(() => host.stop());
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined, settled: () => undefined, sent: () => undefined, incoming: () => undefined, received: () => undefined, clock: () => undefined } as never);
  fakePage(proxy);
  const toHost = (): void => { for (const m of toEngine.splice(0)) host.receive(JSON.parse(JSON.stringify(m))); };
  const deliver = (): void => { for (const m of toPage.splice(0)) link.onMessage?.(JSON.parse(JSON.stringify(m))); };
  const pump = (): void => {
    for (let k = 0; k < 10 && (toEngine.length || toPage.length); k++) {
      toHost();
      deliver();
    }
  };
  const run = (ms: number): void => {
    for (let k = 0; k < ms; k++) {
      clock++;
      t.mock.timers.tick(1);
    }
  };
  const chain = edit({ ...setTuringTable(addModule(emptyChain(), "sequence", 0), "sequence", "low", 0, 50), track: "T" });
  const lanes = [new Array<number>(128).fill(50), new Array<number>(128).fill(0)];
  proxy.setTracks([{ id: "T", chain, saves: { sequence: { lanes, memory: new Array(16).fill(null), active: 0 } } } as never]);
  pump();
  run(STATE_MS * 2);
  pump();
  const view = (): View => proxy.stageView("T", "sequence") as View;
  const copy = (): Record<string, TrackState> => (proxy as unknown as { tracks: Record<string, TrackState> }).tracks;
  const resyncs = (): number => toEngine.filter((m) => m.t === "resync").length;
  return { host, proxy, link, toPage, toEngine, toHost, deliver, pump, run, view, copy, resyncs, chain };
}

test("a view from before a step edit's done does not draw over the step", (t) => {
  const r = rig(t);
  assert.equal(r.view().lanes[0].steps[2], 50, "the engine's step");
  r.proxy.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 99 } });
  assert.equal(r.view().lanes[0].steps[2], 99, "drawn at once");
  // the engine has not had the command yet: its views (a heartbeat, a change elsewhere) still have the old step
  r.run(HEARTBEAT_MS + STATE_MS);
  assert.ok(r.toPage.length > 0, "the engine sent something");
  r.deliver();
  assert.equal(r.view().lanes[0].steps[2], 99);
  assert.equal(r.copy().T.views.sequence !== undefined, true);
  assert.equal((r.copy().T.views.sequence as View).lanes[0].steps[2], 50, "the copy is the engine's, the step is drawn over it");
});

test("after done the engine's value is shown", (t) => {
  const r = rig(t);
  r.proxy.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 99 } });
  r.pump();
  r.run(STATE_MS);
  r.pump();
  assert.equal(r.view().lanes[0].steps[2], 99);
  assert.equal(r.view(), r.copy().T.views.sequence, "nothing waits: the engine's view itself");
});

test("a refused step shows the engine's value after done", (t) => {
  const r = rig(t, (c) => setStepLocks(c, "sequence", 0, true));
  const engines = r.view().lanes[0].steps[4];
  r.proxy.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 4, value: 99 } });
  assert.equal(r.view().lanes[0].steps[4], 99, "drawn while it waits");
  r.pump();
  r.run(STATE_MS);
  r.pump();
  assert.equal(r.view().lanes[0].steps[4], engines, "an unlocked step without auto lock is not edited: the engine's value again");
});

test("done of another screen is ignored", (t) => {
  const r = rig(t);
  r.proxy.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 99 } });
  const rev = r.host.full().rev;
  r.link.onMessage?.({ t: "patch", rev, events: [], done: ["other-1"] });
  assert.equal(r.view().lanes[0].steps[2], 99, "the step still waits");
});

test("a gap in rev asks for the state again", (t) => {
  const r = rig(t);
  r.toHost();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 1, value: 10 } }] });
  r.run(STATE_MS);
  r.toPage.splice(0); // lost on the way
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 2, value: 20 } }] });
  r.run(STATE_MS);
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 3, value: 30 } }] });
  r.run(STATE_MS);
  r.deliver();
  assert.equal(r.resyncs(), 1, "asked once");
  r.pump();
  r.run(STATE_MS);
  r.pump();
  assert.deepEqual(r.copy(), r.host.full().tracks);
});

test("patches keep the copy equal to the host's state", (t) => {
  const r = rig(t);
  let chain = r.chain;
  for (let k = 0; k < 50; k++) {
    if (k % 3 === 0) r.proxy.nodeCommand("T", "sequence", { op: "own", cmd: { op: "set", lane: k % 2, at: k % 16, value: (k * 37) % 128 } });
    if (k % 7 === 0) {
      chain = setTuringTable(chain, "sequence", "low", 0, k);
      r.proxy.setChain("T", chain);
    }
    r.pump();
    r.run(STATE_MS);
    r.pump();
  }
  assert.equal(r.resyncs(), 0);
  assert.deepEqual(r.copy(), r.host.full().tracks);
});

test("what the page changes in its copy at once (a rename by its chain, a remove, new Tracks) does not break the patches after it", (t) => {
  const r = rig(t);
  // the engine changes T, and its patch is on the way when the page renames T
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 1, value: 10 } }] });
  r.run(STATE_MS);
  // (a rename: the Track keeps its id, its chain publishes under the new name)
  r.proxy.setChain("T", { ...r.chain, track: "V" });
  assert.ok(r.copy().T, "still shown under its id");
  r.deliver(); // the patch made before the engine had the rename
  const whole = Object.keys(r.host.full().tracks.T).sort();
  for (const [name, track] of Object.entries(r.copy())) assert.deepEqual(Object.keys(track).sort(), whole, `${name} is whole`);
  r.pump();
  r.run(STATE_MS);
  r.pump();
  assert.equal(r.resyncs(), 0);
  assert.deepEqual(r.copy(), r.host.full().tracks);
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 2, value: 20 } }] });
  r.run(STATE_MS);
  r.proxy.removeTrack("T");
  r.deliver();
  for (const [name, track] of Object.entries(r.copy())) assert.deepEqual(Object.keys(track).sort(), whole, `${name} is whole`);
  r.proxy.setTracks([{ id: "W", chain: { ...r.chain, track: "W" } } as never]);
  r.run(STATE_MS);
  r.deliver();
  r.pump();
  r.run(STATE_MS);
  r.pump();
  assert.deepEqual(Object.keys(r.copy()), ["W"]);
  assert.deepEqual(r.copy(), r.host.full().tracks);
});

test("the same project given again keeps the copy while nothing moves", (t) => {
  const r = rig(t);
  const before = r.view();
  assert.ok(before, "a view");
  // (a reorder on another screen, or loading the same project, builds the rows again: setTracks with the Tracks the engine has already)
  r.proxy.setTracks([{ id: "T", chain: r.chain, saves: { sequence: { lanes: [new Array<number>(128).fill(50), new Array<number>(128).fill(0)], memory: new Array(16).fill(null), active: 0 } } } as never]);
  assert.ok(r.view(), "shown at once");
  for (let k = 0; k < 40; k++) {
    r.pump();
    r.run(STATE_MS);
  }
  r.pump();
  assert.ok(r.view(), "still shown");
  assert.deepEqual(r.copy(), r.host.full().tracks);
});
