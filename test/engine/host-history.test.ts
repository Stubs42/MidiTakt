// One history in the engine's host (task 2): the screens' edits and their commands on what the modules keep are steps; undo and redo take them back and do them
// again for every screen; snapshot and recall live in the host. Replaces the page's undo of the loops in server mode (proxy-undo).
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import type { TuringCommand } from "../../src/web/turingbridge.ts";
import type { TuringSaved } from "../../src/ui/project.ts";
import { parseProject } from "../../src/ui/project.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { openTracks } from "./hostkit.ts";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const posted: FromEngine[] = [];
  const to: unknown[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null as ((b: Uint8Array, ts: number, port: string) => void) | null, sendTo: () => true };
  const ticks: (() => void)[] = [];
  const host = startEngineHost({ io, post: (m, dest) => { posted.push(JSON.parse(JSON.stringify(m))); to.push(dest); }, now: () => 0, timeOrigin: 0, every: (fn) => { ticks.push(fn); return () => undefined; } });
  t.after(() => host.stop());
  const chain = (track: string) => ({ ...setTuringTable(addModule(addModule(emptyChain(), "sequence", 0), "math", 1), "sequence", "low", 0, 50), track });
  const saves = () => ({ sequence: { lanes: [new Array<number>(128).fill(50), new Array<number>(128).fill(0)], memory: new Array(16).fill(null), active: 0 } });
  const of = <K extends FromEngine["t"]>(k: K) => posted.filter((m): m is Extract<FromEngine, { t: K }> => m.t === k);
  const send = (m: ToEngine): void => {
    // (a screen's own id is who sent it: answers go to it)
    host.receive(JSON.parse(JSON.stringify(m)), (m as { screen?: string }).screen);
    for (const f of ticks) f();
  };
  const open = (ids = ["T", "U"]): void => {
    openTracks(host, ids.map((id) => ({ id, chain: chain(id), saves: saves() })));
    for (const f of ticks) f();
  };
  const knobPath = (track: string) => ["tracks", { k: track }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"];
  let seq = 100;
  const knob = (screen: string, track: string, value: number, quiet = false): void => send({ t: "edit", screen, seq: ++seq, units: [{ at: knobPath(track), set: value }], ...(quiet ? { quiet: true as const } : {}) });
  /** a command on the loops of track T's Sequence, as a screen sends it (`step`: a user's edit) */
  const command = (screen: string, cmd: TuringCommand, step = true, track = "T"): void =>
    send({ t: "call", m: "nodeCommand", a: [track, "sequence", { op: "own", cmd }, `${screen}-${++seq}`], screen, ...(step ? { step: true as const } : {}) });
  const project = () => {
    const p = parseProject(host.projectText()!);
    if (typeof p === "string") throw new Error(p);
    return p;
  };
  const knobOf = (track: string): number | undefined => project().strips.find((s) => s.id === track)?.chain.modules.find((m) => m.id === "math")?.knobs.find((k) => k.id === "a")?.value;
  const loops = (track = "T"): TuringSaved => project().strips.find((s) => s.id === track)?.saves?.sequence as TuringSaved;
  const history = () => of("history").at(-1);
  /** what `screen` can do, as the last history message says */
  const can = (screen: string) => history()?.screens[screen] ?? { canUndo: false, canRedo: false };
  /** the history messages with a `done`, with whom each went to */
  const dones = () => posted.map((m, i) => ({ m, to: to[i] })).filter((x): x is { m: Extract<FromEngine, { t: "history" }>; to: unknown } => x.m.t === "history" && x.m.done !== undefined);
  const quiet = (): void => t.mock.timers.tick(350);
  return { io, host, posted, to, of, send, open, knob, command, knobOf, loops, history, can, dones, quiet, chain, saves, project };
}

test("an edit is a step: undo puts the value back on every screen, redo again", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "T", 3000);
  r.quiet();
  assert.equal(r.can("a").canUndo, true);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before);
  const e = r.of("edited").at(-1)!;
  assert.equal(e.screen, "", "every screen applies it, the asker too");
  assert.deepEqual(e.units.map((u) => "set" in u && u.set), [before]);
  assert.deepEqual([r.can("a").canUndo, r.can("a").canRedo, r.history()?.done], [false, true, "undone"]);
  r.send({ t: "redo", screen: "a" });
  assert.equal(r.knobOf("T"), 3000);
  assert.equal(r.history()?.done, "redone");
});

test("a quiet edit is no step", (t) => {
  const r = rig(t);
  r.open();
  r.knob("a", "T", 3000, true);
  r.quiet();
  assert.notEqual(r.can("a").canUndo, true);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 3000);
});

test("edits of one screen within 350 ms are one step; after the quiet a new one", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "T", 1000);
  t.mock.timers.tick(200);
  r.knob("a", "T", 2000);
  t.mock.timers.tick(200);
  r.knob("a", "T", 3000);
  r.quiet();
  r.knob("a", "T", 4000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 3000);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before, "the drag is one step");
  assert.equal(r.can("a").canUndo, false);
});

test("undo closes the open step and takes it back", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "T", 3000);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before);
  assert.equal(r.can("a").canRedo, true);
});

test("an undo takes back the asking screen's own step only", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "T", 1000);
  r.quiet();
  r.knob("b", "U", 2000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before, "A's step is taken back");
  assert.equal(r.knobOf("U"), 2000, "B's newer step stays");
  assert.equal(r.can("b").canUndo, true);
});

test("stepEnd closes the screen's step at once", (t) => {
  const r = rig(t);
  r.open();
  r.knob("a", "T", 1000);
  r.send({ t: "stepEnd", screen: "a" });
  r.knob("a", "T", 2000);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 1000);
});

test("undo of a drawn step leaves the cells the sequencer changed since", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 2, value: 99 });
  r.quiet();
  // (as the sequencer would: no step)
  r.command("a", { op: "set", lane: 0, at: 5, value: 77 }, false);
  assert.deepEqual([r.loops().lanes[0][2], r.loops().lanes[0][5]], [99, 77]);
  r.send({ t: "undo", screen: "a" });
  assert.deepEqual([r.loops().lanes[0][2], r.loops().lanes[0][5]], [50, 77]);
  r.send({ t: "redo", screen: "a" });
  assert.equal(r.loops().lanes[0][2], 99);
});

test("undo skips what is gone and applies the rest", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: ["tracks", { k: "T" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], set: 1000 }, { at: ["tracks", { k: "U" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], set: 2000 }] });
  r.quiet();
  r.send({ t: "edit", screen: "b", seq: 1, units: [{ at: ["tracks", { k: "U" }], was: {} }], quiet: true });
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before, "the knob still there goes back");
  assert.equal(r.of("refused").length, 0, "nothing refused");
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T"]);
});

test("a Track removed by a step comes back with undo, with its saves", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 3, value: 11 }, true, "U");
  r.quiet();
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: ["tracks", { k: "U" }], was: {} }] });
  r.quiet();
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T"]);
  r.send({ t: "undo", screen: "a" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U"]);
  assert.equal(r.loops("U").lanes[0][3], 11, "with its loops");
  r.send({ t: "redo", screen: "a" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T"]);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.loops("U").lanes[0][3], 11, "again");
});

test("a queue and a goto are no steps; an import, a randomize, a show, a store, a load and a step lock are", (t) => {
  const r = rig(t);
  r.open();
  const steps = (): number => {
    let n = 0;
    // (count by undoing all, then redoing all)
    while (r.can("a").canUndo) {
      r.send({ t: "undo", screen: "a" });
      n++;
    }
    for (let i = 0; i < n; i++) r.send({ t: "redo", screen: "a" });
    return n;
  };
  const each: TuringCommand[] = [
    { op: "tape", lane: 1, steps: [1, 2, 3], locks: null },
    { op: "randomize", lane: 1 },
    { op: "slotLane", slot: 4, lane: 0, steps: [9, 9] },
    { op: "show", slot: 4 },
    { op: "store", slot: 3 },
    { op: "load", slot: 4 },
    { op: "lock", lane: 0, at: 3, on: true },
  ];
  for (const cmd of each) {
    r.command("a", cmd);
    r.quiet();
  }
  assert.equal(steps(), each.length);
  r.send({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "queue", slot: 2, at: "loopEnd" }], screen: "a" });
  r.send({ t: "call", m: "nodeCommand", a: ["T", "sequence", { op: "goto", pos: 1 }], screen: "a" });
  r.quiet();
  assert.equal(steps(), each.length, "playback is no step");
  // one undo takes back the lock alone, the next the load
  r.send({ t: "undo", screen: "a" });
  assert.ok(!(r.loops().locks?.[0]?.[3] ?? 0));
});

test("a recall drops the steps after the snapshot, of every screen, and is no step", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "U", 500);
  r.quiet();
  r.send({ t: "snapshot", screen: "a" });
  assert.deepEqual([r.history()?.canRecall, r.history()?.done], [true, "snapshot"]);
  r.knob("a", "T", 3000);
  r.command("a", { op: "set", lane: 0, at: 2, value: 99 });
  r.quiet();
  r.knob("b", "T", 4000);
  r.quiet();
  r.send({ t: "undo", screen: "b" });
  r.send({ t: "recall", screen: "b" });
  assert.equal(r.history()?.done, "recalled");
  assert.equal(r.knobOf("T"), before);
  assert.equal(r.loops().lanes[0][2], 50);
  assert.equal(r.can("b").canRedo, false, "B's undone step after the snapshot is gone");
  assert.equal(r.can("b").canUndo, false);
  assert.equal(r.can("a").canUndo, true, "A's step before the snapshot stays");
  r.send({ t: "undo", screen: "a" });
  assert.notEqual(r.knobOf("U"), 500, "and undoes");
  assert.equal(r.knobOf("T"), before, "the recall is no step: nothing of after the snapshot comes back");
});

test("a recall brings back a Track removed since, with its loops", (t) => {
  const r = rig(t);
  r.open();
  r.send({ t: "snapshot", screen: "a" });
  r.send({ t: "edit", screen: "a", seq: 9, units: [{ at: ["tracks", { k: "U" }], was: {} }] });
  r.quiet();
  r.send({ t: "recall", screen: "b" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U"]);
  assert.equal(r.loops("U").lanes[0][0], 50, "with its loops");
});

test("an open starts a new history; the snapshot is the project before it", (t) => {
  const r = rig(t);
  r.open();
  r.send({ t: "snapshot", screen: "a" });
  r.knob("a", "T", 3000);
  r.quiet();
  r.open();
  assert.deepEqual([r.can("a").canUndo, r.can("a").canRedo, r.history()?.canRecall], [false, false, true]);
  r.knob("a", "T", 1000);
  r.send({ t: "undo", screen: "a" });
  r.send({ t: "undo", screen: "a" });
  assert.notEqual(r.knobOf("T"), 3000, "the step before the open is gone");
});

test("the history message tells each screen what it can do", (t) => {
  const r = rig(t);
  r.open();
  assert.deepEqual(r.host.historyState(), { t: "history", canRecall: false, screens: {} });
  const n = r.of("history").length;
  r.knob("a", "T", 3000);
  assert.equal(r.of("history").length, n, "an open step is nothing to undo yet");
  r.quiet();
  assert.equal(r.of("history").length, n + 1);
  assert.deepEqual(r.host.historyState(), { t: "history", canRecall: false, screens: { a: { canUndo: true, canRedo: false } } });
  r.knob("a", "T", 2000);
  r.quiet();
  assert.equal(r.of("history").length, n + 1, "nothing changed of what it can do: no message");
  r.knob("b", "U", 2000);
  r.quiet();
  assert.deepEqual(r.host.historyState().screens, { a: { canUndo: true, canRedo: false }, b: { canUndo: true, canRedo: false } });
});

test("a module removed by a step comes back with undo, with what it kept", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 4, value: 33 });
  r.quiet();
  const chain = r.project().strips[0].chain;
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: ["tracks", { k: "T" }, "chain", "modules"], was: chain.modules, set: chain.modules.filter((m) => m.id !== "sequence") }] });
  r.quiet();
  assert.equal(r.of("refused").length, 0);
  assert.equal(r.loops(), undefined, "the module is gone");
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.loops().lanes[0][4], 33, "back with its loops");
});

// --- files and the rest: an open is a new baseline

test("an edit against the project before an open is refused", (t) => {
  const r = rig(t);
  r.open();
  const base = r.of("project").at(-1)!.base;
  r.open();
  const now = r.of("project").at(-1)!.base;
  assert.notEqual(now, base, "every open is a new baseline");
  r.send({ t: "edit", screen: "b", seq: 1, base, units: [{ at: ["tracks", { k: "T" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], set: 3000 }] });
  assert.equal(r.of("refused").at(-1)?.screen, "b");
  assert.notEqual(r.knobOf("T"), 3000);
  r.send({ t: "edit", screen: "b", seq: 2, base: now, units: [{ at: ["tracks", { k: "T" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], set: 3000 }] });
  assert.equal(r.knobOf("T"), 3000, "an edit on the new baseline is applied");
  assert.equal(r.host.base(), now);
});

test("an open keeps the project before as the snapshot: recall brings it back with its loops", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 2, value: 99 });
  r.knob("a", "T", 3000);
  r.quiet();
  // another project whose Tracks have the same ids (old files: id = name), and one Track less
  r.open(["T"]);
  assert.deepEqual([r.can("a").canUndo, r.history()?.canRecall], [false, true]);
  assert.equal(r.loops().lanes[0][2], 50);
  r.send({ t: "recall", screen: "b" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U"]);
  assert.equal(r.knobOf("T"), 3000);
  assert.equal(r.loops().lanes[0][2], 99, "with its loops");
  assert.deepEqual([r.can("a").canUndo, r.can("b").canUndo], [false, false], "the recall is no step, and the opened project had none before it");
});

test("learned answers the screen that asked", (t) => {
  const r = rig(t);
  const keys = { ...addModule({ ...emptyChain(), track: "K" }, "midi-in", 0) };
  const chain = { ...keys, modules: keys.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  openTracks(r.host, [{ id: "K", chain }]);
  r.send({ t: "call", m: "learn", a: ["K", "cc", null], screen: "b" });
  r.io.onMessage!(new Uint8Array([0xb0, 7, 64]), 0, "KEYS");
  const l = r.of("learned").at(-1);
  assert.ok(l, "the engine answered");
  assert.deepEqual([l.n, l.screen], [7, "b"]);
});

// --- undo of one's own: what changed since is left, and the asker is told what

test("a value another screen changed since is left, and the asker is told what", (t) => {
  const r = rig(t);
  r.open();
  r.knob("a", "T", 1000);
  r.quiet();
  r.knob("b", "T", 2000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 2000);
  const d = r.dones().filter((x) => x.m.done === "undone");
  assert.equal(d.length, 1);
  assert.equal(d[0].to, "a", "to the asker alone");
  assert.equal(d[0].m.left?.count, 1);
  assert.match(d[0].m.left!.names[0], /in T/);
});

test("a step with everything left still counts as undone: the next undo goes further back", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("U");
  r.knob("a", "U", 700);
  r.quiet();
  r.knob("a", "T", 1000);
  r.quiet();
  r.knob("b", "T", 2000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 2000);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("U"), before);
});

test("redo does again only what the undo took back", (t) => {
  const r = rig(t);
  r.open();
  const path = (k: string) => ["tracks", { k }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"];
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: path("T"), set: 1000 }, { at: path("U"), set: 1100 }] });
  r.quiet();
  r.knob("b", "T", 2000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), 2000, "left");
  r.knob("b", "T", 2500);
  r.quiet();
  r.send({ t: "redo", screen: "a" });
  assert.equal(r.knobOf("U"), 1100, "what the undo took back is done again");
  assert.equal(r.knobOf("T"), 2500, "what it left is not");
});

test("a redo leaves what another screen changed after the undo", (t) => {
  const r = rig(t);
  r.open();
  r.knob("a", "T", 1000);
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  r.knob("b", "T", 2000);
  r.quiet();
  r.send({ t: "redo", screen: "a" });
  assert.equal(r.knobOf("T"), 2000);
  assert.equal(r.dones().at(-1)?.m.left?.count, 1);
});

test("what the modules keep: cells another screen changed since are left, the others go back", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 2, value: 99 });
  r.command("a", { op: "set", lane: 0, at: 3, value: 98 });
  r.quiet();
  r.command("b", { op: "set", lane: 0, at: 3, value: 11 });
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.deepEqual([r.loops().lanes[0][2], r.loops().lanes[0][3]], [50, 11]);
  assert.equal(r.dones().at(-1)?.m.left?.count, 1);
});

test("an open clears every screen's history", (t) => {
  const r = rig(t);
  r.open();
  r.knob("a", "T", 1000);
  r.knob("b", "U", 1000);
  r.quiet();
  r.open();
  assert.deepEqual(r.host.historyState().screens, {});
});

// --- final review of undo of one's own

test("a Track added by a step goes with undo, comes with redo, goes again (nothing is left)", (t) => {
  const r = rig(t);
  r.open();
  // (as the page sends a new Track: its chain without the worked-out names)
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: ["tracks", { k: "V" }], set: { id: "V", name: "V", chain: r.chain("V") } }] });
  r.quiet();
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U", "V"]);
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.dones().at(-1)?.m.left?.count ?? 0, 0, "nothing left");
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U"]);
  r.send({ t: "redo", screen: "a" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U", "V"]);
  r.send({ t: "undo", screen: "a" });
  assert.deepEqual(r.project().strips.map((s) => s.id), ["T", "U"]);
});

test("a module removed, undo, redo, undo: it comes back with its loops each time, nothing is said left", (t) => {
  const r = rig(t);
  r.open();
  r.command("a", { op: "set", lane: 0, at: 4, value: 33 });
  r.quiet();
  const m = r.project().strips[0].chain.modules.find((x) => x.id === "sequence");
  r.send({ t: "edit", screen: "a", seq: 1, units: [{ at: ["tracks", { k: "T" }, "chain", "modules", { k: "sequence" }], was: m }] });
  r.quiet();
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.loops().lanes[0][4], 33);
  r.send({ t: "redo", screen: "a" });
  assert.equal(r.dones().at(-1)?.m.left?.count ?? 0, 0, "the redo leaves nothing");
  assert.equal(r.loops(), undefined, "gone again");
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.loops().lanes[0][4], 33, "back with its loops again");
});

test("undo after a snapshot, then recall: the step is done again and undoes again", (t) => {
  const r = rig(t);
  r.open();
  const before = r.knobOf("T");
  r.knob("a", "T", 1000);
  r.quiet();
  r.send({ t: "snapshot", screen: "a" });
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before);
  r.send({ t: "recall", screen: "a" });
  assert.equal(r.knobOf("T"), 1000);
  assert.deepEqual(r.can("a"), { canUndo: true, canRedo: false });
  r.send({ t: "undo", screen: "a" });
  assert.equal(r.knobOf("T"), before);
  assert.equal(r.dones().at(-1)?.m.left?.count ?? 0, 0);
});
