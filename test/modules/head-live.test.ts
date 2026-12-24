import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { HEAD_LANES_MAX, addHeadLane, laneCountOf, removeHeadLane } from "../../src/modules/head/ops.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A Clock (a device), a Turing module with a tape, and a Head that plays the first lane's tape. */
function build(over: (c: Chain) => Chain = (c) => c) {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setConn(c, "head", { slot: "reset" }, { module: "clock", out: "start" });
  c = over(c);
  const lp = new LivePath();
  let route = liveRouteOf(c)!;
  // the tape: 100 200 300 400
  [100, 200, 300, 400].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  // (the timer has run before the clock starts: what is high at the first look is no rise)
  lp.frame(route);
  lp.endFrame();
  let t = 0;
  // one message of the clock device, then the evaluation and its end (what the page does for every message)
  const feed = (bytes: number[]): void => {
    lp.input(route, bytes, "DEV", t);
    t += 21;
    lp.frame(route);
  };
  const out = (name: string): readonly number[] => lp.liveContext().stream!.read(handleOf(`head.${name === "value" ? "value 1" : name}`)) ?? [];
  const events = { step: 0, loop: 0 };
  const chain = c;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      feed([0xf8]);
      if ((out("step")[0] ?? 0) >= 8192) events.step++;
      if ((out("loop")[0] ?? 0) >= 8192) events.loop++;
      lp.endFrame();
    }
  };
  const start = (): void => {
    feed([0xfa]);
    if ((out("step")[0] ?? 0) >= 8192) events.step++;
    if ((out("loop")[0] ?? 0) >= 8192) events.loop++;
    lp.endFrame();
    tick(1); // the first tick after the start is the first event of the Div
  };
  // the user changes the chain (a knob, a choice): the next frames run with it
  const change = (next: Chain): void => {
    route = liveRouteOf(next)!;
  };
  const goto = (pos: number | null): void => lp.nodeCommand("head", { op: "goto", pos });
  const waiting = (): number | null | undefined => (lp.stageView("head") as { goto?: number | null } | undefined)?.goto;
  return { lp, get route() { return route; }, out, tick, start, events, chain, change, goto, waiting };
}

test("a Head plays the tape of a Turing lane: the value at the head, a step every 6 ticks, the first step at the start", () => {
  const h = build();
  h.start();
  assert.deepEqual(h.out("value"), [100], "the start: the first step of the tape at once");
  h.tick(5);
  assert.deepEqual(h.out("value"), [100]);
  h.tick(1);
  assert.deepEqual(h.out("value"), [200], "6 ticks: a sixteenth, the next step");
  h.tick(6);
  assert.deepEqual(h.out("value"), [300]);
  h.tick(12);
  // 400 after 18 ticks, then round to the start: 100 (the tape is 4 steps long)
  assert.deepEqual(h.out("value"), [100]);
});

test("the events: step at every advance and at the start, loop at the start and when the loop is round", () => {
  const h = build();
  h.start();
  assert.equal(h.events.step, 1);
  assert.equal(h.events.loop, 1);
  h.tick(6 * 8);
  // 8 advances: 8 more steps; a pass is 4 advances: 2 more loops
  assert.equal(h.events.step, 9);
  assert.equal(h.events.loop, 3);
  // a start again: the head is back at the beginning, the events go off
  h.tick(6);
  h.start();
  assert.deepEqual(h.out("value"), [100]);
  assert.equal(h.events.loop, 4);
});

test("direction, the loop range and the step of a Head are its own: another Head on the same tape plays it another way", () => {
  const h = build((c) => setKnob(setChoice(c, "head", "direction", 1), "head", "div", 2));
  h.start();
  assert.deepEqual(h.out("value"), [100]);
  h.tick(12);
  assert.deepEqual(h.out("value"), [400], "backward from the first step: round to the last; a step of two sixteenths is 12 ticks");
  const r = build((c) => setKnob(setKnob(c, "head", "from", 2), "head", "to", 3));
  r.start();
  assert.deepEqual(r.out("value"), [200], "the loop range 2 to 3: it starts at the second step");
  r.tick(6);
  assert.deepEqual(r.out("value"), [300]);
  r.tick(6);
  assert.deepEqual(r.out("value"), [200]);
});

test("the tape follows the Turing module: a change of the tape is read by the head; a range longer than the tape repeats it; no tape, no value; without ticks the head stands still", () => {
  const h = build((c) => setKnob(c, "head", "to", 6));
  h.start();
  h.tick(6 * 4);
  assert.deepEqual(h.out("value"), [100], "step 5 of a range of 6 over a tape of 4: the tape repeats");
  h.lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: 0, value: 999 } });
  h.tick(1);
  assert.deepEqual(h.out("value"), [999], "the first step was changed: the head reads the new tape");
  // a Head without a tape cable has no value
  let c = addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "head", 2);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "head", { slot: "step" }, { module: "div", out: "clk" });
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  lp.input(route, [0xfa], "DEV", 0);
  lp.frame(route);
  assert.deepEqual(lp.liveContext().stream!.read(handleOf("head.value 1")), []);
  // without ticks nothing moves
  const s = build();
  s.start();
  const v = s.out("value");
  assert.deepEqual(s.out("value"), v);
});

test("the random direction with a seed: the same positions in every pass and in every run; seed 0 is free", () => {
  const positions = (seed: number): number[] => {
    // the id of a module goes into its draws (a new module gets a random one): the same id and the same seed give the same positions
    const h = build((c) => setKnob(setKnob(setChoice(c, "head", "direction", 3), "head", "seed", seed), "head", "id", 5));
    h.start();
    const seen: number[] = [h.out("value")[0]];
    for (let i = 0; i < 12; i++) {
      h.tick(6);
      seen.push(h.out("value")[0]);
    }
    return seen;
  };
  const a = positions(77);
  assert.deepEqual(positions(77), a, "the same seed, the same positions");
  // a pass is 4 advances: the draw belongs to the place in the pass, so the second and third pass repeat the first one
  assert.deepEqual(a.slice(1, 5), a.slice(5, 9));
  assert.deepEqual(a.slice(1, 5), a.slice(9, 13));
  assert.ok(new Set(a).size > 1, "it moves over the tape");
  assert.notDeepEqual(positions(78).slice(1, 5), a.slice(1, 5), "another seed, other positions");
  // seed 0: free draws (they differ between runs, or at least between passes, almost surely over many draws)
  const free = [positions(0), positions(0), positions(0)].map((p) => p.join(","));
  assert.ok(new Set(free).size > 1, "never the same twice");
});

test("moved markers take the Head along at its next step, not at once", () => {
  const h = build();
  h.start();
  h.tick(18);
  assert.deepEqual(h.out("value"), [400], "the fourth step: 3 advances after the start");
  // to 3: the head stays where it is until its next step, then it goes on into the range (from outside it, forward: to `from`)
  h.change(setKnob(h.chain, "head", "to", 3));
  h.tick(5);
  assert.deepEqual(h.out("value"), [400], "no move before the next step");
  h.tick(1);
  assert.deepEqual(h.out("value"), [100], "the next step: into the range, at from");
  h.tick(12);
  assert.deepEqual(h.out("value"), [300]);
  h.tick(6);
  assert.deepEqual(h.out("value"), [100], "a loop of three steps");
});

test("freeze holds the Head's step; off goes on", () => {
  const h = build();
  h.start();
  h.tick(6);
  assert.deepEqual(h.out("value"), [200]);
  const steps = h.events.step;
  h.change(setChoice(h.chain, "head", "freeze", 1));
  h.tick(18);
  assert.deepEqual([h.out("value"), h.events.step], [[200], steps], "frozen: the head stands and sends no step event");
  h.change(h.chain);
  h.tick(6);
  assert.deepEqual(h.out("value"), [300], "off: on from where it held");
});

test("goto next step on a Head: the head lands at its next step", () => {
  const h = build();
  h.start();
  h.goto(2);
  h.tick(5);
  assert.deepEqual([h.out("value"), h.waiting()], [[100], 2], "it waits for the step");
  h.tick(1);
  assert.deepEqual([h.out("value"), h.waiting()], [[300], null], "landed");
  h.tick(6);
  assert.deepEqual(h.out("value"), [400], "on from there");
});

test("goto loop end on a Head: the head lands where the pass would end", () => {
  const h = build((c) => setChoice(c, "head", "gotolands", 1));
  h.start();
  h.goto(1);
  h.tick(18);
  assert.deepEqual([h.out("value"), h.waiting()], [[400], 1], "the pass plays to its end");
  h.tick(6);
  assert.deepEqual([h.out("value"), h.waiting()], [[200], null], "the next pass starts at the target");
  h.tick(6);
  assert.deepEqual(h.out("value"), [300]);
});

test("frozen goto lands and stays on a Head", () => {
  const h = build((c) => setChoice(setChoice(c, "head", "freeze", 1), "head", "gotolands", 1));
  h.start();
  h.goto(2);
  h.tick(6);
  assert.deepEqual([h.out("value"), h.waiting()], [[300], null], "frozen: at the next step, whatever goto lands says");
  h.tick(18);
  assert.deepEqual(h.out("value"), [300], "and it holds there");
});

test("a reset clears the Head's goto", () => {
  const h = build((c) => setChoice(c, "head", "gotolands", 1));
  h.start();
  h.tick(6);
  h.goto(2);
  h.tick(1);
  assert.equal(h.waiting(), 2);
  h.start();
  assert.deepEqual([h.out("value"), h.waiting()], [[100], null], "the reset: at from, no goto waits");
  h.tick(24);
  assert.deepEqual(h.out("value"), [100], "the pass ends as always: back at from, not at 2");
});

test("lanes: one head, several tapes; the + adds a lane (a tape input and a value output), a lane cannot be removed when it is the last, a connection follows its lane", () => {
  let c = addModule(emptyChain(), "head", 0);
  const m = () => c.modules[0];
  assert.deepEqual(m().inputs.map((i) => i.name), ["step", "reset", "pos", "set pos", "weights", "tape 1"]);
  assert.deepEqual(m().outputs, ["step", "loop", "reset", "value 1"]);
  c = addHeadLane(addHeadLane(c, "head"), "head");
  assert.deepEqual(m().inputs.map((i) => i.name), ["step", "reset", "pos", "set pos", "weights", "tape 1", "tape 2", "tape 3"]);
  assert.deepEqual(m().outputs, ["step", "loop", "reset", "value 1", "value 2", "value 3"]);
  assert.equal(laneCountOf(m()), 3);
  // a module that reads `value 3` follows its lane when lane 2 is removed; a connection to the removed lane goes
  let d = addModule(addModule(emptyChain(), "head", 0), "samplehold", 1);
  d = addHeadLane(addHeadLane(d, "head"), "head");
  d = setConn(d, "samplehold", { slot: "in" }, { module: "head", out: "value 3" });
  d = setConn(d, "samplehold", { slot: "trigger" }, { module: "head", out: "value 2" });
  d = removeHeadLane(d, "head", 1);
  const sh = d.modules[1];
  assert.deepEqual(sh.inputs.find((i) => i.name === "in")!.conn, { module: "head", out: "value 3" }, "the surviving output keeps its name");
  assert.equal(sh.inputs.find((i) => i.name === "trigger")!.conn, "none", "the connection to the removed lane is dropped");
  assert.deepEqual(d.modules[0].outputs, ["step", "loop", "reset", "value 1", "value 3"]);
  // the last lane stays; at most HEAD_LANES_MAX
  let one = addModule(emptyChain(), "head", 0);
  one = removeHeadLane(one, "head", 0);
  assert.equal(laneCountOf(one.modules[0]), 1);
  for (let i = 0; i < 12; i++) one = addHeadLane(one, "head");
  assert.equal(laneCountOf(one.modules[0]), HEAD_LANES_MAX);
  // a saved Head comes back with the lanes it had
  const again = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(again.modules[0].outputs, ["step", "loop", "reset", "value 1", "value 2", "value 3"]);
});

test("two lanes under one head: the head is shared, a shorter tape repeats by modulo (a polymeter), the first lane is the master for the end of the loop", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "head", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "div", { slot: "reset" }, { module: "clock", out: "start" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setConn(c, "head", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4);
  // the second lane of the Turing module has 3 steps
  c = setTuringTable(c, "turing", "length", 1, 3);
  c = addHeadLane(c, "head");
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  c = setConn(c, "head", { slot: "tape 2" }, { module: "turing", out: "tape 2" });
  c = setConn(c, "head", { slot: "reset" }, { module: "clock", out: "start" });
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  [100, 200, 300, 400].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  [10, 20, 30].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at, value } }));
  let t = 0;
  const feed = (bytes: number[]): void => {
    lp.input(route, bytes, "DEV", t);
    t += 21;
    lp.frame(route);
  };
  const v = (name: string): number => (lp.liveContext().stream!.read(handleOf(`head.${name}`)) ?? [])[0];
  feed([0xfa]);
  lp.endFrame();
  feed([0xf8]); // the first tick after the start: the first event of the Div
  lp.endFrame();
  const seen: number[][] = [[v("value 1"), v("value 2")]];
  for (let s = 0; s < 8; s++) {
    for (let k = 0; k < 6; k++) {
      feed([0xf8]);
      if (k === 5) seen.push([v("value 1"), v("value 2")]);
      lp.endFrame();
    }
  }
  // the loop is the 4 steps of the first lane; the second lane (3 steps) repeats under it: 10 20 30 10 | 20 30 10 20
  assert.deepEqual(seen.map((x) => x[0]), [100, 200, 300, 400, 100, 200, 300, 400, 100]);
  assert.deepEqual(seen.map((x) => x[1]), [10, 20, 30, 10, 10, 20, 30, 10, 10]);
});

test("head: with link on, from and to move together and stop at the ends of 1..128", async () => {
  const { coupleRange } = await import("../../src/modules/head/ops.ts");
  const get = (c: Chain, k: string): number => c.modules.find((m) => m.id === "head")!.knobs.find((x) => x.id === k)!.value;
  let c = addModule(emptyChain(), "head", 0);
  c = setKnob(setKnob(c, "head", "from", 3), "head", "to", 6);
  const move = (k: string, v: number, link: boolean): Chain => {
    const base = setChoice(c, "head", "link", link ? 1 : 0);
    return coupleRange(base, setKnob(base, "head", k, v), "head", k);
  };
  assert.deepEqual([get(move("from", 5, true), "from"), get(move("from", 5, true), "to")], [5, 8]);
  assert.deepEqual([get(move("to", 4, true), "from"), get(move("to", 4, true), "to")], [1, 4]);
  assert.deepEqual([get(move("from", 5, false), "from"), get(move("from", 5, false), "to")], [5, 6]);
  assert.deepEqual([get(move("to", 200, true), "from"), get(move("to", 200, true), "to")], [125, 128]);
});
