// What the page of a Sequencer gets from the engine: the view of its lanes (the editor, as for a Turing or a Sequence) with what its node shows as
// `node` (the slot that plays, the pending one, the head), and with `edits` at `on store` the stored lanes of the slot the editor holds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { addModule, emptyChain, setConn, setKnob } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import type { Chain } from "../../src/ui/strip.ts";
import type { TuringViewState } from "../../src/modules/turing/view.ts";

function run(over: (c: Chain, sq: string) => Chain = (c) => c): TuringViewState {
  let c = addModule(addModule({ ...emptyChain(), track: "S" }, "clock", 0), "sequencer", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  const sq = c.modules[1].id;
  c = setKnob(setConn(c, sq, { slot: "step" }, { module: c.modules[0].id, out: "clock" }), sq, "length", 4);
  c = over(c, sq);
  const memory = new Array(16).fill(null);
  memory[0] = [[1, 2, 3, 4, ...new Array<number>(124).fill(0)], new Array<number>(128).fill(0)];
  let now = 0;
  const engine = new Engine({ sendTo: () => true }, { sent: () => undefined, received: () => undefined, learned: () => undefined, error: () => undefined, clock: () => undefined }, () => now);
  engine.setTracks([{ id: "S", chain: c, saves: { [sq]: { lanes: [[9, 9, 9, 9, ...new Array<number>(124).fill(0)], new Array<number>(128).fill(0)], memory, active: 0 } } }]);
  engine.midi([0xfa], 0, "DEV");
  for (let i = 1; i <= 3; i++) {
    now = i * 20;
    engine.midi([0xf8], now, "DEV");
    engine.tick(now);
  }
  return engine.stageView("S", sq) as TuringViewState;
}

test("the page of a Sequencer gets its lanes and what its node shows", () => {
  const v = run();
  assert.equal(v.lanes[0].steps[0], 9, "the editor's lanes");
  assert.equal(v.node?.playing, 0);
  assert.equal(v.node?.pending, null);
  assert.equal(v.node?.pos, 2, "the head after three steps");
  assert.deepEqual(v.node?.stored?.[0], [1, 2, 3, 4], "write through off: the stored lanes of the playing slot the editor holds (red marks)");
  assert.equal(v.node?.goto, null);
});

test("with follow and write through on the node shows no stored lanes (the edits are in the slot)", () => {
  const v = run((c, sq) => setChoice(setChoice(c, sq, "writethrough", 1), sq, "follow", 1));
  assert.equal(v.node?.stored, null);
});
