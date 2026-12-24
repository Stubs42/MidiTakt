import { triggerOf } from "../../src/modules/trigger.ts";
import { addMidiInRow } from "../../src/modules/midi-in/ops.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { driveTo, tick, stepped } from "./drive.ts";
import { addCcIn, addModule, emptyChain, setCcInNumber, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { loopView } from "./loops-of.ts";

// a strip: MIDI in, Randoms, MIDI out (a Track needs both ends for a live route)
const strip = (types: string[]) => types.reduce((c, t, i) => addModule(c, t as never, i + 1), addModule(stepped(emptyChain()), "midi-in", 0));

test("a Random changes its value every cycle and fires its trigger; the same seed gives the same sequence", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "random", 1), "midi-out", 2);
  c = setKnob(setKnob(c, "random", "seed", 77), "random", "cycle", 4);
  const run = (): number[] => {
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    const seen: number[] = [];
    let t = 0;
    driveTo(lp, route, t);
    for (let i = 0; i < 8; i++) {
      seen.push((lp.stageView("random") as { value: number }).value);
      t += 500; // 120 bpm: a quarter is 500 ms = a cycle of 4 sixteenths
      driveTo(lp, route, t);
    }
    return seen;
  };
  const a = run();
  assert.deepEqual(run(), a);
  assert.ok(new Set(a).size > 4, a.join());
  assert.ok(a.every((v) => v >= 0 && v <= 16383));
});

test("nesting by chaining: a Random of twice the cycle resets another, a Random of four times the cycle is its seed: A B A B C D C D", () => {
  // order: seeder (cycle 4), resetter (cycle 2), player (cycle 1); the player's seed follows the seeder, its reset is the resetter's trigger
  let c = strip(["random", "random", "random", "midi-out"]);
  const [s, r, p] = c.modules.slice(1, 4).map((m) => m.id);
  c = setKnob(setKnob(c, s, "seed", 5), s, "cycle", 16);
  c = setKnob(setKnob(c, r, "seed", 6), r, "cycle", 8);
  c = setKnob(setKnob(c, p, "seed", 0), p, "cycle", 4);
  c = setConn(c, p, { knob: "seed" }, { module: s, out: "value" });
  c = setConn(c, p, { slot: "reset" }, { module: r, out: "cycle" });
  c = setConn(c, r, { slot: "reset" }, { module: s, out: "cycle" });
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const seen: number[] = [];
  let t = 0;
  driveTo(lp, route, t);
  // the first step: every Random begins its loop and its first cycle there, as a Div begins its group with the first clock after a reset
  t += 125;
  driveTo(lp, route, t);
  for (let i = 0; i < 8; i++) {
    seen.push((lp.stageView(p) as { value: number }).value);
    t += 500;
    driveTo(lp, route, t);
  }
  const [A, B, A2, B2, C, D, C2, D2] = seen;
  assert.equal(A, A2);
  assert.equal(B, B2);
  assert.equal(C, C2);
  assert.equal(D, D2);
  assert.notEqual(A, B);
  assert.notEqual(A, C);
  assert.notEqual(B, D);
});

test("a CC row of MIDI out can read a Random's value (its 7 high bits)", () => {
  let c = strip(["random", "midi-out"]);
  c = setKnob(setKnob(c, "random", "seed", 9), "random", "cycle", 4);
  c = setCcInNumber(addCcIn(c, "midi-out"), "midi-out", "cc0", 7);
  c = setConn(c, "midi-out", { slot: "cc7" }, { module: "random", out: "value" });
  const route = liveRouteOf(c)!;
  assert.equal(route.ccRows!.find((r) => r.cc === 7)?.key, "random.value", "it reads the cable, as any slot");
  const lp = new LivePath();
  const sent: number[][] = [];
  for (let t = 0; t <= 1000; t += 500) sent.push(...driveTo(lp, route, t));
  const cc = sent.filter((m) => m[1] === 7);
  assert.ok(cc.length >= 1 && cc.every((m) => m[2] >= 0 && m[2] <= 127));
});

test("the trigger of a Random is what another Random takes as its reset", () => {
  let c = strip(["random", "random", "midi-out"]);
  const [a, b] = c.modules.slice(1, 3).map((m) => m.id);
  c = setConn(c, b, { slot: "reset" }, { module: a, out: "cycle" });
  assert.equal(triggerOf(c, 1, "reset"), null);
  assert.deepEqual(triggerOf(c, 2, "reset"), { key: `${a}.cycle` });
});

test("the scope of a Random: at least 64/16 wide and at least 2 cycles; it is drawn up to the cursor, wraps, and keeps the sweep before; each Random has its own", async () => {
  const { scopeWindow } = await import("../../src/modules/random/runtime.ts");
  assert.equal(scopeWindow(1), 64);
  assert.equal(scopeWindow(16), 64);
  assert.equal(scopeWindow(32), 64);
  assert.equal(scopeWindow(40), 80);
  let c = addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "random", 1), "midi-out", 2);
  c = setKnob(setKnob(c, "random", "seed", 3), "random", "cycle", 4);
  const route = liveRouteOf(c)!;
  const a = new LivePath();
  const b = new LivePath();
  type S = { from: number; to: number; value: number };
  type V = { k: number; window: number; pos: number; cur: S[]; old: S[] };
  let t = 0;
  driveTo(a, route, t);
  driveTo(b, route, t);
  // the first step: the loop and its first cycle begin there (it does not move the sweep on)
  t += 125;
  driveTo(a, route, t);
  driveTo(b, route, t);
  for (let i = 0; i < 5; i++) {
    t += 500; // a quarter = 4 sixteenths = one cycle
    driveTo(a, route, t);
    driveTo(b, route, t);
  }
  let v = a.stageView("random") as V;
  assert.equal(v.window, 64);
  assert.equal(v.k, 5);
  assert.equal(Math.round(v.pos * 1e6) / 1e6, 20, "the position is the sum of the ticks: a float");
  assert.equal(v.cur.length, 6, "a piece for each cycle so far");
  assert.deepEqual(v.cur.map((x) => [Math.round(x.from * 1e6) / 1e6, Math.round(x.to * 1e6) / 1e6]), [[0, 4], [4, 8], [8, 12], [12, 16], [16, 20], [20, 20]]);
  // a piece that is drawn does not change when the next cycle gets its value
  const drawn = v.cur.slice(0, 5).map((x) => x.value);
  assert.equal(new Set(drawn).size, 5, "every cycle has a value of its own");
  assert.deepEqual((b.stageView("random") as V).cur, v.cur, "each Random by itself, the same Random gives the same trace");
  assert.equal(v.old.length, 0);
  // 16 cycles fill the width: it wraps and what was drawn stays as the sweep before
  for (let i = 0; i < 12; i++) {
    t += 500;
    driveTo(a, route, t);
  }
  v = a.stageView("random") as V;
  assert.ok(v.pos < 8, `the sweep started again: ${v.pos}`);
  assert.ok(v.old.length >= 15, `the sweep before is kept: ${v.old.length}`);
  assert.ok(v.cur.length <= 3);
  // the first pieces of the sweep before are the values that were drawn first, unchanged
  assert.deepEqual(v.old.slice(0, 5).map((x) => x.value), drawn);
});

test("the Random resets itself after its length and reads its seed then: a bar twice, then a new bar twice, from two Randoms", () => {
  // S: a step of 32/16 (its value is a seed that changes every 2 bars); P: a step of 1/16, a loop of 16/16, its seed is the value of S
  let c = strip(["random", "random", "midi-out"]);
  const [s, p] = c.modules.slice(1, 3).map((m) => m.id);
  c = setKnob(setKnob(c, s, "seed", 5), s, "cycle", 32);
  c = setKnob(setKnob(setKnob(c, p, "cycle", 1), p, "length", 16), p, "seed", 0);
  c = setConn(c, p, { knob: "seed" }, { module: s, out: "value" });
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const steps: number[] = [];
  let t = 0;
  driveTo(lp, route, t);
  // the first step: the loop and its first cycle begin there, so a sample is a step of the bars
  t += 125;
  driveTo(lp, route, t);
  for (let i = 0; i < 64; i++) {
    steps.push((lp.stageView(p) as { value: number }).value);
    t += 125; // a sixteenth at 120 bpm
    driveTo(lp, route, t);
  }
  const bar = (n: number): number[] => steps.slice(n * 16, n * 16 + 16);
  assert.deepEqual(bar(1), bar(0), "the bar comes again");
  assert.deepEqual(bar(3), bar(2));
  assert.notDeepEqual(bar(2), bar(0), "after two bars the seed is another one");
  assert.ok(new Set(bar(0)).size > 8, "and the steps are different values");
});

test("the seed is read only at the start and at a reset, not while the loop runs", () => {
  let c = strip(["random", "midi-out"]);
  c = setKnob(setKnob(setKnob(c, "random", "cycle", 1), "random", "length", 8), "random", "seed", 11);
  const lp = new LivePath();
  const run = (route: ReturnType<typeof liveRouteOf>, from: number, n: number): number[] => {
    const out: number[] = [];
    let t = from;
    for (let i = 0; i < n; i++) {
      t += 125; // a step: the first one after the start (or a reset) is step 0 of the loop
      driveTo(lp, route, t);
      out.push((lp.stageView("random") as { value: number }).value);
    }
    return out;
  };
  driveTo(lp, liveRouteOf(c)!, 0); // the page is loaded: the Random makes its first value
  const first = run(liveRouteOf(c)!, 0, 8); // one loop: its eight steps
  // the knob is turned in the middle of the next loop: the loop goes on as it was
  const turned = setKnob(c, "random", "seed", 12);
  const mid = run(liveRouteOf(c)!, 1000, 4);
  const rest = run(liveRouteOf(turned)!, 1500, 4);
  assert.deepEqual([...mid, ...rest], first);
  // the loop after it reads the new seed
  const next = run(liveRouteOf(turned)!, 2000, 8);
  assert.notDeepEqual(next, first);
});

test("seed 0 is random: it is a new seed every time it is read, so a loop of the Random does not repeat; a seed above 0 does", () => {
  const loops = (seed: number): number[][] => {
    let c = strip(["random", "midi-out"]);
    c = setKnob(setKnob(setKnob(c, "random", "cycle", 1), "random", "length", 8), "random", "seed", seed);
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    const out: number[] = [];
    let t = 0;
    driveTo(lp, route, t); // the page is loaded: the Random makes its first value
    for (let i = 0; i < 24; i++) {
      t += 125; // a step (the first one after the start is step 0 of the loop)
      driveTo(lp, route, t);
      out.push((lp.stageView("random") as { value: number }).value);
    }
    return [out.slice(0, 8), out.slice(8, 16), out.slice(16, 24)];
  };
  const fixed = loops(7);
  assert.deepEqual(fixed[1], fixed[0]);
  assert.deepEqual(fixed[2], fixed[0]);
  const free = loops(0);
  assert.notDeepEqual(free[1], free[0]);
  assert.notDeepEqual(free[2], free[1]);
  assert.notDeepEqual(free[2], free[0]);
});

test("a connected knob can be asked what it is given: a Random's value normalised by its depth, a controller by 127, nothing when not connected", async () => {
  const { knobSource } = await import("../../src/ui/chain.ts");
  let c = strip(["random", "random", "midi-out"]);
  const [a, b] = c.modules.slice(1, 3).map((m) => m.id);
  const bi = c.modules.findIndex((m) => m.id === b);
  c = setKnob(setKnob(c, a, "seed", 4), a, "cycle", 4);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  driveTo(lp, route, 0);
  const ctx = lp.liveContext();
  assert.equal(knobSource(c, bi, "seed", ctx), undefined, "not connected");
  c = setConn(c, b, { knob: "seed" }, { module: a, out: "value" });
  const v = (lp.stageView(a) as { value: number }).value;
  assert.equal(knobSource(c, bi, "seed", lp.liveContext()), v / 16383);
  c = addMidiInRow(c, "midi-in", "cc", 7);
  c = setConn(c, b, { knob: "seed" }, { module: "midi-in", out: "cc 7" });
  const own = { ...lp.liveContext(), stream: Stream.from({ ...lp.liveContext().stream?.record(), "midi-in.cc 7": [8192] }) };
  assert.equal(knobSource(c, bi, "seed", own), 8192 / 16383);
});

test("a Random's reset reads the cable it is connected to: another Random's cycle, a key row of a MIDI in", () => {
  let c = strip(["random", "random", "midi-out"]);
  const [a, b] = c.modules.slice(1, 3).map((m) => m.id);
  c = setConn(c, b, { slot: "reset" }, { module: a, out: "cycle" });
  assert.equal(triggerOf(c, 2, "reset")!.key, `${a}.cycle`);
  c = addMidiInRow(c, "midi-in", "key", 36);
  c = setConn(c, b, { slot: "reset" }, { module: "midi-in", out: "key 36" });
  assert.deepEqual(triggerOf(c, 2, "reset"), { key: "midi-in.key 36" });
});

test("the seed knob of a Random is its input while it is connected: 100 %, whatever its own value and scale are", async () => {
  const { liveKnob } = await import("../../src/ui/chain.ts");
  let c = strip(["random", "random", "midi-out"]);
  const [a, b] = c.modules.slice(1, 3).map((m) => m.id);
  const bi = c.modules.findIndex((m) => m.id === b);
  c = setKnob(setKnob(c, a, "seed", 4), a, "cycle", 4);
  c = setKnob(c, b, "seed", 9000);
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  driveTo(lp, route, 0);
  const v = (lp.stageView(a) as { value: number }).value;
  const ctx = lp.liveContext();
  assert.equal(liveKnob(c, bi, "seed", ctx), 9000, "not connected: its own value");
  c = setConn(c, b, { knob: "seed" }, { module: a, out: "value" });
  assert.equal(liveKnob(c, bi, "seed", lp.liveContext()), v, "connected: the value of the other Random, nothing added");
  // a knob that is not external still adds to its own value
  c = setConn(c, b, { knob: "low" }, { module: a, out: "value" });
  c = setKnob(c, b, "low", 20);
  assert.notEqual(liveKnob(c, bi, "low", lp.liveContext()), v);
  // the cycle and the length take a number on their cable: cable 32 is cycle 32 with the knob at its lowest value, where a connect puts it
  c = setConn(c, b, { knob: "cycle" }, { module: a, out: "value" });
  assert.equal(liveKnob(c, bi, "cycle", lp.liveContext()), Math.max(1, v), "the connect puts the knob at its lowest value (offset): the number on the cable is the cycle");
});

test("the first step after a start or a reset is step 0 of the loop: it begins the loop and its first cycle and counts no time", async () => {
  const { RandomRuntime } = await import("../../src/modules/random/runtime.ts");
  const rt = new RandomRuntime();
  const s = { cycle: 16, length: 16, low: 0, high: 16383, seed: 5, key: "t.r.value" };
  type V = { k: number; pos: number };
  const view = () => rt.view() as unknown as V;
  // the load: the value is there, and the loop waits for the first step
  rt.tick(s, 0);
  assert.deepEqual([view().pos, rt.loops], [0, 0]);
  // sixteen steps: the first one is step 0 of the loop, so the loop has gone through fifteen of them
  for (let i = 0; i < 16; i++) rt.tick(s, 0.25);
  assert.equal(view().pos, 15);
  assert.equal(rt.loops, 1, "the first step began the loop");
  // the seventeenth step ends the loop at the right edge of the sweep, and a new loop begins
  rt.tick(s, 0.25);
  assert.equal(rt.loops, 2);
  assert.equal(view().pos, 16);
  // a reset: the loop begins with the next step, and not at the reset itself (a Div's group begins with its first clock too)
  rt.tick(s, 2);
  rt.reset(s);
  assert.deepEqual([view().pos, view().k, rt.loops], [24, 0, 2], "cycle 0 and the cursor where it was: no event before a step");
  rt.tick(s, 0);
  assert.deepEqual([view().pos, rt.loops], [24, 2], "a call without time is no step either");
  rt.tick(s, 0.25);
  assert.deepEqual([view().pos, rt.loops], [24, 3], "the first step after the reset begins the loop and moves nothing on");
  rt.tick(s, 0.25);
  assert.equal(view().pos, 25, "the steps after it move the cursor on");
});

test("repeated resets at the same cursor position keep only the latest empty scope segment", async () => {
  const { RandomRuntime } = await import("../../src/modules/random/runtime.ts");
  const rt = new RandomRuntime();
  const settings = { cycle: 16, length: 0, low: 0, high: 16383, seed: 5, key: "t.r.value" };
  rt.tick(settings, 1);
  const before = rt.view();
  for (let seed = 6; seed <= 1005; seed++) {
    const next = { ...settings, seed };
    rt.reset(next);
    rt.tick(next, 0.25);
  }
  const after = rt.view();
  assert.equal(after.seed, 1005);
  assert.equal(after.pos, before.pos);
  assert.deepEqual(after.cur, [...before.cur, { from: before.pos, to: before.pos, value: after.value }]);
});

test("a reset does not begin the sweep of the scope again, only a start does", async () => {
  const { RandomRuntime } = await import("../../src/modules/random/runtime.ts");
  const rt = new RandomRuntime();
  const s = { cycle: 4, length: 0, low: 0, high: 16383, seed: 5, key: "t.r.value" };
  type V = { k: number; pos: number; cur: unknown[]; old: unknown[] };
  rt.tick(s, 0.25); // the first step: the loop and its first cycle begin there, and it counts no time
  rt.tick(s, 2); // two quarters: 8 sixteenths, two cycles
  let v = rt.view() as unknown as V;
  assert.equal(v.k, 2);
  assert.equal(v.pos, 8);
  // a reset: the steps count from 0 again, the trace goes on to the right
  rt.reset(s);
  v = rt.view() as unknown as V;
  assert.equal(v.k, 0);
  assert.equal(v.pos, 8, "the cursor stays where it was");
  assert.equal(v.old.length, 0, "no sweep before: the display is not wasted");
  rt.tick(s, 0.25); // the first step after the reset is step 0 of the loop: it does not move the cursor on
  v = rt.view() as unknown as V;
  assert.equal(v.pos, 8);
  assert.equal(v.k, 0);
  rt.tick(s, 1); // then the steps count again
  v = rt.view() as unknown as V;
  assert.equal(v.pos, 12);
  assert.equal(v.k, 1);
  // a start begins the sweep again at the left and keeps what was drawn as the sweep before
  rt.restart(s);
  v = rt.view() as unknown as V;
  assert.equal(v.pos, 0);
  assert.ok(v.old.length > 0);
});

test("the Faders are remembered with the project: where they were is where they are after a reload", async () => {
  const { serializeProject, parseProject } = await import("../../src/ui/project.ts");
  let c = addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "fader", 1), "midi-out", 2);
  // (no clock: it fades in ms)
  c = setConn({ ...c, track: "T" }, "fader", { slot: "clock" }, "none");
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  driveTo(lp, route, 0);
  lp.press("fader"); // fades up
  driveTo(lp, route, 500);
  driveTo(lp, route, 1000);
  const states = lp.saves(["fader", "gone"]) as Record<string, { level: number; target: number }>;
  assert.deepEqual(Object.keys(states), ["fader"], "only the Faders that exist");
  assert.ok(states.fader.level > 0 && states.fader.target === 1);
  // saved with the Track and read back
  const text = serializeProject({ name: "P", settings: {} as never, strips: [{ name: "T", chain: c, saves: states }] } as never);
  const back = parseProject(text);
  assert.ok(typeof back !== "string");
  const strip = (back as { strips: { saves?: typeof states }[] }).strips[0];
  assert.deepEqual(strip.saves, states);
  // a new live path starts where the old one was
  const lp2 = new LivePath();
  lp2.load(strip.saves!);
  lp2.frame(route);
  assert.deepEqual(lp2.saves(["fader"]), states);
});

test("the MIDI clock moves the Randoms: the same steps on the same ticks on every start, whatever the timer of the computer does (the timer moves nothing)", () => {
  let c = strip(["random", "random", "midi-out"]);
  const [a, b] = c.modules.slice(1, 3).map((m) => m.id);
  c = setKnob(setKnob(setKnob(c, a, "seed", 42), a, "cycle", 4), a, "id", 3);
  c = setKnob(setKnob(setKnob(c, b, "cycle", 1), b, "length", 4), b, "id", 4);
  c = setConn(c, b, { knob: "seed" }, { module: a, out: "value" });
  c = setConn(c, b, { slot: "reset" }, { module: a, out: "cycle" });
  const route = liveRouteOf(c)!;
  const value = (lp: LivePath, id: string) => (lp.stageView(id) as { value: number }).value;
  // a start with the timer of the computer at some phase: a tick of the clock every 20.8 ms (120 bpm), a step of the timer every 25 ms
  const run = (phase: number, before: number, timer = true): number[] => {
    const lp = new LivePath();
    let t = 0;
    for (let i = 0; i < before; i++) lp.tick(route, (t += 25));
    lp.restart(route);
    const seen: number[] = [];
    let nextTimer = t + phase;
    for (let n = 0; n < 48; n++) {
      const at = t + n * (500 / 24);
      while (timer && nextTimer <= at) {
        lp.tick(route, nextTimer);
        nextTimer += 25;
      }
      tick(lp, route);
      // the note of the step that begins on this tick reads the Randoms now
      if (n % 6 === 5) seen.push(value(lp, b));
    }
    return seen;
  };
  // with no step of the timer at all, only the ticks of the clock
  const first = run(0, 31, false);
  for (const [phase, before] of [[0, 31], [7, 11], [13, 40], [19, 3], [24, 90]]) assert.deepEqual(run(phase, before), first, `phase ${phase}`);
  assert.ok(new Set(first).size > 3, "and the steps are different values");
});

test("a Random has an event at the start of every cycle (`cycle`) and one at the start of every loop (`loop`): the start, a reset and the end of the length", () => {
  const events = (c: ReturnType<typeof strip>, id: string, ticks: number): { cycle: number[]; loop: number[] } => {
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    const out = { cycle: [] as number[], loop: [] as number[] };
    for (let i = 0; i < ticks; i++) {
      tick(lp, route);
      const v = lp.liveContext().stream?.record()!;
      if ((v[`${id}.cycle`] ?? [0])[0] >= 8192) out.cycle.push(i);
      if ((v[`${id}.loop`] ?? [0])[0] >= 8192) out.loop.push(i);
      lp.endFrame();
    }
    return out;
  };
  // a cycle of one sixteenth (6 ticks), a loop of four of them (24 ticks): the first tick starts it
  let c = setKnob(setKnob(strip(["random", "midi-out"]), "random", "cycle", 1), "random", "length", 4);
  const a = events(c, "random", 60);
  assert.deepEqual(a.cycle, [0, 6, 12, 18, 24, 30, 36, 42, 48, 54]);
  assert.deepEqual(a.loop, [0, 24, 48]);
  // the length ∞: the loop begins once, at the start
  c = setKnob(setKnob(strip(["random", "midi-out"]), "random", "cycle", 1), "random", "length", 0);
  const b = events(c, "random", 60);
  assert.equal(b.cycle.length, 10);
  assert.deepEqual(b.loop, [0]);
  // a reset from another Random's cycle begins a loop of the one that is reset, every time
  c = strip(["random", "random", "midi-out"]);
  const [first, second] = c.modules.slice(1, 3).map((m) => m.id);
  c = setKnob(setKnob(c, first, "cycle", 4), second, "cycle", 1);
  c = setConn(c, second, { slot: "reset" }, { module: first, out: "cycle" });
  assert.deepEqual(events(c, second, 60).loop, [0, 24, 48]);
  // a pulse is an event of one evaluation: it is gone in the next
  assert.equal(new Set(a.cycle.map((i) => i - 1)).size, a.cycle.length);
});

test("the `loop` of a Random of length 16 is on the step grid: the same steps as a Div of 16, also after a reset in the middle of a step", () => {
  // a Turing makes the events of a 1/16 clock: a Div of 16 counts them, and a Random with a cycle of one and a length of 16 counts them too; a key starts both again
  let c = strip(["turing", "div", "random", "midi-out"]);
  const [tu, dv, rn] = c.modules.slice(1, 4).map((m) => m.id);
  c = setKnob(setKnob(setKnob(c, dv, "div", 16), rn, "cycle", 1), rn, "length", 16);
  c = setConn(c, dv, { slot: "clk" }, { module: tu, out: "step" });
  c = setConn(c, rn, { slot: "step" }, { module: tu, out: "step" });
  c = addMidiInRow(c, "midi-in", "key", 36);
  c = setConn(c, dv, { slot: "reset" }, { module: "midi-in", out: "key 36" });
  c = setConn(c, rn, { slot: "reset" }, { module: "midi-in", out: "key 36" });
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const at = { div: [] as number[], loop: [] as number[] };
  for (let i = 0; i < 130; i++) {
    // the key between two steps: both begin their group with the next event (as a Div and a Random of the same reset do)
    if (i === 3) lp.handle(route, [0x90, 36, 100]);
    tick(lp, route);
    const v = lp.liveContext().stream?.record()!;
    if ((v[`${dv}.clk`] ?? [0])[0] >= 8192) at.div.push(i);
    if ((v[`${rn}.loop`] ?? [0])[0] >= 8192) at.loop.push(i);
    lp.endFrame();
  }
  // the first event opens both groups, the 17th one (16 × 6 ticks later) the next: no loop at the start that the Div does not have
  assert.deepEqual(at.div, [0, 6, 102]);
  assert.deepEqual(at.loop, at.div);
});

test("a Turing that a `loop` of a Random resets plays the same steps as one with no reset: the loop comes with the step 0 of the Random", () => {
  // the reference Turing makes the events of a 1/16 clock; the Random counts 16 of them for a loop and resets the other Turing with it
  let c = strip(["turing", "random", "turing", "midi-out"]);
  const [ref, rn, tu] = c.modules.slice(1, 4).map((m) => m.id);
  c = setKnob(setKnob(setKnob(c, rn, "cycle", 1), rn, "length", 16), rn, "seed", 3);
  c = setConn(c, rn, { slot: "step" }, { module: ref, out: "step" });
  c = setConn(c, tu, { slot: "reset" }, { module: rn, out: "loop" });
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const head = (id: string) => loopView(lp, id)?.lanes[0].head;
  for (let i = 0; i < 200; i++) {
    tick(lp, route);
    assert.equal(head(tu), head(ref), `tick ${i}: the reset falls on the step 0 of the Turing`);
    lp.endFrame();
  }
});

test("the cycle and the length of a Random take a number on their cable, combined with the knob by its mode; a patch saved when the cable was the value sends the same", async () => {
  const { addModule, emptyChain, setConn, setKnob, setListMode, upgradeChain, liveKnob, listModeOf } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule(stepped(emptyChain()), "knobs", 0), "random", 1);
  const [kn, rn] = c.modules.map((m) => m.id);
  const cyc = () => c.modules[1].knobs.find((k) => k.id === "cycle")!;
  assert.equal(cyc().value, 16);
  c = setConn(c, rn, { knob: "cycle" }, { module: kn, out: "knob 1" });
  assert.deepEqual([cyc().value, listModeOf(cyc()), cyc().input?.read], [1, 1, "number"], "a cable comes: offset, the knob at its lowest value");
  const ctx = (n: number) => ({ stream: Stream.from({ [`${kn}.knob 1`]: [n] }), buses: new Stream() });
  assert.equal(liveKnob(c, 1, "cycle", ctx(32)), 32, "cable 32 is cycle 32");
  c = setKnob(c, rn, "cycle", 5);
  assert.equal(liveKnob(c, 1, "cycle", ctx(32)), 36, "offset: the knob adds what it is above its lowest value");
  // the input scale is a factor on the number (100 % unless set otherwise)
  const { setScale } = await import("../../src/ui/strip.ts");
  assert.equal(liveKnob(setScale(c, rn, "cycle", 0.5), 1, "cycle", ctx(32)), 16 + 4, "50 %: half of 32, and the knob adds 4");
  assert.equal(liveKnob(setScale(c, rn, "cycle", -0.25), 1, "cycle", ctx(32)), 1, "a negative scale takes away: 4 - 8, kept inside the range");
  c = setListMode(c, rn, "cycle", 0);
  assert.equal(liveKnob(c, 1, "cycle", ctx(32)), 32, "ignore: the number alone");
  // a patch of before: the knob was its input (external); it loads in offset with the knob at its lowest value: the number alone, as before
  const old = JSON.parse(JSON.stringify(setListMode(c, rn, "cycle", 1)));
  old.modules[1].knobs = old.modules[1].knobs.map((k: { id: string }) => (k.id === "cycle" ? { ...k, external: true, value: 300, listMode: undefined } : k));
  const up = upgradeChain(old);
  const u = up.modules[1].knobs.find((k) => k.id === "cycle")!;
  assert.deepEqual([u.value, listModeOf(u), "external" in u], [1, 1, false]);
  assert.equal(liveKnob(up, 1, "cycle", ctx(32)), 32);
  assert.equal(JSON.stringify(upgradeChain(JSON.parse(JSON.stringify(up)))), JSON.stringify(up), "once: a second load changes nothing");
});

test("random: count runs 1 … cycles and starts again with the loop; cycles is ⌈length / cycle⌉, 0 for ∞; past 16383 it starts again at 1", async () => {
  const run = (cycle: number, length: number, steps: number): { counts: number[]; cycles: number } => {
    let c = strip(["random", "midi-out"]);
    const r = c.modules[1].id;
    c = setKnob(setKnob(setKnob(c, r, "seed", 5), r, "cycle", cycle), r, "length", length);
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    let t = 0;
    driveTo(lp, route, t);
    const counts: number[] = [];
    for (let i = 0; i < steps; i++) {
      t += 125; // a sixteenth at 120 bpm: one step
      driveTo(lp, route, t);
      counts.push(lp.liveContext().stream!.read(handleOf(`${r}.count`))?.[0] ?? -1);
    }
    return { counts, cycles: lp.liveContext().stream!.read(handleOf(`${r}.cycles`))?.[0] ?? -1 };
  };
  const a = run(1, 16, 17);
  assert.deepEqual(a.counts, [...Array.from({ length: 16 }, (_x, i) => i + 1), 1], "cycle 1, length 16: 1 … 16, then 1");
  assert.equal(a.cycles, 16);
  assert.equal(run(12, 36, 1).cycles, 3);
  assert.equal(run(14, 30, 1).cycles, 3, "starts at 0, 14, 28");
  const b = run(4, 0, 12);
  assert.equal(b.cycles, 0, "length ∞: no end");
  assert.deepEqual(b.counts.filter((_x, i) => i % 4 === 0), [1, 2, 3], "∞: it keeps counting");
  // the 14 bit wrap, on the runtime itself
  const { RandomRuntime } = await import("../../src/modules/random/runtime.ts");
  const rt = new RandomRuntime();
  const s = { cycle: 1, length: 0, low: 0, high: 16383, seed: 5, key: "k" };
  rt.tick(s, 0.25);
  rt.counted = 16383;
  rt.tick(s, 0.25);
  assert.equal(rt.counted, 1, "past 16383: 1 again");
});

test("random: progress is how far it is into its cycle, the step that plays counted as done: 1/32 on the first step of a cycle of 32, full on its last; a cycle of one step is always full", () => {
  const run = (cycle: number, length: number, steps: number): number[] => {
    let c = strip(["random", "midi-out"]);
    const r = c.modules[1].id;
    c = setKnob(setKnob(setKnob(c, r, "seed", 5), r, "cycle", cycle), r, "length", length);
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    let t = 0;
    driveTo(lp, route, t);
    const seen: number[] = [];
    for (let i = 0; i < steps; i++) {
      t += 125;
      driveTo(lp, route, t);
      seen.push(lp.liveContext().stream!.read(handleOf(`${r}.progress`))?.[0] ?? -1);
    }
    return seen;
  };
  const p = run(32, 64, 33);
  assert.equal(p[0], Math.round((1 / 32) * 16383), "the first step of the cycle");
  assert.equal(p[15], 8192, "halfway: the 16th step of 32");
  assert.equal(p[31], 16383, "the last step of the cycle: full");
  assert.equal(p[32], Math.round((1 / 32) * 16383), "a new cycle: its first step again");
  assert.ok(run(1, 16, 5).every((v) => v === 16383), "a cycle of one step is always full");
});
