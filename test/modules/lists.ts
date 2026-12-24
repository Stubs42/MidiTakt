// A list on a cable for tests: Math modules (a × 1) into a Concat, one voice each.
import { addModule, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { addConcatInput } from "../../src/modules/concat/ops.ts";

/** The modules of a list of `values` at `at` (the Concat last); its `out` is the list. */
export function listOf(c: Chain, at: number, values: number[]): { c: Chain; id: string } {
  for (let i = 0; i < values.length; i++) c = addModule(c, "math", at + i);
  c = addModule(c, "concat", at + values.length);
  const ids = c.modules.slice(at, at + values.length + 1).map((m) => m.id);
  const cat = ids[values.length];
  for (let i = 2; i < values.length; i++) c = addConcatInput(c, cat);
  values.forEach((v, i) => {
    c = setKnob(setKnob(c, ids[i], "a", v), ids[i], "b", 1);
    c = setConn(c, cat, { slot: `in ${i + 1}` }, { module: ids[i], out: "r1" });
  });
  return { c, id: cat };
}
