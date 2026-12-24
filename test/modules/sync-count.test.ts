// Sync counts ticks: a synced Funcgen, Fader or Slew counts the ticks of its `clock` input, not the ms of a measured tempo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { setFuncTable } from "../../src/modules/funcgen/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import type { FaderState } from "../../src/modules/fader/runtime.ts";

/** MIDI in (one voice) and the module `kind`, its `clock` on the bus "Clock" (or none); the ticks come at uneven gaps (about 120 bpm) on the steps of a 10 ms timer. */
function rig(kind: string, over: (c: Chain) => Chain, clock = true) {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), kind, 1);
  c = { ...c, track: "T", published: ["Clock"], publishedTypes: { Clock: "event" }, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m)) };
  c = setConn(c, kind, { slot: "clock" }, clock ? { bus: "Clock" } : "none");
  c = over(c);
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const gaps = [14, 27, 19, 23];
  let g = 0;
  let next = gaps[0];
  let stopped = false;
  /** the ticks the next step brings */
  const coming = (): number => {
    if (stopped) return 0;
    let n = 0;
    for (let x = next, k = g; x <= t + 10; k++, x += gaps[(k + 1) % gaps.length]) n++;
    return n;
  };
  /** one step of the timer: its ticks, and what `look` reads in it */
  const step = (look?: () => void): number => {
    t += 10;
    let n = 0;
    if (!stopped) while (next <= t) {
      n++;
      g++;
      next += gaps[g % gaps.length];
    }
    lp.buses = Stream.from({ Clock: new Array<number>(n).fill(16383) });
    lp.tick(route, t);
    look?.();
    lp.endFrame();
    // (a message between two steps sees no ticks: in the engine it is a pass of its own)
    lp.buses = new Stream();
    return n;
  };
  const stop = (on: boolean): void => {
    stopped = on;
    // (the ticks go on from the step after)
    if (!on) next = t + 10;
  };
  const read = (name: string): readonly number[] => lp.liveContext().stream?.read(handleOf(name)) ?? [];
  const note = (on: boolean): void => void lp.handle(route, on ? [0x90, 60, 100] : [0x80, 60, 0]);
  return { lp, route, step, coming, stop, read, note, now: () => t, nudge: (ms: number) => void (t += ms) };
}

/** A Funcgen of 4 bars (16 quarter notes, slow sync): one round, no sustain point, a new gate starts it. */
const fourBars = (c: Chain): Chain => {
  c = setChoice(setChoice(setChoice(c, "funcgen", "unit", 2), "funcgen", "restart", 1), "funcgen", "repeat", 0);
  c = setKnob(c, "funcgen", "length", 16);
  return setFuncTable(c, "funcgen", "mark", 2, 0);
};

/** Start the curve on a step with a tick; then count the ticks after it until `end` is high: the count at that step, and the steps before it with fewer than 384. */
function runToEnd(r: ReturnType<typeof rig>, during?: (ticks: number) => void, after = 0): { at: number; early: boolean; onTick: boolean } {
  while (r.now() < 1000) r.step();
  // (the note comes right after a tick, as a note on the beat of a sequencer comes after its clock; `after` ms later, a pass of its own)
  while (r.step() === 0);
  r.nudge(after);
  r.note(true);
  let count = 0;
  for (let i = 0; i < 2000; i++) {
    let end = false;
    const n = r.step(() => (end = (r.read("funcgen.end")[0] ?? 0) > 0));
    count += n;
    during?.(count);
    if (end) return { at: count, early: false, onTick: n > 0 };
    if (count >= 384) return { at: count, early: true, onTick: false };
  }
  return { at: -1, early: false, onTick: false };
}

test("a synced Funcgen of 4 bars started on a tick ends at the evaluation of the 384th tick after it, with ticks at uneven gaps", () => {
  const r = rig("funcgen", fourBars);
  const { at, early } = runToEnd(r);
  assert.ok(!early && at >= 384 && at <= 385, `the end comes at the step of the 384th tick (a step may bring two): at ${at}`);
});

test("a note that comes a moment after its tick (a pass of its own) starts on that tick: the curve still ends at the step of its 384th tick", () => {
  const r = rig("funcgen", fourBars);
  const { at, early, onTick } = runToEnd(r, undefined, 1);
  assert.ok(!early && onTick && at >= 384 && at <= 385, `the end comes at the step of the 384th tick, not a step after it: at ${at}, on a tick ${onTick}`);
});

test("a synced curve stands while the clock stops and goes on after it, ending on its tick", () => {
  const r = rig("funcgen", fourBars);
  const levels: number[] = [];
  let stoppedAt = -1;
  const { at, early } = runToEnd(r, (count) => {
    if (stoppedAt < 0 && count >= 100) {
      stoppedAt = count;
      r.stop(true);
      for (let i = 0; i < 60; i++) {
        r.step();
        levels.push(r.read("funcgen.out")[0] ?? 0);
      }
      r.stop(false);
    }
  });
  assert.ok(stoppedAt > 0);
  const still = levels.slice(5);
  assert.ok(still.every((v) => v === still[0]), `the level stands while no tick comes: ${still.slice(0, 8).join(" ")}`);
  assert.ok(!early && at >= 384 && at <= 385, `after the stop it ends at the step of its 384th tick: at ${at}`);
});

test("a synced Fader of 4 quarter notes is at its max at the 96th tick", () => {
  const r = rig("fader", (c) => setKnob(c, "fader", "in", 4));
  const level = (): number => (r.lp.stageView("fader") as FaderState).level;
  while (r.now() < 1000) r.step();
  while (r.step() === 0);
  r.lp.press("fader");
  let count = 0;
  let before = 0;
  while (count < 96 && r.now() < 10000) {
    before = level();
    count += r.step();
  }
  assert.ok(count <= 97, `the step of the 96th tick: ${count}`);
  assert.equal(level(), 1, "at the step of the 96th tick it is at its max");
  assert.ok(before < 1, `not before: ${before}`);
});

test("a synced Slew in time mode reaches its input at its tick", () => {
  // a quarter note (256 of 1024 of a whole note): 24 ticks
  const r = rig("slew", (c) => setKnob(setConn(c, "slew", { slot: "in" }, { module: "midi-in", out: "velocity" }), "slew", "slew", 256));
  const out = (): number => r.read("slew.out")[0] ?? 0;
  // (a first key: the voice is at its velocity; it stays when the key is up)
  r.lp.handle(r.route, [0x90, 60, 1]);
  r.step();
  r.note(false);
  while (r.now() < 1000) r.step();
  while (r.step() === 0);
  r.lp.handle(r.route, [0x90, 61, 100]);
  let at = 0;
  let count = 0;
  let before = at;
  let stood = true;
  let stopped = false;
  while (count < 24 && r.now() < 10000) {
    before = at;
    count += r.step(() => (at = out()));
    // (the clock stops a while on the way: the Slew stands)
    if (count >= 10 && !stopped) {
      stopped = true;
      r.stop(true);
      for (let i = 0; i < 30; i++) r.step();
      const held = out();
      for (let i = 0; i < 10; i++) r.step(() => void (stood &&= out() === held));
      r.stop(false);
    }
  }
  assert.ok(stood, "it stands while the clock stops");
  assert.ok(count <= 25, `the step of the 24th tick: ${count}`);
  assert.equal(at, 100 * 128, "at the step of its 24th tick it is at its input");
  assert.ok(before < 100 * 128 && before > 0, `on its way before: ${before}`);
});

test("without a clock cable they run in ms as before: a Funcgen of 4 quarter notes (slow s: 4 s) is not counted in ticks, a Fader of 4 quarters takes 2 s", () => {
  const f = rig("fader", (c) => setKnob(c, "fader", "in", 4), false);
  f.lp.press("fader");
  while (f.now() < 1000) f.step();
  assert.equal(Math.round((f.lp.stageView("fader") as FaderState).level * 100), 50, "a second of 2: half");
  const g = rig("funcgen", (c) => setKnob(setChoice(setChoice(c, "funcgen", "unit", 1), "funcgen", "restart", 1), "funcgen", "length", 400), false);
  g.step();
  const from = g.now();
  g.note(true);
  g.step();
  g.note(false);
  let end = -1;
  for (let i = 0; i < 100 && end < 0; i++) g.step(() => void ((g.read("funcgen.end")[0] ?? 0) > 0 && (end = g.now() - from)));
  // (a key that is let go before the sustain point: the curve runs through)
  assert.ok(end >= 390 && end <= 410, `a curve of 400 ms ends after 400 ms: ${end}`);
});
