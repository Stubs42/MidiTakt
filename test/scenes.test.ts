import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SCENES, addScene, colorScene, allKeys, checkScenes, morph, newScenes, parseKey, prune, pushesOn, removeScene, removeValue, renameScene, scenesOf, storeValue, widgetKey } from "../src/ui/scenes.ts";
import { newProject, parseProject, serializeProject } from "../src/ui/project.ts";

const k1 = widgetKey("Bass", "random", "knob", "cycle");
const k2 = widgetKey("Bass", "random", "knob", "length");
const c1 = widgetKey("Lead", "arp", "choice", "mode");

test("scenes: add, rename, remove; a name is free by itself; the number is limited", () => {
  let s = addScene(addScene(newScenes()));
  assert.deepEqual(s.scenes.map((x) => x.name), ["Scene 1", "Scene 2"]);
  s = renameScene(s, 1, "  Drop ");
  assert.equal(s.scenes[1].name, "Drop");
  assert.equal(renameScene(s, 1, "  "), s, "an empty name changes nothing");
  s = removeScene(s, 0);
  assert.deepEqual(s.scenes.map((x) => x.name), ["Drop"]);
  assert.equal(addScene(s).scenes[1].name, "Scene 1", "the first free name");
  let many = newScenes();
  for (let i = 0; i < MAX_SCENES + 3; i++) many = addScene(many);
  assert.equal(many.scenes.length, MAX_SCENES);
});

test("scenes: storing a value adds the widget to that scene only and changes nothing else; removing takes it out", () => {
  let s = addScene(addScene(addScene(newScenes())));
  s = storeValue(s, 0, k1, 16);
  assert.deepEqual(scenesOf(s, k1), [0]);
  assert.deepEqual(s.scenes[1].values, {}, "other scenes are not touched");
  s = storeValue(s, 2, k1, 64);
  assert.deepEqual(scenesOf(s, k1), [0, 2]);
  assert.equal(storeValue(s, 2, k1, 64), s, "the same value changes nothing");
  assert.equal(storeValue(s, 9, k1, 1), s, "no such scene");
  s = removeValue(s, 0, k1);
  assert.deepEqual(scenesOf(s, k1), [2]);
  assert.deepEqual(allKeys(storeValue(s, 1, k2, 3)).sort(), [k1, k2].sort());
});

test("scenes: the morph touches only widgets that have a value in both scenes; knobs go along the line, choices jump at the switch point", () => {
  let s = addScene(addScene(newScenes()));
  s = storeValue(storeValue(s, 0, k1, 16), 1, k1, 64);
  s = storeValue(s, 0, k2, 100); // only in A: not touched
  s = storeValue(storeValue(s, 0, c1, 0), 1, c1, 3);
  const at = (p: number, sw?: number) => Object.fromEntries(morph(s, 0, 1, p, sw).map((m) => [m.key, m.value]));
  assert.deepEqual(at(0), { [k1]: 16, [c1]: 0 });
  assert.deepEqual(at(1), { [k1]: 64, [c1]: 3 });
  assert.deepEqual(at(0.5), { [k1]: 40, [c1]: 3 }, "a choice has switched at the middle");
  assert.equal(at(0.5)[k2], undefined, "a widget that is in one scene only is left alone");
  assert.equal(at(0.4, 0.25)[c1], 3, "the switch point can be anywhere");
  assert.equal(at(0.2, 0.25)[c1], 0);
  assert.equal(at(5)[k1], 64, "the position is held between 0 and 1");
  assert.deepEqual(morph(s, 0, 7, 0.5), [], "a scene that is not there: nothing");
  // the same scene at both ends: the value stays
  assert.equal(Object.fromEntries(morph(s, 0, 0, 0.5).map((m) => [m.key, m.value]))[k1], 16);
});

test("scenes: what is gone is pruned; keys have four parts", () => {
  const s = storeValue(storeValue(addScene(newScenes()), 0, k1, 16), 0, c1, 2);
  const kept = prune(s, (r) => r.track === "Lead");
  assert.deepEqual(allKeys(kept), [c1]);
  assert.equal(prune(kept, () => true), kept, "nothing gone: the same object");
  assert.deepEqual(parseKey(k1), { track: "Bass", moduleId: "random", kind: "knob", id: "cycle" });
  assert.equal(parseKey("junk"), null);
});

test("scenes: they are saved with the project and read again; damaged ones are cleaned", () => {
  const p = newProject();
  assert.equal(parseProject(serializeProject(p)) !== null && "scenes" in (parseProject(serializeProject(p)) as object), false, "no scenes: nothing is written");
  p.scenes = storeValue(storeValue(addScene(addScene(newScenes()), "Verse"), 0, k1, 16), 0, c1, 2);
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.deepEqual(back.scenes, p.scenes);
  const odd = checkScenes({ scenes: [{ name: "ok", values: { [k1]: 1, bad: 2, [k2]: "x" } }, { name: "", values: {} }, 7] });
  assert.deepEqual(odd, { scenes: [{ name: "ok", values: { [k1]: 1 } }] });
  assert.deepEqual(checkScenes(null), newScenes());
});

test("scenes: a scene may have a colour (a hue); it is kept in a file, set and cleared", async () => {
  const { colorScene } = await import("../src/ui/scenes.ts");
  let s = addScene(addScene(newScenes()));
  s = colorScene(s, 1, 150);
  assert.equal(s.scenes[1].color, 150);
  assert.equal(s.scenes[0].color, undefined);
  assert.equal(colorScene(s, 1, 150), s, "the same colour changes nothing");
  assert.equal(checkScenes(JSON.parse(JSON.stringify(s))).scenes[1].color, 150);
  assert.equal(checkScenes({ scenes: [{ name: "x", color: "red", values: {} }] }).scenes[0].color, undefined, "a colour that is not a number is dropped");
  s = colorScene(s, 1, undefined);
  assert.equal("color" in s.scenes[1], false);
});

test("scenes: a scene is duplicated; values are pasted into a scene (added, or overwritten)", async () => {
  const { duplicateScene, pasteValues } = await import("../src/ui/scenes.ts");
  let s = addScene(addScene(newScenes()));
  s = storeValue(s, 0, "k1", 5);
  s = colorScene(s, 0, 40);
  s = duplicateScene(s, 0);
  assert.equal(s.scenes.length, 3);
  assert.equal(s.scenes[2].name, "Scene 1 copy");
  assert.deepEqual(s.scenes[2].values, { k1: 5 });
  assert.equal(s.scenes[2].color, 40);
  s = storeValue(s, 2, "k1", 9);
  assert.equal(s.scenes[0].values.k1, 5, "the copy does not share its values with the original");
  assert.equal(duplicateScene(s, 0).scenes[3].name, "Scene 1 copy 2");
  s = pasteValues(s, 1, { k1: 7, k2: 3 });
  assert.deepEqual(s.scenes[1].values, { k1: 7, k2: 3 }, "a widget that was not in the scene is added");
  assert.equal(pasteValues(s, 1, { k1: 7 }), s, "the same values change nothing");
  s = pasteValues(s, 0, { k1: 1 });
  assert.equal(s.scenes[0].values.k1, 1, "a widget that is in the scene gets the new value");
});

test("scenes: a row is filled (the first value goes into the scenes that do not have it); a widget is removed from the scenes of the table", async () => {
  const { fillValues, removeFromScenes } = await import("../src/ui/scenes.ts");
  let s = addScene(addScene(addScene(newScenes())));
  s = storeValue(s, 1, "k", 5);
  s = storeValue(s, 2, "k", 9);
  const filled = fillValues(s, "k", [0, 1, 2]);
  assert.equal(filled.scenes[0].values.k, 5, "the first value that exists (the scene 2) goes into the scene 1");
  assert.equal(filled.scenes[1].values.k, 5);
  assert.equal(filled.scenes[2].values.k, 9, "a scene that has a value keeps it");
  // only the scenes of the table are filled
  assert.equal("k" in fillValues(s, "k", [1, 2]).scenes[0].values, false);
  assert.equal(fillValues(s, "other", [0, 1, 2]), s, "no value anywhere: nothing changes");
  // removing: only from the scenes of the table, the others keep the widget
  const gone = removeFromScenes(filled, "k", [0, 1]);
  assert.equal("k" in gone.scenes[0].values || "k" in gone.scenes[1].values, false);
  assert.equal(gone.scenes[2].values.k, 9, "a scene that is not in the table keeps it");
});

test("a push in the scenes: the leading scene of a Crossfader holds it, the switch is in the middle; a scene without it has it off; the morph writes nothing for it", () => {
  const push = widgetKey("Bass", "repeat", "push", "repeat");
  const knob = widgetKey("Bass", "repeat", "knob", "steps");
  assert.deepEqual(parseKey(push), { track: "Bass", moduleId: "repeat", kind: "push", id: "repeat" });
  let s = addScene(addScene(newScenes()));
  s = storeValue(storeValue(s, 1, push, 1), 0, knob, 4);
  s = storeValue(s, 1, knob, 8);
  assert.deepEqual(pushesOn(s, 0, 1, 0.2), [], "A leads: A does not have the push");
  assert.deepEqual(pushesOn(s, 0, 1, 0.5), [push], "from the middle B leads, and B has it on");
  assert.deepEqual(pushesOn(s, 1, 0, 0.2), [push], "the other way round: B is at the A end now");
  assert.deepEqual(pushesOn(storeValue(s, 1, push, 0), 0, 1, 1), [], "stored off is off");
  assert.deepEqual(morph(s, 0, 1, 1).map((w) => w.key), [knob], "the morph only writes the knob");
  assert.deepEqual(checkScenes(JSON.parse(JSON.stringify(s))).scenes[1].values[push], 1, "a push is saved with the scenes");
});

test("fade or switch belongs to a knob and a scene: each scene rules its half of the crossfade", async () => {
  const { addModule, emptyChain, morphOf } = await import("../src/ui/strip.ts");
  const { sceneMode, setSceneMode, duplicateScene } = await import("../src/ui/scenes.ts");
  const k = widgetKey("T", "random", "knob", "cycle");
  let s = addScene(addScene(newScenes()));
  s = storeValue(storeValue(s, 0, k, 0), 1, k, 100);
  const at = (sc: typeof s, p: number) => morph(sc, 0, 1, p).find((w) => w.key === k)!.value;
  const ways = (sc: typeof s) => [0, 0.25, 0.49, 0.5, 0.75, 1].map((p) => at(sc, p));
  assert.deepEqual(ways(s), [0, 25, 49, 50, 75, 100], "both fade: one line");
  const aSwitch = setSceneMode(s, 0, k, "switch", "fade");
  const bSwitch = setSceneMode(s, 1, k, "switch", "fade");
  assert.deepEqual(ways(bSwitch), [0, 25, 49, 100, 100, 100], "A fades, B switches: the line up to the middle, then B's value");
  assert.deepEqual(ways(aSwitch), [0, 0, 0, 50, 75, 100], "A switches, B fades: A's value up to the middle, then the line on");
  assert.deepEqual(ways(setSceneMode(aSwitch, 1, k, "switch", "fade")), [0, 0, 0, 100, 100, 100], "both switch: a jump in the middle");
  // the default of the kind: a seed switches unless a scene says fade
  const seedKey = widgetKey("T", "random", "knob", "seed");
  let t = storeValue(storeValue(addScene(addScene(newScenes())), 0, seedKey, 10), 1, seedKey, 90);
  assert.equal(morph(t, 0, 1, 0.25, 0.5, (key) => key === seedKey)[0].value, 10, "the seed switches by its kind");
  t = setSceneMode(t, 0, seedKey, "fade", "switch");
  assert.equal(morph(t, 0, 1, 0.25, 0.5, (key) => key === seedKey)[0].value, 30, "the scene that fades it: the line on its half");
  assert.deepEqual(t.scenes[0].modes, { [seedKey]: "fade" }, "only what differs from the kind is stored");
  assert.equal(setSceneMode(t, 0, seedKey, "switch", "switch").scenes[0].modes, undefined, "back to the kind: nothing stored");
  assert.strictEqual(setSceneMode(t, 0, seedKey, "fade", "switch"), t, "no change: the same scenes");
  assert.strictEqual(setSceneMode(newScenes(), 0, seedKey, "fade", "switch").scenes.length, 0);
  assert.strictEqual(setSceneMode(addScene(newScenes()), 0, seedKey, "fade", "switch").scenes[0].modes, undefined, "a knob that is not in the scene has no mode there");
  // it travels with the scene: a copy, a removal of the knob, a file (a renamed Track keeps its id: its keys stay)
  assert.deepEqual(duplicateScene(t, 0).scenes[2].modes, { [seedKey]: "fade" });
  assert.equal(removeValue(t, 0, seedKey).scenes[0].modes, undefined, "the knob out of the scene: its mode too");
  assert.deepEqual(checkScenes(JSON.parse(JSON.stringify(t))).scenes[0].modes, { [seedKey]: "fade" });
  assert.equal(sceneMode(t, 1, seedKey, "switch"), "switch");
  // the kinds: a seed switches, a cycle fades
  const c = addModule(emptyChain(), "random", 0);
  assert.equal(morphOf(c.modules[0].knobs.find((x) => x.id === "seed")!), "switch");
  assert.equal(morphOf(c.modules[0].knobs.find((x) => x.id === "cycle")!), "fade");
});

test("scenes keep working after a rename", () => {
  // a scene of an old project keyed by the Track's name, which is its id: renamed, the Track keeps its id, and the key still names it
  const p = newProject();
  p.strips[0] = { ...p.strips[0], id: "Bass", name: "Bass", chain: { ...p.strips[0].chain, track: "Bass" } };
  const key = widgetKey("Bass", "random", "knob", "cycle");
  p.scenes = storeValue(storeValue(addScene(addScene(newScenes())), 0, key, 10), 1, key, 30);
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  const strip = { ...back.strips[0], name: "Lead" };
  assert.equal(strip.id, "Bass");
  const moved = morph(back.scenes!, 0, 1, 0.5);
  assert.deepEqual(moved.map((m) => m.key), [key]);
  assert.equal(parseKey(key)?.track, strip.id);
});
