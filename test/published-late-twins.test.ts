// A published name may be used once on time and once late: a song Track publishes `seq-mem` on time for a Sequencer below, the Sequencer publishes its own
// `seq-mem` late for the song. An on-time read takes the on-time row, a late read the late row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../src/engine/engine.ts";
import { lateBusKey, providerKey, resolve } from "../src/ui/chain.ts";
import { from7 } from "../src/platform/signal.ts";
import { addModule, addPublishRow, emptyChain, publisherInfo, publishedNames, publishedTypes, renamePublishRow, setChoice, setConn, setKnob, setPublishLate } from "../src/ui/strip.ts";
import { publishedLateNames } from "../src/modules/publish/ops.ts";
import type { Chain } from "../src/modules/types.ts";
import { handleOf } from "../src/engine/stream.ts";

const makeTrack = (track: string, ...modules: string[]): Chain =>
  modules.reduce<Chain>((c, type, at) => addModule(c, type, at), { ...emptyChain(), track, published: [], publishedTypes: {} });
/** A Track whose first Math puts out `value` (a + b) and publishes it as `name`, late or not. */
function publisher(track: string, name: string, late: boolean, value: number): Chain {
  let c = makeTrack(track, "math", "math", "publish");
  c = setChoice(setKnob(setKnob(c, c.modules[0].id, "a", from7(value)), c.modules[0].id, "b", 0), c.modules[0].id, "operation", 0);
  c = setChoice(setKnob(c, c.modules[1].id, "a", 0), c.modules[1].id, "operation", 0);
  c = addPublishRow(c, "publish", { module: c.modules[0].id, out: "r1" });
  c = renamePublishRow(c, "publish", "s1", name);
  return late ? setPublishLate(c, "publish", "s1", true) : c;
}
const below = (c: Chain, above: Chain): Chain => ({ ...c, published: [...publishedNames(above)], publishedTypes: publishedTypes(above), publishedLate: publishedLateNames(above) });
const aboveOf = (c: Chain, lower: Chain): Chain => ({ ...c, laterPublished: publisherInfo(lower) });

test("late twins: the same name once on time and once late is allowed, twice the same way not", () => {
  const song = publisher("Song", "seq-mem", false, 5);
  // the Sequencer Track below the song: its late row may take the name, an on-time row may not
  let seq = below(publisher("Seq", "x", true, 9), song);
  seq = renamePublishRow(seq, "publish", "s1", "seq-mem");
  assert.deepEqual(publishedNames(seq), ["seq-mem"], "a late row takes the name of an on-time one above");
  assert.equal(setPublishLate(seq, "publish", "s1", false), seq, "turned on time it would be a second on-time seq-mem: refused");
  let other = below(publisher("Other", "y", false, 1), song);
  other = renamePublishRow(other, "publish", "s1", "seq-mem");
  assert.deepEqual(publishedNames(other), ["y"], "a second on-time seq-mem is refused");
  // the song Track above the Sequencer: its on-time row may take the name of a late one below, a late row may not
  let song2 = aboveOf(publisher("Song", "z", false, 5), seq);
  song2 = renamePublishRow(song2, "publish", "s1", "seq-mem");
  assert.deepEqual(publishedNames(song2), ["seq-mem"]);
  let late2 = aboveOf(publisher("Song", "w", true, 5), seq);
  late2 = renamePublishRow(late2, "publish", "s1", "seq-mem");
  assert.deepEqual(publishedNames(late2), ["w"], "a second late seq-mem is refused");
});

test("late twins: a late cable reads the late name, an on-time cable the on-time one", () => {
  const song = publisher("Song", "seq-mem", false, 5);
  const seq = below(publisher("Seq", "seq-mem", true, 9), song);
  assert.equal(providerKey(resolve(seq, 1, "b1", { bus: "seq-mem" })!), "seq-mem");
  assert.equal(providerKey(resolve(seq, 1, "b1", { bus: "seq-mem", late: true })!), lateBusKey("seq-mem"));
});

test("late twins in the engine: the song reads the Sequencer's late value, the Tracks below read the song's on time", () => {
  let song = publisher("Song", "seq-mem", false, 5);
  let seq = below(publisher("Seq", "seq-mem", true, 9), song);
  song = aboveOf(song, seq);
  song = setConn(song, song.modules[1].id, { slot: "b1" }, { bus: "seq-mem", late: true });
  seq = setConn(seq, seq.modules[1].id, { slot: "b1" }, { bus: "seq-mem" });
  let last = makeTrack("Last", "math");
  last = { ...below(last, song), published: [...publishedNames(song), ...publishedNames(seq)], publishedLate: [...publishedLateNames(song), ...publishedLateNames(seq)] };
  last = setConn(setChoice(setKnob(last, last.modules[0].id, "a", 0), last.modules[0].id, "operation", 0), last.modules[0].id, { slot: "b1" }, { bus: "seq-mem" });
  const engine = new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, clock() {}, error(_t, message) { assert.fail(message); } });
  for (const chain of [song, seq, last]) engine.addTrack({ id: chain.track, chain }, 10);
  for (let i = 1; i <= 4; i++) engine.tick(i * 10);
  const read = (track: string, id: string): number => engine.liveContext(track).stream?.read(handleOf(`${id}.r1`))?.[0] ?? -1;
  assert.equal(read("Song", song.modules[1].id), from7(9), "the song reads the Sequencer's late seq-mem");
  assert.equal(read("Seq", seq.modules[1].id), from7(5), "the Sequencer reads the song's on time");
  assert.equal(read("Last", last.modules[0].id), from7(5), "a Track below both reads the on-time one");
});

test("late twins: renaming the late row moves only the late cables, the on-time ones keep reading the twin", async () => {
  const { renameBusRefs } = await import("../src/ui/chain.ts");
  const song = publisher("Song", "seq-mem", false, 5);
  let seq = below(publisher("Seq", "seq-mem", true, 9), song);
  seq = setConn(seq, seq.modules[1].id, { slot: "b1" }, { bus: "seq-mem" });
  seq = renamePublishRow(seq, "publish", "s1", "seq-late");
  assert.deepEqual(publishedNames(seq), ["seq-late"]);
  assert.deepEqual(seq.modules[1].inputs.find((s) => s.name === "b1")?.conn, { bus: "seq-mem" }, "the on-time cable stays on the song's name");
  // in another Track: only the cables of the renamed row's kind follow
  let other = makeTrack("Other", "math");
  other = setConn(setConn(other, "math", { slot: "a1" }, { bus: "seq-mem" }), "math", { slot: "b1" }, { bus: "seq-mem", late: true });
  other = renameBusRefs(other, "seq-mem", "seq-late", other, true);
  assert.deepEqual(other.modules[0].inputs.find((s) => s.name === "a1")?.conn, { bus: "seq-mem" });
  assert.deepEqual(other.modules[0].inputs.find((s) => s.name === "b1")?.conn, { bus: "seq-late", late: true });
});
