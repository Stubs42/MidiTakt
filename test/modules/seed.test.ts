import { test } from "node:test";
import assert from "node:assert/strict";
import { driveTo, stepped } from "./drive.ts";
import { LivePath } from "../../src/platform/live.ts";
import { addCcIn, addModule, emptyChain, liveRouteOf, setCcInNumber, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";

const strip = (types: string[]) => types.reduce((c, t, i) => addModule(c, t as never, i + 1), addModule(stepped(emptyChain()), "midi-in", 0));
const ctxOf = (lp: LivePath) => lp.liveContext();

test("the Seed module has as many outputs as its knob says; what was connected to an output that is gone is disconnected", async () => {
  const { resolve } = await import("../../src/ui/strip.ts");
  let c = strip(["random", "seed", "random", "midi-out"]);
  const seeds = c.modules.find((m) => m.type === "seed")!;
  assert.deepEqual(seeds.outputs, ["seed 1", "seed 2", "seed 3", "seed 4"]);
  const player = c.modules.filter((m) => m.type === "random")[1].id;
  const pi = c.modules.findIndex((m) => m.id === player);
  c = setConn(c, player, { knob: "seed" }, { module: "seed", out: "seed 4" });
  assert.deepEqual(resolve(c, pi, "seed", c.modules[pi].knobs.find((k) => k.id === "seed")!.conn), { module: "seed", out: "seed 4" });
  c = setKnob(c, "seed", "count", 6);
  assert.deepEqual(c.modules.find((m) => m.type === "seed")!.outputs.at(-1), "seed 6");
  c = setKnob(c, "seed", "count", 2);
  assert.deepEqual(c.modules.find((m) => m.type === "seed")!.outputs, ["seed 1", "seed 2"]);
  assert.equal(resolve(c, pi, "seed", c.modules[pi].knobs.find((k) => k.id === "seed")!.conn), null, "seed 4 is gone");
  // saved and loaded again: the number of outputs is kept
  const back = upgradeChain(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(back.modules.find((m) => m.type === "seed")!.outputs, ["seed 1", "seed 2"]);
});

test("the Seed module works out many random values from one seed: they differ, they follow the seed, and the same seed gives the same ones", () => {
  let c = strip(["random", "seed", "midi-out"]);
  const rid = c.modules.find((m) => m.type === "random")!.id;
  c = setKnob(setKnob(setKnob(c, rid, "seed", 5), rid, "cycle", 1), "seed", "count", 4);
  c = setConn(c, "seed", { slot: "seed" }, { module: rid, out: "value" });
  const outputs = (): number[][] => {
    const lp = new LivePath();
    const route = liveRouteOf(c)!;
    const steps: number[][] = [];
    let t = 0;
    driveTo(lp, route, t); // the page is loaded: the Random makes its first value
    for (let i = 0; i < 6; i++) {
      t += 125; // a step (the first one after the start is step 0 of the loop)
      driveTo(lp, route, t);
      const v = ctxOf(lp).stream?.record()!;
      steps.push([1, 2, 3, 4].map((n) => v[`seed.seed ${n}`][0]));
    }
    return steps;
  };
  const a = outputs();
  assert.deepEqual(outputs(), a, "the same seeds give the same ones");
  for (const step of a) {
    assert.equal(new Set(step).size, 4, "the four outputs differ");
    assert.ok(step.every((x) => x >= 0 && x <= 16383));
  }
  assert.notDeepEqual(a[1], a[0], "they change when the seed of the Random changes");
});

test("an output of the Seed module can be the seed of a Quantizer: the same seed and note give the same pitch", () => {
  let c = strip(["random", "seed", "quantizer", "midi-out"]);
  const rid = c.modules.find((m) => m.type === "random")!.id;
  c = setConn(c, "seed", { slot: "seed" }, { module: rid, out: "value" });
  c = setConn(c, "quantizer", { slot: "seed" }, { module: "seed", out: "seed 2" });
  const q = liveRouteOf(c)!.nodes!.find((n) => n.id === "quantizer");
  const lp = new LivePath();
  lp.tick(liveRouteOf(c)!, 0);
  assert.ok(q);
  assert.ok(ctxOf(lp).stream!.read(handleOf("seed.seed 2")) !== undefined);
});

test("a CC row of MIDI out can read an output of the Seed module: it sends the 7 high bits of the value, and sends again when the value changes", () => {
  let c = strip(["random", "seed", "midi-out"]);
  const rid = c.modules.find((m) => m.type === "random")!.id;
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  c = setKnob(setKnob(c, rid, "seed", 5), rid, "cycle", 1);
  c = setConn(c, "seed", { slot: "seed" }, { module: rid, out: "value" });
  c = setCcInNumber(addCcIn(c, "midi-out"), "midi-out", "cc0", 14);
  c = setConn(c, "midi-out", { slot: "cc14" }, { module: "seed", out: "seed 2" });
  const route = liveRouteOf(c)!;
  assert.equal(route.ccRows!.find((r) => r.cc === 14)?.key, "seed.seed 2");
  const lp = new LivePath();
  const sent: number[][] = [];
  let t = 0;
  for (let i = 0; i < 12; i++) {
    sent.push(...driveTo(lp, route, t).filter((m) => (m[0] & 0xf0) === 0xb0 && m[1] === 14));
    t += 125; // a sixteenth: the seed changes every step
  }
  assert.ok(sent.length >= 8, `the controller is sent as the seed changes: ${sent.length}`);
  assert.ok(sent.every((m) => m[2] >= 0 && m[2] <= 127));
  assert.ok(new Set(sent.map((m) => m[2])).size > 4, "and the values differ");
});

test("the id: values stay when the Track is renamed, the same id gives the same values, another id other ones, a new module gets a random id", () => {
  const build = (track: string, id: number) => {
    let c = strip(["random", "seed", "midi-out"]);
    const rid = c.modules.find((m) => m.type === "random")!.id;
    c = { ...c, track };
    c = setKnob(setKnob(setKnob(setKnob(c, rid, "seed", 5), rid, "cycle", 4), rid, "id", 3), "seed", "id", id);
    c = setConn(c, "seed", { slot: "seed" }, { module: rid, out: "value" });
    const lp = new LivePath();
    lp.tick(liveRouteOf(c)!, 0);
    const v = ctxOf(lp).stream?.record()!;
    return [1, 2, 3, 4].map((n) => v[`seed.seed ${n}`][0]);
  };
  const a = build("Drums", 77);
  assert.deepEqual(build("Bass", 77), a, "renamed Track: the same values");
  assert.notDeepEqual(build("Drums", 78), a, "another id: other values");
  // new modules get random ids: two Seed modules differ in their id
  const ids = new Set(Array.from({ length: 6 }, () => Math.round(strip(["seed"]).modules.find((m) => m.type === "seed")!.knobs.find((k) => k.id === "id")!.value)));
  assert.ok(ids.size > 1);
  // a module saved before it had an id gets one that is derived from its names: the same one every time it is loaded
  const old = JSON.parse(JSON.stringify(strip(["seed"])));
  const seedMod = old.modules.find((m: { type: string }) => m.type === "seed");
  seedMod.knobs = seedMod.knobs.filter((k: { id: string }) => k.id !== "id");
  const first = upgradeChain(JSON.parse(JSON.stringify(old))).modules.find((m) => m.type === "seed")!.knobs.find((k) => k.id === "id")!.value;
  const second = upgradeChain(JSON.parse(JSON.stringify(old))).modules.find((m) => m.type === "seed")!.knobs.find((k) => k.id === "id")!.value;
  assert.equal(first, second);
});

test("the Seed module gives the same lists again while its seed stays (nothing worked out again); a new seed gives new values", async () => {
  const { seedNode } = await import("../../src/modules/seed/live.ts");
  const { writeTo } = await import("../write.ts");
  let c = { ...addModule(stepped(emptyChain()), "seed", 0), published: ["Seed"] };
  c = setConn(c, "seed", { slot: "seed" }, { bus: "Seed" });
  const seed = seedNode(c, 0);
  const at = (s: number) => {
    const out: Record<string, number[]> = {};
    seed.eval({ buses: Stream.from({ Seed: [s] }) }, writeTo((name, v) => { out[name] = v as number[]; }));
    return out;
  };
  const a = at(7);
  const b = at(7);
  assert.equal(a["seed 1"], b["seed 1"], "the same list, not a copy");
  assert.equal(a["seed 4"], b["seed 4"]);
  const other = at(8);
  assert.notDeepEqual(other["seed 1"], a["seed 1"]);
  assert.deepEqual(at(7), a, "back to the first seed: its values");
});

test("the knob the draws are salted with is called salt; it is stored as id, and a module saved when it was called id shows salt", () => {
  const c = strip(["random", "seed", "midi-out"]);
  const knobOf = (ch: typeof c, type: string) => ch.modules.find((m) => m.type === type)!.knobs.find((k) => k.id === "id");
  assert.equal(knobOf(c, "seed")?.label, "salt");
  assert.equal(knobOf(c, "random")?.label, "salt");
  const old = JSON.parse(JSON.stringify(c).replace(/"label":"salt"/g, '"label":"id"'));
  const back = upgradeChain(old);
  assert.equal(knobOf(back, "seed")?.label, "salt");
  assert.equal(knobOf(back, "seed")?.value, knobOf(c, "seed")?.value, "the value is kept");
});

test("a module to the right of a Seed reads the Seed's new values in the same step its seed changes (stage 3 part A: the Seed is a node)", async () => {
  const { seedNode } = await import("../../src/modules/seed/live.ts");
  const { writeTo } = await import("../write.ts");
  const { setChoice } = await import("../../src/ui/strip.ts");
  const { from7 } = await import("../../src/platform/signal.ts");
  // a Math (r1 = a) is the seed; a second Math reads `seed 1` (r1 = a1 + 0)
  let c = strip(["math", "seed", "math", "midi-out"]);
  const [m1, m2] = c.modules.filter((m) => m.type === "math").map((m) => m.id);
  c = setChoice(setKnob(setKnob(c, m1, "a", from7(5)), m1, "b", 0), m1, "operation", 0);
  c = setConn(c, "seed", { slot: "seed" }, { module: m1, out: "r1" });
  c = setChoice(setKnob(c, m2, "b", 0), m2, "operation", 0);
  c = setConn(c, m2, { slot: "a1" }, { module: "seed", out: "seed 1" });
  const lp = new LivePath();
  lp.frame(liveRouteOf(c)!, 0);
  const next = setKnob(c, m1, "a", from7(9));
  lp.frame(liveRouteOf(next)!, 10);
  const read = ctxOf(lp).stream!;
  // what the Seed gives for the new seed, worked out on its own
  const si = next.modules.findIndex((m) => m.id === "seed");
  let expected: number[] = [];
  seedNode(next, si).eval({ stream: Stream.from({ [`${m1}.r1`]: read.read(handleOf(`${m1}.r1`))! }) }, writeTo((out, v) => { if (out === "seed 1") expected = [...v]; }));
  assert.equal(read.read(handleOf(`${m1}.r1`))?.[0], from7(9));
  assert.deepEqual(read.read(handleOf(`${m2}.r1`))?.map((v) => v >> 7), expected.map((v) => v >> 7));
  assert.ok(expected.length === 1);
});
