import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { defaultTables } from "../../src/modules/drums/tables.ts";
import { handleOf } from "../../src/engine/stream.ts";

/** A Clock, a Div of 6, a Turing module with two lanes and a Drums module: the `all` of the Turing module is the velocity of the Drums module, its `step` the trigger. */
function build() {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "turing", 2), "drums", 3);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  c = setConn(setConn(setKnob(c, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" }), "turing", { slot: "step" }, { module: "div", out: "clk" });
  c = setKnob(setKnob(c, "turing", "lock", 127), "turing", "length", 4);
  c = setConn(c, "drums", { slot: "velocity" }, { module: "turing", out: "group 0" });
  c = setConn(c, "drums", { slot: "step" }, { module: "turing", out: "step" });
  // the time of the live path is the time of the test (the clock ticks are 21 ms apart), not the time of the machine: a gate length is a time
  let t = 0;
  const lp = new LivePath(() => t);
  const route = liveRouteOf(c)!;
  // lane 1: 12000 (a fixed hit) then silence; lane 2: 8000 on the second step only
  [12000, 0, 12000, 0].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at, value } }));
  [0, 8000, 0, 0].forEach((value, at) => lp.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 1, at, value } }));
  const hits: number[][] = [];
  const velocities: (readonly number[])[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      lp.input(route, [0xf8], "DEV", t);
      t += 21;
      lp.frame(route);
      const gate = lp.liveContext().stream!.read(handleOf("drums.gate")) ?? [];
      hits.push(gate.map((g) => (g >= 8192 ? 1 : 0)));
      velocities.push(lp.liveContext().stream!.read(handleOf("drums.velocity")) ?? []);
      lp.endFrame();
    }
  };
  const start = (): void => {
    lp.input(route, [0xfa], "DEV", t);
    t += 21;
    lp.frame(route);
    hits.push((lp.liveContext().stream!.read(handleOf("drums.gate")) ?? []).map((g) => (g >= 8192 ? 1 : 0)));
    lp.endFrame();
  };
  return { lp, hits, velocities, tick, start };
}

test("the `all` of a Turing module lists the values of all lanes", () => {
  const h = build();
  h.start();
  assert.deepEqual(h.lp.liveContext().stream!.read(handleOf("turing.group 0")), [12000, 0]);
});

test("a Drums module with a clock: the voices are the channels, a hit when the step comes and the velocity is above 0", () => {
  const h = build();
  h.start();
  h.tick(20);
  // the starts of a gate (the gate of a hit lasts a while, so not every evaluation of it is a hit): lane 1 has 12000 on the first and third step, lane 2 has 8000 on the second
  const starts: number[][] = [];
  h.hits.forEach((x, i) => {
    const began = x.map((g, k) => (g === 1 && (i === 0 || h.hits[i - 1][k] === 0) ? 1 : 0));
    if (began.some((b) => b === 1)) starts.push(began);
  });
  assert.deepEqual(starts, [[1, 0], [0, 1], [1, 0]]);
});

test("a hit has a gate of its own, not the length of the step: the gate length of the channel, a 32nd note when that is 0", () => {
  const h = build();
  h.start();
  h.tick(20);
  const first = h.hits.findIndex((x) => x[0] === 1);
  let n = 0;
  while (h.hits[first + n]?.[0] === 1) n++;
  assert.ok(n >= 2, `the gate lasted ${n} evaluations: it has a length of its own`);
  // and it ended before the next step began (the steps are 6 ticks apart)
  assert.ok(first + n < h.hits.length, "the gate ends");
});

test("the pitch out of a hit is the pitch of its channel (the voice index is the channel)", () => {
  const h = build();
  h.start();
  h.tick(1);
  const pitch = h.lp.liveContext().stream!.read(handleOf("drums.pitch")) ?? [];
  const out = defaultTables().out;
  assert.equal(pitch.length, 2);
  assert.equal((pitch[0] ?? 0) >> 7, out[0]);
});

test("a voice without a gate has no velocity", () => {
  const h = build();
  h.start();
  let silent = 0;
  let sounding = 0;
  for (let i = 0; i < 20; i++) {
    h.tick();
    const gate = h.hits[h.hits.length - 1];
    const velocity = h.velocities[h.velocities.length - 1];
    assert.equal(velocity.length, 2);
    gate.forEach((g, k) => {
      if (g) sounding++;
      else silent++;
      assert.equal(velocity[k] > 0, g === 1, `voice ${k}: gate ${g}, velocity ${velocity[k]}`);
    });
  }
  assert.ok(sounding > 0 && silent > 0, "both cases were seen");
});
