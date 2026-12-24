// The engine host sends only what changed (the light link, stage 1 "Patches"): a patch with a rev about 30 times a
// second when something changed, a heartbeat when nothing did, the numbers of the step edits it did (`done`); a page that comes or resyncs gets the full state.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { HEARTBEAT_MS, STATE_MS, startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";
import { apply } from "../../src/engine/patch.ts";
import type { PatchNode } from "../../src/engine/patch.ts";
import { addModule, emptyChain, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { setKnobSettings } from "../../src/ui/chain.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { openTracks, editChain, removeTrack } from "./hostkit.ts";

type Patch = Extract<FromEngine, { t: "patch" }>;
type Full = Extract<FromEngine, { t: "state" }>;

/** A host with a fake io and a clock of its own, two Tracks "T" and "U" each holding a Sequence; `run(ms)` moves the clock and the host's timers. */
function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let clock = 0;
  const posted: FromEngine[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null as ((bytes: Uint8Array, at: number, port: string) => void) | null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { posted.push(JSON.parse(JSON.stringify(m))); }, now: () => clock, timeOrigin: 0, every: (fn, ms) => { const h = setInterval(fn, ms); return () => clearInterval(h); } });
  t.after(() => host.stop());
  const chain = (track: string, low: number) => ({ ...setTuringTable(addModule(emptyChain(), "sequence", 0), "sequence", "low", 0, low), track });
  const track = (name: string) => ({ id: name, chain: chain(name, 50), saves: { sequence: { lanes: [new Array<number>(128).fill(50), new Array<number>(128).fill(0)], memory: new Array(16).fill(null), active: 0 } } });
  openTracks(host, [track("T"), track("U")]);
  const run = (ms: number): void => {
    for (let k = 0; k < ms; k++) {
      clock++;
      t.mock.timers.tick(1);
    }
  };
  const patches = (): Patch[] => posted.filter((m): m is Patch => m.t === "patch");
  return { host, io, posted, run, patches, chain, take: () => posted.splice(0) };
}

/** The tracks of a page that got `first` and then every patch in `list`. */
function replay(first: Full | undefined, list: Patch[]): Record<string, unknown> {
  let tracks: Record<string, unknown> = first?.tracks ?? {};
  for (const p of list) if (p.tracks) tracks = apply(tracks, p.tracks as PatchNode);
  return tracks;
}

test("nothing changes: only a heartbeat every 500 ms", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  assert.ok(r.patches().length >= 1, "a first patch with the whole state");
  r.take();
  r.run(1000);
  const later = r.patches();
  assert.ok(later.length <= 2, `${later.length} messages in 1 s`);
  assert.ok(later.length >= 1, "a heartbeat");
  for (const p of later) {
    assert.equal(p.tracks, undefined);
    assert.deepEqual(p.events, []);
    assert.deepEqual(p.done, []);
  }
  assert.equal(HEARTBEAT_MS, 500);
});

test("a change by a call: one patch with that Track's path only, much smaller than the whole", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const full = r.host.full();
  r.take();
  // (a knob of a Sequence shows nothing while the clock stands: a step of its loop does)
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 3, value: 40 } }] });
  r.run(STATE_MS);
  const [p] = r.patches();
  assert.ok(p?.tracks, "a patch with tracks");
  assert.ok("keys" in p.tracks, "only some keys of the Tracks");
  assert.deepEqual(Object.keys(p.tracks.keys), ["T"]);
  assert.deepEqual(p.done, [], "a command without a number is not in done");
  // (8: the whole state lost the empty Fader and CC copies, the patch stayed 393 bytes)
  assert.ok(JSON.stringify(p).length * 8 < JSON.stringify(full).length, `${JSON.stringify(p).length} bytes against ${JSON.stringify(full).length} for all`);
});

test("a step edit's number comes as done with the patch that has it", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const before = r.host.full();
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 2, value: 99 } }, "p-1"] });
  r.run(STATE_MS);
  const withDone = r.patches().filter((p) => p.done.length > 0);
  assert.equal(withDone.length, 1);
  assert.deepEqual(withDone[0].done, ["p-1"]);
  const tracks = replay(before, withDone) as Record<string, { saved: { turings: Record<string, { lanes: number[][] }> } }>;
  assert.equal(tracks.T.saved.turings.sequence.lanes[0][2], 99, "the step's cell is in that patch");
});

test("a page that comes gets the full state at the current rev", (t) => {
  const r = rig(t);
  r.run(STATE_MS);
  const first = r.host.full();
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 5, value: 7 } }, "p-2"] });
  r.run(STATE_MS * 4);
  editChain(r.host, "U", r.chain("U", 30));
  r.run(STATE_MS * 4);
  const list = r.patches();
  const later = r.host.full();
  assert.equal(later.t, "state");
  assert.equal(later.rev, list.at(-1)?.rev);
  assert.deepEqual(later.events, []);
  assert.deepEqual(later.done, []);
  assert.deepEqual(replay(first, list), later.tracks);
  assert.equal((later.tracks.T.saved.turings?.sequence as { lanes: number[][] }).lanes[0][5], 7, "the loops are always in the state");
});

test("events go out without a change of the state", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  r.take();
  r.io.onMessage?.(new Uint8Array([0xb0, 1, 2]), 0, "in");
  r.run(STATE_MS);
  const [p] = r.patches();
  assert.ok(p, "a patch");
  assert.equal(p.tracks, undefined);
  assert.ok(p.events.some((e) => e.e === "in"), "the message in");
});

test("resync posts the full state", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  r.take();
  r.host.receive({ t: "resync" });
  const states = r.posted.filter((m): m is Full => m.t === "state");
  assert.equal(states.length, 1);
  assert.deepEqual(states[0], r.host.full());
  assert.deepEqual(Object.keys(states[0].tracks).sort(), ["T", "U"]);
});

// --- PASSES step 6: the host builds only where a pass or a call touched something -----------------------------------------

test("a quiet host builds nothing", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const before = { ...r.host.shownStats() };
  r.take();
  r.run(1000);
  assert.deepEqual(r.host.shownStats(), before);
  const later = r.patches();
  assert.ok(later.length >= 1 && later.length <= 2, `${later.length} messages in 1 s`);
  for (const p of later) assert.equal(p.tracks, undefined);
});

test("a call touches only its Track", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const before = r.host.shownStats().tracks;
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 1, at: 3, value: 40 } }] });
  r.run(STATE_MS);
  assert.equal(r.host.shownStats().tracks - before, 1);
  const [p] = r.patches();
  assert.ok(p?.tracks && "keys" in p.tracks);
  assert.deepEqual(Object.keys(p.tracks.keys), ["T"]);
});

test("a call without a Track touches all", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const before = r.host.shownStats().tracks;
  r.host.receive({ t: "call", m: "panic", a: [] });
  r.run(STATE_MS);
  assert.equal(r.host.shownStats().tracks - before, 2);
});

test("rename (a chain change), remove and reset rebuild", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const first = r.host.full();
  r.take();
  // (a rename: the chain of Track "T" publishes as "V" now; its id stays)
  editChain(r.host, "T", r.chain("V", 50));
  r.run(STATE_MS);
  assert.deepEqual(Object.keys(r.host.full().tracks).sort(), ["T", "U"]);
  assert.deepEqual(replay(first, r.patches()), r.host.full().tracks);
  removeTrack(r.host, "U");
  r.run(STATE_MS);
  assert.deepEqual(Object.keys(r.host.full().tracks), ["T"]);
  assert.deepEqual(replay(first, r.patches()), r.host.full().tracks);
  const views = r.host.shownStats().views;
  r.host.receive({ t: "call", m: "resetTrack", a: [{ id: "T", chain: r.chain("V", 20) }] });
  r.run(STATE_MS);
  assert.ok(r.host.shownStats().views > views, "V's views asked for again");
  assert.deepEqual(replay(first, r.patches()), r.host.full().tracks);
});

test("a page that comes after a quiet second gets the current state", (t) => {
  const r = rig(t);
  r.run(STATE_MS * 3);
  const first = r.host.full();
  r.take();
  r.host.receive({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "own", cmd: { op: "set", lane: 0, at: 4, value: 11 } }] });
  r.run(STATE_MS);
  r.run(1000);
  const later = r.host.full();
  assert.deepEqual(replay(first, r.patches()), later.tracks);
  assert.equal((later.tracks.T.saved.turings?.sequence as { lanes: number[][] }).lanes[0][4], 11);
});

test("a held knob reaches the page", (t) => {
  const r = rig(t);
  // an internal Clock that plays steps a Random; the Random's value drives a knob that holds on change
  let c = addModule(addModule(addModule({ ...emptyChain(), track: "H" }, "clock", 0), "random", 1), "knobs", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) };
  c = setChoice(setKnob(c, "clock", "tempo", 240), "clock", "play", 1);
  c = setConn(c, "random", { slot: "step" }, { module: "clock", out: "clock" });
  c = setConn(c, "knobs", { knob: "k1" }, { module: "random", out: "value" });
  c = setKnobSettings(c, "knobs", "k1", { holdOnChange: true });
  openTracks(r.host, [{ id: "H", chain: c }]);
  r.run(STATE_MS * 3);
  // (a copy: what a page got is plain data)
  const first = JSON.parse(JSON.stringify(r.host.full())) as Full;
  r.take();
  r.run(3000);
  type Held = { heldKnobs?: Record<string, { value: number }> };
  const seen = (r.host.full().tracks.H.ctx as Held).heldKnobs?.["knobs.k1"];
  assert.ok(seen, "a held knob in the state");
  const onPage = ((replay(first, r.patches()) as Record<string, { ctx: Held }>).H.ctx).heldKnobs?.["knobs.k1"];
  assert.deepEqual(onPage, seen, "the page has what the host holds");
  assert.notDeepEqual((first.tracks.H.ctx as Held).heldKnobs?.["knobs.k1"], seen, "it changed since the first state");
});
