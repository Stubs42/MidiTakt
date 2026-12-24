// Each screen its own view: with the engine in the server, a Track folded, a module folded, hidden input slots and shown output slots belong to the screen; they are
// not compared, not sent, and a chain that came from elsewhere keeps this screen's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutView, keepView, viewMemory, withMemory } from "../../src/ui/ownview.ts";
import { diffProject } from "../../src/engine/units.ts";
import type { ProjectCore } from "../../src/engine/units.ts";
import { addModule, emptyChain, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/modules/types.ts";

const base = (): Chain => ({ ...addModule(addModule(emptyChain(), "math", 0), "random", 1), track: "A" });
const mod = (c: Chain, id: string, extra: object): Chain => ({ ...c, modules: c.modules.map((m) => (m.id === id ? { ...m, ...extra } : m)) });
const core = (chain: Chain, collapsed = false): ProjectCore => ({ name: "P", settings: {} as ProjectCore["settings"], tracks: [{ id: "ta", name: "A", chain, ...(collapsed ? { collapsed: true } : {}) }] });

test("without the view: no Track fold, no module fold, no hidden inputs, no shown outputs; the rest stays", () => {
  const c = mod(base(), "math", { collapsed: true, hideIns: true, showOuts: true });
  const w = withoutView(core(c, true));
  assert.equal(w.tracks[0].collapsed, undefined);
  const m = w.tracks[0].chain.modules.find((x) => x.id === "math")!;
  assert.equal(m.collapsed, undefined);
  assert.equal(m.hideIns, undefined);
  assert.equal(m.showOuts, undefined);
  assert.deepEqual(m.knobs, c.modules.find((x) => x.id === "math")!.knobs);
  assert.equal(withoutView(core(c)).tracks[0].chain, withoutView(core(c)).tracks[0].chain, "the same chain gives the same object");
});

test("two cores that differ only in the view compare equal; a knob does not", () => {
  const a = base();
  const folded = mod(a, "math", { collapsed: true, hideIns: true });
  assert.deepEqual(diffProject(withoutView(core(a)), withoutView(core(folded, true))), []);
  assert.equal(diffProject(withoutView(core(a)), withoutView(core(setKnob(folded, "math", "a", 7)))).length, 1);
});

test("a chain from elsewhere keeps this screen's view of the modules it has", () => {
  const mine = mod(mod(base(), "math", { collapsed: true }), "random", { showOuts: true });
  // another screen changed a knob and replaced the Random whole (no view on it), and added a module of its own, folded
  const theirs = addModule(mod(setKnob(base(), "math", "a", 9), "random", { hideIns: true }), "math", 2);
  const added = theirs.modules[2].id;
  const next = keepView(mod(theirs, added, { collapsed: true }), mine);
  assert.equal(next.modules.find((m) => m.id === "math")!.collapsed, true);
  assert.equal(next.modules.find((m) => m.id === "random")!.showOuts, true);
  assert.equal(next.modules.find((m) => m.id === "random")!.hideIns, undefined, "this screen had them shown");
  assert.equal(next.modules.find((m) => m.id === added)!.collapsed, true, "a new module as it came");
  assert.equal(next.modules.find((m) => m.id === "math")!.knobs.find((k) => k.id === "a")!.value, 9);
  const same = mod(base(), "math", { collapsed: true });
  assert.equal(keepView(same, same), same, "nothing differs: the chain itself");
});

test("the screen's view remembered and put back", () => {
  const c = mod(base(), "math", { collapsed: true, hideIns: true });
  const mem = viewMemory("P", [{ id: "ta", collapsed: true, chain: c }]);
  const back = withMemory(mem, "P", "ta", base());
  assert.equal(back.collapsed, true);
  const m = back.chain.modules.find((x) => x.id === "math")!;
  assert.equal(m.collapsed, true);
  assert.equal(m.hideIns, true);
  assert.equal(withMemory(mem, "Other", "ta", base()).collapsed, undefined, "another project: nothing remembered");
});
