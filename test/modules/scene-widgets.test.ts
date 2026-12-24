import { test } from "node:test";
import assert from "node:assert/strict";
import { MODULE_KINDS } from "../../src/modules/registry.ts";

// the rule of the scenes: everything that can have a source (every knob that is connectable) is a widget somewhere on the page, so it has the menu with `scenes ▸` and can be in a scene. A module without a layout
// draws all its knobs in a flow; with a layout every connectable knob needs an item in it (a knob or a number field). Some modules are drawn otherwise: the layout of the Arp and of the function generator comes
// from their views (by page), the Crossfader's knobs are the fader and the two scene buttons of its display (they open the menu of the knob), and a Mix's `level n` knobs are the rails of its columns (their
// display opens the menu of the knob). A Sequence's (and a Sequencer's) `master n` knobs are the master cells of its lanes (the cell opens the menu of the knob).
const DRAWN_BY_THE_LANES = /^master \d+$/;
const OTHERWISE = new Set(["arp", "funcgen", "crossfader", "mix"]);

test("scenes: every connectable knob of every module is a widget on the page (so it can be in a scene)", () => {
  const missing: string[] = [];
  for (const kind of MODULE_KINDS) {
    if (OTHERWISE.has(kind.type)) continue;
    const m = kind.make(kind.type, 0);
    if (!m.layout) continue;
    const placed = new Set(m.layout.flatMap((it) => [it.knob, it.value].filter((x): x is string => !!x)));
    for (const k of m.knobs) if (k.connectable && !k.field && !placed.has(k.id) && !(m.laneSlots?.stepless && DRAWN_BY_THE_LANES.test(k.id))) missing.push(`${kind.type}.${k.id}`);
  }
  assert.deepEqual(missing, [], "a connectable knob that no widget shows cannot be put in a scene: place it in the layout, or make it not connectable");
});
