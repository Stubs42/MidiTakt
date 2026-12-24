// The Heads on a Sequence: a cursor in each Head's colour on the lane and step it reads, through `tape n` or a group (the tapes one after the other).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { addLane } from "../../src/modules/turing/ops.ts";
import { laneCursors } from "../../src/modules/sequence/cursors.ts";

const seq = () => { let c = addModule(emptyChain(), "sequence", 0); c = addLane(c, c.modules[0].id); return c.modules[0]; };

test("sequence cursors: a Head on `tape 2` is on lane 2, its position wraps round the lane's length", () => {
  const cur = laneCursors(seq(), [16, 4, 8], [{ out: "tape 2", pos: 6, hue: 120 }]);
  assert.deepEqual(cur, [[], [{ step: 2, hue: 120 }], []]);
});

test("sequence cursors: a Head on `group 0` (all lanes one after the other) is on the lane its position falls in", () => {
  const m = seq();
  assert.deepEqual(laneCursors(m, [4, 2, 3], [{ out: "group 0", pos: 5, hue: 10 }]), [[], [{ step: 1, hue: 10 }], []]);
  assert.deepEqual(laneCursors(m, [4, 2, 3], [{ out: "group 0", pos: 9 + 7, hue: 10 }]), [[], [], [{ step: 1, hue: 10 }]], "round the whole list");
});

test("sequence cursors: two Heads on one lane, each in its colour; an unknown output is left out", () => {
  const cur = laneCursors(seq(), [8, 8, 8], [{ out: "tape 1", pos: 1, hue: 1 }, { out: "tape 1", pos: 3, hue: 2 }, { out: "mem", pos: 0, hue: 3 }]);
  assert.deepEqual(cur[0], [{ step: 1, hue: 1 }, { step: 3, hue: 2 }]);
});
