// Two screens on one engine host (small edits, task 6): what one changes shows on the other; two people on two knobs of one module keep both; an edit into a module
// another screen removed is refused and that screen takes the host's project; a Track imported on one is the same Track on the other; a drag is about one number per tick.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import { EngineProxy } from "../../src/web/engineproxy.ts";
import { apply, comparable } from "../../src/engine/units.ts";
import type { ProjectCore, Unit } from "../../src/engine/units.ts";
import { parseProject } from "../../src/ui/project.ts";
import type { Project } from "../../src/ui/project.ts";
import { addModule, emptyChain, removeModule, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";

/** (through JSON, as the wire has it: a key whose value is undefined is not there) */
const wire = (c: ProjectCore): ProjectCore => JSON.parse(JSON.stringify(comparable(c)));
const coreOf = (p: Project): ProjectCore => ({ name: p.name, settings: p.settings, ...(p.scenes ? { scenes: p.scenes } : {}), tracks: p.strips.map(({ saves: _s, ...t }) => t) });
const chainOf = (track: string): Chain => ({ ...addModule(addModule(emptyChain(), "math", 0), "math", 1), track });

/** One screen: a proxy, the project it shows (changed by hand, by another screen's units, by the host's whole project), what it was told. */
function screen(host: ReturnType<typeof startEngineHost>, toHost: { from: EngineProxy; msg: ToEngine }[]) {
  let core: ProjectCore = { name: "Test", settings: {}, tracks: [] };
  const said: string[] = [];
  /** the screen's connection is away: nothing reaches it, nothing it sends reaches the host */
  const state = { away: false };
  const link = { send: (m: ToEngine) => { if (!state.away) toHost.push({ from: proxy, msg: JSON.parse(JSON.stringify(m)) }); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null, onConnection: null as ((up: boolean) => void) | null };
  const proxy: EngineProxy = new EngineProxy(link, {
    shown: () => undefined, ready: () => undefined, settled: () => undefined,
    project: (text: string) => {
      const p = parseProject(text);
      if (typeof p !== "string") core = coreOf(p);
    },
    remote: (units: Unit[]) => {
      const r = apply(core, units);
      if ("value" in r) core = r.value;
    },
    refused: (why: string) => { said.push(why); },
  } as never);
  proxy.setSource(() => core);
  link.onMessage!({ t: "ready", timeOrigin: 0 });
  /** a change by hand: the page's project, and what it tells the engine */
  const change = (fn: (c: ProjectCore) => ProjectCore): void => {
    core = fn(core);
    proxy.changed();
  };
  return { proxy, link, said, change, core: () => core, host, state };
}

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const posted: FromEngine[] = [];
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { posted.push(JSON.parse(JSON.stringify(m))); }, now: () => 0, timeOrigin: 0, every: () => () => undefined });
  t.after(() => host.stop());
  const toHost: { from: EngineProxy; msg: ToEngine }[] = [];
  const a = screen(host, toHost);
  const b = screen(host, toHost);
  const screens = [a, b];
  /** the messages both ways until none is on its way (as the server: `whole` is answered to the asker alone, the rest goes to every screen) */
  const pump = (): void => {
    for (let k = 0; k < 20 && (toHost.length || posted.length); k++) {
      for (const { from, msg } of toHost.splice(0)) {
        if (msg.t === "whole") {
          const s = screens.find((x) => x.proxy === from)!;
          s.link.onMessage!({ t: "project", text: host.projectText() ?? "", rev: host.rev(), base: host.base() });
        } else host.receive(msg);
      }
      for (const m of posted.splice(0)) for (const s of screens) if (!s.state.away) s.link.onMessage!(JSON.parse(JSON.stringify(m)));
    }
  };
  // screen A opens a project of two Tracks; B is shown it
  a.change((c) => ({ ...c, tracks: [{ id: "ta", name: "A", chain: chainOf("A") }, { id: "tb", name: "B", chain: chainOf("B") }] }));
  a.proxy.setTracks([{ id: "ta", chain: chainOf("A") }, { id: "tb", chain: chainOf("B") }]);
  pump();
  const tick = (): void => {
    t.mock.timers.tick(10);
    pump();
  };
  const hostCore = (): ProjectCore => wire(coreOf(parseProject(host.projectText() ?? "") as Project));
  return { a, b, pump, tick, hostCore, host };
}

const knob = (track: number, module: number, value: number) => (c: ProjectCore): ProjectCore => ({ ...c, tracks: c.tracks.map((x, i) => (i === track ? { ...x, chain: setKnob(x.chain, x.chain.modules[module].id, "a", value) } : x)) });
const knobOf = (c: ProjectCore, track: number, module: number): number => c.tracks[track].chain.modules[module].knobs.find((k) => k.id === "a")!.value;

test("a knob turned on screen A shows on screen B", (t) => {
  const r = rig(t);
  assert.deepEqual(wire(r.b.core()), r.hostCore(), "B shows the project A opened");
  r.a.change(knob(1, 0, 3000));
  r.tick();
  assert.equal(knobOf(r.b.core(), 1, 0), 3000);
  assert.deepEqual(wire(r.a.core()), r.hostCore());
  assert.deepEqual(wire(r.b.core()), r.hostCore());
});

test("two screens on two knobs of one module keep both", (t) => {
  const r = rig(t);
  r.a.change(knob(0, 0, 1111));
  r.b.change(knob(0, 1, 2222));
  // (both sent before either hears of the other)
  t.mock.timers.tick(10);
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) {
    assert.equal(knobOf(c, 0, 0), 1111);
    assert.equal(knobOf(c, 0, 1), 2222);
  }
});

test("screen A edits a module screen B removed: refused, A takes the host's project, both agree", (t) => {
  const r = rig(t);
  const gone = r.a.core().tracks[0].chain.modules[1].id;
  r.b.change((c) => ({ ...c, tracks: c.tracks.map((x, i) => (i === 0 ? { ...x, chain: removeModule(x.chain, gone) } : x)) }));
  r.a.change(knob(0, 1, 500));
  t.mock.timers.tick(10);
  r.pump();
  assert.equal(r.a.said.length, 1, "A is told why");
  assert.match(r.a.said[0], /not there/);
  assert.deepEqual(wire(r.a.core()), r.hostCore());
  assert.deepEqual(wire(r.b.core()), r.hostCore());
  assert.equal(r.hostCore().tracks[0].chain.modules.length, 1);
});

test("a Track imported on A gets the same id and content on B", (t) => {
  const r = rig(t);
  const chain = setKnob(chainOf("Imported"), "math", "a", 4242);
  const saves = { math: {} };
  r.a.change((c) => ({ ...c, tracks: [...c.tracks, { id: "imp001", name: "Imported", chain }] }));
  r.a.proxy.addTrack({ id: "imp001", chain, saves }, 2);
  r.tick();
  const there = r.b.core().tracks.find((x) => x.id === "imp001");
  assert.ok(there, "B has the Track by its id");
  assert.equal(knobOf(r.b.core(), 2, 0), 4242);
  assert.deepEqual(wire(r.b.core()), r.hostCore());
});

test("a drag of one knob sends about one number per tick", (t) => {
  const r = rig(t);
  const before = r.a.proxy as unknown as { link: { send: (m: ToEngine) => void } };
  const sent: string[] = [];
  const send = before.link.send.bind(before.link);
  before.link.send = (m: ToEngine) => { sent.push(JSON.stringify(m)); send(m); };
  for (let k = 0; k < 20; k++) {
    r.a.change(knob(0, 0, 100 + k));
    if (k % 2 === 1) r.tick();
  }
  const edits = sent.filter((x) => x.includes('"t":"edit"'));
  assert.equal(edits.length, 10);
  for (const e of edits) {
    assert.equal((JSON.parse(e) as { units: unknown[] }).units.length, 1);
    assert.ok(e.length < 300, `${e.length} bytes`);
  }
  assert.equal(knobOf(r.b.core(), 0, 0), 119);
});

// --- the one history: undo on any screen takes back the last step, whoever made it, and every screen shows it

/** both screens make steps; a step closes after the host's quiet time */
function stepping(r: ReturnType<typeof rig>, t: TestContext) {
  r.a.proxy.stepMode(true);
  r.b.proxy.stepMode(true);
  return (): void => {
    t.mock.timers.tick(350);
    r.pump();
  };
}

test("undo on B leaves A's knob; undo on A takes it back on both screens (undo of one's own)", (t) => {
  const r = rig(t);
  const quiet = stepping(r, t);
  const before = knobOf(r.a.core(), 0, 0);
  r.a.change(knob(0, 0, 3000));
  r.tick();
  quiet();
  r.b.proxy.history("undo");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) assert.equal(knobOf(c, 0, 0), 3000, "B has no step of its own");
  r.a.proxy.history("undo");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) assert.equal(knobOf(c, 0, 0), before);
});

test("A undoes its knob while B drags another", (t) => {
  const r = rig(t);
  const quiet = stepping(r, t);
  const before = knobOf(r.a.core(), 0, 0);
  r.a.change(knob(0, 0, 3000));
  r.tick();
  quiet();
  // B drags the knob of the other Track: its edit is on its way when A's undo comes
  r.b.change(knob(1, 0, 5000));
  t.mock.timers.tick(10);
  r.a.proxy.history("undo");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) {
    assert.equal(knobOf(c, 0, 0), before, "the undone value on every screen");
    assert.equal(knobOf(c, 1, 0), 5000, "B's drag stays");
  }
});

test("redo on A after A's undo, on both screens", (t) => {
  const r = rig(t);
  const quiet = stepping(r, t);
  r.a.change(knob(0, 0, 3000));
  r.tick();
  quiet();
  r.a.proxy.history("undo");
  r.pump();
  r.a.proxy.history("redo");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) assert.equal(knobOf(c, 0, 0), 3000);
});

test("a recall on A shows on B; B's steps after the snapshot are gone", (t) => {
  const r = rig(t);
  const quiet = stepping(r, t);
  const before = knobOf(r.a.core(), 0, 0);
  r.a.proxy.history("snapshot");
  r.pump();
  r.b.change(knob(0, 0, 3000));
  r.b.change((c) => ({ ...c, tracks: c.tracks.filter((x) => x.id !== "tb") }));
  r.tick();
  quiet();
  r.a.proxy.history("recall");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) {
    assert.equal(knobOf(c, 0, 0), before);
    assert.deepEqual(c.tracks.map((x) => x.id), ["ta", "tb"]);
  }
  r.b.proxy.history("undo");
  r.pump();
  for (const c of [r.a.core(), r.b.core(), r.hostCore()]) {
    assert.equal(knobOf(c, 0, 0), before, "nothing of after the snapshot comes back");
    assert.deepEqual(c.tracks.map((x) => x.id), ["ta", "tb"]);
  }
});

// --- files and the rest

test("B's edit made before A's open is refused; B shows A's project", (t) => {
  const r = rig(t);
  // A opens another project whose first Track has the same id (old files: id = name)
  const other = [{ id: "ta", name: "A", chain: setKnob(chainOf("A"), "math", "a", 4444) }];
  r.a.change((c) => ({ ...c, name: "Other", tracks: other }));
  r.a.proxy.setTracks(other.map((x) => ({ id: x.id, chain: x.chain })));
  // B turns a knob of "ta" before it hears of the open
  r.b.change(knob(0, 0, 1234));
  t.mock.timers.tick(10);
  r.pump();
  assert.equal(r.b.said.length, 1, "B is told");
  assert.equal(knobOf(r.hostCore(), 0, 0), 4444, "B's knob did not land in A's project");
  assert.deepEqual(wire(r.b.core()), r.hostCore());
  assert.deepEqual(wire(r.a.core()), r.hostCore());
});

test("a screen away while the other edits gets the project as it is when it comes back, and sends nothing it had", (t) => {
  const r = rig(t);
  r.b.change(knob(1, 0, 999));
  r.b.state.away = true;
  r.b.link.onConnection!(false);
  t.mock.timers.tick(10);
  r.a.change(knob(0, 0, 3000));
  r.tick();
  // B comes back: the server sends it the project first, then ready
  r.b.state.away = false;
  r.b.link.onConnection!(true);
  r.b.link.onMessage!({ t: "project", text: r.host.projectText() ?? "", rev: r.host.rev(), base: r.host.base() });
  r.b.link.onMessage!({ t: "ready", timeOrigin: 0 });
  r.tick();
  assert.equal(knobOf(r.hostCore(), 1, 0), knobOf(r.a.core(), 1, 0), "B's change from before is not sent");
  assert.notEqual(knobOf(r.hostCore(), 1, 0), 999);
  assert.deepEqual(wire(r.b.core()), r.hostCore(), "B shows the project that plays");
  r.b.change(knob(1, 1, 77));
  r.tick();
  assert.equal(knobOf(r.hostCore(), 1, 1), 77, "and its edits go again");
});
