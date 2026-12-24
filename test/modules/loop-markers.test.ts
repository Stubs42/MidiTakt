// The loop markers: a drag of `from` or `to` in the display of a Head or a Sequencer, the same arithmetic for both; `link` couples the two on both kinds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import { setChoice } from "../../src/ui/chain.ts";
import { coupleRange, moveLoopMarker } from "../../src/modules/head/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";

const knob = (c: Chain, k: string): number | undefined => c.modules[0].knobs.find((x) => x.id === k)?.value;

test("link couples from and to on a Sequencer too (it was a Head's only)", () => {
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = setChoice(setKnob(setKnob(c, id, "from", 3), id, "to", 6), id, "link", 1);
  const next = coupleRange(c, setKnob(c, id, "from", 5), id, "from");
  assert.deepEqual([knob(next, "from"), knob(next, "to")], [5, 8]);
});

test("a drag moves a marker by whole steps, held in the loop's bounds", () => {
  for (const type of ["head", "sequencer"]) {
    const c = addModule(emptyChain(), type as never, 0);
    const id = c.modules[0].id;
    // 16 steps, the whole tape: lo 0, hi 15; `to` drawn after step 16
    const to = moveLoopMarker(c, id, "to", 0, 15, 16, -4);
    assert.equal(to && knob(to, "to"), 12, type);
    const from = moveLoopMarker(c, id, "from", 0, 15, 16, 2);
    assert.equal(from && knob(from, "from"), 3, type);
    assert.equal(moveLoopMarker(c, id, "from", 0, 15, 16, -3), null, `${type}: from stays at 1`);
    assert.equal(moveLoopMarker(c, id, "to", 0, 15, 16, 5), null, `${type}: to stays at the end`);
  }
});

test("with link a drag slides the loop", () => {
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = setChoice(setKnob(setKnob(c, id, "from", 3), id, "to", 6), id, "link", 1);
  const next = moveLoopMarker(c, id, "to", 2, 5, 16, 2);
  assert.deepEqual(next && [knob(next, "from"), knob(next, "to")], [5, 8]);
});
