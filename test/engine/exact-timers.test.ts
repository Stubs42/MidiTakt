// PASSES step 5, stage 3: a module's time is exact. The live path knows the moment each module next needs a timed pass, a rest
// counts from the Track's previous pass, and the engine wakes at the moments (task 2) instead of working every 10 ms.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath, TICK_MS } from "../../src/platform/live.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

/** MIDI in → Fader (toggled by the gate of MIDI in, no clock: 4 beats at 120 bpm is 2000 ms) → MIDI out. */
function faded(): Chain {
  const c = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "fader", 1), "midi-out", 2);
  return setConn(setConn(c, "fader", { slot: "toggle" }, { module: "midi-in", out: "gate" }), "fader", { slot: "clock" }, "none");
}

test("the step of the timer is 10 ms", () => {
  assert.equal(TICK_MS, 10);
});

test("a module that moves every step is due 10 ms after the last timed pass", () => {
  const route = liveRouteOf(faded())!;
  let now = 0;
  const lp = new LivePath(() => now);
  lp.tick(route, 0);
  lp.press("fader");
  now = 100;
  lp.tick(route, 100);
  assert.equal(lp.dueAt(route), 110);
});

test("a rest counts one step at most: a Fader pressed after 5 s starts from its level", () => {
  const route = liveRouteOf(faded())!;
  let now = 0;
  const lp = new LivePath(() => now);
  lp.tick(route, 0);
  now = 10;
  lp.tick(route, 10);
  // (the engine runs a pass at a press: the rest ends there)
  now = 5000;
  lp.press("fader");
  lp.frame(route);
  now = 5010;
  lp.tick(route, 5010);
  const level = lp.liveContext().stream?.read(handleOf("fader.level"))?.[0] ?? -1;
  // one step of 10 ms of a fade of 2000 ms to 100: 0.5, which the Fader writes as a whole value (1, × 128); the rest counted would be 1000 ms (50)
  assert.ok(level >= 0 && level <= 1 * 128, `level ${level}`);
});

test("pending: a module marked or due is pending, a quiet Track is not", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "math", 0);
  const route = liveRouteOf(c)!;
  let now = 0;
  const lp = new LivePath(() => now);
  lp.tick(route, 0);
  now = 10;
  lp.tick(route, 10);
  assert.equal(lp.pending(route, 1000), false);
  lp.mark(c.modules[0].id);
  assert.equal(lp.pending(route, 1000), true);
});

// --- task 2: the engine wakes at the moments; the 10 ms step only checks -------------------------------------------------------------

import { Engine } from "../../src/engine/engine.ts";
import { from7 } from "../../src/platform/signal.ts";
import { addPublishRow, renamePublishRow, setKnob, setPublishLate, publisherInfo } from "../../src/ui/strip.ts";

/** An engine on a fake clock whose wake-ups the test runs at their moments (as scripts/engine-play.ts does); what it sends, with the moment. */
function engineRig() {
  let now = 0;
  const wakeups: { at: number; run: () => void; off: boolean }[] = [];
  const sent: { at: number; bytes: number[] }[] = [];
  const engine = new Engine({ sendTo: (_port, bytes) => { sent.push({ at: now, bytes: [...bytes] }); return true; } },
    { sent() {}, received() {}, learned() {}, error: (_t, text) => assert.fail(text), clock() {} }, () => now,
    (run, delayMs) => { const w = { at: now + Math.max(0, delayMs), run, off: false }; wakeups.push(w); return () => { w.off = true; }; });
  /** run the wake-ups due until `until`, each at its moment */
  const wakeTo = (until: number): void => {
    for (;;) {
      let next: (typeof wakeups)[number] | undefined;
      for (const w of wakeups) if (!w.off && w.at <= until && (!next || w.at < next.at)) next = w;
      if (!next) break;
      next.off = true;
      now = Math.max(now, next.at);
      next.run();
    }
    now = Math.max(now, until);
  };
  return { engine, sent, wakeTo, at: (t: number) => { now = t; }, armed: () => wakeups.some((w) => !w.off) };
}

const noteOffs = (sent: { at: number; bytes: number[] }[]) => sent.filter((s) => (s.bytes[0] & 0xf0) === 0x80 || ((s.bytes[0] & 0xf0) === 0x90 && s.bytes[2] === 0));

test("a gate's note-off goes out at its moment, with no 10 ms step", () => {
  let c = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "gate", 1), "midi-out", 2);
  const g = c.modules[1].id;
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  c = setConn(setConn(c, g, { slot: "in" }, { module: "midi-in", out: "gate" }), g, { slot: "trigger" }, "none");
  c = setConn(setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" }), "midi-out", { slot: "pitch" }, { module: "midi-in", out: "pitch" });
  c = setConn(c, "midi-out", { slot: "velocity" }, { module: "midi-in", out: "velocity" });
  c = setKnob(c, g, "length", 37);
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  // (a Gate takes the first value it sees as it is: a first pass before the note)
  r.engine.tick(0);
  r.at(3);
  r.engine.midi([0x90, 60, 100], 3, "KEYS");
  r.wakeTo(100);
  const off = noteOffs(r.sent);
  assert.equal(off.length, 1, JSON.stringify(r.sent));
  assert.equal(off[0].at, 40);
});

test("a quiet patch: the 10 ms check runs no pass and no wake-up is armed", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "turing", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) };
  c = setChoice(c, "clock", "run", 0);
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  // (the first passes settle: a module whose output changed looks once more)
  for (let t = 10; t <= 100; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  const before = r.engine.passes;
  for (let t = 110; t <= 1000; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  assert.equal(r.engine.passes, before, "no pass in a quiet patch");
  assert.equal(r.armed(), false, "no wake-up armed");
});

test("modules due at different moments: one pass each", () => {
  let c = addModule(addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "gate", 1), "gate", 2), "midi-out", 3);
  const [g1, g2] = [c.modules[1].id, c.modules[2].id];
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  for (const g of [g1, g2]) c = setConn(setConn(c, g, { slot: "in" }, { module: "midi-in", out: "gate" }), g, { slot: "trigger" }, "none");
  // (a Gate is 20 ms at least)
  c = setKnob(setKnob(c, g1, "length", 23), g2, "length", 27);
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  r.engine.tick(0);
  r.at(1);
  r.engine.midi([0x90, 60, 100], 1, "KEYS");
  const before = r.engine.passes;
  r.wakeTo(40);
  assert.equal(r.engine.passes - before, 2, "a pass at 24 and one at 28");
});

test("a late name reaches its reader above by the checks alone, with no other event", () => {
  const top = (laterPublished: Chain["laterPublished"]): Chain => {
    const c = addModule({ ...emptyChain(), track: "Top", published: [], publishedTypes: {}, laterPublished }, "math", 0);
    return setConn(setChoice(setKnob(c, c.modules[0].id, "a", 0), c.modules[0].id, "operation", 0), c.modules[0].id, { slot: "b1" }, { bus: "x", late: true });
  };
  let low = addModule(addModule({ ...emptyChain(), track: "Low", published: [], publishedTypes: {} }, "math", 0), "publish", 1);
  const m = low.modules[0].id;
  low = setChoice(setKnob(setKnob(low, m, "a", from7(5)), m, "b", 0), m, "operation", 0);
  low = setPublishLate(renamePublishRow(addPublishRow(low, "publish", { module: m, out: "r1" }), "publish", "s1", "x"), "publish", "s1", true);
  const r = engineRig();
  const upper = top(publisherInfo(low));
  r.engine.setTracks([{ id: "Top", chain: upper }, { id: "Low", chain: low }]);
  for (let t = 10; t <= 50; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  const read = (): number => r.engine.liveContext("Top").stream?.read(handleOf(`${upper.modules[0].id}.r1`))?.[0] ?? -1;
  assert.equal(read(), from7(5));
  // (an edit of the Track below runs its pass at once; the Track above reads it late)
  r.at(55);
  r.engine.setChain("Low", setKnob(low, m, "a", from7(9)), true);
  r.wakeTo(55);
  for (const t of [60, 70, 80]) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  assert.equal(read(), from7(9), "the reader above has the new value by the checks alone");
});

// --- task 3: the internal Clock ticks on its moment -------------------------------------------------------------------------------------

test("internal clock at 120 bpm: 48 ticks a second on their moments, one pass each", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "midi-out", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  c = setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", 1);
  c = setConn(c, "midi-out", { slot: "clock" }, { module: "clock", out: "clock" });
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  r.engine.tick(0);
  const before = r.engine.passes;
  r.wakeTo(1000);
  const ticks = r.sent.filter((s) => s.bytes[0] === 0xf8);
  assert.ok(Math.abs(ticks.length - 48) <= 1, `${ticks.length} ticks`);
  const period = 60000 / (120 * 24);
  // (the grid starts at the clock's first tick: it starts at its first timed pass)
  for (const t of ticks) {
    const k = Math.round((t.at - ticks[0].at) / period);
    assert.ok(Math.abs(t.at - ticks[0].at - k * period) < 0.01, `a tick at ${t.at}, not on ${ticks[0].at + k * period}`);
  }
  assert.ok(r.engine.passes - before <= 50, `${r.engine.passes - before} passes`);
});

test("a Publish module is no reader: what it publishes changing leaves no mark that never goes (the Track goes quiet)", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T", published: [], publishedTypes: {} }, "math", 0), "publish", 1);
  const m = c.modules[0].id;
  c = renamePublishRow(addPublishRow(c, "publish", { module: m, out: "r1" }), "publish", "s1", "x");
  const route = liveRouteOf(c)!;
  let now = 0;
  const lp = new LivePath(() => now);
  lp.tick(route, 0);
  // (an edit of the knob: the Math runs, its output changes)
  lp.mark(m);
  for (now = 10; now <= 40; now += 10) lp.tick(route, now);
  lp.frame(route, now);
  assert.equal(lp.pending(route, 1000), false);
});

test("a pass leaves a Track with nothing to do alone: a quiet Track beside a playing clock is not looked at", () => {
  let busy = addModule(addModule({ ...emptyChain(), track: "Busy" }, "clock", 0), "midi-out", 1);
  busy = { ...busy, modules: busy.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  busy = setConn(setChoice(setKnob(busy, "clock", "tempo", 120), "clock", "play", 1), "midi-out", { slot: "clock" }, { module: "clock", out: "clock" });
  const quiet = addModule({ ...emptyChain(), track: "Quiet" }, "math", 0);
  const r = engineRig();
  r.engine.setTracks([{ id: "Busy", chain: busy }, { id: "Quiet", chain: quiet }]);
  r.engine.tick(0);
  r.wakeTo(200);
  const path = (r.engine as unknown as { tracks: { path: LivePath }[] }).tracks[1].path;
  const seen = path.seen;
  const passes = r.engine.passes;
  r.wakeTo(1000);
  assert.ok(r.engine.passes - passes >= 30, "the clock ran its passes");
  assert.equal(path.seen, seen, "the quiet Track was not looked at");
});

test("a Track with nothing marked still runs when a name it reads changed in the pass", () => {
  let low = addModule(addModule({ ...emptyChain(), track: "Low", published: [], publishedTypes: {} }, "math", 0), "publish", 1);
  const m = low.modules[0].id;
  low = setChoice(setKnob(setKnob(low, m, "a", from7(5)), m, "b", 0), m, "operation", 0);
  low = renamePublishRow(addPublishRow(low, "publish", { module: m, out: "r1" }), "publish", "s1", "x");
  let reader = addModule({ ...emptyChain(), track: "Reader", published: ["x"], publishedTypes: {} }, "math", 0);
  const rm = reader.modules[0].id;
  reader = setConn(setChoice(setKnob(reader, rm, "a", 0), rm, "operation", 0), rm, { slot: "b1" }, { bus: "x" });
  const r = engineRig();
  r.engine.setTracks([{ id: "Low", chain: low }, { id: "Reader", chain: reader }]);
  for (let t = 10; t <= 50; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  const read = (): number => r.engine.liveContext("Reader").stream?.read(handleOf(`${rm}.r1`))?.[0] ?? -1;
  assert.equal(read(), from7(5));
  r.at(55);
  r.engine.setChain("Low", setKnob(low, m, "a", from7(9)), true);
  r.wakeTo(55);
  for (const t of [60, 70]) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  assert.equal(read(), from7(9), "the reader below has it");
});

test("a trigger fed by a level is no event that waits: a S&H whose trigger reads a value leaves its Track quiet", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "math", 0), "samplehold", 1);
  const m = c.modules[0].id;
  c = setConn(c, "samplehold", { slot: "trigger" }, { module: m, out: "r1" });
  const route = liveRouteOf(c)!;
  let now = 0;
  const lp = new LivePath(() => now);
  for (now = 0; now <= 40; now += 10) lp.tick(route, now);
  assert.equal(lp.pending(route, 1000), false);
});

test("a module that moves every step takes a moment another module asked for within a quarter step: a fade beside a clock at 120 bpm", () => {
  let c = addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "fader", 1), "midi-out", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  c = setConn(setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", 1), "midi-out", { slot: "clock" }, { module: "clock", out: "clock" });
  c = setConn(setConn(c, "fader", { slot: "clock" }, "none"), "fader", { slot: "toggle" }, "none");
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  r.engine.tick(0);
  r.engine.press("T", "fader");
  const moments: number[] = [];
  const before = r.engine.passes;
  const spy = r.engine as unknown as { evaluateAll: (now: number, timed: boolean) => void };
  const real = spy.evaluateAll.bind(r.engine);
  spy.evaluateAll = (now: number, timed: boolean) => { moments.push(now); real(now, timed); };
  r.wakeTo(1000);
  // (the clock's 48 moments, and one between two of them: no pass a hair before a tick)
  assert.ok(r.engine.passes - before <= 100, `${r.engine.passes - before} passes`);
  for (let i = 1; i < moments.length; i++) assert.ok(moments[i] - moments[i - 1] <= 12.5 + 1e-6, `a step of ${moments[i] - moments[i - 1]} ms at ${moments[i]}`);
});

test("a trigger in the same Track sees every tick: a Gate triggered by an internal clock opens 48 times a second", () => {
  let c = addModule(addModule(addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "math", 1), "gate", 2), "midi-out", 3);
  const [math, g] = [c.modules[1].id, c.modules[2].id];
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
  c = setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", 1);
  c = setChoice(setKnob(setKnob(c, math, "a", from7(100)), math, "b", 0), math, "operation", 0);
  c = setConn(setConn(c, g, { slot: "trigger" }, { module: "clock", out: "clock" }), g, { slot: "in" }, { module: math, out: "r1" });
  c = setKnob(c, g, "length", 20);
  c = setConn(setConn(c, "midi-out", { slot: "gate" }, { module: g, out: "gate" }), "midi-out", { slot: "pitch" }, { module: math, out: "r1" });
  c = setConn(c, "midi-out", { slot: "clock" }, "none");
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  r.engine.tick(0);
  r.wakeTo(1000);
  const ons = r.sent.filter((s) => (s.bytes[0] & 0xf0) === 0x90 && s.bytes[2] > 0);
  assert.ok(ons.length >= 46, `${ons.length} notes`);
});

test("a trigger with no moment of its own sees every tick: a S&H triggered by an internal clock samples its position 48 times a second", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "clock", 0), "samplehold", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) };
  c = setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", 1);
  c = setConn(setConn(c, "samplehold", { slot: "trigger" }, { module: "clock", out: "clock" }), "samplehold", { slot: "in" }, { module: "clock", out: "position" });
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  r.engine.tick(0);
  const out = c.modules[1].outputs[0];
  let samples = 0;
  let last: string | undefined;
  // (the host's check every 10 ms runs the Clock once more: the S&H sees the tick gone before the next one)
  for (let t = 1; t <= 1000; t++) {
    r.wakeTo(t);
    if (t % 10 === 0) { r.at(t); r.engine.tick(t); }
    const v = JSON.stringify(r.engine.liveContext("T").stream?.read(handleOf(`samplehold.${out}`)));
    if (last !== undefined && v !== last) samples++;
    last = v;
  }
  assert.ok(samples >= 46, `${samples} samples`);
});

test("a glide after a long rest still glides: a note to a Slew 5 s after the last one, through an untimed pass, starts from where it was", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "midi-in", 0), "slew", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) };
  c = setConn(setConn(c, "slew", { slot: "in" }, { module: "midi-in", out: "pitch" }), "slew", { slot: "clock" }, "none");
  // (rate: 100 7-bit steps a second)
  c = setChoice(setKnob(c, "slew", "slew", 100), "slew", "mode", 1);
  const r = engineRig();
  r.engine.setTracks([{ id: "T", chain: c }]);
  const out = (): number => r.engine.liveContext("T").stream?.read(handleOf("slew.out"))?.[0] ?? -1;
  const run = (from: number, to: number): void => { for (let t = from; t <= to; t++) { r.at(t); r.wakeTo(t); if (t % 10 === 0) r.engine.tick(t); } };
  r.at(5);
  r.engine.midi([0x90, 40, 100], 5, "KEYS");
  run(6, 2000);
  assert.equal(out(), 40 * 128, "settled");
  run(2001, 7002);
  r.at(7003);
  r.engine.midi([0x90, 80, 100], 7003, "KEYS");
  assert.ok(out() < 42 * 128, `right after the note: ${out()}, not a jump to ${80 * 128}`);
});

test("a level read late on a trigger makes no pass of its own: a S&H above triggered by a value published late below leaves the patch quiet", () => {
  let low = addModule(addModule({ ...emptyChain(), track: "Low", published: [], publishedTypes: {} }, "math", 0), "publish", 1);
  const m = low.modules[0].id;
  low = setChoice(setKnob(setKnob(low, m, "a", from7(5)), m, "b", 0), m, "operation", 0);
  low = setPublishLate(renamePublishRow(addPublishRow(low, "publish", { module: m, out: "r1" }), "publish", "s1", "x"), "publish", "s1", true);
  let top = addModule({ ...emptyChain(), track: "Top", published: [], publishedTypes: {}, laterPublished: publisherInfo(low) }, "samplehold", 0);
  top = setConn(top, "samplehold", { slot: "trigger" }, { bus: "x", late: true });
  const r = engineRig();
  r.engine.setTracks([{ id: "Top", chain: top }, { id: "Low", chain: low }]);
  for (let t = 10; t <= 100; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  const before = r.engine.passes;
  for (let t = 110; t <= 500; t += 10) { r.at(t); r.engine.tick(t); r.wakeTo(t); }
  assert.equal(r.engine.passes, before, "no pass in a quiet patch");
});

test("queued SysEx goes out one packet per 10 ms, however many passes run between", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "math", 0);
  const route = liveRouteOf(c)!;
  let now = 0;
  const lp = new LivePath(() => now);
  lp.tick(route, 0);
  lp.queueSysEx("math", [[0xf0, 1, 0xf7], [0xf0, 2, 0xf7], [0xf0, 3, 0xf7]]);
  const taken: number[] = [];
  const packets = (): Map<string, number[]> => (lp as unknown as { sysexPackets: Map<string, number[]> }).sysexPackets;
  for (const t of [1, 2, 5, 10.5, 12, 20.5, 21, 30.5, 40.5]) {
    now = t;
    if (lp.pending(route, t)) lp.tick(route, t);
    if (packets().size) taken.push(t);
    lp.endFrame();
  }
  assert.deepEqual(taken, [1, 12, 30.5], "one packet, then at least 10 ms to the next");
  assert.equal(lp.dueAt(route), undefined, "nothing left to send");
});
