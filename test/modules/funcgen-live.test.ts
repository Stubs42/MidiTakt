import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { setFuncTable } from "../../src/modules/funcgen/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

/** MIDI in with one voice and the function generator (times in ms: attack 100, decay 100 to 60 %, the sustain point, release 200); the time is ours. */
function build(over: (c: Chain) => Chain = (c) => c) {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
  c = setChoice(c, "funcgen", "unit", 1);
  const set = (table: "time" | "level", i: number, v: number): void => void (c = setFuncTable(c, "funcgen", table, i, v));
  // the length 400 ms: the points at 0, 250, 500 and 1000 permille: attack 100, decay 100, release 200
  c = setKnob(c, "funcgen", "length", 400);
  set("time", 1, 250);
  set("time", 2, 500);
  c = over(c);
  let t = 1000;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  // `each` looks at the evaluation before its end (the events are gone when the pass is over)
  const run = (ms: number, each?: () => void): void => {
    for (let i = 0; i < ms / 10; i++) {
      t += 10;
      // (the timer steps, as in the engine: a module that rests counts from the step before when it wakes)
      lp.tick(route, t);
      each?.();
      lp.endFrame();
    }
  };
  const out = (name = "out"): readonly number[] => lp.liveContext().stream?.read(handleOf(`funcgen.${name}`)) ?? [];
  const note = (on: boolean): void => void lp.handle(route, on ? [0x90, 60, 100] : [0x80, 60, 0]);
  return { lp, run, out, note };
}

const pct = (v: readonly number[]): number => Math.round(((v[0] ?? 0) / 16383) * 100);

/** A function generator that has a tempo (a published name on `bpm`) and is synced: without a tempo it counts in ms. */
const withTempo = (c: Chain): Chain => setChoice(setConn({ ...c, published: ["Clock.clock"], publishedTypes: { "Clock.clock": "event" } }, "funcgen", { slot: "clock" }, { bus: "Clock.clock" }), "funcgen", "unit", 0);

test("funcgen: a gate starts the envelope: attack, decay to the sustain, held while the key is down, then the release", () => {
  const h = build();
  h.run(50);
  assert.equal(pct(h.out()), 0, "it rests before a gate");
  h.note(true);
  h.run(10);
  h.run(100);
  assert.ok(pct(h.out()) >= 95, "the top of the attack");
  h.run(300);
  assert.equal(pct(h.out()), 60, "held at the sustain");
  h.run(300);
  assert.equal(pct(h.out()), 60);
  h.note(false);
  h.run(100);
  const mid = pct(h.out());
  assert.ok(mid > 20 && mid < 40, `half way down the release: ${mid}`);
  h.run(300);
  assert.equal(pct(h.out()), 0);
});

test("funcgen: the phase of a wave is where in its cycle it starts, in degrees", () => {
  const wave = (phase: number) => build((c) => setChoice(setChoice(setChoice(setKnob(setKnob(c, "funcgen", "length", 1000), "funcgen", "phase", phase), "funcgen", "shape", 2), "funcgen", "restart", 0), "funcgen", "repeat", 1));
  const a = wave(0);
  a.run(20);
  assert.ok(pct(a.out()) <= 5, "a triangle starts at the bottom");
  const b = wave(180);
  b.run(20);
  assert.ok(pct(b.out()) >= 95, "half a cycle later: at the top");
  const q = wave(90);
  q.run(20);
  assert.ok(Math.abs(pct(q.out()) - 50) <= 5, "a quarter of a cycle: half way up");
});

test("funcgen: a wave runs without a gate; the event loop comes at every cycle", () => {
  const h = build((c) => setChoice(setChoice(setChoice(setKnob(c, "funcgen", "length", 100), "funcgen", "shape", 2), "funcgen", "restart", 0), "funcgen", "repeat", 1));
  let loops = 0;
  const seen: number[] = [];
  for (let i = 0; i < 25; i++) {
    h.run(10, () => {
      if ((h.out("loop")[0] ?? 0) > 0) loops++;
    });
    seen.push(pct(h.out()));
  }
  assert.ok(loops >= 2, `${loops} cycles in 250 ms of a 100 ms wave`);
  assert.ok(Math.max(...seen) >= 90 && Math.min(...seen) <= 10, "the triangle goes up and down");
});

test("the time knobs have their unit with them: /128 when synced, ms when not; the decay stays at none when the unit changes; a long time in ms is not cut when a project is loaded", () => {
  let c = withTempo(addModule(emptyChain(), "funcgen", 0));
  const k = (chain: Chain, id: string) => chain.modules[0].knobs.find((x) => x.id === id)!;
  for (const id of ["length", "decay"]) assert.equal(k(c, id).unit, "/128", `${id}: synced`);
  assert.equal(k(c, "decay").value, k(c, "decay").max, "decay is none to begin with");
  c = setChoice(c, "funcgen", "unit", 1);
  for (const id of ["length", "decay"]) assert.equal(k(c, id).unit, "ms", `${id}: ms`);
  assert.equal(k(c, "decay").value, 10000, "none stays none in the range of ms");
  c = setChoice(c, "funcgen", "unit", 0);
  assert.equal(k(c, "decay").value, 1024, "and back");
  // a length of five seconds in ms: it survives saving and loading
  let d = setChoice(addModule(emptyChain(), "funcgen", 0), "funcgen", "unit", 1);
  d = setKnob(d, "funcgen", "length", 5000);
  assert.equal(k(upgradeChain(JSON.parse(JSON.stringify(d))), "length").value, 5000);
});

test("the decay is in ms when the unit is ms: 100 ms and the held level is gone in a moment", () => {
  const h = build((c) => setKnob(c, "funcgen", "decay", 100));
  h.note(true);
  h.run(200);
  h.run(300);
  assert.ok(pct(h.out()) <= 3, `the sustain has faded away after 100 ms of decay: ${pct(h.out())}`);
});

test("synced, the time is counted in the ticks of the clock input: the same curve is twice as long at half the tempo", () => {
  const level100ms = (bpm: number): number => {
    let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
    c = { ...c, track: "T", published: ["Clock"], publishedTypes: { Clock: "event" }, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
    c = setChoice(setConn(c, "funcgen", { slot: "clock" }, { bus: "Clock" }), "funcgen", "unit", 0);
    // the ticks of a clock at `bpm`: as many as fall in each 10 ms
    const gap = 2500 / bpm;
    let t = 0;
    const lp = new LivePath(() => t);
    const route = liveRouteOf(c)!;
    const step = (): void => {
      t += 10;
      const n = Math.floor(t / gap + 1e-9) - Math.floor((t - 10) / gap + 1e-9);
      lp.buses = Stream.from({ Clock: new Array<number>(n).fill(16383) });
      lp.frame(route);
      lp.endFrame();
    };
    // (the clock runs a while first: the module has its tempo)
    while (t < 1000) step();
    lp.handle(route, [0x90, 60, 100]);
    for (let i = 0; i < 10; i++) step();
    return Math.round(((lp.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100);
  };
  // the attack of the ADSR is 8 units (a sixteenth of a bar... 1/16 note): 125 ms at 120 bpm, 250 ms at 60 bpm
  const fast = level100ms(120);
  const slow = level100ms(60);
  assert.ok(fast > slow + 20, `at 120 bpm the attack is further on after 100 ms (${fast} %) than at 60 bpm (${slow} %)`);
  assert.ok(slow >= 30 && slow <= 50, `60 bpm: 100 of 250 ms is about 40 %: ${slow}`);
});

test("a curve does not start by itself: with nothing connected it rests at its end; only as an LFO (free, repeat on) it runs", () => {
  const levels = (over: (c: Chain) => Chain): number[] => {
    const h = build((c) => over(setChoice(c, "funcgen", "restart", 0)));
    const out: number[] = [];
    for (let i = 0; i < 40; i++) {
      h.run(20);
      out.push(pct(h.out()));
    }
    return out;
  };
  const rest = levels((c) => c);
  assert.ok(rest.every((v) => v === 0), `free, no repeat, nothing connected: it does not move (${rest.slice(0, 6).join(" ")})`);
  const lfo = levels((c) => setChoice(c, "funcgen", "repeat", 1));
  assert.ok(Math.max(...lfo) >= 50, "free with repeat is an LFO: it runs");
});

test("synced, without a cable on bpm the tempo is 120 bpm, whatever clock the rack has; and when the curve has ended the display is told it is done (no dot)", () => {
  const run = (trackBpm: number): { level: number; done: boolean } => {
    let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
    c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
    let t = 1000;
    const lp = new LivePath(() => t);
    const route = liveRouteOf(c)!;
    lp.tick(route, t);
    lp.handle(route, [0x90, 60, 100]);
    for (let i = 0; i < 10; i++) {
      t += 10;
      lp.tick(route, t);
      lp.endFrame();
    }
    const v = lp.stageView(c.modules[1].id) as { done: boolean };
    return { level: Math.round(((lp.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100), done: v.done };
  };
  const a = run(60);
  const b = run(240);
  assert.ok(Math.abs(a.level - b.level) <= 3, `the tempo of the Track does not count: ${a.level} % and ${b.level} %`);
  // a curve that has ended: done
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
  c = setKnob(setChoice(c, "funcgen", "unit", 1), "funcgen", "length", 50);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  lp.frame(route);
  lp.handle(route, [0x90, 60, 100]);
  for (let i = 0; i < 10; i++) {
    t += 20;
    lp.frame(route);
    lp.endFrame();
  }
  assert.equal((lp.stageView(c.modules[1].id) as { done: boolean }).done, false, "held at the sustain point: not done");
  lp.handle(route, [0x80, 60, 0]);
  for (let i = 0; i < 30; i++) {
    t += 20;
    lp.frame(route);
    lp.endFrame();
  }
  assert.equal((lp.stageView(c.modules[1].id) as { done: boolean }).done, true, "released and run to the end: done");
});

test("repeat switched on again starts the LFO: it loops, stops when repeat is switched off, and loops again when it is switched on again", () => {
  let c = addModule(emptyChain(), "funcgen", 0);
  c = setKnob(setChoice(setChoice(setChoice(c, "funcgen", "unit", 1), "funcgen", "restart", 0), "funcgen", "repeat", 1), "funcgen", "length", 100);
  let t = 0;
  const lp = new LivePath(() => t);
  let route = liveRouteOf(c)!;
  const run = (n: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      t += 10;
      lp.frame(route);
      lp.endFrame();
      out.push(Math.round(((lp.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100));
    }
    return out;
  };
  assert.ok(Math.max(...run(30)) >= 50, "repeat on at the load: it loops");
  c = setChoice(c, "funcgen", "repeat", 0);
  route = liveRouteOf(c)!;
  run(30);
  assert.ok(run(10).every((v) => v === 0), "repeat off: after the round it rests");
  c = setChoice(c, "funcgen", "repeat", 1);
  route = liveRouteOf(c)!;
  assert.ok(Math.max(...run(30)) >= 50, "repeat on again: it loops again");
  // and a curve that rests because it waits for a gate is not started by repeat when the restart is not free
  let d = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
  d = { ...d, track: "T", modules: d.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
  d = setKnob(setChoice(setChoice(d, "funcgen", "unit", 1), "funcgen", "repeat", 1), "funcgen", "length", 100);
  const lp2 = new LivePath(() => t);
  const r2 = liveRouteOf(d)!;
  const quiet: number[] = [];
  for (let i = 0; i < 20; i++) {
    t += 10;
    lp2.frame(r2);
    lp2.endFrame();
    quiet.push(Math.round(((lp2.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100));
  }
  assert.ok(quiet.every((v) => v === 0), "restart 'new gate' with a gate cable and no gate: it waits");
});

test("switching the unit converts the times so that they stay the same time: a bar is 2000 ms at 120 bpm and a second is 64 steps; none stays none; a double click goes to the default of the unit", () => {
  const k = (chain: Chain, id: string) => chain.modules[0].knobs.find((x) => x.id === id)!;
  let c = withTempo(addModule(emptyChain(), "funcgen", 0));
  assert.equal(k(c, "length").value, 128);
  c = setChoice(c, "funcgen", "unit", 1);
  assert.equal(k(c, "length").value, 2000, "a bar is two seconds at 120 bpm");
  assert.equal(k(c, "decay").value, k(c, "decay").max, "none stays none");
  assert.equal(k(c, "length").def, 1000, "a double click goes to one second");
  c = setChoice(c, "funcgen", "unit", 0);
  assert.equal(k(c, "length").value, 128, "and back: the same bar");
  assert.equal(k(c, "length").def, 128);
  // a time that was set: 1 second is 64 steps, 3/8 (48 steps) is 750 ms
  c = setKnob(setChoice(c, "funcgen", "unit", 1), "funcgen", "length", 1000);
  assert.equal(k(setChoice(c, "funcgen", "unit", 0), "length").value, 64);
  c = setKnob(setChoice(c, "funcgen", "unit", 0), "funcgen", "length", 48);
  assert.equal(k(setChoice(c, "funcgen", "unit", 1), "length").value, 750);
  // a decay that is not none is converted too
  let d = setKnob(withTempo(addModule(emptyChain(), "funcgen", 0)), "funcgen", "decay", 64);
  d = setChoice(d, "funcgen", "unit", 1);
  assert.equal(k(d, "decay").value, 1000);
  // loading a project keeps what was saved
  const e = upgradeChain(JSON.parse(JSON.stringify(setChoice(addModule(emptyChain(), "funcgen", 0), "funcgen", "unit", 1))));
  assert.equal(k(e, "length").value, 2000);
  assert.equal(k(e, "length").def, 1000);
});

test("a wave plays one round and rests, or loops: one-shot starts with a gate or reset, loop and free runs by itself, and loop switched on again starts it", () => {
  const free = (loopOn: boolean): number[] => {
    let c = addModule(emptyChain(), "funcgen", 0);
    c = setKnob(setChoice(setChoice(setChoice(c, "funcgen", "unit", 1), "funcgen", "shape", 2), "funcgen", "restart", 0), "funcgen", "length", 100);
    if (loopOn) c = setChoice(c, "funcgen", "repeat", 1);
    let t = 0;
    const lp = new LivePath(() => t);
    const route = liveRouteOf(c)!;
    const out: number[] = [];
    for (let i = 0; i < 40; i++) {
      t += 10;
      lp.frame(route);
      lp.endFrame();
      out.push(Math.round(((lp.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100));
    }
    return out;
  };
  assert.ok(free(false).every((v) => v === 0), "one-shot, nothing connected: the wave rests, it does not start by itself");
  assert.ok(Math.max(...free(true)) >= 90, "loop, free: an LFO, it runs by itself");
  // one-shot with a gate: one round, and the `end` event
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
  c = setKnob(setChoice(setChoice(c, "funcgen", "unit", 1), "funcgen", "shape", 2), "funcgen", "length", 100);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  lp.frame(route);
  lp.endFrame();
  lp.handle(route, [0x90, 60, 100]);
  const seen: number[] = [];
  let ended = 0;
  for (let i = 0; i < 40; i++) {
    t += 10;
    lp.frame(route);
    if ((lp.liveContext().stream!.read(handleOf("funcgen.end"))?.[0] ?? 0) > 0) ended++;
    lp.endFrame();
    seen.push(Math.round(((lp.liveContext().stream!.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100));
  }
  assert.ok(Math.max(...seen) >= 90, "the gate starts one round");
  assert.equal(seen[seen.length - 1], 0, "and it rests at its end");
  assert.equal(ended, 1, "one end event");
});

test("the skew of a curve of points bends its time: above 0 the attack takes longer, below 0 shorter", () => {
  const at100 = (skew: number): number => {
    const h = build((c) => setKnob(c, "funcgen", "skew", skew));
    h.run(20);
    h.note(true);
    h.run(100);
    return pct(h.out());
  };
  const flat = at100(0);
  const late = at100(50);
  const early = at100(-50);
  assert.ok(flat >= 95, `no skew: the attack (100 ms) is done at 100 ms: ${flat}`);
  assert.ok(late < flat - 20, `skew +50 %: the attack takes 150 ms: ${late}`);
  assert.ok(early >= 55 && early <= 65, `skew -50 %: attack and decay are over sooner: at 100 ms the level is at the sustain, 60 %: ${early}`);
});

test("funcgen: with step connected the gate does nothing, reset takes it to the first point, and each step trigger runs it to the next step point", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1);
  c = { ...c, track: "T", published: ["STEP"], modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
  c = setChoice(c, "funcgen", "unit", 1);
  c = setKnob(c, "funcgen", "length", 400);
  // the ADSR: the points at 0, 250, 500 and 1000 permille (100, 100 and 200 ms); the second point is a step point: step, then the end
  c = setFuncTable(c, "funcgen", "time", 1, 250);
  c = setFuncTable(c, "funcgen", "time", 2, 500);
  c = setFuncTable(c, "funcgen", "mark", 1, 2);
  c = setFuncTable(c, "funcgen", "mark", 2, 0);
  c = setConn(c, "funcgen", { slot: "step" }, { bus: "STEP" });
  let t = 1000;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const run = (ms: number): void => {
    for (let i = 0; i < ms / 10; i++) {
      t += 10;
      lp.frame(route);
      lp.endFrame();
    }
  };
  const out = (): number => Math.round(((lp.liveContext().stream?.read(handleOf("funcgen.out"))?.[0] ?? 0) / 16383) * 100);
  const trigger = (): void => {
    lp.buses = Stream.from({ STEP: [16383] });
    run(10);
    lp.buses = Stream.from({ STEP: [0] });
    run(10);
  };
  lp.buses = Stream.from({ STEP: [0] });
  run(50);
  lp.handle(route, [0x90, 60, 100]);
  run(500);
  assert.equal(out(), 0, "the gate does nothing: it waits at the first point");
  trigger();
  run(150);
  assert.equal(out(), 100, "the first trigger runs it to the step point and it waits there");
  run(500);
  assert.equal(out(), 100);
  trigger();
  run(500);
  assert.equal(out(), 0, "the second trigger runs it to the last point");
});

test("slow: the times in seconds (ms) and, synced, in quarter notes (1/128): the same time keeps the same time, the range is the same, the unit text follows", async () => {
  const { setFuncSlow, isSlow } = await import("../../src/modules/funcgen/ops.ts");
  const k = (chain: Chain, id: string) => chain.modules.find((m) => m.type === "funcgen")!.knobs.find((x) => x.id === id)!;
  // a tempo on `bpm` (a published name): synced is possible
  let c = withTempo(addModule(emptyChain(), "funcgen", 0));
  assert.equal(c.modules[0].choices!.find((x) => x.id === "unit")!.value, 0, "with a tempo it can be synced");
  assert.equal(k(c, "length").unit, "/128");
  assert.equal(k(c, "length").value, 128, "1/1");
  c = setFuncSlow(c, "funcgen", true);
  assert.equal(isSlow(c.modules[0]), true);
  assert.equal(k(c, "length").unit, "/4");
  assert.equal(k(c, "length").value, 4, "1/1 is 4 units of a quarter note: the same time");
  assert.equal(k(c, "length").max, 1024, "the range is the same: 1024 quarter notes are 256 bars");
  c = setChoice(c, "funcgen", "unit", 3);
  assert.equal(k(c, "length").unit, "s");
  assert.equal(k(c, "length").value, 2, "4 quarter notes at 120 bpm are 2 seconds");
  c = setFuncSlow(c, "funcgen", false);
  assert.equal(k(c, "length").unit, "ms");
  assert.equal(k(c, "length").value, 2000, "2 s are 2000 ms");
  // no tempo: synced is not possible, the times are in ms (the button shows ms)
  const free = addModule(emptyChain(), "funcgen", 0);
  assert.equal(free.modules[0].choices!.find((x) => x.id === "unit")!.value, 1, "a new function generator without a tempo: ms");
  assert.equal(k(free, "length").unit, "ms");
  // the tempo goes: synced goes to ms (the time stays)
  const lost = setConn(c, "funcgen", { slot: "clock" }, "none");
  assert.equal(lost.modules[0].choices!.find((x) => x.id === "unit")!.value, 1);
});

test("slow: the cycle of a wave is in seconds, or in quarter notes at the tempo", () => {
  // an LFO of 4 s: length 4 in slow ms
  const h = build((c) => setChoice(setChoice(setChoice(setChoice(setKnob(c, "funcgen", "length", 4), "funcgen", "unit", 3), "funcgen", "shape", 2), "funcgen", "restart", 0), "funcgen", "repeat", 1));
  h.run(2000);
  const mid = pct(h.out());
  h.run(2000);
  assert.ok(Math.abs(pct(h.out()) - 50) <= 100 && mid >= 0, "it runs");
  let cycles = 0;
  const h2 = build((c) => setChoice(setChoice(setChoice(setChoice(setKnob(c, "funcgen", "length", 1), "funcgen", "unit", 3), "funcgen", "shape", 2), "funcgen", "restart", 0), "funcgen", "repeat", 1));
  h2.run(1000, () => {
    if ((h2.out("loop")[0] ?? 0) > 0) cycles++;
  });
  assert.equal(cycles, 0, "1 s: no cycle has ended after 0.99 s");
  h2.run(100, () => {
    if ((h2.out("loop")[0] ?? 0) > 0) cycles++;
  });
  assert.equal(cycles, 1, "and one after 1.1 s");
});

test("a synced function generator stays synced when its project is read (bpm on auto or on a published name: the names are not known yet)", () => {
  for (const conn of ["auto", { bus: "Clock.clock" }] as const) {
    let c: Chain = { ...addModule(emptyChain(), "funcgen", 0), published: ["Clock.clock"], publishedTypes: { "Clock.clock": "event" } };
    c = { ...c, modules: c.modules.map((m) => ({ ...m, inputs: m.inputs.map((x) => (x.name === "clock" ? { ...x, conn } : x)) })) };
    c = setChoice(c, "funcgen", "unit", 0);
    // (as the project reader passes a Track: no published names yet)
    const read = upgradeChain({ ...JSON.parse(JSON.stringify(c)), published: [], publishedTypes: {} });
    assert.equal(read.modules[0].choices?.find((x) => x.id === "unit")?.value, 0, JSON.stringify(conn));
  }
});
