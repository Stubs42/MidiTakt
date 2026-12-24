// The Echo counts ticks: with a clock cable its time is the ticks of the Clock; when they stop it plays out on the timer; a rise of `reset` ends what sounds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A Clock (device DEV), MIDI in with one voice, the Echo (echoes a sixteenth apart, no falloff: every echo is heard), MIDI out; the page steps every 5 ms. */
function rig(over: (c: Chain) => Chain = (c) => c) {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "midi-in", 1), "echo", 2), "midi-out", 3);
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 1 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  c = setConn(c, "echo", { slot: "clock" }, { module: "clock", out: "clock" });
  c = over(setKnob(setKnob(setKnob(setKnob(c, "echo", "count", 3), "echo", "time", 1), "echo", "falloff", 0), "echo", "id", 500));
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  const sent: { t: number; m: number[] }[] = [];
  const keep = (ms: number[][]): void => void sent.push(...ms.map((m) => ({ t, m })));
  /** the gates of the echoes (the note itself is voice 0) */
  const echoes = (): number[] => (lp.liveContext().stream!.read(handleOf("echo.gate")) ?? []).slice(1).map((g) => (g >= 8192 ? 1 : 0));
  /** a step of the page: 5 ms, with a tick of the clock in it or not */
  const step = (tick: boolean, look?: () => void): void => {
    t += 5;
    if (tick) lp.input(route, [0xf8], "DEV", t);
    keep(lp.frame(route));
    look?.();
    lp.endFrame();
  };
  const message = (bytes: number[]): void => {
    lp.input(route, bytes, "DEV", t);
    keep(lp.frame(route));
    lp.endFrame();
  };
  const note = (on: boolean): void => keep(lp.handle(route, on ? [0x90, 60, 100] : [0x80, 60, 0]));
  // the start of the clock
  message([0xfa]);
  return { step, message, note, echoes, sent, now: () => t, nudge: (ms: number) => void (t += ms) };
}

/** Ticks at uneven gaps (in steps of 5 ms: 10, 35, 15, 25 ms, about 120 bpm). */
const UNEVEN = [2, 7, 3, 5];

for (const after of [0, 1]) test(`a synced Echo's echoes come on their ticks: the first at the step of the 6th tick after the note, the second at the 12th, with ticks at uneven gaps (the note ${after} ms after its tick)`, () => {
  const h = rig();
  let g = 0;
  // the clock runs a while, then the note comes right after a tick
  const ticking = (look?: (tick: boolean) => void): void => {
    for (let k = 0; k < UNEVEN[g % UNEVEN.length]; k++) {
      const tick = k === UNEVEN[g % UNEVEN.length] - 1;
      h.step(tick, () => look?.(tick));
    }
    g++;
  };
  for (let i = 0; i < 40; i++) ticking();
  h.nudge(after);
  h.note(true);
  h.step(false);
  h.note(false);
  let ticks = 0;
  const firstAt: number[] = [];
  for (let i = 0; i < 14; i++) {
    ticking((tick) => {
      if (tick) ticks++;
      h.echoes().forEach((x, k) => {
        if (x && firstAt[k] === undefined) firstAt[k] = tick ? ticks : ticks + 0.5;
      });
    });
  }
  assert.deepEqual(firstAt.slice(0, 2), [6, 12], "echo 1 at the step of tick 6, echo 2 at tick 12 (a half: between two ticks)");
});

/** The clock runs steady (a tick every 20 ms: 125 bpm); a note of 4 ticks; then the ticks stop after the first echo began. */
function stopAfterFirstEcho(h: ReturnType<typeof rig>, then: () => void): void {
  for (let i = 0; i < 40; i++) for (let k = 0; k < 4; k++) h.step(k === 3);
  h.note(true);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) h.step(k === 3);
  h.note(false);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 4; k++) h.step(k === 3);
  assert.deepEqual(h.echoes().slice(0, 1), [1], "tick 6: the first echo sounds");
  then();
}

test("the ticks stop: the echo that sounds ends and those to come play on the timer at the last tempo", () => {
  const h = rig();
  let stopAt = 0;
  stopAfterFirstEcho(h, () => {
    stopAt = h.now();
    for (let i = 0; i < 100; i++) h.step(false);
  });
  const after = h.sent.filter((x) => x.t > stopAt);
  const ons = after.filter((x) => (x.m[0] & 0xf0) === 0x90).map((x) => x.t - stopAt);
  const offs = after.filter((x) => (x.m[0] & 0xf0) === 0x80 || ((x.m[0] & 0xf0) === 0x90 && x.m[2] === 0));
  // echo 2 at tick 12, echo 3 at tick 18: 6 and 12 ticks of 20 ms after the stop
  assert.equal(ons.length, 2, `echoes 2 and 3 play: ${ons.join(" ")}`);
  assert.ok(Math.abs(ons[0] - 120) <= 10 && Math.abs(ons[1] - 240) <= 10, `on the timer at the last tempo: ${ons.join(" ")}`);
  assert.equal(offs.length, 3, "and every echo ends");
});

test("a reset ends what sounds and drops what was to come: Clock stop on reset cuts the echoes", () => {
  const h = rig((c) => setConn(c, "echo", { slot: "reset" }, { module: "clock", out: "stop" }));
  let stopAt = 0;
  let cut: number[] = [];
  stopAfterFirstEcho(h, () => {
    // (what is sent from the stop on: the step before has the same time)
    stopAt = h.sent.length;
    h.message([0xfc]);
    cut = h.echoes();
    for (let i = 0; i < 100; i++) h.step(false);
  });
  assert.ok(cut.every((x) => x === 0), `the gates of the echoes go low at the stop: ${cut.join(" ")}`);
  const after = h.sent.slice(stopAt);
  assert.equal(after.filter((x) => (x.m[0] & 0xf0) === 0x90 && x.m[2] > 0).length, 0, "no echo comes after it");
  assert.ok(after.some((x) => (x.m[0] & 0xf0) === 0x80 || ((x.m[0] & 0xf0) === 0x90 && x.m[2] === 0)), "the echo that sounded gets its note-off");
});

test("without a clock cable the Echo works in ms as before: an echo of 100 ms comes after 100 ms, whatever the clock does", () => {
  const h = rig((c) => setKnob(setConn(c, "echo", { slot: "clock" }, "none"), "echo", "ms", 100));
  h.step(false);
  const from = h.now();
  h.note(true);
  h.step(false);
  h.note(false);
  for (let i = 0; i < 40; i++) h.step(false);
  const ons = h.sent.filter((x) => x.t > from && (x.m[0] & 0xf0) === 0x90 && x.m[2] > 0).map((x) => x.t - from);
  assert.ok(Math.abs(ons[0] - 100) <= 5, `the first echo after 100 ms: ${ons.join(" ")}`);
});

test("a new Echo's reset starts unconnected: without a cable the echoes play out at a stop", () => {
  const c = addModule(addModule(emptyChain(), "funcgen", 0), "echo", 1);
  assert.equal(c.modules[1].inputs.find((x) => x.name === "reset")?.conn, "none", "not on auto (it would find the reset of the Funcgen)");
});
