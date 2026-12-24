// Fixed Track ids: the engine knows a Track by its id. A rename is a change of its chain (the name
// is what it publishes under); the Track keeps all it holds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { ENGINE_CALLS } from "../../src/engine/protocol.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { addModule, addPublishRow, emptyChain, publishedNames, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

function rig() {
  let now = 0;
  const wakeups: { at: number; run: () => void; off: boolean }[] = [];
  const engine = new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, error: (_t, text) => assert.fail(text), clock() {} }, () => now,
    (run, delayMs) => { const w = { at: now + Math.max(0, delayMs), run, off: false }; wakeups.push(w); return () => { w.off = true; }; });
  const run = (to: number): void => {
    for (let t = Math.floor(now) + 1; t <= to; t++) {
      for (;;) {
        let next: (typeof wakeups)[number] | undefined;
        for (const w of wakeups) if (!w.off && w.at <= t && (!next || w.at < next.at)) next = w;
        if (!next) break;
        next.off = true;
        now = Math.max(now, next.at);
        next.run();
      }
      now = t;
      if (t % 10 === 0) engine.tick(t);
    }
  };
  return { engine, run };
}

/** A Track named `name` whose Knobs module publishes its first knob (set to `value`) under the row's default name (`name.…`). */
function publisher(name: string, value: number): Chain {
  const c = setKnob(addModule(addModule({ ...emptyChain(), track: name, published: [], publishedTypes: {} }, "knobs", 0), "publish", 1), "knobs", "k1", value);
  return addPublishRow(c, "publish", { module: "knobs", out: "knob 1" });
}
const nameOf = (c: Chain): string => publishedNames(c)[0];

/** A Track below that reads published `bus` on the first knob of its Knobs module. */
function reader(published: string[], bus: string): Chain {
  const c = addModule({ ...emptyChain(), track: "Reader", published, publishedTypes: {} }, "knobs", 0);
  return setConn(c, "knobs", { knob: "k1" }, { bus });
}
const readOf = (engine: Engine, track: string): number | undefined => engine.liveContext(track).stream?.read(handleOf("knobs.knob 1"))?.[0];

test("a Track renamed by its chain keeps its state", () => {
  const r = rig();
  let c = { ...addModule({ ...emptyChain(), track: "Bass" }, "clock", 0) };
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) };
  c = setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", 1);
  r.engine.setTracks([{ id: "a1", chain: c }]);
  r.run(1000);
  const position = (): number => r.engine.liveContext("a1").stream?.read(handleOf("clock.position"))?.[0] ?? 0;
  const before = position();
  assert.ok(before > 40, `${before} ticks`);
  r.engine.setChain("a1", { ...c, track: "Lead" });
  r.run(1500);
  const after = position();
  assert.ok(after > before + 20, `the clock went on: ${before} → ${after}`);
});

test("a rename by chain: what it publishes still reaches its reader", () => {
  const r = rig();
  const top = publisher("Bass", 40);
  const name = nameOf(top);
  r.engine.setTracks([{ id: "a1", chain: top }, { id: "r1", chain: reader([name], name) }]);
  r.run(100);
  const first = readOf(r.engine, "r1");
  assert.ok(first !== undefined && first > 0, `read ${first}`);
  const renamed = { ...top, track: "Lead" };
  assert.equal(nameOf(renamed), name, "a Publish row's name is its own");
  r.engine.setChain("a1", renamed);
  r.run(200);
  assert.equal(readOf(r.engine, "r1"), first);
});

test("a name equal to another Track's id", () => {
  const r = rig();
  // Track "Bass" was renamed "Lead" (its id stays "Bass"); a new Track is named "Bass"
  const old = publisher("Lead", 20), fresh = publisher("Bass", 90);
  r.engine.setTracks([
    { id: "Bass", chain: old },
    { id: "x9y8z7", chain: fresh },
    { id: "r1", chain: reader([nameOf(old), nameOf(fresh)], nameOf(fresh)) },
  ]);
  r.run(100);
  const want = r.engine.liveContext("x9y8z7").stream?.read(handleOf("knobs.knob 1"))?.[0];
  assert.ok(want !== undefined);
  assert.equal(readOf(r.engine, "r1"), want, "Bass.x is the new Track's");
  r.engine.removeTrack("Bass");
  r.run(200);
  assert.equal(readOf(r.engine, "r1"), want, "the Track named Bass plays on");
});

test("renameTrack is no engine call", () => {
  assert.ok(!(ENGINE_CALLS as readonly string[]).includes("renameTrack"));
  const r = rig();
  assert.equal("renameTrack" in r.engine, false);
});
