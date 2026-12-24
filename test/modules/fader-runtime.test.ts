import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { legacyRoute } from "../legacy.ts";
import { faderNodeOf } from "../../src/modules/fader/live.ts";
import type { FaderState } from "../../src/modules/fader/runtime.ts";

const view = (p: LivePath, id = "f"): FaderState => p.stageView(id) as FaderState;

const fader = (over: object = {}) => ({ id: "f", inBeats: 4, outBeats: 2, max: () => 100, min: () => 0, clock: () => null as number[] | null, toggle: { key: "midi-in.gate" } as { key: string } | null, gate: null as { key: string } | null, ...over });
const faderRoute = (f = fader(), cc = 7) => legacyRoute({ outChannel: 1, passNotes: false, inKeys: [36], ccRows: [{ cc, key: "f.level", read: (ctx: { stream?: Stream }) => ctx.stream?.read(handleOf("f.level")) ?? null }], nodes: [faderNodeOf(f as never)] });

test("a Fader starts faded out; an event fades it in over its time, a second event fades it out, turning around where it is", () => {
  const p = new LivePath();
  const r = faderRoute();
  // 120 bpm: a quarter note is 500 ms, fade in 4 quarters = 2 s, fade out 2 quarters = 1 s
  assert.deepEqual(p.tick(r, 0), [[0xb0, 7, 0]]); // the first tick sends the level: 0
  assert.deepEqual(p.tick(r, 20), []);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]); // the key that toggles
  // (a rest counts one step at most, PASSES step 5, stage 3: the step after the press starts the fade)
  p.tick(r, 30);
  assert.deepEqual(p.tick(r, 1020), [[0xb0, 7, 50]]); // one second of two: half of the maximum 100
  assert.deepEqual(p.tick(r, 1520), [[0xb0, 7, 75]]);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]); // toggled again: fade out from 75 %
  assert.deepEqual(p.tick(r, 1770), [[0xb0, 7, 50]]); // a quarter of a second of one: 25 % less
  assert.deepEqual(p.tick(r, 2520), [[0xb0, 7, 0]]);
  assert.deepEqual(p.tick(r, 3000), []); // at the end it stays
});

test("a fade time of 0 is instant; the maximum can come from a controller", () => {
  const p = new LivePath();
  let max = 100;
  const r = faderRoute(fader({ inBeats: 0, outBeats: 0, max: () => max }));
  p.tick(r, 0);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  assert.deepEqual(p.tick(r, 100), [[0xb0, 7, 100]]);
  max = 64; // the incoming volume moved: the level follows its maximum
  assert.deepEqual(p.tick(r, 240), [[0xb0, 7, 64]]);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  assert.deepEqual(p.tick(r, 360), [[0xb0, 7, 0]]);
});

test("only the rise of its key toggles a Fader (a key row of MIDI in), also when the note itself is filtered", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ inBeats: 0, toggle: { key: "midi-in.key 36" } }));
  p.tick(r, 0);
  p.handle(r, [0x90, 40, 100]); // another pitch
  assert.deepEqual(p.tick(r, 20), []);
  p.handle(r, [0x80, 36, 0]); // a note-off is no event
  assert.deepEqual(p.tick(r, 40), []);
  // MIDI out plays no notes, the event still counts
  p.handle(r, [0x90, 36, 100]);
  assert.deepEqual(p.tick(r, 60), [[0xb0, 7, 100]]);
});

test("a timer that was held up counts as one second at most; a tempo changes the times", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ inBeats: 4 }));
  p.tick(r, 0);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  // (a rest counts one step at most, PASSES step 5, stage 3: the step after the press starts the fade)
  p.tick(r, 10);
  assert.deepEqual(p.tick(r, 60010), [[0xb0, 7, 51]]); // a minute later: only one second counted (of two), after the 10 ms of the step that started it
  const q = new LivePath();
  // 60 bpm: the tempo comes from the ticks on `clock` (a quarter note is a second: a tick every 41.7 ms)
  let t = 0;
  const r60 = faderRoute(fader({ clock: () => (Math.floor(t / (2500 / 60) + 1e-9) - Math.floor((t - 10) / (2500 / 60) + 1e-9) > 0 ? [16383] : []) }));
  for (; t <= 500; t += 10) q.tick(r60, t);
  q.handle(r60, [0x80, 36, 0]);
  q.frame(r60);
  q.handle(r60, [0x90, 36, 100]);
  for (; t <= 1500; t += 10) q.tick(r60, t);
  assert.ok(Math.abs(view(q).level - 0.25) < 0.02, `60 bpm: four quarters last four seconds, a quarter of the way after a second (${view(q).level})`);
});

test("a Fader moves between its min and its max: faded out it sends the min, never silence below it", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ min: () => 20, inBeats: 2, outBeats: 2 }));
  assert.deepEqual(p.tick(r, 0), [[0xb0, 7, 20]]); // faded out: the minimum
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  // 120 bpm: two quarters are one second for the whole way from 20 to 100
  // (a rest counts one step at most, PASSES step 5, stage 3: the step after the press starts the fade)
  p.tick(r, 10);
  assert.deepEqual(p.tick(r, 500), [[0xb0, 7, 60]]); // half way
  assert.deepEqual(p.tick(r, 1000), [[0xb0, 7, 100]]);
  assert.deepEqual(p.tick(r, 2000), []); // it stays at the maximum
  assert.equal(view(p).value, 100);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  p.tick(r, 2010);
  p.tick(r, 3000);
  assert.equal(view(p).value, 20); // faded out again: the minimum, not silence
  // min may be above max: the fade runs downwards (inverted)
  const q = new LivePath();
  const crossed = faderRoute(fader({ min: () => 90, max: () => 30, inBeats: 0 }));
  q.frame(crossed);
  assert.equal(view(q).min, 90);
  assert.equal(view(q).max, 30);
  assert.equal(view(q).value, 90);
  q.handle(crossed, [0x80, 36, 0]);
  q.frame(crossed);
  q.handle(crossed, [0x90, 36, 100]);
  q.tick(crossed, 0);
  q.tick(crossed, 100);
  assert.equal(view(q).value, 30);
});

test("loop: a toggle is a one shot (in, then out at once), a gate that stays high goes on in and out until the release", () => {
  // 120 bpm: 2 quarters = 1 s
  const p = new LivePath();
  const r = faderRoute(fader({ inBeats: 2, outBeats: 2, loop: () => true }));
  p.tick(r, 0);
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
  p.tick(r, 500);
  assert.equal(view(p).value, 50);
  p.tick(r, 1000); // complete: the fade out starts at once
  assert.equal(view(p).value, 100);
  assert.equal(view(p).target, 0);
  p.tick(r, 1500);
  assert.equal(view(p).value, 50);
  p.tick(r, 2000);
  p.tick(r, 2500); // down and it stays there
  assert.equal(view(p).value, 0);
  // a gate: the fade in repeats while it is high, and the release fades out from where it is
  const q = new LivePath();
  const g = faderRoute(fader({ inBeats: 2, outBeats: 2, loop: () => true, toggle: null, gate: { key: "midi-in.key 36" } }));
  q.tick(g, 0);
  q.handle(g, [0x80, 36, 0]);
  q.frame(g);
  q.handle(g, [0x90, 36, 100]);
  q.tick(g, 1000); // up: the way down starts
  assert.equal(view(q).value, 100);
  assert.equal(view(q).target, 0);
  q.tick(g, 2000); // down: the way up starts again
  assert.equal(view(q).value, 0);
  assert.equal(view(q).target, 1);
  q.tick(g, 2500);
  assert.equal(view(q).value, 50);
  q.handle(g, [0x80, 36, 0]); // the release: the final fade out runs from where it is and stops at the bottom
  q.tick(g, 2750);
  assert.equal(view(q).value, 25);
  q.tick(g, 3500);
  q.tick(g, 4500);
  assert.equal(view(q).value, 0);
  assert.equal(view(q).target, 0);
});

test("the button of a Fader presses it by hand, and the page can see where the Fader is", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ inBeats: 4, outBeats: 4 }));
  p.frame(r);
  assert.deepEqual(view(p), { value: 0, min: 0, max: 100, level: 0, target: 0, gate: false });
  p.press("f");
  assert.equal(view(p).target, 1);
  p.tick(r, 0);
  p.tick(r, 1000); // 120 bpm: four quarters are two seconds: half way
  assert.deepEqual(view(p), { value: 50, min: 0, max: 100, level: 0.5, target: 1, gate: false });
  p.press("f"); // pressed again in the middle: back down
  assert.equal(view(p).target, 0);
});

test("the gate of a Fader: a key held fades it in, the release fades it out, a toggle in between still works", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ inBeats: 4, outBeats: 4, toggle: null, gate: { key: "midi-in.key 36" } }));
  p.tick(r, 0);
  p.handle(r, [0x90, 40, 100]); // another key: nothing
  p.frame(r);
  assert.equal(view(p).target, 0);
  p.handle(r, [0x90, 36, 100]);
  p.frame(r);
  assert.equal(view(p).target, 1);
  assert.equal(view(p).gate, true);
  // (a rest counts one step at most, PASSES step 5, stage 3: the step after the press starts the fade)
  p.tick(r, 10);
  p.tick(r, 1000); // half way up
  assert.equal(view(p).level, 0.5);
  p.handle(r, [0x80, 36, 0]); // released: back down from where it is
  p.frame(r);
  assert.equal(view(p).target, 0);
  assert.equal(view(p).gate, false);
  p.tick(r, 1500);
  assert.equal(view(p).level, 0.25);
});

test("the gate of a Fader without a pitch opens with any key", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ toggle: null, gate: { key: "midi-in.gate" } }));
  p.handle(r, [0x90, 50, 100]);
  assert.equal(view(p).target, 1);
  p.handle(r, [0x80, 50, 0]);
  assert.equal(view(p).target, 0);
});

test("the gate button held by hand opens a Fader and letting go closes it", () => {
  const p = new LivePath();
  const r = faderRoute(fader({ toggle: null }));
  p.hold("f", true);
  p.frame(r);
  assert.equal(view(p).target, 1);
  p.hold("f", false);
  p.frame(r);
  assert.equal(view(p).target, 0);
});

test("a Fader reads the tempo from the ticks on clock (no rack clock): at 60 bpm the fade takes twice as long, and without a cable it is 120 bpm", async () => {
  const { addModule, emptyChain, liveRouteOf, setConn } = await import("../../src/ui/strip.ts");
  const levelAfterOneSecond = (bpm: number | null): number => {
    let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "fader", 1), "midi-out", 2);
    c = { ...c, track: "T", published: bpm === null ? [] : ["Clock"], publishedTypes: bpm === null ? {} : { Clock: "event" }, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X" } : m)) };
    if (bpm !== null) c = setConn(c, "fader", { slot: "clock" }, { bus: "Clock" });
    else c = setConn(c, "fader", { slot: "clock" }, "none");
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    const gap = bpm === null ? 0 : 2500 / bpm;
    let t = 0;
    const step = (): void => {
      t += 10;
      if (bpm !== null) lp.buses = Stream.from({ Clock: new Array<number>(Math.floor(t / gap + 1e-9) - Math.floor((t - 10) / gap + 1e-9)).fill(16383) });
      lp.tick(route, t);
      lp.endFrame();
    };
    while (t < 500) step();
    lp.press("fader");
    while (t < 1500) step();
    return Math.round(view(lp, "fader").level * 100) / 100;
  };
  // four beats in: a second is a quarter of the fade at 60 bpm, and a half at 120 bpm
  assert.equal(levelAfterOneSecond(null), 0.5);
  assert.equal(levelAfterOneSecond(120), 0.5);
  assert.equal(levelAfterOneSecond(60), 0.25);
});

test("the level of a Fader is on its cable `level` for knobs, slots and the watch (value × 128, as a Knobs knob), not only for a CC row; it follows the fade", async () => {
  const { addModule, emptyChain, liveRouteOf, setConn } = await import("../../src/ui/strip.ts");
  const { liveSlot } = await import("../../src/ui/chain.ts");
  let c = addModule(addModule(emptyChain(), "fader", 0), "attenuator", 1);
  c = setConn(c, "attenuator", { slot: "scale" }, { module: "fader", out: "level" });
  const route = liveRouteOf(c)!;
  const p = new LivePath();
  p.restart(route);
  p.tick(route, 0);
  assert.deepEqual(p.liveContext().stream!.read(handleOf("fader.level")), [0], "faded out: 0, not nothing");
  p.press("fader");
  // (a new Fader: fade in 4 quarters at 120 bpm, 2 s, to its maximum 100; after 1 s half of it, on the cable at once, not a tick late)
  // (a rest counts one step at most, PASSES step 5, stage 3: the step after the press starts the fade)
  p.tick(route, 10);
  p.tick(route, 1000);
  assert.deepEqual(p.liveContext().stream!.read(handleOf("fader.level")), [view(p, "fader").value * 128]);
  assert.deepEqual(p.liveContext().stream!.read(handleOf("fader.level")), [50 * 128]);
  p.tick(route, 3000);
  assert.deepEqual(p.liveContext().stream!.read(handleOf("fader.level")), [100 * 128], "at its maximum");
  assert.deepEqual(liveSlot(c, 1, "scale", p.liveContext()), [100 * 128], "the slot connected to it reads it");
});

test("a CC row of MIDI out reads a Fader through its cable, as any slot (no path of its own); it sends the level", async () => {
  const { addModule, emptyChain, liveRouteOf, setConn } = await import("../../src/ui/strip.ts");
  const { addCcIn, setCcInNumber } = await import("../../src/modules/midi-out/ops.ts");
  let c = addModule(addModule(emptyChain(), "fader", 0), "midi-out", 1);
  c = addCcIn(c, "midi-out");
  const row = c.modules[1].inputs.find((s) => s.cc !== undefined)!;
  c = setCcInNumber(c, "midi-out", row.name, 7);
  const name = c.modules[1].inputs.find((s) => s.cc === 7)!.name;
  c = setConn(c, "midi-out", { slot: name }, { module: "fader", out: "level" });
  const route = liveRouteOf(c)!;
  assert.equal(route.ccRows?.[0]?.key, "fader.level");
  const p = new LivePath();
  p.restart(route);
  p.press("fader");
  // (the timer in steps: one step counts as one second at most)
  const sent = Array.from({ length: 31 }, (_x, k) => p.tick(route, k * 100)).flat();
  assert.ok(sent.some((m) => m[0] === 0xb0 && m[1] === 7 && m[2] === 100), JSON.stringify(sent));
});
