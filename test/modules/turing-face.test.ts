// The Turing's face: delay, length and div are half-high fields; the buttons the Turing shares with the Sequencer stand where they stand on the Sequencer
// (counted from the pages, so next to the pages at the same place), not in the edit group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import type { LayoutItem } from "../../src/modules/types.ts";

const layoutOf = (type: string): LayoutItem[] => addModule(emptyChain(), type, 0).modules[0].layout ?? [];
const pagesX = (l: LayoutItem[]): number => l.find((it) => it.display === "pages")!.at[0];
/** The cell of each button, counted from the first column of the pages. */
const buttons = (l: LayoutItem[]): Map<string, string> => new Map(l.filter((it) => it.button).map((it) => [it.button!, `${it.at[0] - pagesX(l)},${it.at[1]} ${(it.span ?? [1, 1]).join("x")}`]));

test("turing face: the buttons it shares with the Sequencer stand at the Sequencer's cells", () => {
  const t = buttons(layoutOf("turing"));
  const s = buttons(layoutOf("sequencer"));
  const shared = [...t.keys()].filter((b) => s.has(b));
  assert.deepEqual(shared.sort(), ["follow", "freeze", "lengthmode"]);
  for (const b of shared) assert.equal(t.get(b), s.get(b), b);
  // the Turing's `on slot change` where the Sequencer's `slot change` is
  assert.equal(t.get("memchange"), s.get("slotchange"));
});

test("turing face: length where play is, div where pre div is, source and delay in the last row", () => {
  const l = layoutOf("turing");
  const s = layoutOf("sequencer");
  const at = (list: LayoutItem[], pick: (it: LayoutItem) => boolean): string => { const it = list.find(pick)!; return `${it.at[0] - pagesX(list)},${it.at[1]}`; };
  assert.equal(at(l, (it) => it.value === "length"), at(s, (it) => it.button === "play"));
  assert.equal(at(l, (it) => it.value === "div"), at(s, (it) => it.value === "prediv"));
  assert.equal(at(l, (it) => it.button === "source"), at(s, (it) => it.button === "cueat"));
  assert.equal(at(l, (it) => it.value === "delay"), at(s, (it) => it.display === "cueleft"));
});

test("turing face: delay, length and div are half-high fields, no knobs", () => {
  const l = layoutOf("turing");
  for (const id of ["delay", "length", "div"]) {
    assert.ok(!l.some((it) => it.knob === id), `${id} is no knob`);
    const f = l.find((it) => it.value === id);
    assert.deepEqual(f?.span, [2, 1], `${id} is a field of one row`);
  }
});
