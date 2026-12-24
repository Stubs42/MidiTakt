import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { channelHeat, curveVelocity, defaultTables, gateLength128, scaleHit, velocityShape } from "../../src/modules/drums/tables.ts";

/** The value of the gate length table that comes nearest to a length in beats. */
const gateValueFor = (beats: number): number => {
  let best = 1;
  for (let v = 1; v <= 127; v++) if (Math.abs(gateLength128(v) - beats * 32) < Math.abs(gateLength128(best) - beats * 32)) best = v;
  return best;
};

test("the velocity of a hit: 64 and up always plays, below it is a random hit, both scaled to 1..127, never 0", () => {
  assert.equal(scaleHit(0), null, "velocity 0 is no hit");
  assert.deepEqual(scaleHit(127), { always: true, vel: 127 });
  assert.deepEqual(scaleHit(64), { always: true, vel: 1 }, "64 scales to 0: kept at 1");
  assert.equal(scaleHit(96)!.vel, 65);
  assert.deepEqual(scaleHit(63), { always: false, vel: 127 });
  assert.deepEqual(scaleHit(1), { always: false, vel: 2 });
  for (let v = 1; v <= 127; v++) assert.ok(scaleHit(v)!.vel >= 1 && scaleHit(v)!.vel <= 127);
});

test("the velocity curve, -100..+100 %: 0 is straight, above it bends up to full velocity, below it bends down, never below 1", () => {
  for (const v of [1, 30, 64, 100, 127]) assert.equal(curveVelocity(v, 0), v, "0 %: what goes in comes out");
  for (const v of [1, 30, 64, 100]) assert.ok(curveVelocity(v, 50) > v, `+50 % is louder: ${v}`);
  for (const v of [30, 64, 100]) assert.ok(curveVelocity(v, -50) < v, `-50 % is softer: ${v}`);
  for (const v of [1, 30, 64, 100, 127]) assert.equal(curveVelocity(v, 100), 127, "+100 %: every hit at full velocity");
  assert.equal(curveVelocity(127, -50), 127, "the curve passes through the full velocity");
  // monotonic in the setting and never outside 1..127
  for (const v of [10, 64, 120]) {
    let last = 0;
    for (let c = -99; c <= 100; c += 7) {
      const out = curveVelocity(v, c);
      assert.ok(out >= last && out >= 1 && out <= 127, `v ${v} c ${c}`);
      last = out;
    }
  }
  assert.equal(curveVelocity(1, -99), 1, "a soft curve on a soft hit does not go to 0");
});

test("the shape the curve display draws: the same line without the floor of 1, flat along the top at +100 % and along the bottom at -100 %", () => {
  for (const v of [0, 1, 30, 64, 100, 126, 127]) assert.equal(velocityShape(v, 0), v, `0 %: the straight line, ${v}`);
  // +100 %: every velocity comes out at the full one, an input of 0 too, so the line lies flat along the top from its left edge on (no step up there)
  for (const v of [0, 1, 30, 64, 100, 127]) assert.equal(velocityShape(v, 100), 127, `+100 %: flat along the top, ${v}`);
  // -100 %: nothing comes out at all, so the line lies flat along the bottom (also at the full velocity: nothing plays)
  for (const v of [0, 1, 30, 64, 100, 127]) assert.equal(velocityShape(v, -100), 0, `-100 %: flat along the bottom, ${v}`);
  assert.equal(velocityShape(0, 50), 0, "a quiet bend keeps an input of 0 at 0");
  // what a hit plays is the shape rounded up to at least 1
  for (let v = 1; v <= 127; v += 9) for (let c = -99; c <= 100; c += 13) assert.equal(curveVelocity(v, c), Math.max(1, Math.round(velocityShape(v, c))), `v ${v} c ${c}`);
});

test("the heat of a channel: the knob scaled by the setting; a negative setting inverts the knob first", () => {
  assert.equal(channelHeat(0.8, 1), 0.8);
  assert.equal(channelHeat(0.8, 0.5), 0.4, "50 %: half of the heat");
  assert.equal(channelHeat(0.8, 0), 0);
  assert.equal(channelHeat(0.25, 2), 0.5, "+200 % doubles the heat");
  assert.equal(channelHeat(0.75, 2), 1, "heat tops out at a guaranteed hit");
  assert.ok(Math.abs(channelHeat(0, -1) - 1) < 1e-12, "-100 %: plays when the knob is at 0");
  assert.equal(channelHeat(1, -1), 0, "and never when it is at 100 %");
  assert.ok(Math.abs(channelHeat(0.25, -0.5) - 0.375) < 1e-12);
});

/** A Track: MIDI in, the Drums module, MIDI out; the pitches of the first channels are the General MIDI ones (36 kick, 38 snare, 42 closed hat). */
function track(over: { heat?: number; gate?: number[]; heatSet?: number[]; vcurve?: number[]; seed?: number } = {}): Chain {
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "drums", 1), "midi-out", 2);
  // a drum sequencer plays several drums at once: 16 voices (the voices knob at 16)
  c = { ...c, track: "T", modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "X", knobs: m.knobs.map((x) => (x.id === "voices" ? { ...x, value: 16 } : x)) } : m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  c = setKnob(setKnob(c, "drums", "id", 1), "drums", "heat", over.heat ?? 127);
  const tables = { ...defaultTables() };
  if (over.gate) tables.gate = over.gate;
  if (over.heatSet) tables.heat = over.heatSet;
  if (over.vcurve) tables.vcurve = over.vcurve;
  c = { ...c, modules: c.modules.map((m) => (m.type === "drums" ? { ...m, tables } : m)) };
  if (over.seed !== undefined) {
    c = addModule(c, "random", 1);
    c = setKnob(setKnob(setKnob(c, "random", "seed", over.seed), "random", "cycle", 16383), "random", "id", 1);
    c = setConn(c, "drums", { slot: "seed" }, { module: "random", out: "value" });
  }
  return c;
}
const on = (p: number, v: number) => [0x90, p, v];
const off = (p: number) => [0x80, p, 0];

test("a hit of 64 or more plays with the scaled velocity and its note-off follows the input", () => {
  const route = liveRouteOf(track())!;
  assert.ok(route.nodes!.some((s) => s.id === "drums"), "the Drums module is a node of the voices");
  const lp = new LivePath();
  assert.deepEqual(lp.handle(route, on(36, 127)), [[0x90, 36, 127]]);
  assert.deepEqual(lp.handle(route, off(36)), [[0x80, 36, 0]]);
  assert.deepEqual(lp.handle(route, on(38, 96)), [[0x90, 38, 65]]);
  lp.handle(route, off(38));
  assert.deepEqual(lp.handle(route, on(36, 0)), [], "velocity 0 is no hit (and no note-off for a note that does not sound)");
});

test("many drums sound at once: two hits together are two notes", () => {
  const route = liveRouteOf(track())!;
  const lp = new LivePath();
  const a = lp.handle(route, on(36, 100));
  const b = lp.handle(route, on(42, 100));
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.deepEqual(lp.handle(route, off(36)), [[0x80, 36, 0]]);
  assert.deepEqual(lp.handle(route, off(42)), [[0x80, 42, 0]]);
});

test("a random hit (velocity below 64) plays by the heat: all at 100 %, none at 0, about half at 50 %", () => {
  for (const [heat, all] of [[127, true], [0, false]] as const) {
    const route = liveRouteOf(track({ heat }))!;
    const lp = new LivePath();
    let n = 0;
    for (let i = 0; i < 30; i++) {
      n += lp.handle(route, on(42, 40)).length;
      lp.handle(route, off(42));
    }
    assert.equal(n, all ? 30 : 0);
  }
  const route = liveRouteOf(track({ heat: 64 }))!;
  const lp = new LivePath();
  let n = 0;
  for (let i = 0; i < 400; i++) {
    n += lp.handle(route, on(42, 40)).length;
    lp.handle(route, off(42));
  }
  assert.ok(n > 130 && n < 270, `${n} of 400`);
});

test("the heat setting of a channel scales it: 0 % mutes the random hits of that channel, -100 % turns it round", () => {
  const set = defaultTables().heat.map((v, i) => (i === 2 ? 0 : i === 3 ? -100 : i === 1 ? 200 : v));
  const play = (heat: number, pitch: number): number => {
    const route = liveRouteOf(track({ heat, heatSet: set }))!;
    const lp = new LivePath();
    let n = 0;
    for (let i = 0; i < 20; i++) {
      n += lp.handle(route, on(pitch, 40)).length;
      lp.handle(route, off(pitch));
    }
    return n;
  };
  assert.equal(play(127, 42), 0, "the hats are muted whatever the knob says");
  assert.equal(play(127, 36), 20, "the kick follows the knob");
  assert.equal(play(64, 38), 20, "+200 % at half Heat guarantees the snare hits");
  assert.equal(play(0, 46), 20, "the open hat plays when the knob is at 0 ...");
  assert.equal(play(127, 46), 0, "... and never when it is at 100 %");
});

test("a seed makes the random hits repeatable: the same seed and pitch always draw the same", () => {
  const run = (seed: number): boolean[] => {
    const route = liveRouteOf(track({ heat: 64, seed }))!;
    const lp = new LivePath();
    lp.tick(route, 0);
    const played: boolean[] = [];
    for (const p of [36, 38, 42, 46, 41, 43, 45, 47, 49, 51]) {
      played.push(lp.handle(route, on(p, 40)).length > 0);
      lp.handle(route, off(p));
    }
    return played;
  };
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(8), run(7));
});

test("the velocity curve of a channel changes its velocity, never to 0, and -100 % mutes the channel; the pitch out can be another one", () => {
  const vcurve = defaultTables().vcurve.map((v, i) => (i === 0 ? -50 : i === 2 ? -100 : i === 3 ? 100 : v));
  let c = track();
  const tables = { ...defaultTables(), vcurve, out: defaultTables().out.map((v, i) => (i === 1 ? 40 : v)) };
  c = { ...c, modules: c.modules.map((m) => (m.type === "drums" ? { ...m, tables } : m)) };
  const route = liveRouteOf(c)!;
  const lp = new LivePath();
  const soft = lp.handle(route, on(36, 96))[0][2];
  assert.ok(soft >= 1 && soft < 65, `a bent down curve: ${soft}`);
  lp.handle(route, off(36));
  assert.deepEqual(lp.handle(route, on(38, 127)), [[0x90, 40, 127]], "snare out as pitch 40");
  assert.deepEqual(lp.handle(route, off(38)), [[0x80, 40, 0]]);
  assert.deepEqual(lp.handle(route, on(42, 127)), [], "-100 %: nothing plays");
  assert.deepEqual(lp.handle(route, off(42)), []);
  assert.deepEqual(lp.handle(route, on(46, 70)), [[0x90, 46, 127]], "+100 %: every hit at full velocity");
});

test("the gate length is worked out from the cable on bpm: one beat is 1000 ms at 60 bpm, and 500 ms at 120 bpm without a cable", () => {
  const gate = defaultTables().gate.map((v, i) => (i === 0 ? gateValueFor(1) : v)); // one beat
  const play = (bpm: number | null): number[][] => {
    let c = track({ gate });
    if (bpm !== null) c = setConn({ ...c, published: ["BPM"] }, "drums", { slot: "bpm" }, { bus: "BPM" });
    const route = liveRouteOf(c)!;
    const lp = new LivePath();
    if (bpm !== null) lp.buses = Stream.from({ BPM: [Math.round((bpm / 300) * 16383)] });
    lp.tick(route, 0);
    lp.handle(route, on(36, 100));
    const early = lp.tick(route, 700);
    const late = lp.tick(route, 1100);
    return [early.length > 0 ? [1] : [], late.length > 0 ? [1] : []];
  };
  assert.deepEqual(play(null), [[1], []], "120 bpm: over after 500 ms");
  assert.deepEqual(play(60), [[], [1]], "60 bpm: still sounding at 700 ms, over at 1100 ms");
});

test("a gate length ends the note by itself, the note-off of the input is then ignored; a pitch without a channel passes unchanged", () => {
  const gate = defaultTables().gate.map((v, i) => (i === 0 ? gateValueFor(1) : v)); // one beat
  const route = liveRouteOf(track({ gate }))!;
  const lp = new LivePath();
  lp.tick(route, 0); // 500 ms a beat
  const first = lp.handle(route, on(36, 100));
  assert.equal(first.length, 1);
  assert.deepEqual(lp.handle(route, off(36)), [], "the note-off of the input does not end it");
  assert.deepEqual(lp.tick(route, 300), []);
  assert.deepEqual(lp.tick(route, 600), [[0x80, 36, 0]], "the gate length ends it");
  // 99 is no drum of this module: unchanged
  assert.deepEqual(lp.handle(route, on(99, 100)), [[0x90, 99, 100]]);
  assert.deepEqual(lp.handle(route, off(99)), [[0x80, 99, 0]]);
  // panic ends what sounds
  assert.equal(lp.handle(route, on(36, 100)).length, 1);
  assert.deepEqual(lp.releaseAll(), [[0x80, 36, 0]]);
});

test("the tables are saved with the module and kept when a project is loaded again; a new module has the General MIDI pitches", () => {
  let c = track();
  c = { ...c, modules: c.modules.map((m) => (m.type === "drums" ? { ...m, tables: { ...m.tables!, gate: m.tables!.gate.map((_, i) => (i === 3 ? 5 : 0)) } } : m)) };
  const back = upgradeChain(JSON.parse(JSON.stringify(c)));
  const t = back.modules.find((m) => m.type === "drums")!.tables!;
  assert.equal(t.gate[3], 5);
  assert.deepEqual(t.in.slice(0, 3), [36, 38, 42]);
  assert.equal(t.in.length, 16);
  // an older module without tables gets them
  const old = JSON.parse(JSON.stringify(c));
  delete old.modules.find((m: { type: string }) => m.type === "drums").tables;
  assert.deepEqual(upgradeChain(old).modules.find((m) => m.type === "drums")!.tables!.in.slice(0, 3), [36, 38, 42]);
});

test("the channels have a short name (up to 5 characters) and a colour, saved with the module; older modules get the defaults", async () => {
  const { setDrumName, setDrumTable } = await import("../../src/modules/drums/ops.ts");
  let c = track();
  c = setDrumName(c, "drums", 0, "  KICKDRUM ");
  c = setDrumName(c, "drums", 3, "hat");
  c = setDrumTable(c, "drums", "hue", 1, 205);
  const m = () => c.modules.find((x) => x.type === "drums")!;
  assert.equal(m().names![0], "KICKD", "trimmed and cut to 5 characters");
  assert.equal(m().names![3], "hat");
  assert.equal(m().names![1], "", "no name: the note name is shown");
  assert.equal(m().tables!.hue[1], 205);
  assert.equal(m().tables!.hue[0], -1, "the colour of the module");
  const back = upgradeChain(JSON.parse(JSON.stringify(c))).modules.find((x) => x.type === "drums")!;
  assert.deepEqual(back.names!.slice(0, 4), ["KICKD", "", "", "hat"]);
  assert.equal(back.tables!.hue[1], 205);
  // a module saved before names and colours: it gets them
  const old = JSON.parse(JSON.stringify(track()));
  const dm = old.modules.find((x: { type: string }) => x.type === "drums");
  delete dm.names;
  delete dm.tables.hue;
  const loaded = upgradeChain(old).modules.find((x) => x.type === "drums")!;
  assert.equal(loaded.names!.length, 16);
  assert.deepEqual(loaded.tables!.hue, Array(16).fill(-1));
  // a value outside the range is kept inside
  assert.equal(setDrumTable(c, "drums", "hue", 2, 999).modules.find((x) => x.type === "drums")!.tables!.hue[2], 359);
});

test("init from first: the map is filled from channel 1, a semitone higher for each channel, in and out separately, up to 127", async () => {
  const { initMapFromFirst, setDrumTable } = await import("../../src/modules/drums/ops.ts");
  let c = track();
  c = setDrumTable(setDrumTable(c, "drums", "in", 0, 36), "drums", "out", 0, 48);
  const t = () => initMapFromFirst(c, "drums").modules.find((m) => m.type === "drums")!.tables!;
  assert.deepEqual(t().in, Array.from({ length: 16 }, (_, i) => 36 + i));
  assert.deepEqual(t().out, Array.from({ length: 16 }, (_, i) => 48 + i));
  // near the top of the range the notes stop at 127
  c = setDrumTable(setDrumTable(c, "drums", "in", 0, 120), "drums", "out", 0, 125);
  assert.equal(t().in[15], 127);
  assert.equal(t().out[15], 127);
  assert.equal(t().in[7], 127);
  // the other tables stay as they are
  assert.deepEqual(t().gate, defaultTables().gate);
});

test("a double click on a slider goes round the default values of its table: the heat +100 and 0 %; the others have one", async () => {
  const { resetDrumValue, setDrumTable } = await import("../../src/modules/drums/ops.ts");
  let c = track();
  const heat = () => c.modules.find((m) => m.type === "drums")!.tables!.heat[4];
  c = setDrumTable(c, "drums", "heat", 4, 210);
  assert.equal(heat(), 200);
  c = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.equal(heat(), 200, "the boosted value survives a project reload");
  const seen: number[] = [];
  for (let i = 0; i < 4; i++) {
    c = resetDrumValue(c, "drums", "heat", 4);
    seen.push(heat());
  }
  assert.deepEqual(seen, [100, 0, 100, 0], "from a value that is none of them: the first, then round");
  c = setDrumTable(c, "drums", "vcurve", 2, 40);
  assert.equal(resetDrumValue(c, "drums", "vcurve", 2).modules.find((m) => m.type === "drums")!.tables!.vcurve[2], 0);
  // a pitch goes back to the General MIDI pitch of its channel
  c = setDrumTable(c, "drums", "in", 1, 99);
  assert.equal(resetDrumValue(c, "drums", "in", 1).modules.find((m) => m.type === "drums")!.tables!.in[1], 38);
});

test("the Drums module has the slots gate, pitch and velocity in and out, and MIDI out reads its outputs", async () => {
  const { resolve } = await import("../../src/ui/strip.ts");
  const c = track();
  const di = c.modules.findIndex((m) => m.type === "drums");
  const oi = c.modules.findIndex((m) => m.type === "midi-out");
  assert.deepEqual(c.modules[di].inputs.map((s) => s.name), ["gate", "pitch", "velocity", "seed", "step", "bpm"]);
  assert.deepEqual(c.modules[di].outputs, ["gate", "pitch", "velocity", "pre"]);
  // the slots of the Drums module find the MIDI in, the slots of MIDI out find the Drums module (the nearest on the left)
  for (const name of ["gate", "pitch", "velocity"]) {
    assert.equal(resolve(c, di, name, "auto")?.module, "midi-in", `drums ${name} in`);
    assert.equal(resolve(c, oi, name, "auto")?.module, "drums", `midi out ${name}`);
  }
  assert.ok(liveRouteOf(c)!.notes, "MIDI out plays the cables");
});

test("a module that works on the notes behind MIDI out is reported: it does nothing there", async () => {
  const { liveRouteProblem } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "drums", 2);
  assert.match(liveRouteProblem(c)!, /Drums is behind MIDI out/);
  c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "drums", 1), "midi-out", 2);
  assert.equal(liveRouteProblem(c), null, "in front of MIDI out it is fine");
  c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "quantizer", 2);
  assert.match(liveRouteProblem(c)!, /Quantizer is behind MIDI out/);
  // a module that only makes values may stand anywhere
  c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1), "random", 2);
  assert.equal(liveRouteProblem(c), null);
});


test("a hit on a channel whose last note still sounds (a gate length longer than the time between the hits) is played again: the note ends and starts anew", () => {
  const gate = defaultTables().gate.map((v, i) => (i === 0 ? gateValueFor(2) : v)); // two beats
  const route = liveRouteOf(track({ gate }))!;
  const lp = new LivePath();
  lp.tick(route, 0);
  assert.deepEqual(lp.handle(route, on(36, 100)), [[0x90, 36, 73]]);
  lp.handle(route, off(36));
  lp.tick(route, 100);
  // the gate is low for one evaluation (a note that is played again needs a dip), then high again
  assert.deepEqual(lp.handle(route, on(36, 100)), [[0x80, 36, 0]], "the first note ends");
  assert.deepEqual(lp.tick(route, 110), [[0x90, 36, 73]], "the second hit is not swallowed by the first note");
  lp.handle(route, off(36));
  assert.deepEqual(lp.handle(route, on(36, 100)), [[0x80, 36, 0]]);
  assert.deepEqual(lp.tick(route, 120), [[0x90, 36, 73]]);
});

test("the gate length curve: 0 is the gate that comes in, 1 is 1/128, 127 is a bar, the middle about 1/4 and a quarter of the way about 1/16", () => {
  assert.equal(gateLength128(0), 0);
  assert.equal(gateLength128(1), 1);
  assert.equal(gateLength128(127), 128);
  assert.ok(Math.abs(gateLength128(64) - 32) < 2, `the middle: ${gateLength128(64)}`);
  assert.ok(Math.abs(gateLength128(32) - 8) < 2, `a quarter: ${gateLength128(32)}`);
  for (let v = 1; v < 127; v++) assert.ok(gateLength128(v + 1) > gateLength128(v), "it rises with every step");
});

test("gate-driven Drums preserves the input voice count when Logic reads its output", () => {
  let c = addModule(addModule({ ...emptyChain(), published: ["gates", "pitches", "velocity", "mask"] }, "drums", 0), "logic", 1);
  for (const [slot, bus] of [["gate", "gates"], ["pitch", "pitches"], ["velocity", "velocity"]])
    c = setConn(c, "drums", { slot }, { bus });
  c = setConn(setConn(c, "logic", { slot: "in 1" }, { module: "drums", out: "gate" }), "logic", { slot: "in 2" }, { bus: "mask" });
  const lp = new LivePath();
  const route = liveRouteOf(c);
  lp.buses = Stream.from({ gates: [16383, 0], pitches: [36 << 7, 38 << 7], velocity: [127 << 7, 0], mask: [16383, 16383, 16383] });
  lp.frame(route);
  const values = () => lp.liveContext().stream?.record()!;
  assert.deepEqual(values()["drums.gate"], [16383, 0]);
  assert.deepEqual(values()["drums.pitch"], [36 << 7, 38 << 7]);
  assert.deepEqual(values()["drums.velocity"], [127 << 7, 0]);
  assert.deepEqual(values()["logic.out"], [16383, 0, 0], "Logic leaves the missing and silent drum voices low");
  lp.buses = Stream.from({ gates: [], mask: [16383, 16383] });
  lp.frame(route);
  for (const name of ["gate", "pitch", "velocity"]) assert.deepEqual(values()[`drums.${name}`], []);
  assert.deepEqual(values()["logic.out"], [0, 0]);
});
