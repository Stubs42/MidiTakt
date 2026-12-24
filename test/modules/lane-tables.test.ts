import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, upgradeChain } from "../../src/ui/strip.ts";
import { LANE_TABLES, setTuringTable } from "../../src/modules/turing/ops.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";

// Every setting of a lane is kept with the module: a reload, a preset and a copy go through `upgradeChain`, which keeps only the tables of the module's template (the length mode was lost)
test("every lane setting of a lane module survives saving and loading (the length mode, the selection edit, the display range, …)", () => {
  for (const type of ["turing", "sequence", "sequencer"]) {
    assert.ok(MODULE_KINDS.some((k) => k.type === type), type);
    let c = addModule(emptyChain(), type as never, 0);
    const id = c.modules[0].id;
    const made = c.modules[0].tables ?? {};
    const lost: string[] = [];
    for (const table of ["lengthMode", "selectionEdit", "displayLow", "stepDisplay", "bipolar"]) assert.ok(table in made, `${type} is made with ${table}`);
    // (a table only some lane modules have, the lead and tail of a Sequencer, is not expected of the others)
    for (const table of LANE_TABLES.filter((t) => t in made)) {
      // a value that is not the default (lane 1): one above it, or one below at the top of the range
      const before = made[table]?.[0] ?? 0;
      let next = setTuringTable(c, id, table, 0, before + 1);
      if ((next.modules[0].tables?.[table]?.[0] ?? before) === before) next = setTuringTable(c, id, table, 0, before - 1);
      const want = next.modules[0].tables?.[table]?.[0];
      if (want === undefined || want === before) continue;
      c = next;
      const back = upgradeChain(JSON.parse(JSON.stringify(c)));
      if (back.modules[0].tables?.[table]?.[0] !== want) lost.push(table);
    }
    assert.deepEqual(lost, [], `${type}: settings lost on loading`);
  }
});
