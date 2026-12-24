// The page sends what it changed as edits and shows other screens' edits (small edits, task 5): the proxy compares the project as it was last sent with the project now,
// once a tick and before any other message; another screen's unit on a path this screen still waits for is not applied; a gap or a refusal asks for the whole project.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { EngineProxy } from "../../src/web/engineproxy.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import type { ProjectCore, Unit } from "../../src/engine/units.ts";
import { serializeProject } from "../../src/ui/project.ts";
import type { Project } from "../../src/ui/project.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";

const chainOf = (track: string): Chain => ({ ...addModule(addModule(emptyChain(), "math", 0), "midi-out", 1), track });

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: ToEngine[] = [];
  const link = { send: (m: ToEngine) => { sent.push(JSON.parse(JSON.stringify(m))); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null, onConnection: null as ((up: boolean) => void) | null };
  const remote: Unit[][] = [];
  const learned: number[] = [];
  const connection: boolean[] = [];
  const said: string[] = [];
  const projects: string[] = [];
  const opened: (boolean | undefined)[] = [];
  const histories: Extract<FromEngine, { t: "history" }>[] = [];
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined, settled: () => undefined, remote: (u: Unit[]) => { remote.push(u); }, refused: (why: string) => { said.push(why); }, project: (text: string, o?: boolean) => { projects.push(text); opened.push(o); }, history: (h: Extract<FromEngine, { t: "history" }>) => { histories.push(h); }, learned: (n: number) => { learned.push(n); }, connection: (up: boolean) => { connection.push(up); } } as never);
  let current: ProjectCore = { name: "P", settings: {}, tracks: [{ id: "ta", name: "A", chain: chainOf("A") }, { id: "tb", name: "B", chain: chainOf("B") }] };
  const project = (): Project => ({ name: current.name, settings: current.settings, strips: current.tracks.map((x) => ({ ...x })) });
  proxy.setSource(() => current);
  const receive = (m: FromEngine): void => link.onMessage!(JSON.parse(JSON.stringify(m)));
  receive({ t: "ready", timeOrigin: 0 });
  // (the server's project at rev 5: what this screen shows)
  receive({ t: "project", text: serializeProject(project()), rev: 5, base: 1 });
  sent.splice(0);
  const set = (fn: (c: ProjectCore) => ProjectCore): void => {
    current = fn(current);
  };
  const knob = (track: number, value: number) => (c: ProjectCore): ProjectCore => ({ ...c, tracks: c.tracks.map((x, i) => (i === track ? { ...x, chain: setKnob(x.chain, "math", "a", value) } : x)) });
  const edits = () => sent.filter((m): m is Extract<ToEngine, { t: "edit" }> => m.t === "edit");
  const tick = (): void => t.mock.timers.tick(10);
  return { proxy, link, sent, receive, set, knob, edits, tick, remote, said, projects, opened, histories, learned, connection, current: () => current };
}

test("ten setChain calls in one tick are one edit with only the units that changed", (t) => {
  const r = rig(t);
  for (let v = 1; v <= 10; v++) {
    r.set(r.knob(0, v * 100));
    r.proxy.setChain("ta", r.current().tracks[0].chain);
  }
  r.tick();
  const [e] = r.edits();
  assert.equal(r.edits().length, 1);
  assert.equal(e.screen, r.proxy.screen);
  assert.equal(e.units.length, 1);
  assert.deepEqual((e.units[0] as { set: number }).set, 1000);
  r.tick();
  assert.equal(r.edits().length, 1, "nothing changed since: nothing sent");
  assert.equal(r.sent.filter((m) => m.t === "call").length, 0, "no chain goes by a call");
});

test("a call flushes the waiting edit first", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.setChain("ta", r.current().tracks[0].chain);
  r.proxy.load("ta", { math: {} });
  assert.deepEqual(r.sent.map((m) => m.t), ["edit", "call"]);
});

test("setChain with evaluate names the Track in the edit when its chain changed", (t) => {
  const r = rig(t);
  r.set(r.knob(1, 300));
  r.proxy.setChain("tb", r.current().tracks[1].chain, true);
  r.tick();
  assert.deepEqual(r.edits()[0].evaluate, ["tb"]);
});

test("an evaluate of a Track whose chain did not change sends nothing (a reload's redraw made the server plan every Track again, audible)", (t) => {
  const r = rig(t);
  r.proxy.setChain("tb", r.current().tracks[1].chain, true);
  r.tick();
  assert.equal(r.edits().length, 0);
  r.set(r.knob(0, 300));
  r.proxy.setChain("ta", r.current().tracks[0].chain, true);
  r.proxy.setChain("tb", r.current().tracks[1].chain, true);
  r.tick();
  assert.deepEqual(r.edits()[0].evaluate, ["ta"], "only the Track that changed");
});

test("new ports send no edit", (t) => {
  const r = rig(t);
  r.set((c) => ({ ...c, tracks: c.tracks.map((x) => ({ ...x, chain: { ...x.chain, modules: x.chain.modules.map((m) => (m.type !== "midi-out" ? m : { ...m, choices: m.choices!.map((ch) => (ch.id === "device" ? { ...ch, options: [...ch.options, "New port"], value: ch.options.length } : ch)) })) } })) }));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().length, 0);
});

test("a remote unit on a waiting path is not applied; one on another knob is", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  const mine = r.edits()[0];
  const path = mine.units[0].at;
  r.receive({ t: "edited", rev: 6, screen: "other", seq: 1, units: [{ at: path, was: 0, set: 999 }, { at: ["tracks", { k: "tb" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"], was: 0, set: 77 }] });
  assert.equal(r.remote.length, 1);
  assert.deepEqual(r.remote[0].map((u) => u.at[1]), [{ k: "tb" }], "only the unit off this screen's waiting path");
  // the answer to this screen's own edit: the path is the server's again
  r.receive({ t: "edited", rev: 7, screen: r.proxy.screen, seq: mine.seq, units: mine.units });
  r.receive({ t: "edited", rev: 8, screen: "other", seq: 2, units: [{ at: path, was: 300, set: 400 }] });
  assert.equal(r.remote.length, 2);
});

test("a gap in rev asks for the whole project, and the edits after it wait for it", (t) => {
  const r = rig(t);
  r.receive({ t: "edited", rev: 7, screen: "other", seq: 1, units: [] });
  assert.deepEqual(r.sent.map((m) => m.t), ["whole"]);
  r.receive({ t: "edited", rev: 8, screen: "other", seq: 2, units: [{ at: ["name"], was: "P", set: "Q" }] });
  assert.equal(r.remote.length, 0, "nothing applied until the project comes");
  r.receive({ t: "project", text: serializeProject({ name: "Q", settings: {}, strips: [] }), rev: 8, base: 8 });
  assert.equal(r.projects.length, 2);
  r.receive({ t: "edited", rev: 9, screen: "other", seq: 3, units: [] });
  assert.equal(r.sent.filter((m) => m.t === "whole").length, 1, "rev 9 follows 8: no gap");
});

test("a refused edit is said and the whole project asked for", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  const mine = r.edits()[0];
  r.receive({ t: "refused", rev: 5, screen: r.proxy.screen, seq: mine.seq, why: "A › math is not there" });
  assert.deepEqual(r.said, ["A › math is not there"]);
  assert.equal(r.sent.at(-1)?.t, "whole");
  r.receive({ t: "refused", rev: 5, screen: "other", seq: 9, why: "x" });
  assert.equal(r.said.length, 1, "another screen's refusal is not this screen's");
});

test("opening a file sends open with the project", (t) => {
  const r = rig(t);
  r.set((c) => ({ ...c, name: "Opened" }));
  r.proxy.setTracks(r.current().tracks.map((x) => ({ id: x.id, chain: x.chain })));
  const [o] = r.sent.filter((m): m is Extract<ToEngine, { t: "open" }> => m.t === "open");
  assert.ok(o);
  assert.equal(o.project.name, "Opened");
  r.receive({ t: "project", text: serializeProject(o.project), rev: 6, base: 1, screen: r.proxy.screen, seq: o.seq });
  assert.equal(r.projects.length, 1, "the answer to its own open is not shown again");
  r.tick();
  assert.equal(r.edits().length, 0, "what was opened is what was sent");
});

test("a project that comes before ready drops the open the page had waiting", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: ToEngine[] = [];
  const link = { send: (m: ToEngine) => { sent.push(m); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null };
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined, project: () => undefined } as never);
  const p: Project = { name: "Mine", settings: {}, strips: [{ id: "ta", name: "A", chain: chainOf("A") }] };
  proxy.setSource(() => ({ name: p.name, settings: p.settings, tracks: p.strips }));
  proxy.setTracks([{ id: "ta", chain: p.strips[0].chain }]);
  link.onMessage!({ t: "project", text: serializeProject({ ...p, name: "Server's" }), rev: 3, base: 3 });
  link.onMessage!({ t: "ready", timeOrigin: 0 });
  assert.deepEqual(sent.map((m) => m.t), []);
});

// --- final review findings (each failed before its fix)

test("C1: a page that starts with its Tracks kept (the boot) sends open when the host has no project of its own", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: ToEngine[] = [];
  const link = { send: (m: ToEngine) => { sent.push(m); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null };
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined } as never);
  const p: Project = { name: "Mine", settings: {}, strips: [{ id: "ta", name: "A", chain: chainOf("A") }] };
  proxy.setSource(() => ({ name: p.name, settings: p.settings, tracks: p.strips }));
  proxy.setTracks([{ id: "ta", chain: p.strips[0].chain, saves: { math: { x: 1 } }, keep: true }]);
  link.onMessage!({ t: "ready", timeOrigin: 0 });
  t.mock.timers.tick(50);
  assert.deepEqual(sent.map((m) => m.t), ["open"]);
});

test("I1: an open carries the saves the Tracks were given, not what the page kept of the project before", (t) => {
  const r = rig(t);
  r.proxy.setTracks(r.current().tracks.map((x) => ({ id: x.id, chain: x.chain, saves: { fader: { level: x.id === "ta" ? 0.25 : 0.75 } } })));
  const [o] = r.sent.filter((m): m is Extract<ToEngine, { t: "open" }> => m.t === "open");
  assert.deepEqual(o.project.strips.map((s) => s.saves), [{ fader: { level: 0.25 } }, { fader: { level: 0.75 } }]);
});

test("I2: the chain given by setChain is what is sent, also before the page shows it", (t) => {
  const r = rig(t);
  const next = setKnob(r.current().tracks[0].chain, "math", "a", 1234);
  r.proxy.setChain("ta", next);
  r.proxy.load("ta", { math: {} });
  const [e] = r.edits();
  assert.ok(e, "the edit goes before the load");
  assert.deepEqual((e.units[0] as { set: number }).set, 1234);
});

test("I3: another screen's Track move is applied while this screen's knob waits; the knob stays", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  r.receive({ t: "edited", rev: 6, screen: "other", seq: 1, units: [{ at: ["tracks"], order: ["tb", "ta"], was: ["ta", "tb"] }] });
  assert.equal(r.remote.length, 1);
  assert.ok(r.remote[0].some((u) => "order" in u), "the move is applied");
});

test("I3: two screens on different steps of one table keep both", (t) => {
  const r = rig(t);
  const path = ["tracks", { k: "ta" }, "chain", "modules", { k: "math" }, "t"];
  r.set((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, chain: { ...x.chain, modules: x.chain.modules.map((m) => (m.id === "math" ? { ...m, t: [0, 0, 0, 0] } as never : m)) } } : x)) }));
  r.proxy.changed();
  r.tick();
  r.receive({ t: "edited", rev: 6, screen: r.proxy.screen, seq: r.edits()[0].seq, units: r.edits()[0].units });
  r.set((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, chain: { ...x.chain, modules: x.chain.modules.map((m) => (m.id === "math" ? { ...m, t: [5, 0, 0, 0] } as never : m)) } } : x)) }));
  r.proxy.changed();
  r.tick();
  r.receive({ t: "edited", rev: 7, screen: "other", seq: 1, units: [{ at: path, cells: [[0, 0, 9], [2, 0, 7]] }] });
  assert.equal(r.remote.length, 1);
  assert.deepEqual(r.remote[0].map((u) => ("cells" in u ? u.cells : null)), [[[2, 0, 7]]], "only the step this screen does not wait for");
});

test("I4: a change not sent yet goes before another screen's unit on its path is looked at", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  // (within the tick: not sent yet)
  const path = ["tracks", { k: "ta" }, "chain", "modules", { k: "math" }, "knobs", { k: "a" }, "value"];
  r.receive({ t: "edited", rev: 6, screen: "other", seq: 1, units: [{ at: path, was: 0, set: 999 }] });
  assert.equal(r.edits().length, 1, "sent first");
  assert.equal(r.remote.length, 0, "the other screen's unit on its path is not applied");
});

test("I5: while the whole project is asked for, nothing is sent (it would be lost on this screen)", (t) => {
  const r = rig(t);
  r.receive({ t: "edited", rev: 9, screen: "other", seq: 1, units: [] });
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().length, 0);
});

// --- the one history in the host: the page marks its steps and asks the host

test("a flush is a step only if a step was marked", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  r.set(r.knob(0, 400));
  r.proxy.changed(undefined, true);
  r.proxy.changed(undefined, true);
  r.tick();
  assert.deepEqual(r.edits().map((x) => x.quiet), [true, undefined]);
});

test("endStep sends the waiting edit, then stepEnd", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed(undefined, true);
  r.proxy.endStep();
  assert.deepEqual(r.sent.map((m) => m.t), ["edit", "stepEnd"]);
  assert.equal((r.sent[1] as { screen: string }).screen, r.proxy.screen);
});

test("undo sends the waiting edit first, then undo", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed(undefined, true);
  r.proxy.history("undo");
  r.proxy.history("snapshot");
  assert.deepEqual(r.sent.map((m) => m.t), ["edit", "undo", "snapshot"]);
});

test("a history message reaches the page", (t) => {
  const r = rig(t);
  r.receive({ t: "history", canRecall: false, screens: { [r.proxy.screen]: { canUndo: true, canRedo: false } }, done: "undone" });
  assert.deepEqual(r.histories, [{ t: "history", canRecall: false, screens: { [r.proxy.screen]: { canUndo: true, canRedo: false } }, done: "undone" }]);
});

test("a tape command passes step", (t) => {
  const r = rig(t);
  r.proxy.editCommand("ta", "math", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 3 } });
  r.proxy.nodeCommand("ta", "math", { op: "goto", pos: 1 });
  const calls = r.sent.filter((m): m is Extract<ToEngine, { t: "call" }> => m.t === "call");
  assert.deepEqual(calls.map((c) => [c.step, c.screen]), [[true, r.proxy.screen], [undefined, r.proxy.screen]]);
});

test("a quiet change and a step in one tick are two edits (a morph after a turned knob: the page switches its step mode before it writes)", (t) => {
  const r = rig(t);
  r.proxy.stepMode(true);
  // a knob turned: the chain given (setChain), then the page marks it
  r.set(r.knob(0, 300));
  r.proxy.setChain("ta", r.current().tracks[0].chain);
  r.proxy.changed();
  // a scene morph moves a knob of the other Track, silently
  r.proxy.stepMode(false);
  r.set(r.knob(1, 700));
  r.proxy.setChain("tb", r.current().tracks[1].chain);
  r.proxy.changed();
  r.proxy.stepMode(true);
  r.tick();
  const e = r.edits();
  assert.equal(e.length, 2);
  assert.deepEqual(e.map((x) => [(x.units[0].at[1] as { k: string }).k, x.units.length, x.quiet]), [["ta", 1, undefined], ["tb", 1, true]]);
});

test("a value the engine wrote (a Mix landing: the chain given while the mode is off) is a quiet edit, also when the mode is on again before the tick", (t) => {
  const r = rig(t);
  r.proxy.stepMode(true);
  // (as `engineWrite`: the mode off, the chain given at once by `moved`, the mode back on)
  r.proxy.stepMode(false);
  r.set(r.knob(0, 900));
  r.proxy.setChain("ta", r.current().tracks[0].chain);
  r.proxy.stepMode(true);
  r.tick();
  assert.deepEqual(r.edits().map((e) => e.quiet), [true]);
});

// --- files and the rest

test("an edit carries the baseline of the last project taken", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().at(-1)?.base, 1);
  // another screen opened a project
  r.receive({ t: "project", text: serializeProject({ name: "Q", settings: {}, strips: [{ id: "ta", name: "A", chain: chainOf("A") }] }), rev: 9, base: 9 });
  r.set(r.knob(0, 400));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().at(-1)?.base, 9);
});

test("learned for another screen is not this screen's", (t) => {
  const r = rig(t);
  r.receive({ t: "learned", n: 5, screen: "someone else" });
  r.receive({ t: "learned", n: 7, screen: r.proxy.screen });
  r.receive({ t: "learned", n: 9 });
  assert.deepEqual(r.learned, [7, 9]);
});

test("the link lost: what waits is dropped and nothing is sent until the engine is back", (t) => {
  const r = rig(t);
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  r.proxy.editCommand("ta", "math", { op: "own", cmd: { op: "set", lane: 0, at: 1, value: 3 } });
  r.set(r.knob(1, 500));
  r.proxy.changed();
  const before = r.sent.length;
  r.link.onConnection!(false);
  assert.deepEqual(r.connection, [false]);
  assert.equal(r.proxy.connected, false);
  r.tick();
  r.set(r.knob(0, 600));
  r.proxy.changed();
  r.tick();
  r.proxy.history("undo");
  assert.equal(r.sent.length, before, "nothing goes while the link is away");
  // the server is back: its project first, then ready
  r.link.onConnection!(true);
  r.receive({ t: "project", text: serializeProject({ name: "P", settings: {}, strips: [{ id: "ta", name: "A", chain: chainOf("A") }, { id: "tb", name: "B", chain: chainOf("B") }] }), rev: 12, base: 1 });
  r.receive({ t: "ready", timeOrigin: 0 });
  assert.equal(r.projects.length, 2, "the page is given the project that plays");
  assert.equal(r.sent.length, before, "nothing queued offline is sent");
  assert.deepEqual(r.connection, [false, true]);
  assert.equal(r.proxy.connected, true);
  assert.equal(r.proxy.tapesSettled(), true, "no command waits for an answer");
  r.set(r.knob(1, 700));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().length, 2, "a change after it goes");
  assert.equal(r.edits().at(-1)?.units.length, 1, "only what changed since the project came");
});

test("saves are refused at once while the link is lost", async (t) => {
  const r = rig(t);
  r.link.onConnection!(false);
  await assert.rejects(r.proxy.saves("ta"), /connection/);
});

test("an open Monitor is told the engine at once and again when the engine is back after a lost link", (t) => {
  const r = rig(t);
  r.proxy.watch(true);
  const watches = () => r.sent.filter((m): m is Extract<ToEngine, { t: "watch" }> => m.t === "watch");
  assert.deepEqual(watches().map((w) => w.monitor), [true]);
  r.link.onConnection!(false);
  r.link.onConnection!(true);
  r.receive({ t: "ready", timeOrigin: 0 });
  assert.deepEqual(watches().map((w) => w.monitor), [true, true], "the server that came back knows the Monitor is open");
  r.proxy.watch(false);
  assert.deepEqual(watches().map((w) => w.monitor), [true, true, false]);
});

test("each screen its own view: with the engine in the server a fold, hidden inputs, shown outputs or a Track folded send nothing", (t) => {
  const r = rig(t);
  r.proxy.setLocalView(true);
  r.set((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, collapsed: true, chain: { ...x.chain, modules: x.chain.modules.map((m) => ({ ...m, collapsed: true, hideIns: true, showOuts: true })) } } : x)) }));
  r.proxy.changed();
  r.tick();
  assert.equal(r.edits().length, 0);
});

test("each screen its own view: a knob changed after a fold goes alone, at the knob", (t) => {
  const r = rig(t);
  r.proxy.setLocalView(true);
  r.set((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, chain: { ...x.chain, modules: x.chain.modules.map((m) => ({ ...m, collapsed: true })) } } : x)) }));
  r.proxy.changed();
  r.tick();
  r.set(r.knob(0, 300));
  r.proxy.changed();
  r.tick();
  const e = r.edits();
  assert.equal(e.length, 1);
  assert.equal(e[0].units.length, 1);
  assert.deepEqual(e[0].units[0].at.slice(-3), ["knobs", { k: "a" }, "value"]);
});

test("each screen its own view: an Open sends the project with its folds (every screen starts with the file's)", (t) => {
  const r = rig(t);
  r.proxy.setLocalView(true);
  r.set((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, collapsed: true, chain: { ...x.chain, modules: x.chain.modules.map((m) => ({ ...m, collapsed: true })) } } : x)) }));
  r.proxy.setTracks(r.current().tracks.map((s) => ({ id: s.id, chain: s.chain })));
  const open = r.sent.find((m): m is Extract<ToEngine, { t: "open" }> => m.t === "open");
  assert.ok(open, "the open is sent");
  assert.equal(open.project.strips[0].collapsed, true);
  assert.ok(open.project.strips[0].chain.modules.every((m) => m.collapsed));
});

test("each screen its own view: a fold the host sends back (an undo, a recall) is not in what the screen compares, its next edit is its knob alone", (t) => {
  const r = rig(t);
  r.proxy.setLocalView(true);
  r.receive({ t: "edited", rev: 6, screen: "", seq: 0, units: [{ at: ["tracks", { k: "ta" }, "chain", "modules", { k: "math" }, "collapsed"], set: true }] });
  r.set(r.knob(1, 300));
  r.proxy.changed();
  r.tick();
  const e = r.edits();
  assert.equal(e.length, 1);
  assert.equal(e[0].units.length, 1, JSON.stringify(e[0].units));
  assert.deepEqual(e[0].units[0].at.slice(-3), ["knobs", { k: "a" }, "value"]);
});

test("each screen its own view: a project is opened when its base moved, not when the server came back after a restart", (t) => {
  const r = rig(t);
  r.receive({ t: "project", text: r.projects[0], rev: 9, base: 9 });
  assert.equal(r.opened.at(-1), true, "another screen opened a project");
  r.link.onConnection!(false);
  r.link.onConnection!(true);
  r.receive({ t: "project", text: r.projects[0], rev: 1, base: 1 });
  r.receive({ t: "ready", timeOrigin: 0 });
  assert.equal(r.opened.at(-1), false, "the server restarted plays the project it had: this screen keeps its view");
});

test("a page that goes away leaves an engine on the server alone (a reload ended its notes and reset every MIDI out, audible); an engine in a frame ends its notes", (t) => {
  const r = rig(t);
  r.proxy.setServer(true);
  r.proxy.pageGoes();
  assert.equal(r.sent.filter((m) => m.t === "call").length, 0, "nothing goes to the server");
  r.proxy.setServer(false);
  r.proxy.pageGoes();
  assert.deepEqual(r.sent.filter((m) => m.t === "call").map((m) => (m as { m: string }).m), ["releaseNotes"]);
});

test("a proxy uses the screen id it is given (the tab's, kept across reloads)", () => {
  const link = { send: () => undefined, close: () => undefined, onMessage: null, onConnection: null };
  assert.equal(new EngineProxy(link as never, {} as never, "tab-1234").screen, "tab-1234");
  assert.ok(new EngineProxy(link as never, {} as never).screen.length > 0, "none given: one of its own");
});
