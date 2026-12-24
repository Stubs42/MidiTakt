// The route and the cables of a Track are worked out once for a chain (a chain is immutable: an edit makes another one), and the values of a live path are kept while
// nothing changes. These are what the timer of the engine leans on: a test that they still say what the chain says, and that they are made again when something changes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { SIGNAL_MAX, from7 } from "../src/platform/signal.ts";
import { addModule, demoChain, emptyChain, liveRouteOf, moveModule, resolve, setConn, wiringOf } from "../src/ui/strip.ts";
import { handleOf } from "../src/engine/stream.ts";

test("the route of a chain is worked out once; another chain (an edit) has a route of its own", () => {
  const c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "gate", 1), "midi-out", 2);
  const route = liveRouteOf(c);
  assert.ok(route);
  assert.strictEqual(liveRouteOf(c), route, "the same chain: the same route, not made again at every step of the timer");
  // the MIDI out in front of the MIDI in: a route of its own, in which the MIDI in still listens (and not the route of the chain it was edited from)
  const moved = moveModule(c, 2, 0);
  assert.ok(liveRouteOf(moved)?.listens?.length === 1);
  assert.notStrictEqual(liveRouteOf(moved), route);
});

test("the cables of a chain are the ones resolve names, for every slot and every knob", () => {
  let c = demoChain();
  // a pinned cable to a bus, and a knob that a module drives (the kind of cable the live path reads)
  c = setConn(c, "out", { slot: "pitch" }, { bus: "lead.notes" });
  const math = c.modules.find((m) => m.id === "math");
  const free = math?.knobs.find((k) => k.connectable && k.conn === "none");
  if (free) c = setConn(c, "math", { knob: free.id }, { module: "rnd", out: "value" });
  const w = wiringOf(c);
  assert.strictEqual(wiringOf(c), w, "the wiring is worked out once for the chain");
  const cableOf = (p: ReturnType<typeof resolve>): { key?: string; h?: number; bus?: string } | null =>
    p === null ? null : p.module === null ? { bus: p.bus ?? p.out, h: handleOf(p.bus ?? p.out) } : { key: `${p.module}.${p.out}`, h: handleOf(`${p.module}.${p.out}`) };
  c.modules.forEach((m, mi) => {
    for (const s of m.inputs) assert.deepEqual(w.input(mi, s.name), cableOf(resolve(c, mi, s.name, s.conn)), `${m.id} › ${s.name}`);
    for (const k of m.knobs) {
      const p = typeof k.conn === "string" ? null : resolve(c, mi, k.id, k.conn);
      assert.deepEqual(w.knob(mi, k.id)?.cable ?? null, cableOf(p), `${m.id} › ${k.id}`);
    }
  });
  // a name that is no slot of the module, and a module that is not there: nothing is connected
  assert.equal(w.input(0, "not a slot"), null);
  assert.equal(w.knob(99, "gain"), null);
});

test("the values of a live path are kept between reads, and made again when a key comes in", () => {
  const c = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.frame(route);
  const first = live.liveContext();
  assert.strictEqual(live.liveContext(), first, "the second read in the same step does not work them out again");
  // a key went down: the gate and the pitch of the MIDI in are in the values that follow, in a context that was made again
  live.handle(route, [0x90, 60, 100]);
  const after = live.liveContext();
  assert.notStrictEqual(after, first);
  const id = c.modules[0].id;
  assert.equal(after.stream?.read(handleOf(`${id}.gate`))?.[0], SIGNAL_MAX);
  assert.equal(after.stream?.read(handleOf(`${id}.pitch`))?.[0], from7(60));
  // the end of the pass: nothing in it changed what the values are made of (no event, no clock tick), so they stay as they are
  live.endFrame();
  const ended = live.liveContext();
  assert.strictEqual(ended, after, "a pass without an event works nothing out again");
  assert.equal(ended.stream?.read(handleOf(`${id}.gate`))?.[0], SIGNAL_MAX, "the key is still down");
});

test("a chain that a route or its cables were worked out for is frozen: a change in place fails where it is made, instead of leaving the kept route out of date", () => {
  const c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "gate", 1), "midi-out", 2);
  liveRouteOf(c);
  const gate = c.modules[1];
  assert.throws(() => { gate.knobs[0].value = 3; }, TypeError, "a knob value");
  assert.throws(() => { (c.modules as unknown[]).push(gate); }, TypeError, "the list of modules");
  assert.throws(() => { gate.inputs[0].conn = "none"; }, TypeError, "a cable");
  // an edit makes another chain, which can be worked out for in its turn
  const edited = setConn(c, gate.id, { slot: "in" }, "none");
  assert.notStrictEqual(liveRouteOf(edited), liveRouteOf(c));
  const w = wiringOf(addModule(c, "curve", 2));
  assert.ok(w);
});

test("what a stage opens in a pass is read by the module on its right in the same pass (the values are made again after a step that changed something)", () => {
  // MIDI in → Gate (its value the velocity, its trigger the key) → Curve (straight, on the gate): the key that goes down opens the gate, and the Curve sees it open at once
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "gate", 1), "curve", 2);
  const [inId, gateId, curveId] = c.modules.map((m) => m.id);
  c = setConn(c, gateId, { slot: "in" }, { module: inId, out: "velocity" });
  c = setConn(c, gateId, { slot: "trigger" }, { module: inId, out: "gate" });
  c = setConn(c, curveId, { slot: "in" }, { module: gateId, out: "gate" });
  const route = liveRouteOf(c)!;
  const live = new LivePath(() => 0);
  live.frame(route);
  live.endFrame();
  live.handle(route, [0x90, 60, 127]);
  const v = live.liveContext().stream?.record()!;
  assert.equal(v[`${gateId}.gate`]?.[0], SIGNAL_MAX, "the gate is open");
  assert.equal(v[`${curveId}.out`]?.[0], SIGNAL_MAX, "and the Curve on its right read it open in the same pass");
});
