import { withSaves } from "../src/ui/saves.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyModules, pasteModules, removeModules } from "../src/ui/clipboard.ts";
import { addModule, addPublishRow, emptyChain, resolve, setConn, setKnob } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";

const strip = (types: string[]): Chain => types.reduce((c, t, i) => addModule(c, t as never, i), emptyChain());
const ids = (c: Chain): string[] => c.modules.map((m) => m.id);

/** The seeder setup: Random A (seed 5) feeds Random B's seed knob; B's reset is A's trigger; a Quantizer outside reads B. */
function bass(): Chain {
  let c = strip(["midi-in", "random", "random", "quantizer", "midi-out"]);
  c = setConn(c, "random2", { knob: "seed" }, { module: "random", out: "value" });
  c = setConn(c, "random2", { slot: "reset" }, { module: "random", out: "cycle" });
  c = setConn(c, "quantizer", { slot: "seed" }, { module: "random2", out: "value" });
  return c;
}

test("copying several modules keeps the connections between them and drops the ones to modules that stay behind", () => {
  const c = bass();
  const clip = copyModules(c, ["random", "random2"])!;
  assert.deepEqual(clip.modules.map((m) => m.id), ["random", "random2"]);
  const b = clip.modules[1];
  assert.deepEqual(b.knobs.find((k) => k.id === "seed")!.conn, { module: "random", out: "value" }, "inside the copy: kept");
  assert.deepEqual(b.inputs.find((x) => x.name === "reset")!.conn, { module: "random", out: "cycle" });
  // one module alone: its connection to the other one is dropped
  const alone = copyModules(c, ["random2"])!;
  assert.equal(alone.modules[0].knobs.find((k) => k.id === "seed")!.conn, "none");
  assert.equal(alone.modules[0].inputs.find((x) => x.name === "reset")!.conn, "none");
  // the copy is a copy: changing it does not touch the strip
  clip.modules[0].knobs[0].value = 999;
  assert.notEqual(c.modules.find((m) => m.id === "random")!.knobs[0].value, 999);
  assert.equal(copyModules(c, ["nothing"]), null);
});

test("pasting into another strip: the modules arrive together, the connections between them follow, the ids are free, the id of the draws is kept", () => {
  const c = bass();
  const clip = copyModules(c, ["random", "random2"])!;
  const idOf = (ch: Chain, id: string): number => ch.modules.find((m) => m.id === id)!.knobs.find((k) => k.id === "id")!.value;
  let target = strip(["midi-in", "midi-out"]);
  const pasted = pasteModules(target, clip, 1);
  target = pasted.chain;
  assert.deepEqual(ids(target), ["midi-in", "random", "random2", "midi-out"]);
  assert.deepEqual(pasted.ids, ["random", "random2"]);
  const bi = target.modules.findIndex((m) => m.id === "random2");
  const seedConn = target.modules[bi].knobs.find((k) => k.id === "seed")!.conn;
  assert.deepEqual(resolve(target, bi, "seed", seedConn), { module: "random", out: "value" }, "still connected");
  assert.equal(idOf(target, "random"), idOf(c, "random"), "a moved module plays the same: its id is kept");
  assert.equal(idOf(target, "random2"), idOf(c, "random2"));
});

test("pasting into the same strip: new ids for the modules, the connections between the copies point at the copies, the draws get new ids", () => {
  const c = bass();
  const clip = copyModules(c, ["random", "random2"])!;
  const { chain, ids: made } = pasteModules(c, clip, 3);
  assert.deepEqual(ids(chain), ["midi-in", "random", "random2", "random3", "random4", "quantizer", "midi-out"]);
  assert.deepEqual(made, ["random3", "random4"]);
  const four = chain.modules.find((m) => m.id === "random4")!;
  assert.deepEqual(four.knobs.find((k) => k.id === "seed")!.conn, { module: "random3", out: "value" }, "the copy follows the copy");
  assert.deepEqual(four.inputs.find((x) => x.name === "reset")!.conn, { module: "random3", out: "cycle" });
  // the originals did not change
  assert.deepEqual(chain.modules.find((m) => m.id === "random2")!.knobs.find((k) => k.id === "seed")!.conn, { module: "random", out: "value" });
  // the same id would draw the same values as the original: the copy has another
  const idOf = (id: string): number => chain.modules.find((m) => m.id === id)!.knobs.find((k) => k.id === "id")!.value;
  assert.notEqual(idOf("random3"), idOf("random"));
  assert.notEqual(idOf("random4"), idOf("random2"));
});

test("cut: the modules are gone from the strip and what was connected to them is disconnected; they can be pasted elsewhere", () => {
  const c = bass();
  const clip = copyModules(c, ["random", "random2"])!;
  const rest = removeModules(c, ["random", "random2"]);
  assert.deepEqual(ids(rest), ["midi-in", "quantizer", "midi-out"]);
  const q = rest.modules.find((m) => m.id === "quantizer")!;
  const qi = rest.modules.findIndex((m) => m.id === "quantizer");
  assert.equal(resolve(rest, qi, "seed", q.inputs.find((x) => x.name === "seed")!.conn), null, "the Quantizer is disconnected");
  const moved = pasteModules(strip(["midi-in", "midi-out"]), clip, 1).chain;
  assert.deepEqual(ids(moved), ["midi-in", "random", "random2", "midi-out"]);
});

test("things that cannot be pasted are left out: a module that may be there once", () => {
  let c = strip(["clip", "random"]);
  const clip = copyModules(c, ["clip", "random"])!;
  const into = pasteModules(c, clip, 2);
  assert.deepEqual(into.ids, ["random2"], "the Clip is there already");
  // a setting is kept in the copy
  const k = setKnob(strip(["random"]), "random", "cycle", 40);
  assert.equal(pasteModules(strip([]), copyModules(k, ["random"])!, 0).chain.modules[0].knobs.find((x) => x.id === "cycle")!.value, 40);
});

test("a Publish module is copied with new names (as a new row is named) in the Track it goes to, and moved (cut) with the names it has", () => {
  let c = strip(["random", "publish"]);
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  const named = (x: Chain): string[] => x.modules.filter((m) => m.type === "publish").flatMap((m) => m.inputs.map((r) => r.publishAs ?? ""));
  const first = named(c)[0];
  assert.equal(first, "value", "the source slot's name");
  // a copy pasted into another Track: the name is made for that Track
  const copy = copyModules(c, ["random", "publish"])!;
  assert.deepEqual(copy.modules.map((m) => m.type), ["random", "publish"]);
  const other = { ...strip(["midi-in"]), track: "Control" };
  const pasted = pasteModules(other, copy, 1).chain;
  assert.deepEqual(named(pasted), ["value"]);
  // the row of the copy is connected to the copy of its source
  const pm = pasted.modules.find((m) => m.type === "publish")!;
  assert.equal((pm.inputs[0].conn as { module: string }).module, pasted.modules.find((m) => m.type === "random")!.id);
  // pasted twice into the same Track: the names stay unique
  const twice = pasteModules(pasted, copy, 1).chain;
  assert.deepEqual(named(twice).sort(), ["Random.value", "value"], "taken: the module's name before it");
  // a cut keeps the names: the modules that read them keep working after the move
  const moved = copyModules(c, ["random", "publish"], true)!;
  assert.equal(moved.move, true);
  const away = removeModules(c, ["random", "publish"]);
  assert.deepEqual(named(away), []);
  assert.deepEqual(named(pasteModules({ ...other }, moved, 1).chain), [first], "the same name in the other Track");
  assert.deepEqual(named(pasteModules(away, moved, 0).chain), [first], "and back where it came from");
  // a Publish module alone can be copied too (its row has no source then)
  const alone = copyModules(c, ["publish"])!;
  assert.equal(alone.modules.length, 1);
  assert.equal(alone.modules[0].inputs[0].conn, "none");
});

test("a pasted input whose source was left behind is connected to the name that publishes that very source (another Track), or to the source itself (the same Track)", async () => {
  const { wiringOf } = await import("../src/ui/strip.ts");
  // Track a: Math A (its r1 is X), Quantizer B with its seed pinned to A.r1, a Publish that publishes A.r1 as a-x
  let a: Chain = { ...strip(["math", "quantizer", "publish"]), track: "a" };
  a = setConn(a, "quantizer", { slot: "seed" }, { module: "math", out: "r1" });
  a = addPublishRow(a, "publish", { module: "math", out: "r1" });
  const pubName = a.modules[2].inputs[0].publishAs!;
  const published = wiringOf(a).publishes().map((p) => ({ ...p, track: "a" }));
  const clip = copyModules(a, ["quantizer"])!;
  assert.equal(clip.modules[0].inputs.find((s) => s.name === "seed")!.conn, "none", "the clipboard holds no cable to what stays behind");
  // Track b, below a: it can use the name
  const b: Chain = { ...emptyChain(), track: "b", published: [pubName] };
  const pb = pasteModules(b, clip, 0, published).chain;
  assert.deepEqual(pb.modules[0].inputs.find((s) => s.name === "seed")!.conn, { bus: pubName }, "pasted below: connected to the published name");
  // a Track that cannot use the name (it is not published to it): nothing
  const c2: Chain = { ...emptyChain(), track: "c", published: [] };
  assert.equal(pasteModules(c2, clip, 0, published).chain.modules[0].inputs.find((s) => s.name === "seed")!.conn, "none");
  // a source nobody publishes: nothing
  assert.equal(pasteModules(b, clip, 0, []).chain.modules[0].inputs.find((s) => s.name === "seed")!.conn, "none");
  // the same Track, after A: connected to A itself again; before A: nothing (a cable only goes to the left)
  const back = pasteModules(a, clip, 3, published).chain;
  assert.deepEqual(back.modules[3].inputs.find((s) => s.name === "seed")!.conn, { module: "math", out: "r1" }, "the same Track, right of A: A again");
  assert.equal(pasteModules(a, clip, 0, published).chain.modules[0].inputs.find((s) => s.name === "seed")!.conn, "none", "left of A: nothing");
});

test("a paste hands back the engine state the copy took along (lanes, memory, banks, Fader levels), under the ids the modules have now", () => {
  const c = strip(["sequencer", "mix", "fader"]);
  const lanes = { lanes: [[60, 62, 64]], memory: [null], active: 0 };
  const copied = copyModules(c, ["sequencer", "mix", "fader"])!;
  const clip = { ...copied, modules: withSaves(copied.modules, {
    sequencer: lanes,
    mix: { bank: { mute: [true], solo: [false] }, selected: 1 },
    fader: { level: 0.5, target: 1 },
  }) };
  const r = pasteModules(c, clip, 3);
  assert.deepEqual(r.saves, {
    sequencer2: lanes,
    mix2: { bank: { mute: [true], solo: [false] }, selected: 1 },
    fader2: { level: 0.5, target: 1 },
  });
  assert.notEqual(r.saves.sequencer2, lanes, "a copy, not the clipboard's own arrays");
});

test("a module that is left out of a paste leaves its state behind too", () => {
  const c = strip(["midi-in", "sequencer"]);
  const copied = copyModules(c, ["midi-in", "sequencer"])!;
  const clip = { ...copied, modules: withSaves(copied.modules, { sequencer: { lanes: [[1]], memory: [null], active: 0 } }) };
  const r = pasteModules(strip(["midi-in"]), clip, 1);
  assert.deepEqual(Object.keys(r.saves), ["sequencer"]);
  assert.deepEqual(pasteModules(c, { modules: [] }, 0).saves, {});
});
