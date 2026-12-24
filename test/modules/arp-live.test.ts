import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { setArpTable } from "../../src/modules/arp/ops.ts";

/** An internal clock (120 bpm: a tick every 20.8 ms), a Div of 6 (a 1/16 step: 125 ms), a MIDI in with 16 voices, the Arp on the step and a MIDI out. */
function build(over: (c: ReturnType<typeof emptyChain>) => ReturnType<typeof emptyChain> = (c) => c) {
  let c = addModule(addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "midi-in", 2), "arp", 3), "midi-out", 4);
  c = setChoice(c, "clock", "play", 1);
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "arp", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(c, "midi-in", "voices", 16);
  c = over(c);
  let t = 0;
  const live = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  live.restart(route);
  const sent: { t: number; m: number[] }[] = [];
  const take = (m: number[][]): void => { for (const x of m) sent.push({ t, m: x }); };
  // every evaluation ends a pass: the ticks of the clock are gone (the page does this for all Tracks)
  const run = (to: number): void => { while (t < to) { t += 5; take(live.tick(route, t)); live.endFrame(); } };
  const key = (bytes: number[]): void => { take(live.handle(route, bytes)); live.endFrame(); };
  const ons = () => sent.filter((x) => (x.m[0] & 0xf0) === 0x90).map((x) => x.m[1]);
  return { live, route, sent, run, key, ons, at: () => t };
}

test("a chord is played as a sequence on the grid of the clock: up, one note a step, the gate a part of the step", () => {
  const a = build();
  a.run(5);
  for (const n of [60, 64, 67]) a.key([0x90, n, 100]);
  a.run(1100);
  // eight steps of 125 ms in a second: the cycle is as long as the chord (auto)
  assert.deepEqual(a.ons().slice(0, 8), [60, 64, 67, 60, 64, 67, 60, 64]);
  // the gate is 50 % of the step: every note is over before the next one begins
  const times = a.sent.filter((x) => (x.m[0] & 0xf0) === 0x90).map((x) => x.t);
  const offs = a.sent.filter((x) => (x.m[0] & 0xf0) === 0x80).map((x) => x.t);
  assert.ok(times.length >= 8 && offs.length >= 7);
  for (let i = 0; i < 7; i++) {
    assert.ok(offs[i] > times[i] && offs[i] <= times[i + 1], `note ${i} ends before the next begins`);
    assert.ok(offs[i] - times[i] >= 50 && offs[i] - times[i] <= 80, `the gate is about half a step: ${offs[i] - times[i]} ms`);
  }
  // the steps are on the ticks: 125 ms apart
  assert.ok(times.slice(1, 8).every((t, i) => Math.abs(t - times[i] - 125) <= 15), times.join(" "));
});

test("the cycle has a fixed length whatever the chord; another chord takes over at once and the position goes on", () => {
  const a = build((c) => setKnob(c, "arp", "steps", 4));
  a.run(5);
  for (const n of [60, 64]) a.key([0x90, n, 100]);
  a.run(520); // four steps: 60 64 60 64
  assert.deepEqual(a.ons(), [60, 64, 60, 64]);
  a.key([0x90, 67, 100]);
  a.run(1060);
  // the cycle begins again at step 0 after 4 steps: 60 64 67 60
  assert.deepEqual(a.ons().slice(4, 8), [60, 64, 67, 60]);
});

test("restart on the first note: a chord that is played again starts the cycle from its first step, on the grid; free running goes on counting while nothing is held", () => {
  /** the first note after a chord was played again, when it was let go and the keys were up for `silence` ms */
  const firstAfter = (restart: number, silence: number): number => {
    const a = build((c) => setChoice(c, "arp", "restart", restart));
    a.run(5);
    for (const n of [60, 64, 67]) a.key([0x90, n, 100]);
    a.run(190); // two steps: 60, 64
    for (const n of [60, 64, 67]) a.key([0x80, n, 0]);
    a.run(190 + silence);
    const before = a.ons().length;
    for (const n of [60, 64, 67]) a.key([0x90, n, 100]); // between two steps of the grid
    a.run(190 + silence + 400);
    return a.ons()[before];
  };
  const silences = [400, 525, 650];
  assert.deepEqual(silences.map((s) => firstAfter(1, s)), [60, 60, 60], "the cycle begins again with its first note");
  assert.ok(new Set(silences.map((s) => firstAfter(0, s))).size > 1, "free: the cycle went on while nothing was held, so it is not always the first note");
});

test("the user's order and its octaves: the notes of the order, a rest, the octave of a step", () => {
  const a = build((c) => {
    // a length of its own (4): with auto the cycle would be as long as the chord (3)
    let d = setKnob(setChoice(c, "arp", "direction", 6), "arp", "steps", 4);
    const order = [1, 3, 0, 2];
    const oct = [0, 0, 0, 1];
    order.forEach((v, i) => { d = setArpTable(d, "arp", "order", i, v); });
    oct.forEach((v, i) => { d = setArpTable(d, "arp", "octave", i, v); });
    for (let i = 4; i < 8; i++) d = setArpTable(d, "arp", "order", i, 0);
    return d;
  });
  a.run(5);
  for (const n of [60, 64, 67]) a.key([0x90, n, 100]);
  a.run(1100);
  // 60, 67, a rest, 64 an octave up, and round again
  assert.deepEqual(a.ons().slice(0, 6), [60, 67, 76, 60, 67, 76]);
});

test("the random order: a seed on the seed input gives the same notes in every cycle (the draw belongs to the seed and the place in the cycle); no cable is free; another seed other notes", async () => {
  const { setKnobBits } = await import("../../src/modules/knobs/ops.ts");
  const run = (seed: number | null): number[] => {
    const a = build((c0) => {
      let c = setKnob(setChoice(c0, "arp", "direction", 5), "arp", "id", 1);
      if (seed === null) return c;
      // the seed comes on a cable: a knob in 14 bit sends the number as it is
      c = setKnob(setKnobBits(addModule(c, "knobs", 3), "knobs", "k1", 14), "knobs", "k1", seed);
      return setConn(c, "arp", { slot: "seed" }, { module: "knobs", out: "knob 1" });
    });
    a.run(5);
    for (const n of [60, 62, 64, 65, 67]) a.key([0x90, n, 100]);
    a.run(125 * 17);
    return a.ons().slice(0, 15);
  };
  const cycles = (notes: number[]): string[] => [notes.slice(0, 5), notes.slice(5, 10), notes.slice(10, 15)].map((x) => x.join());
  const seeded = cycles(run(7));
  assert.equal(new Set(seeded).size, 1, "three cycles of 5 steps: the same notes every time");
  assert.notEqual(cycles(run(8))[0], seeded[0], "another seed, other notes");
  assert.equal(cycles(run(7))[0], seeded[0], "the same seed in a new run: the same notes");
  assert.equal(new Set(cycles(run(0))).size, 1, "seed 0 on a cable is a seed like any other");
  const free = cycles(run(null));
  assert.ok(new Set(free).size > 1, "no cable: free, the cycles differ");
});

test("an Arp saved with a cable on its seed knob keeps the cable, on the seed input", async () => {
  const { upgradeChain } = await import("../../src/ui/strip.ts");
  const c = addModule(addModule(emptyChain(), "random", 0), "arp", 1);
  const old = JSON.parse(JSON.stringify(c));
  old.modules[1].knobs.push({ id: "seed", label: "seed", min: 0, max: 16383, def: 0, value: 0, connectable: true, conn: { module: "random", out: "value" }, locks: 0 });
  old.modules[1].inputs = old.modules[1].inputs.filter((s: { name: string }) => s.name !== "seed");
  const up = upgradeChain(old);
  assert.deepEqual(up.modules[1].inputs.find((s) => s.name === "seed")!.conn, { module: "random", out: "value" });
  assert.equal(up.modules[1].knobs.some((k) => k.id === "seed"), false, "no seed knob any more");
});

test("one gate (a knob at its top) holds the whole chord on the pitch cable: a gate shorter than the pitch list repeats its last value", async () => {
  const { addKnob, renameKnob } = await import("../../src/modules/knobs/ops.ts");
  const a = build((c0) => {
    // a chord of three notes from a Knobs module through a Concat (a list of 3), and one more knob as the gate
    let c = addModule(addModule(c0, "knobs", 3), "concat", 4);
    c = addKnob(addKnob(addKnob(c, "knobs"), "knobs"), "knobs");
    c = renameKnob(c, "knobs", "k4", "gate");
    for (const [k, v] of [["k1", 60], ["k2", 64], ["k3", 67], ["k4", 127]] as const) c = setKnob(c, "knobs", k, v);
    c = { ...c, modules: c.modules.map((m) => (m.type === "concat" ? { ...m, inputs: [...m.inputs.filter((s) => !/^in \d+$/.test(s.name)), ...[1, 2, 3].map((n) => ({ name: `in ${n}`, type: "value" as const, conn: { module: "knobs", out: `knob ${n}` } }))] } : m)) };
    c = setConn(c, "arp", { slot: "pitch" }, { module: "concat", out: "out" });
    c = setConn(c, "arp", { slot: "gate" }, { module: "knobs", out: "gate" });
    return c;
  });
  a.run(1000);
  const notes = a.ons();
  assert.ok(notes.length >= 6, `it plays: ${notes.join(" ")}`);
  assert.deepEqual([...new Set(notes)].sort(), [60, 64, 67], "all three notes of the chord, not only the first");
  assert.deepEqual(notes.slice(0, 3), [60, 64, 67], "up, one note a step");
});

test("the octaves of an Arp saved before (the octaves of the cycle) load as copies of the chord: 2 is +1, -3 is -2, 0, 1 and -1 the chord alone", async () => {
  const { upgradeChain } = await import("../../src/ui/strip.ts");
  for (const [old, now] of [[2, 1], [3, 2], [-3, -2], [1, 0], [-1, 0], [0, 0], [8, 4]] as const) {
    const c = JSON.parse(JSON.stringify(addModule(emptyChain(), "arp", 0)));
    c.modules[0].knobs = c.modules[0].knobs.filter((k: { id: string }) => k.id !== "oct");
    c.modules[0].knobs.push({ id: "octaves", label: "octaves", min: -8, max: 8, def: 0, value: old, connectable: true, conn: "none", locks: 0 });
    const k = upgradeChain(c).modules[0].knobs.find((x) => x.id === "oct")!;
    assert.equal(k.value, now, `old ${old}`);
  }
});


test("the preview: the notes are lines (every pitch the cycle plays, low to high), a bar on its line for every step, as wide as its gate", async () => {
  const { arpPreview } = await import("../../src/modules/arp/live.ts");
  const chordC = [60, 64, 67].map((pitch) => ({ pitch, velocity: 100 }));
  const base = { direction: 0, wrap: 0, octaves: 0, steps: 0, order: [1, 2, 3, 4, 5, 6, 7, 8, ...new Array(8).fill(0)], stepOctaves: new Array(16).fill(0) };
  const lineOf = (p: { bars: ({ line: number } | null)[] }) => p.bars.map((b) => b?.line ?? null);
  // up: 1 2 3
  let p = arpPreview(chordC, base, 0.5, () => 0, false);
  assert.deepEqual([p.lines, lineOf(p), p.bars[0]!.gate], [[60, 64, 67], [0, 1, 2], 0.5]);
  // C major, length 4, up, wrapped up: 4 lines (the wrapped C an octave up is a line of its own)
  p = arpPreview(chordC, { ...base, steps: 4, wrap: 1 }, 0.5, () => 0, false);
  assert.deepEqual([p.lines, lineOf(p)], [[60, 64, 67, 72], [0, 1, 2, 3]]);
  // octaves +1: the copies are lines: 6
  p = arpPreview(chordC, { ...base, octaves: 1, direction: 1 }, 0.5, () => 0, false);
  assert.deepEqual([p.lines.length, lineOf(p)], [6, [5, 4, 3, 2, 1, 0]]);
  // random without a seed: the lines it may play, no bars (they come as they are played)
  p = arpPreview(chordC, { ...base, direction: 5 }, 0.5, () => 0, true);
  assert.deepEqual([p.lines, lineOf(p)], [[60, 64, 67], [null, null, null]]);
  // the user's order: a rest is no bar; every note of the chord is a line
  p = arpPreview(chordC, { ...base, direction: 6, order: [1, 0, 3, ...new Array(13).fill(0)] }, 0.5, () => 0, false);
  assert.deepEqual([p.lines, lineOf(p)], [[60, 64, 67], [0, null, 2]]);
  // a length that plays only some of the virtual chord: its lines are all there (octaves +1: 6 lines, also with 3 steps)
  p = arpPreview(chordC, { ...base, octaves: 1, steps: 3 }, 0.5, () => 0, false);
  assert.deepEqual([p.lines.length, lineOf(p)], [6, [0, 1, 2]]);
});

test("the preview in the view: 4 notes while nothing is held (idle), the real chord while it plays, the step that sounds", () => {
  const a = build((c) => setKnob(c, "arp", "glen", 100));
  a.run(50);
  const idle = a.live.stageView("arp") as { idle: boolean; lines: number; bars: unknown[] };
  assert.deepEqual([idle.idle, idle.lines, idle.bars.length], [true, 4, 4], "idle: a preview of 4 notes");
  for (const n of [60, 64, 67]) a.key([0x90, n, 100]);
  a.run(400);
  const st = a.live.stageView("arp") as { idle: boolean; lines: number; bars: ({ line: number } | null)[]; live: number | null };
  assert.deepEqual([st.idle, st.lines, st.bars.map((b) => b?.line)], [false, 3, [0, 1, 2]]);
  assert.ok(st.live === null || (st.live >= 0 && st.live < 3));
});

test("as played: the preview follows the order the keys went down (the second lowest first: the first bar on the second line)", () => {
  const a = build((c) => setChoice(c, "arp", "direction", 4));
  a.run(50);
  for (const n of [64, 60, 67]) {
    a.key([0x90, n, 100]);
    a.run(a.at() + 10);
  }
  a.run(a.at() + 400);
  const st = a.live.stageView("arp") as { bars: ({ line: number } | null)[]; idle: boolean };
  assert.deepEqual([st.idle, st.bars.map((b) => b?.line)], [false, [1, 0, 2]]);
  assert.deepEqual(a.ons().slice(0, 3), [64, 60, 67], "and it plays in that order");
});

test("as played with a source that keeps its list sorted (a Scale that latches E4, then C4, then G4): the order is the order the notes came, not the order of the list", async () => {
  const { clearScaleLatched, setScaleKey } = await import("../../src/modules/scale/ops.ts");
  let c = addModule(addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "scale", 2), "arp", 3), "midi-out", 4);
  c = setChoice(c, "clock", "play", 1);
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "arp", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(setConn(c, "arp", { slot: "pitch" }, { module: "scale", out: "pitch" }), "arp", { slot: "gate" }, { module: "scale", out: "gate" });
  c = setChoice(c, "arp", "direction", 4);
  // a new Scale has C major latched: no key down to begin with
  c = clearScaleLatched(c, "scale");
  let t = 0;
  const live = new LivePath(() => t);
  const ons: number[] = [];
  const run = (chain: typeof c, to: number): void => {
    const route = liveRouteOf(chain)!;
    while (t < to) {
      t += 5;
      for (const m of live.tick(route, t)) if ((m[0] & 0xf0) === 0x90 && m[2] > 0) ons.push(m[1]);
      live.endFrame();
    }
  };
  live.restart(liveRouteOf(c)!);
  // the keys are latched one after another: E, then C, then G (the Scale lists them C E G)
  for (const pc of [4, 0, 7]) {
    c = setScaleKey(c, "scale", "latched", pc, 100);
    run(c, t + 20);
  }
  run(c, t + 125 * 7);
  const st = live.stageView("arp") as { bars: ({ line: number } | null)[] };
  assert.deepEqual(st.bars.map((b) => b?.line), [1, 0, 2], "the preview: E (line 2 of 3), C, G");
  const third = ons.slice(-6);
  assert.deepEqual(third.slice(0, 3).map((n) => n % 12).sort(), [0, 4, 7]);
  const i = ons.lastIndexOf(ons.find((n) => n % 12 === 4)!);
  assert.equal(ons[i + 1] % 12, 0, "after E comes C");
});

test("four user orders: each plays its own tables; an Arp saved with the order user loads with user 1 and its order", async () => {
  const { arpSettings } = await import("../../src/modules/arp/live.ts");
  const { upgradeChain } = await import("../../src/ui/strip.ts");
  let c = addModule(emptyChain(), "arp", 0);
  // user 2: step 1 is note 3 an octave up; user 4: step 1 is a rest; user 1 stays 1 2 3 ...
  c = setArpTable(setArpTable(c, "arp", "order", 0, 3, 2), "arp", "octave", 0, 1, 2);
  c = setArpTable(c, "arp", "order", 0, 0, 4);
  const at = (d: number) => {
    const s = arpSettings(setChoice(c, "arp", "direction", d), 0, {});
    return [s.order[0], s.stepOctaves[0]];
  };
  assert.deepEqual(at(6), [1, 0], "user 1");
  assert.deepEqual(at(7), [3, 1], "user 2");
  assert.deepEqual(at(8), [1, 0], "user 3: as a new module has it");
  assert.deepEqual(at(9), [0, 0], "user 4");
  // a module saved before the order user (6) with its two tables and no others
  const old = setChoice(setArpTable(addModule(emptyChain(), "arp", 0), "arp", "order", 0, 5), "arp", "direction", 6);
  const saved = JSON.parse(JSON.stringify(old));
  const m0 = saved.modules[0];
  m0.tables = { order: m0.tables.order, octave: m0.tables.octave };
  m0.choices.find((x: { id: string }) => x.id === "direction").options = ["up", "down", "pendulum", "pendulum (ends twice)", "as played", "random", "user"];
  const loaded = upgradeChain(saved).modules[0];
  assert.equal(loaded.choices!.find((x) => x.id === "direction")!.options[6], "user 1", "the order it had is user 1");
  assert.equal(loaded.choices!.find((x) => x.id === "direction")!.value, 6);
  assert.equal(loaded.tables!.order[0], 5, "with its order");
  assert.deepEqual(loaded.tables!["order 3"].slice(0, 9), [1, 2, 3, 4, 5, 6, 7, 8, 0], "and the other three as a new module has them");
});
