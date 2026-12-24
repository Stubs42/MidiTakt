// The line inside a step for the Head and the Turing ("give it to head and turing which also has a div"): the same phase as the Sequencer's.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveContext, StageRuntime } from "../../src/platform/live.ts";
import { LivePath } from "../../src/platform/live.ts";
import { tick, stepped } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { headNode } from "../../src/modules/head/live.ts";
import type { HeadViewState } from "../../src/modules/head/live.ts";
import { Stream } from "../../src/engine/stream.ts";
import { writeTo } from "../write.ts";

const H = 16383;

test("a Head with div 4: the phase moves a quarter of a step with each event; the view says the div", () => {
  let c: Chain = { ...emptyChain(), track: "T" };
  c = addModule(addModule(c, "knobs", 0), "head", 1);
  const [k, hd] = c.modules.map((m) => m.id);
  const out = c.modules[0].outputs[0];
  c = setConn(setConn(c, hd, { slot: "step" }, { module: k, out }), hd, { slot: "tape 1" }, { module: k, out });
  c = setKnob(c, hd, "div", 4);
  const runtimes = new Map<string, StageRuntime>();
  let level = 0;
  const run = (): HeadViewState => {
    const ctx: LiveContext = { stream: Stream.from({ [`${k}.${out}`]: [level, 0, 0, 0] }), runtime: <T extends StageRuntime>(id: string, make: () => T): T => (runtimes.get(id) as T) ?? (runtimes.set(id, make()).get(id) as T) };
    headNode(c, 1).eval(ctx, writeTo(() => undefined));
    return runtimes.get(hd)!.view!() as HeadViewState;
  };
  const event = (): HeadViewState => { level = 0; run(); level = H; return run(); };
  const seen = Array.from({ length: 5 }, () => { const v = event(); return `${v.phase}/${v.div}`; });
  assert.deepEqual(seen, ["0/4", "0.25/4", "0.5/4", "0.75/4", "0/4"]);
});

test("a Turing with div 4: its view says the phase and the div", () => {
  let c = addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "midi-out", 2);
  c = setKnob(c, "turing", "div", 4);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  const id = c.modules[1].id;
  const seen: string[] = [];
  // (the test clock: a step event every 6th tick, the first one included)
  for (let n = 0; n < 5; n++) {
    for (let t = 0; t < 6; t++) tick(live, route);
    const v = live.stageView(id) as { phase?: number; div?: number };
    seen.push(`${v.phase}/${v.div}`);
  }
  assert.deepEqual(seen, ["0/4", "0.25/4", "0.5/4", "0.75/4", "0/4"]);
});
