import { test } from "node:test";
import { handleOf } from "../src/engine/stream.ts";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn, setKnob, wiringOf, resolve } from "../src/ui/strip.ts";
import { triggerOf } from "../src/modules/trigger.ts";
import type { Chain } from "../src/ui/strip.ts";

const at = (c: Chain, id: string): number => c.modules.findIndex((m) => m.id === id);

test("Repeats in a chain pass trigger and bpm on: connect the first, the others get them as a bus", () => {
  let c = addModule(addModule(emptyChain(), "clock", 0), "math", 1);
  for (let i = 0; i < 3; i++) c = addModule(c, "repeat", c.modules.length);
  const [, math, r1, r2, r3] = c.modules.map((m) => m.id);
  c = setKnob(c, math, "a", 9000);
  c = setConn(c, r1, { slot: "trigger" }, { module: math, out: "r1" });
  const w = wiringOf(c);
  for (const r of [r1, r2, r3]) {
    assert.deepEqual(w.input(at(c, r), "trigger"), { key: `${math}.r1`, h: handleOf(`${math}.r1`) }, `${r}: the beat of the first`);
    assert.deepEqual(w.input(at(c, r), "bpm"), { key: "clock.bpm", h: handleOf("clock.bpm") }, `${r}: the tempo of the Clock`);
  }
  // the page shows what was connected: the Repeat on the left
  assert.deepEqual(resolve(c, at(c, r3), "trigger", "auto"), { module: r2, out: "trigger" });
  // a trigger is the rise of what the first one gets
  assert.deepEqual(triggerOf(c, at(c, r3), "trigger"), { key: `${math}.r1` });
});

test("reset is passed on by Turing, Head, Arp, Progress, Random, Function, Sequence; step by those whose step is not their own", () => {
  let c = addModule(emptyChain(), "math", 0);
  const math = c.modules[0].id;
  for (const t of ["turing", "sequence", "head", "arp", "progress", "random", "funcgen", "turing"]) c = addModule(c, t, c.modules.length);
  c = setConn(c, c.modules[1].id, { slot: "reset" }, { module: math, out: "r1" });
  const w = wiringOf(c);
  const last = c.modules.length - 1;
  assert.deepEqual(w.input(last, "reset"), { key: `${math}.r1`, h: handleOf(`${math}.r1`) }, "the last Turing: the reset of the first, through all of them");
  // a Function does not take step and reset by itself (a cable on its step plays the curve by steps): the bus passes it by
  const fg = c.modules.findIndex((m) => m.type === "funcgen");
  assert.equal(w.input(fg, "reset"), null, "the Function itself has no reset");
  for (const m of c.modules.slice(1)) assert.ok(m.outputs.includes("reset"), `${m.type} puts out reset`);
  for (const t of ["sequence", "random", "funcgen"]) assert.deepEqual(c.modules.find((m) => m.type === t)!.thru?.step, "step", `${t} passes step on`);
  assert.equal(c.modules.find((m) => m.type === "turing")!.thru?.step, undefined, "a Turing's step is its own");
  // (a Progress writes its step itself: frozen it sends none)
  assert.equal(c.modules.find((m) => m.type === "progress")!.thru?.step, undefined, "a Progress's step is its own");
});

test("a module whose passed-on input is not connected lets the bus pass by; with nothing on the left there is nothing", () => {
  let c = addModule(addModule(emptyChain(), "turing", 0), "turing", 1);
  assert.equal(wiringOf(c).input(1, "reset"), null, "nothing on the line");
  c = addModule(c, "math", 0);
  const math = c.modules[0].id;
  c = { ...c, modules: c.modules.map((m) => (m.id === math ? { ...m, outAlias: { r1: "reset" } } : m)) };
  // the Math's r1 is named reset; the first Turing's reset is taken off the line by hand (none): the second still gets the line
  c = setConn(c, c.modules[1].id, { slot: "reset" }, "none");
  assert.deepEqual(wiringOf(c).input(1, "reset"), null, "the first does not take it");
  assert.deepEqual(wiringOf(c).input(2, "reset"), { key: `${math}.r1`, h: handleOf(`${math}.r1`) }, "the second gets the line past it");
});

test("a Function after a step source does not cut the step of a Turing after it", () => {
  let c = addModule(addModule(addModule(emptyChain(), "turing", 0), "funcgen", 1), "turing", 2);
  const first = c.modules[0].id;
  assert.deepEqual(wiringOf(c).input(2, "step"), { key: `${first}.step`, h: handleOf(`${first}.step`) }, "past the Function: the step of the first Turing");
});
