// Remote devices: the page's core. A screen's connections are kept in its browser; the clock offset comes from pings; what goes out is played at its time + the
// screen's latency; what comes in goes to the server with the engine's time; the notes a screen played end when it lets go.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RemoteMidi } from "../src/web/remotemidi.ts";
import type { LocalMidi } from "../src/web/remotemidi.ts";
import type { FromEngine, ToEngine } from "../src/engine/protocol.ts";

function storage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

function rig(o: { store?: ReturnType<typeof storage>; skew?: number } = {}) {
  let local = 10_000;
  const skew = o.skew ?? 0;
  const sent: ToEngine[] = [];
  const played: { output: string; bytes: number[]; at?: number }[] = [];
  const midi: LocalMidi = { inputs: () => ["KeyStep"], outputs: () => ["JD-Xi", "Other"], send: (output, bytes, at) => void played.push({ output, bytes: [...bytes], ...(at !== undefined ? { at } : {}) }), onMessage: null };
  const store = o.store ?? storage();
  const r = new RemoteMidi({ send: (m) => sent.push(m), now: () => local, screen: "a", storage: store, midi });
  /** a pong for the ping sent at `sentAt`, answered after `rtt` (the engine's clock = local + skew) */
  const pong = (sentAt: number, rtt: number): void => {
    local = sentAt + rtt;
    r.heard({ t: "clock-pong", sent: sentAt, at: sentAt + rtt / 2 + skew } as FromEngine);
  };
  return { r, sent, played, midi, store, pong, setLocal: (ms: number) => void (local = ms), local: () => local };
}

test("a connection is kept in the browser and read back", () => {
  const a = rig();
  a.r.connect("Synth", { output: "JD-Xi", latency: 15 });
  a.r.connect("Keys", { input: "KeyStep" });
  const b = rig({ store: a.store });
  assert.deepEqual(b.r.connections(), { Synth: { output: "JD-Xi", latency: 15 }, Keys: { input: "KeyStep", latency: 10 } });
});

test("the offset comes from the pong with the smallest round trip; out is played at its time + the latency", () => {
  const x = rig({ skew: 500 });
  x.r.connect("Synth", { output: "JD-Xi" });
  x.pong(10_000, 30);
  x.pong(10_100, 4);
  // (a pong with a long round trip whose middle is off: not taken)
  x.setLocal(10_200);
  x.r.heard({ t: "clock-pong", sent: 10_180, at: 10_180 + 10 + 500 + 9 } as FromEngine);
  x.setLocal(11_000);
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: 11_000 + 500 } as FromEngine);
  assert.deepEqual(x.played, [{ output: "JD-Xi", bytes: [0x90, 60, 100], at: 11_010 }]);
});

test("a message whose time has passed goes at once; one for a remote device not played here is not played", () => {
  const x = rig();
  x.r.connect("Synth", { output: "JD-Xi", latency: 0 });
  x.pong(10_000, 2);
  x.setLocal(12_000);
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: 11_000 } as FromEngine);
  x.r.heard({ t: "remote-out", name: "Other", bytes: [0x90, 61, 100], at: 12_000 } as FromEngine);
  assert.deepEqual(x.played, [{ output: "JD-Xi", bytes: [0x90, 60, 100] }]);
});

test("a screen's clock seconds apart: the pings decide", () => {
  const x = rig({ skew: -5000 });
  x.r.connect("Synth", { output: "JD-Xi" });
  x.pong(10_000, 2);
  x.setLocal(20_000);
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: 15_000 + 5 } as FromEngine);
  assert.equal(x.played[0].at, 20_015);
});

test("what comes in from a local input goes to the server with the engine's time", () => {
  const x = rig({ skew: 300 });
  x.r.connect("Keys", { input: "KeyStep" });
  x.pong(10_000, 2);
  x.midi.onMessage!("KeyStep", [0x90, 60, 100], 10_100);
  assert.deepEqual(x.sent.filter((m) => m.t === "remote-in"), [{ t: "remote-in", screen: "a", name: "Keys", bytes: [0x90, 60, 100], at: 10_400 }]);
});

test("release ends the notes that are on, and sustain on their channels", () => {
  const x = rig();
  x.r.connect("Synth", { output: "JD-Xi", latency: 0 });
  for (const b of [[0x90, 60, 100], [0x91, 62, 100], [0x80, 60, 0]]) x.r.heard({ t: "remote-out", name: "Synth", bytes: b, at: 0 } as FromEngine);
  x.played.length = 0;
  x.r.release();
  assert.deepEqual(x.played.map((p) => p.bytes), [[0x81, 62, 0], [0xb1, 64, 0]]);
  x.played.length = 0;
  x.r.release();
  assert.deepEqual(x.played, [], "nothing on any more");
});

test("disconnecting an output ends its notes and tells the server", () => {
  const x = rig();
  x.r.connect("Synth", { output: "JD-Xi", latency: 0 });
  assert.deepEqual(x.sent.at(-1), { t: "remote-plays", screen: "a", names: ["Synth"] });
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: 0 } as FromEngine);
  x.played.length = 0;
  x.r.connect("Synth", { output: null });
  assert.deepEqual(x.played.map((p) => [p.output, p.bytes]), [["JD-Xi", [0x80, 60, 0]], ["JD-Xi", [0xb0, 64, 0]]]);
  assert.deepEqual(x.sent.at(-1), { t: "remote-plays", screen: "a", names: [] });
});

test("SysEx is dropped both ways; hello pings and says what it plays", () => {
  const x = rig();
  x.r.connect("Synth", { output: "JD-Xi" });
  x.r.connect("Keys", { input: "KeyStep" });
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0xf0, 1, 0xf7], at: 0 } as FromEngine);
  x.midi.onMessage!("KeyStep", [0xf0, 1, 0xf7], 0);
  assert.equal(x.played.length, 0);
  assert.equal(x.sent.filter((m) => m.t === "remote-in").length, 0);
  x.sent.length = 0;
  x.r.hello();
  assert.deepEqual(x.sent.map((m) => m.t), ["clock-ping", "clock-ping", "clock-ping", "remote-plays"]);
});

test("the release comes after what is still scheduled on that output", () => {
  const x = rig();
  x.r.connect("Synth", { output: "JD-Xi", latency: 200 });
  x.pong(10_000, 2);
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: x.local() } as FromEngine);
  x.r.release();
  const off = x.played.find((p) => p.bytes[0] === 0x80)!;
  assert.equal(off.at, x.local() + 200);
});

test("hello forgets the clock answers of before (a server that started again has another clock)", () => {
  const x = rig({ skew: 3_600_000 });
  x.r.connect("Synth", { output: "JD-Xi", latency: 0 });
  x.pong(10_000, 1);
  x.r.hello();
  x.setLocal(10_100);
  x.r.heard({ t: "clock-pong", sent: 10_090, at: 10_095 } as FromEngine);
  x.setLocal(11_000);
  x.r.heard({ t: "remote-out", name: "Synth", bytes: [0x90, 60, 100], at: 11_005 } as FromEngine);
  assert.deepEqual(x.played, [{ output: "JD-Xi", bytes: [0x90, 60, 100], at: 11_005 }]);
});
