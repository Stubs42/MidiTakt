// Stage 2a, Review Focus 1: a module's output list is reused (two lists that take turns); the page, which is sent only what changed against what it was sent last, must still see
// every new value. The host keeps what it sent, so what it sends must be copies.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { EngineProxy } from "../../src/web/engineproxy.ts";
import { STATE_MS, startEngineHost } from "../../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../../src/engine/protocol.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { noteOf } from "../../src/platform/signal.ts";
import { fakePage } from "./pagekit.ts";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let clock = 0;
  const toEngine: ToEngine[] = [];
  const toPage: FromEngine[] = [];
  const link = { send: (m: ToEngine) => { toEngine.push(m); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null };
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null as ((b: Uint8Array, ts: number, port: string) => void) | null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { toPage.push(m); }, now: () => clock, timeOrigin: 0, every: () => () => undefined });
  t.after(() => host.stop());
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined, settled: () => undefined, sent: () => undefined, incoming: () => undefined, received: () => undefined, clock: () => undefined } as never);
  fakePage(proxy);
  const pump = (): void => {
    for (let k = 0; k < 10 && (toEngine.length || toPage.length); k++) {
      for (const m of toEngine.splice(0)) host.receive(JSON.parse(JSON.stringify(m)));
      for (const m of toPage.splice(0)) link.onMessage?.(JSON.parse(JSON.stringify(m)));
    }
  };
  const run = (ms: number): void => {
    for (let k = 0; k < ms; k++) {
      clock++;
      t.mock.timers.tick(1);
    }
  };
  let chain = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "transposer", 1), "midi-out", 2);
  chain = setKnob(chain, "transposer", "steps", 2);
  chain = { ...chain, modules: chain.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  proxy.setTracks([{ id: "T", chain } as never]);
  pump();
  run(STATE_MS * 2);
  pump();
  const key = (n: number): void => io.onMessage!(new Uint8Array([0x90, n, 100]), clock, "KEYS");
  const shown = (): number[] | undefined => proxy.liveContext("T").stream!.read(handleOf("transposer.pitch"))?.map(noteOf);
  return { key, run, pump, shown };
}

test("the page sees each new value of a reused output list, also when the same list is out again at the next state", (t) => {
  const r = rig(t);
  r.key(60);
  r.run(STATE_MS);
  r.pump();
  assert.deepEqual(r.shown(), [62]);
  // two evaluations between two states: the list of the first state is the one written again
  r.key(64);
  r.key(67);
  r.run(STATE_MS);
  r.pump();
  assert.deepEqual(r.shown(), [69]);
});
