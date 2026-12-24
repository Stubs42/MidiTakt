import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setTableScene, tableScenes } from "../../src/modules/scenes/ops.ts";

test("scenes module: the table mode has its own selection of scenes: the first two to begin with, toggled one by one", () => {
  let c = addModule(emptyChain(), "scenes", 0);
  const id = c.modules[0].id;
  assert.deepEqual(c.modules[0].inputs.map((i) => i.name), ["scene", "apply"], "two inputs: the scene and a rise that applies it");
  assert.deepEqual(c.modules[0].outputs, []);
  assert.deepEqual(tableScenes(c.modules[0]), [0, 1]);
  c = setTableScene(c, id, 4, true);
  assert.deepEqual(tableScenes(c.modules[0]), [0, 1, 4]);
  c = setTableScene(c, id, 0, false);
  assert.deepEqual(tableScenes(c.modules[0]), [1, 4]);
  assert.deepEqual(tableScenes(setTableScene(c, id, 4, true).modules[0]), [1, 4], "the same state changes nothing");
  assert.equal(setTableScene(c, id, 99, true), c, "no such scene");
  // the selection of the widgets mode is the knob `scene`: not touched
  assert.equal(c.modules[0].knobs.find((k) => k.id === "scene")!.value, 1);
});

test("scenes module: the number on `scene` selects, a rise on `apply` is counted once, `on scene change` is a choice of the module", () => {
  // two Math modules make numbers (a x b): the first is the scene number, the second is the rise on apply
  const build = (scene: number, applyHigh: boolean) => {
    let c = addModule(addModule(addModule(emptyChain(), "math", 0), "math", 1), "scenes", 2);
    const [m0, m1, sc] = c.modules.map((m) => m.id);
    c = setKnob(setKnob(c, m0, "a", scene), m0, "b", 1);
    c = setKnob(setKnob(c, m1, "a", applyHigh ? 12000 : 0), m1, "b", 1);
    c = setConn(setConn(c, sc, { slot: "scene" }, { module: m0, out: "r1" }), sc, { slot: "apply" }, { module: m1, out: "r1" });
    return { c, sc };
  };
  const first = build(3, false);
  const live = new LivePath();
  let route = liveRouteOf(first.c)!;
  live.restart(route);
  live.frame(route);
  live.frame(route);
  const view = (): { scene: number | null; applies: number } => live.stageView(first.sc) as { scene: number | null; applies: number };
  assert.deepEqual(view(), { scene: 3, applies: 0 }, "the number 3 selects the scene 3");
  route = liveRouteOf(build(3, true).c)!;
  live.frame(route);
  assert.equal(view().applies, 1, "a rise on apply counts once");
  live.frame(route);
  live.frame(route);
  assert.equal(view().applies, 1, "it counts again only after it went low");
  route = liveRouteOf(build(5, false).c)!;
  live.frame(route);
  assert.deepEqual(view(), { scene: 5, applies: 1 });
  route = liveRouteOf(build(5, true).c)!;
  live.frame(route);
  assert.equal(view().applies, 2);
  const m = addModule(emptyChain(), "scenes", 0).modules[0];
  assert.equal(m.choices!.find((x) => x.id === "onchange")!.value, 0, "select only to begin with");
});
