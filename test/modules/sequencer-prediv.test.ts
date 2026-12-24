// `pre div`: the Sequencer divides its `step` events by `pre div` and then by `div` (a song runs on the patch step: pre div 16 makes its steps bars, div the bars of a
// song step). `left` and the countdowns count the patch steps; a goto now lands on the next pre div step (the next bar), and the div counts on from there.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, NodeCommand, StageRuntime } from "../../src/platform/live.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { createState } from "../../src/modules/turing/core.ts";
import { sequencerNode } from "../../src/modules/sequencer/live.ts";
import type { SequencerViewState } from "../../src/modules/sequencer/live.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";
import { rigRuntime } from "./lane-store.ts";
import { sequencerDefinition } from "../../src/modules/sequencer/definition.ts";

function rig(pre: number, div: number) {
  let c: Chain = { ...emptyChain(), track: "T" };
  c = addModule(c, "knobs", 0);
  c = addModule(c, "sequencer", 1);
  const [kStep, sq] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(c, sq, { slot: "step" }, { module: kStep, out });
  c = setKnob(setKnob(setKnob(c, sq, "length", 8), sq, "div", div), sq, "prediv", pre);
  const st = createState(2);
  const runtimes = new Map<string, StageRuntime>();
  const run = (): { pos: number; left: number; field: number | null; gotoLeft: number | null } => {
    const got: Record<string, readonly number[]> = {};
    const ctx: LiveContext = { stream: Stream.from({ [`${kStep}.${out}`]: [16383] }), runtime: rigRuntime(runtimes, sq, () => ({ state: st, loads: 0, setPlaying: (s: number) => { st.playing = s; } })) };
    sequencerNode(c, 1).eval(ctx, writeTo((o, v) => { got[o] = [...v]; }));
    const view = runtimes.get(sq)!.view!() as SequencerViewState;
    return { pos: view.pos, left: got.left[0], field: view.cueLeft, gotoLeft: view.gotoLeft };
  };
  const command = (cmd: NodeCommand) => (runtimes.get(sq) as unknown as { command(c: NodeCommand): void }).command(cmd);
  return { run, command };
}

test("pre div is a knob of the Sequencer (1 to begin with), a draggable field on the face where length mode was", () => {
  const m = sequencerDefinition.make("sequencer", 0);
  const k = m.knobs.find((x) => x.id === "prediv");
  assert.ok(k);
  assert.equal(k.value, 1);
  assert.deepEqual(m.layout?.find((x) => x.value === "prediv"), { at: [2, 4], span: [2, 1], value: "prediv", label: true });
  assert.deepEqual(m.layout?.find((x) => x.button === "freeze")?.at, [4, 2]);
  assert.deepEqual(m.layout?.find((x) => x.button === "lengthmode")?.at, [4, 3]);
  assert.equal(m.layout?.find((x) => x.button === "cuesteps"), undefined, "cue steps is in the menu");
});

test("pre div 4, div 2: a step every 8 events; left counts the events down", () => {
  const r = rig(4, 2);
  const v = Array.from({ length: 18 }, () => r.run());
  assert.deepEqual(v.map((x) => x.pos), [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2]);
  assert.deepEqual(v.slice(8, 17).map((x) => x.left), [8, 7, 6, 5, 4, 3, 2, 1, 8]);
  // the field: the events to the loop end (on step 1: 7 steps of 8 events)
  assert.equal(v[8].field, 7 * 8);
});

test("pre div 4, div 2: goto now lands on the next pre div step, the div counts on from there", () => {
  const r = rig(4, 2);
  for (let k = 0; k < 10; k++) r.run();
  // (event 10: two events into the step that started at event 9; the next pre div step is event 13)
  r.command({ op: "goto", pos: 5, at: "now" });
  const pos = Array.from({ length: 12 }, () => r.run().pos);
  assert.deepEqual(pos, [1, 1, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6]);
});

test("pre div 16, div 16: a step of 256 events (past the 128 of a div)", () => {
  const r = rig(16, 16);
  const v = Array.from({ length: 258 }, () => r.run());
  assert.equal(v[255].pos, 0);
  assert.equal(v[256].pos, 1);
  assert.equal(v[256].left, 256);
});

test("cue steps is in the module menu, only with cue at steps", async () => {
  const { menuChoiceItems } = await import("../../src/modules/head/playview.ts");
  const { setChoice } = await import("../../src/ui/chain.ts");
  let c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const host = { chain: () => c } as unknown as Parameters<typeof menuChoiceItems>[0];
  const keys = () => menuChoiceItems(host, 0, c.modules[0]).map((x) => x.key);
  assert.ok(!keys().includes("cue steps"));
  c = setChoice(c, c.modules[0].id, "cueat", 1);
  assert.ok(keys().includes("cue steps"));
});

test("pre div 4, div 2: a waiting goto counts the events too: to the loop end as the field, now to the next pre div step", () => {
  const r = rig(4, 2);
  for (let k = 0; k < 10; k++) r.run();
  r.command({ op: "goto", pos: 5, at: "cue" });
  const x = r.run();
  assert.equal(x.gotoLeft, x.field);
  // (event 11: 6 events to the next step, then 6 steps of 8 to the loop end)
  assert.equal(x.gotoLeft, 6 + 6 * 8);
  r.command({ op: "goto", pos: 5, at: "now" });
  // (event 12: the next pre div step is event 13)
  assert.equal(r.run().gotoLeft, 1);
});

test("write through is one checkmark item in the module menu (an off/on choice), a click switches it", async () => {
  const { menuChoiceItems } = await import("../../src/modules/head/playview.ts");
  let c = addModule({ ...emptyChain(), track: "T" }, "sequencer", 0);
  const host = { chain: () => c, closePopup: () => undefined, apply: (next: typeof c) => { c = next; } } as unknown as Parameters<typeof menuChoiceItems>[0];
  const item = () => menuChoiceItems(host, 0, c.modules[0]).find((x) => x.label.trim().endsWith("write through"))!;
  assert.equal(item().label, "    write through");
  assert.equal(item().children, undefined);
  item().run!();
  assert.equal(c.modules[0].choices?.find((x) => x.id === "writethrough")?.value, 1);
  assert.equal(item().label, "✓ write through");
  item().run!();
  assert.equal(c.modules[0].choices?.find((x) => x.id === "writethrough")?.value, 0);
});
