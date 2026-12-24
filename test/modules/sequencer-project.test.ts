// The Sequencer through a whole saved project (memory rule "replay the patch"): built, saved with serializeProject, read back with parseProject, and played by the engine from a MIDI clock.
// The lead and tail of the editor and of a slot survive the file, and the engine plays the loop the file holds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import { parseProject, serializeProject } from "../../src/ui/project.ts";
import type { TuringSaved } from "../../src/ui/project.ts";
import { edgesOf, setEdgeCell, setEdgeLength, storeEdges } from "../../src/modules/sequencer/edges.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("a saved project with a Sequencer: its lead and tail survive the file, and the engine plays its loop", () => {
  let c = addModule(addModule({ ...emptyChain(), track: "S" }, "clock", 0), "sequencer", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  const sq = c.modules[1].id;
  c = setConn(c, sq, { slot: "step" }, { module: c.modules[0].id, out: "clock" });
  c = setKnob(c, sq, "length", 4);
  c = setEdgeLength(setEdgeLength(c, sq, 0, "lead", 2), sq, 0, "tail", 1);
  c = setEdgeCell(setEdgeCell(c, sq, 0, "lead", 1, 222), sq, 0, "tail", 0, 1000);
  c = storeEdges(c, sq, 4);
  const loop = [100, 200, 300, 400, ...new Array<number>(124).fill(0)];
  const turings: Record<string, TuringSaved> = { [sq]: { lanes: [loop, new Array<number>(128).fill(0)], memory: new Array(16).fill(null), active: 0 } };
  const text = serializeProject({ name: "P", settings: {}, strips: [{ id: "S", name: "S", chain: c, saves: turings }] });
  const p = parseProject(text);
  assert.notEqual(typeof p, "string", String(p));
  if (typeof p === "string") return;
  const strip = p.strips[0];
  const m = strip.chain.modules.find((x) => x.id === sq)!;
  for (const slot of [null, 4]) {
    const e = edgesOf(m, slot)[0];
    assert.equal(e.leadLen, 2);
    assert.equal(e.tailLen, 1);
    assert.equal(e.lead[1], 222, `the lead of ${slot ?? "the editor"}`);
    assert.equal(e.tail[0], 1000, `the tail of ${slot ?? "the editor"}`);
  }

  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: () => undefined, clock: () => undefined }, () => now);
  engine.setTracks([{ id: "S", chain: strip.chain, saves: strip.saves }]);
  engine.midi([0xfa], 0, "DEV");
  const heard: number[] = [];
  for (let i = 1; i <= 13; i++) {
    now = i * 20;
    engine.midi([0xf8], now, "DEV");
    engine.tick(now);
    heard.push(engine.liveContext("S").stream?.read(handleOf(`${sq}.value 1`))?.[0] ?? -1);
  }
  // three passes of the loop (from the first clock on): no slot change asked, so no lead or tail
  assert.deepEqual(heard.slice(0, 12), [100, 200, 300, 400, 100, 200, 300, 400, 100, 200, 300, 400]);
});

test("a saved project: Drums' pre, published late and cabled back to the Sequencer, drives a pre condition lane", async () => {
  const { addPublishRow, publishedNames, setPublishLate } = await import("../../src/ui/strip.ts");
  const { setTuringTable, CONDITION_FORMAT } = await import("../../src/modules/turing/ops.ts");
  const { encodeCondition } = await import("../../src/modules/sequencer/conditions.ts");
  const { from7 } = await import("../../src/platform/signal.ts");
  const PRE = encodeCondition({ kind: 4, length: 1, passes: 0 });
  const play = (heat: number): number[] => {
    let c = ["clock", "sequencer", "drums", "publish"].reduce((ch, t, k) => addModule(ch, t, k), { ...emptyChain(), track: "S", published: [], publishedTypes: {} } as ReturnType<typeof emptyChain>);
    c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
    const [clock, sq, dr, pub] = c.modules.map((m) => m.id);
    c = setConn(c, sq, { slot: "step" }, { module: clock, out: "clock" });
    c = setKnob(c, sq, "length", 2);
    c = setTuringTable(c, sq, "fmt", 0, CONDITION_FORMAT);
    // Drums is clocked by the Sequencer's step; lane 2 is the velocity of its first channel: a random hit (below 64)
    c = setConn(c, dr, { slot: "step" }, { module: sq, out: "step" });
    c = setConn(c, dr, { slot: "velocity" }, { module: sq, out: "value 2" });
    c = setKnob(c, dr, "heat", heat);
    c = addPublishRow(c, pub, { module: dr, out: "pre" });
    c = setPublishLate(c, pub, "s1", true);
    const [bus] = publishedNames(c);
    c = setConn(c, sq, { slot: "pre" }, { bus, late: true });
    const lanes = [[PRE, PRE, ...new Array<number>(126).fill(0)], [from7(30), from7(30), ...new Array<number>(126).fill(0)]];
    const turings: Record<string, TuringSaved> = { [sq]: { lanes, memory: new Array(16).fill(null), active: 0 } };
    const p = parseProject(serializeProject({ name: "P", settings: {}, strips: [{ id: "S", name: "S", chain: c, saves: turings }] }));
    assert.notEqual(typeof p, "string", String(p));
    if (typeof p === "string") return [];
    let now = 0;
    const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: () => undefined, clock: () => undefined }, () => now);
    engine.setTracks([{ id: "S", chain: p.strips[0].chain, saves: p.strips[0].saves }]);
    engine.midi([0xfa], 0, "DEV");
    const heard: number[] = [];
    for (let i = 1; i <= 6; i++) {
      now = i * 20;
      engine.midi([0xf8], now, "DEV");
      engine.tick(now);
      heard.push(engine.liveContext("S").stream?.read(handleOf(`${sq}.value 1`))?.[0] ?? -1);
    }
    return heard;
  };
  // step 1: nothing on the late bus yet; step 2: Drums' pre before any random hit (64): the flag stays unknown (true); then the decision of the hit before
  assert.deepEqual(play(127), [16383, 16383, 16383, 16383, 16383, 16383], "every random hit plays: pre");
  assert.deepEqual(play(0), [16383, 16383, 0, 0, 0, 0], "every random hit is dropped: not pre");
});

test("a Sequencer's group output is the value of each lane at the head, at the place of its voice (as long as the highest voice), not the loops", async () => {
  const { setTuringTable } = await import("../../src/modules/turing/ops.ts");
  let c = addModule(addModule({ ...emptyChain(), track: "S" }, "clock", 0), "sequencer", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  const sq = c.modules[1].id;
  c = setConn(c, sq, { slot: "step" }, { module: c.modules[0].id, out: "clock" });
  c = setKnob(c, sq, "length", 4);
  c = setTuringTable(c, sq, "voice", 1, 4);
  const pad = (v: number[]): number[] => [...v, ...new Array<number>(128 - v.length).fill(0)];
  const turings: Record<string, TuringSaved> = { [sq]: { lanes: [pad([100, 200, 300, 400]), pad([11, 22, 33, 44])], memory: new Array(16).fill(null), active: 0 } };
  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: () => undefined, clock: () => undefined }, () => now);
  engine.setTracks([{ id: "S", chain: c, saves: turings }]);
  engine.midi([0xfa], 0, "DEV");
  const seen: string[] = [];
  for (let i = 1; i <= 4; i++) {
    now = i * 20;
    engine.midi([0xf8], now, "DEV");
    engine.tick(now);
    seen.push((engine.liveContext("S").stream?.read(handleOf(`${sq}.group 0`)) ?? []).join(","));
  }
  assert.deepEqual(seen, ["100,0,0,11", "200,0,0,22", "300,0,0,33", "400,0,0,44"]);
});

test("a project saved with the Sequencer's old `edits` choice loads without it; write through is off", () => {
  const c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const m = c.modules[0];
  const old = { ...c, modules: [{ ...m, choices: [...(m.choices ?? []).filter((x) => x.id !== "writethrough"), { id: "edits", label: "edits", options: ["live", "on store"], value: 1 }] }] };
  const p = parseProject(serializeProject({ name: "P", settings: {}, strips: [{ id: "T", name: "T", chain: old }] }));
  if (typeof p === "string") return assert.fail(p);
  const back = p.strips[0].chain.modules[0];
  assert.equal(back.choices?.some((x) => x.id === "edits"), false, "dropped");
  assert.equal(back.choices?.find((x) => x.id === "writethrough")?.value ?? 0, 0);
});
