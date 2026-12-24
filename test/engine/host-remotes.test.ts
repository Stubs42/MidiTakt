// Remote devices: the project's remote devices are ports of the host (server mode); a send to one goes to the screens that play it, what a screen feeds in comes in
// as from that port. The engine does not know them.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";
import { remoteNameProblem, remoteNames, withRemotes } from "../../src/engine/remotes.ts";
import { parseProject, serializeProject } from "../../src/ui/project.ts";

const NOTE = [0x90, 60, 100];

function rig(t: TestContext, remotes: string[]) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const posted: { m: FromEngine; to: unknown }[] = [];
  const out: { port: string; bytes: number[] }[] = [];
  const io = {
    connected: true, error: "",
    inputs: () => [{ id: "in", name: "In" }],
    outputs: () => [{ id: "out", name: "Out" }],
    connect: async () => null, recheck() {}, onPorts: null as (() => void) | null,
    onMessage: null as ((b: Uint8Array, ts: number, port: string) => void) | null,
    sendTo: (port: string, bytes: number[]) => { out.push({ port, bytes: [...bytes] }); return true; },
  };
  let now = 1000;
  const ticks: (() => void)[] = [];
  const host = startEngineHost({ io, remotes: true, post: (m, to) => posted.push({ m: JSON.parse(JSON.stringify(m)), to }), now: () => now, timeOrigin: 0, every: (fn) => { ticks.push(fn); return () => undefined; } });
  t.after(() => host.stop());
  const send = (m: ToEngine, from: string): void => {
    host.receive(JSON.parse(JSON.stringify(m)), from);
    for (const f of ticks) f();
  };
  /** a Track that takes what comes in at `from` and sends it out at `to` */
  const thru = (id: string, from: string, to: string): Chain => {
    const c = addModule(addModule({ ...emptyChain(), track: id }, "midi-in", 0), "midi-out", 1);
    return { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: from } : m.type === "midi-out" ? { ...m, device: to } : m)) };
  };
  const open = (tracks: { id: string; chain: Chain }[]): void => {
    host.receive({ t: "open", screen: "test", seq: 1, project: { name: "Test", settings: { remotes }, strips: tracks.map((x) => ({ id: x.id, name: x.id, chain: x.chain })) } });
    for (const f of ticks) f();
  };
  const ports = () => posted.filter((p): p is { m: Extract<FromEngine, { t: "ports" }>; to: unknown } => p.m.t === "ports").at(-1)!.m;
  const of = <K extends FromEngine["t"]>(k: K) => posted.filter((p) => p.m.t === k) as { m: Extract<FromEngine, { t: K }>; to: unknown }[];
  return { io, host, posted, out, send, open, thru, ports, of, setNow: (ms: number) => void (now = ms), ticks };
}

test("the ports list the remote devices of the project, both directions", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([]);
  assert.deepEqual(r.ports().inputs.map((p) => p.name), ["In", "Keys"]);
  assert.deepEqual(r.ports().outputs.map((p) => p.name), ["Out", "Keys"]);
});

test("a note to a remote device goes to the screens that play it, with its time", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([{ id: "T", chain: r.thru("T", "In", "Keys") }]);
  r.send({ t: "remote-plays", screen: "a", names: ["Keys"] }, "a");
  r.send({ t: "remote-plays", screen: "b", names: ["Keys"] }, "b");
  r.send({ t: "remote-plays", screen: "c", names: [] }, "c");
  r.setNow(1234);
  r.io.onMessage!(Uint8Array.from(NOTE), 1234, "In");
  const outs = r.of("remote-out");
  assert.deepEqual(outs.map((o) => o.to).sort(), ["a", "b"]);
  for (const o of outs) assert.deepEqual([o.m.name, o.m.bytes, o.m.at], ["Keys", NOTE, 1234]);
  assert.equal(r.out.filter((o) => o.port === "Keys").length, 0, "not to a real port");
});

test("what a screen feeds in comes in as from that port", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([{ id: "T", chain: r.thru("T", "Keys", "Out") }]);
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: NOTE, at: 1000 }, "b");
  assert.deepEqual(r.out.filter((o) => o.port === "Out").map((o) => o.bytes), [NOTE]);
});

test("SysEx is dropped both ways", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([{ id: "T", chain: r.thru("T", "Keys", "Out") }]);
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: [0xf0, 1, 2, 0xf7], at: 1000 }, "b");
  assert.equal(r.out.length, 0);
  const sent: unknown[] = [];
  const io = withRemotes(r.io, () => ["Keys"], (name, bytes) => sent.push([name, bytes]));
  assert.equal(io.sendTo("Keys", [0xf0, 1, 0xf7]), true);
  io.sendTo("Keys", NOTE);
  assert.deepEqual(sent, [["Keys", NOTE]]);
});

test("a ping is answered to the asker with the engine's time", (t) => {
  const r = rig(t, []);
  r.open([]);
  r.setNow(777);
  r.send({ t: "clock-ping", screen: "a", sent: 5 }, "a");
  assert.deepEqual(r.of("clock-pong").map((p) => [p.m, p.to]), [[{ t: "clock-pong", sent: 5, at: 777 }, "a"]]);
});

test("a remote device added by an edit appears in the ports; a server port of that name is not doubled", (t) => {
  const r = rig(t, []);
  r.open([]);
  r.send({ t: "edit", screen: "a", seq: 2, units: [{ at: ["settings", "remotes"], set: ["Synth"] }] }, "a");
  assert.deepEqual(r.ports().outputs.map((p) => p.name), ["Out", "Synth"]);
  assert.deepEqual(remoteNames({ remotes: ["Out", "Keys"] }, ["Out", "In"]), ["Keys"]);
});

test("the name of a new remote device", () => {
  assert.equal(remoteNameProblem(" ", ["Out"], ["Keys"]), "a remote device needs a name");
  assert.equal(remoteNameProblem("Out", ["Out"], ["Keys"]), "a port of the server has this name");
  assert.equal(remoteNameProblem("Keys", ["Out"], ["Keys"]), "there is a remote device of this name");
  assert.equal(remoteNameProblem("Synth", ["Out"], ["Keys"]), null);
});

test("a project keeps its remote devices in its file", () => {
  const p = parseProject(serializeProject({ name: "P", strips: [], settings: { remotes: ["Keys", "Keys", "", 3 as unknown as string, "Synth"] } }));
  assert.ok(typeof p !== "string");
  assert.deepEqual(p.settings, { remotes: ["Keys", "Synth"] });
});

test("a screen that went is forgotten: nothing more is sent to it", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([{ id: "T", chain: r.thru("T", "In", "Keys") }]);
  r.send({ t: "remote-plays", screen: "a", names: ["Keys"] }, "a");
  r.send({ t: "remote-plays", screen: "b", names: ["Keys"] }, "b");
  r.host.gone("b");
  r.io.onMessage!(Uint8Array.from(NOTE), 1000, "In");
  assert.deepEqual(r.of("remote-out").map((o) => o.to), ["a"]);
});

test("the keys a screen held when it went are let go (note-offs, sustain off)", (t) => {
  const r = rig(t, ["Keys"]);
  r.open([{ id: "T", chain: r.thru("T", "Keys", "Out") }]);
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: [0x90, 60, 100], at: 1000 }, "b");
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: [0x90, 64, 100], at: 1000 }, "b");
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: [0x80, 64, 0], at: 1000 }, "b");
  r.send({ t: "remote-in", screen: "b", name: "Keys", bytes: [0xb0, 64, 127], at: 1000 }, "b");
  r.out.splice(0);
  r.host.gone("b");
  for (const f of r.ticks) f();
  const bytes = r.out.filter((o) => o.port === "Out").map((o) => o.bytes);
  assert.ok(bytes.some((b) => (b[0] & 0xf0) === 0x80 && b[1] === 60) || bytes.some((b) => (b[0] & 0xf0) === 0x90 && b[1] === 60 && b[2] === 0), `note-off 60: ${JSON.stringify(bytes)}`);
  assert.ok(!bytes.some((b) => b[1] === 64 && (b[0] & 0xf0) !== 0xb0), "64 was let go already");
  assert.ok(bytes.some((b) => b[0] === 0xb0 && b[1] === 64 && b[2] === 0), `sustain off: ${JSON.stringify(bytes)}`);
});
