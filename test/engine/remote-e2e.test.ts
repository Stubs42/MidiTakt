// Remote devices, end to end: the host of the server and two screens (RemoteMidi with fake local MIDI), linked by functions as the relay links them.
// A keyboard on screen B plays a synth on screen A through the patch.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { RemoteMidi } from "../../src/web/remotemidi.ts";
import type { LocalMidi } from "../../src/web/remotemidi.ts";

function storage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

function room(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  let now = 5000;
  const ticks: (() => void)[] = [];
  const io = {
    connected: true, error: "",
    inputs: () => [], outputs: () => [],
    connect: async () => null, recheck() {}, onPorts: null as (() => void) | null,
    onMessage: null as ((b: Uint8Array, ts: number, port: string) => void) | null,
    sendTo: () => true,
  };
  const screens = new Map<string, RemoteMidi>();
  const host = startEngineHost({
    io, remotes: true, now: () => now, timeOrigin: 0, every: (fn) => { ticks.push(fn); return () => undefined; },
    post: (m: FromEngine, to?: string) => {
      const copy = JSON.parse(JSON.stringify(m)) as FromEngine;
      if (copy.t !== "remote-out" && copy.t !== "clock-pong") return;
      for (const [id, s] of screens) if (to === undefined || to === id) s.heard(copy);
    },
  });
  t.after(() => host.stop());
  const toHost = (m: ToEngine, from: string): void => {
    host.receive(JSON.parse(JSON.stringify(m)), from);
    for (const f of ticks) f();
  };
  /** a screen with local MIDI ports; its clock runs `skew` ms behind the server's */
  const screen = (id: string, inputs: string[], outputs: string[], skew: number) => {
    const played: { output: string; bytes: number[]; at?: number }[] = [];
    const midi: LocalMidi = { inputs: () => inputs, outputs: () => outputs, send: (output, bytes, at) => void played.push({ output, bytes: [...bytes], ...(at !== undefined ? { at } : {}) }), onMessage: null };
    const r = new RemoteMidi({ send: (m) => toHost(m, id), now: () => now - skew, screen: id, storage: storage(), midi });
    screens.set(id, r);
    return { r, midi, played };
  };
  return { host, toHost, screen, ticks, setNow: (ms: number) => void (now = ms), now: () => now };
}

test("a keyboard on screen B plays a synth on screen A through the patch", (t) => {
  const x = room(t);
  const c = addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "midi-out", 1);
  const chain = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "Keys B" } : m.type === "midi-out" ? { ...m, device: "Synth A" } : m)) };
  x.host.receive({ t: "open", screen: "a", seq: 1, project: { name: "Room", settings: { remotes: ["Keys B", "Synth A"] }, strips: [{ id: "T", name: "T", chain }] } });
  for (const f of x.ticks) f();

  const a = x.screen("a", [], ["JD-Xi"], 300);
  const b = x.screen("b", ["KeyStep"], [], -200);
  a.r.connect("Synth A", { output: "JD-Xi", latency: 15 });
  b.r.connect("Keys B", { input: "KeyStep" });
  a.r.hello();
  b.r.hello();

  // (B's clock is 200 ms ahead of the server's: the note comes in at the server's time)
  b.midi.onMessage!("KeyStep", [0x90, 60, 100], x.now() + 200);
  const on = a.played.filter((p) => p.bytes[0] === 0x90);
  assert.equal(on.length, 1, "the note is played on A's synth");
  assert.equal(on[0].output, "JD-Xi");
  assert.deepEqual(on[0].bytes, [0x90, 60, 100]);
  // (A's clock is 300 ms behind: the note is played at A's time of it + A's latency)
  assert.equal(on[0].at ?? x.now() - 300, x.now() - 300 + 15);
  assert.equal(b.played.length, 0, "nothing on B");

  // A goes: what it played ends on its synth
  a.played.length = 0;
  a.r.release();
  assert.ok(a.played.some((p) => p.output === "JD-Xi" && (p.bytes[0] & 0xf0) === 0x80 && p.bytes[1] === 60), `a note-off on JD-Xi: ${JSON.stringify(a.played)}`);
});
