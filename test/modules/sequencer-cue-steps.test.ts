// `cue at` steps with `cue steps`, and every patched sync measured all the time.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { CUE_RESTART } from "../../src/modules/sequencer/core.ts";
import { CUE_STEPS } from "../../src/modules/sequencer/definition.ts";

/** A Sequencer of `len` steps, 1 lane; slot 1 plays 10 + step, slot 2 100 + step; knobs drive step, mem, sync 1 (every 4 evaluations) and sync 2 (every 8). */
function rig(len: number, set: (c: Chain, sq: string) => Chain) {
  let c: Chain = { ...emptyChain(), track: "T" };
  for (let k = 0; k < 4; k++) c = addModule(c, "knobs", k);
  c = addModule(c, "sequencer", 4);
  const [kStep, kMem, kS1, kS2, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setConn(c, sq, { slot: "mem" }, { module: kMem, out });
  c = setConn(c, sq, { slot: "sync 1" }, { module: kS1, out });
  c = setConn(c, sq, { slot: "sync 2" }, { module: kS2, out });
  c = setKnob(c, sq, "length", len);
  c = setChoice(c, sq, "slotchange", CUE_RESTART);
  c = set(c, sq);
  const st = createState(2);
  st.lanes[0].steps = Array.from({ length: len }, (_x, k) => 10 + k);
  st.memory[0] = [st.lanes[0].steps.slice(), []];
  st.memory[1] = [Array.from({ length: len }, (_x, k) => 100 + k), []];
  st.filled[0] = st.filled[1] = true;
  const runtimes = new Map<string, StageRuntime>();
  let mem = 1;
  let n = 0;
  const run = () => {
    const values: Record<string, readonly number[]> = { [`${kStep}.${out}`]: [16383], [`${kMem}.${out}`]: [mem], [`${kS1}.${out}`]: [n % 4 === 0 ? 16383 : 0], [`${kS2}.${out}`]: [n % 8 === 0 ? 16383 : 0] };
    n++;
    const got: Record<string, readonly number[]> = {};
    const ctx: LiveContext = { stream: Stream.from(values), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 4).eval(ctx, writeTo((o, v) => { got[o] = [...v]; }));
    return { got, pos: (runtimes.get(sq)!.view!() as SequencerViewState).pos, playing: st.playing ?? 0 };
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command, mem: (k: number) => { mem = k; }, set: (f: (c: Chain, sq: string) => Chain) => { c = f(c, sq); } };
}

const steps = (k: number) => (c: Chain, sq: string) => setChoice(setChoice(c, sq, "cueat", 1), sq, "cuesteps", CUE_STEPS.indexOf(k));

test("cue steps 16 on a 64-step loop: a cue at step 5 lands on step 17 (index 16), with a restart", () => {
  const r = rig(64, steps(16));
  const out = [];
  for (let k = 0; k < 18; k++) {
    if (k === 5) r.mem(2);
    out.push(r.run());
  }
  assert.equal(out[15].playing, 0);
  assert.equal(out[16].playing, 1);
  assert.equal(out[16].pos, 0, "restart: the new slot's first step");
});

test("cue steps 16: a cue at step 60 lands at the loop end", () => {
  const r = rig(64, steps(16));
  const out = [];
  for (let k = 0; k < 66; k++) {
    if (k === 60) r.mem(2);
    out.push(r.run());
  }
  assert.equal(out[63].playing, 0);
  assert.equal(out[64].playing, 1);
});

test("cue steps: the countdown is known the first time: next shows the new slot one step before", () => {
  const r = rig(64, steps(4));
  const out = [];
  for (let k = 0; k < 5; k++) {
    if (k === 1) r.mem(2);
    out.push(r.run());
  }
  assert.deepEqual(out[3].got["next 0"], [100, 0]);
  assert.equal(out[4].playing, 1);
});

test("a sync measured while not picked: picked later, its countdown is known at once", () => {
  const r = rig(64, steps(16));
  const out = [];
  for (let k = 0; k < 24; k++) {
    if (k === 17) {
      r.set((c, sq) => setChoice(c, sq, "cueat", 3));
      r.mem(2);
    }
    out.push(r.run());
  }
  // (sync 2 rises at 0, 8, 16, 24: measured while steps was picked; picked at 17, slot 2 lands at 24 and shows on next at 23)
  assert.deepEqual(out[23].got["next 0"], [100, 0]);
});

test("a saved project with cue at sync 2 (the options before steps) still cues at sync 2", () => {
  let c: Chain = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const saved = JSON.parse(JSON.stringify(c));
  const ch = saved.modules[0].choices.find((x: { id: string }) => x.id === "cueat");
  ch.options = ["loop end", "sync 1", "sync 2", "sync 3", "sync 4"];
  ch.value = 2;
  c = upgradeChain(saved);
  const now = c.modules[0].choices!.find((x) => x.id === "cueat")!;
  assert.equal(now.options[now.value], "sync 2");
});

test("a goto cue and a pending slot at the same cue steps point land together; the goto's step wins (review)", () => {
  const r = rig(16, steps(4));
  const out = [];
  for (let k = 0; k < 6; k++) {
    if (k === 1) {
      r.mem(2);
      r.command({ op: "goto", pos: 12, at: "cue" });
    }
    out.push(r.run());
  }
  assert.equal(out[3].playing, 0);
  assert.equal(out[4].playing, 1, "the slot lands at the grid point with the goto");
  assert.equal(out[4].pos, 12);
  assert.equal(out[5].pos, 13);
});

test("a saved scene that holds cue at sync 2 (the options before steps) still recalls sync 2 (review)", async () => {
  const { serializeProject, parseProject } = await import("../../src/ui/project.ts");
  const { widgetKey } = await import("../../src/ui/scenes.ts");
  const chain: Chain = addModule({ ...emptyChain(), track: "Drums" }, "sequencer", 0);
  const sq = chain.modules[0].id;
  const key = widgetKey("Drums", sq, "choice", "cueat");
  const text = serializeProject({ name: "P", settings: {}, strips: [{ name: "Drums", color: 0, chain, saves: {} } as never], scenes: { scenes: [{ name: "A", values: { [key]: 2 } }] } });
  const data = JSON.parse(text);
  const ch = data.strips[0].chain.modules[0].choices.find((x: { id: string }) => x.id === "cueat");
  ch.options = ["loop end", "sync 1", "sync 2", "sync 3", "sync 4"];
  const p = parseProject(JSON.stringify(data));
  assert.ok(typeof p !== "string");
  assert.equal(p.scenes!.scenes[0].values[key], 3, "sync 2 in the new options");
});
