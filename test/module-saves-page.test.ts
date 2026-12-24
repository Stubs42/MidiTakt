// Module saves (part 4): the page asks the engine what the modules keep when it writes something down; nothing of it comes with the state.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { EngineProxy } from "../src/web/engineproxy.ts";
import { startEngineHost } from "../src/engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../src/engine/protocol.ts";
import { addModule, emptyChain } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";
import { removeModule } from "../src/ui/chain.ts";
import { editChain } from "./engine/hostkit.ts";
import { fakePage } from "./engine/pagekit.ts";

/** A real engine host behind a link that delivers when told (`pump`), and a proxy on it with Track "T": a Sequence and a Fader. */
function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const toEngine: ToEngine[] = [];
  const toPage: FromEngine[] = [];
  const link = { send: (m: ToEngine) => { toEngine.push(m); }, close: () => undefined, onMessage: null as ((m: FromEngine) => void) | null };
  const io = { connected: true, error: "", inputs: () => [], outputs: () => [], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
  const host = startEngineHost({ io, post: (m) => { toPage.push(m); }, now: () => 0, timeOrigin: 0, every: () => () => undefined });
  t.after(() => host.stop());
  const proxy = new EngineProxy(link, { shown: () => undefined, ready: () => undefined, settled: () => undefined, sent: () => undefined, incoming: () => undefined, received: () => undefined, clock: () => undefined, learned: () => undefined, error: () => undefined } as never);
  fakePage(proxy);
  const pump = (): void => {
    for (let k = 0; k < 10 && (toEngine.length || toPage.length); k++) {
      for (const m of toEngine.splice(0)) host.receive(JSON.parse(JSON.stringify(m)));
      for (const m of toPage.splice(0)) link.onMessage?.(JSON.parse(JSON.stringify(m)));
    }
  };
  link.onMessage?.({ t: "ready" } as FromEngine);
  const chain: Chain = { ...addModule(addModule(emptyChain(), "sequence", 0), "fader", 1), track: "T" };
  const lanes = [[7, 8, 9, ...new Array<number>(125).fill(0)], new Array<number>(128).fill(0)];
  proxy.setTracks([{ id: "T", chain, saves: { sequence: { lanes, memory: new Array(16).fill(null), active: 0 }, fader: { level: 0.5, target: 1 } } }]);
  pump();
  return { proxy, pump, chain, toPage, host };
}

test("the page asks the engine what the modules of a Track keep, and gets it back", async (t) => {
  const r = rig(t);
  const asked = r.proxy.saves("T");
  r.pump();
  const s = await asked;
  assert.deepEqual((s.sequence as { lanes: number[][] }).lanes[0].slice(0, 3), [7, 8, 9]);
  assert.deepEqual(s.fader, { level: 0.5, target: 1 });
  const some = r.proxy.saves("T", ["fader"]);
  r.pump();
  assert.deepEqual(Object.keys(await some), ["fader"]);
});

test("a cut keeps the saved data of its modules: the engine answers before it forgets them", async (t) => {
  const r = rig(t);
  const asked = r.proxy.saves("T", ["sequence"]);
  r.proxy.setChain("T", removeModule(r.chain, "sequence"));
  r.pump();
  assert.ok((await asked).sequence, "the data of the module that the cut took out");
});

test("the state the engine sends holds nothing of what Faders and MIDI in keep", (t) => {
  const r = rig(t);
  editChain(r.host, "T", r.chain);
  const states = r.toPage.filter((m) => m.t === "state" || m.t === "patch");
  for (const m of states) assert.ok(!JSON.stringify(m).includes("\"ccs\""), "no CC values in the state");
  assert.equal(JSON.stringify(r.proxy.saved("T")).includes("\"level\""), false, "the page's copy has no Fader data");
});

test("a request the engine does not answer fails: the page keeps what it knew instead of nothing", async (t) => {
  const r = rig(t);
  const asked = r.proxy.saves("T");
  // (no pump: the answer never comes)
  t.mock.timers.tick(5001);
  await assert.rejects(asked);
});
