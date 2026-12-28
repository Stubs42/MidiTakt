import { test } from "node:test";
import assert from "node:assert/strict";
import { freeHue, freeStripName, newProject, newTrackId, orderProblem, STRIP_HUES, newStrip, parseProject, parseStrip, serializeProject, serializeStrip } from "../src/ui/project.ts";
import { addModule, demoChain, publishedNames, publishedTypes, setKnob, setConn, addPublishRow, upgradeChain } from "../src/ui/strip.ts";

/** what a module looks like after a round trip through JSON (fields that are undefined are gone) */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test("a new project has one empty strip and no devices", () => {
  const p = newProject();
  assert.equal(p.strips.length, 1);
  assert.equal(p.strips[0].chain.modules.length, 0);
  assert.deepEqual(p.settings, {});
});

test("strip names: the first free 'Track n'", () => {
  const strips = [newStrip("Track 1"), newStrip("Track 3")];
  assert.equal(freeStripName(strips), "Track 4"); // two strips: counting starts at three, and Track 3 is taken
  assert.equal(freeStripName([]), "Track 1");
  assert.equal(freeStripName([newStrip("Track 1")]), "Track 2");
  assert.equal(freeStripName([newStrip("Track 2")]), "Track 3");
});

test("a project survives saving and loading: strips, modules, knobs, connections and the global settings", () => {
  const p = newProject();
  p.name = "Jam";
  p.settings = {};
  let c = addModule(addModule(addModule(p.strips[0].chain, "midi-in", 0), "quantizer", 1), "midi-out", 2);
  c = setKnob(c, "quantizer", "span", 7);
  p.strips[0] = { id: "Bass", name: "Bass", chain: { ...c, track: "Bass" } };
  p.strips.push({ id: "Lead", name: "Lead", chain: demoChain() });
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  assert.equal(back.name, "Jam");
  assert.deepEqual(back.settings, p.settings);
  assert.deepEqual(back.strips.map((s) => s.name), ["Bass", "Lead"]);
  assert.deepEqual(back.strips[0].chain.modules, plain(c.modules));
  assert.equal(back.strips[0].chain.modules[1].knobs.find((k) => k.id === "span")!.value, 7);
  assert.equal(back.strips[1].chain.track, "Lead");
});

test("a strip template survives saving and loading", () => {
  const s = { id: "Arp bus", name: "Arp bus", chain: demoChain() };
  const back = parseStrip(serializeStrip(s));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.equal(back.name, "Arp bus");
  // the old demo's MIDI out had a delay input of its own: loading brings it up to date
  assert.deepEqual(back.chain.modules, plain(upgradeChain(s.chain).modules));
});

test("an exported Track keeps its colour, the levels of its Faders and the loops and memory of its Turing modules", () => {
  const turings = { turing: { lanes: [[1, 2, 3, 4]], memory: [[[5, 6, 7, 8]], ...new Array(15).fill(null)], active: 0 } };
  // (data is kept for the modules that are there)
  const chain = addModule(addModule(demoChain(), "fader", 1), "turing", 1);
  const s = { id: "Arp bus", name: "Arp bus", color: 120, chain, saves: { fader: { level: 0.5, target: 1 }, ...turings } };
  const back = parseStrip(serializeStrip(s));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.equal(back.color, 120);
  assert.deepEqual(back.saves?.fader, { level: 0.5, target: 1 });
  const t = back.saves?.turing as { lanes: number[][]; memory: number[][][] };
  assert.deepEqual(t.lanes, [[1, 2, 3, 4]]);
  assert.deepEqual(t.memory[0], [[5, 6, 7, 8]]);
  // a Track file without them (a template of an older version) still loads
  const plainBack = parseStrip(serializeStrip({ id: "Old", name: "Old", chain: demoChain() }));
  assert.ok(typeof plainBack !== "string" && plainBack.saves === undefined);
});

test("files that are not ours or damaged are refused with a reason", () => {
  assert.match(String(parseProject("no json")), /not JSON/);
  assert.match(String(parseProject("{}")), /not a project/);
  assert.match(String(parseProject(JSON.stringify({ format: "berlin-rack", version: 99, strips: [] }))), /newer/);
  assert.match(String(parseProject(JSON.stringify({ format: "berlin-rack", version: 1 }))), /no strips/);
  assert.match(String(parseProject(JSON.stringify({ format: "berlin-rack", version: 1, strips: [{ name: "A", chain: { modules: [{ id: 1 }] } }] }))), /not valid/);
  const dup = { format: "berlin-rack", version: 1, strips: [{ name: "A", chain: { modules: [] } }, { name: "A", chain: { modules: [] } }] };
  assert.match(String(parseProject(JSON.stringify(dup))), /same name/);
  assert.match(String(parseStrip(JSON.stringify({ format: "berlin-rack" }))), /not a strip/);
  assert.match(String(parseStrip("[")), /not JSON/);
  // missing or wrong settings fall back to the defaults
  const odd = parseProject(JSON.stringify({ format: "berlin-rack", version: 1, strips: [], settings: { controlChannel: 99, clockDevice: 5 } }));
  assert.ok(typeof odd !== "string");
  if (typeof odd !== "string") assert.deepEqual(odd.settings, {});
});

test("what a strip publishes, with the type of each name", () => {
  let c = demoChain();
  c = addPublishRow(c, "pub", { module: "trans", out: "pitch" });
  const t = publishedTypes(c);
  assert.deepEqual(Object.values(t), ["pitch"]);
});

test("every Track has a colour: new Tracks take the first one nobody has, and it is saved", () => {
  const p = newProject();
  assert.equal(p.strips[0].color, STRIP_HUES[0]);
  assert.equal(freeHue(p.strips), STRIP_HUES[1]);
  p.strips.push(newStrip("B", freeHue(p.strips)));
  assert.equal(freeHue(p.strips), STRIP_HUES[2]);
  // the palette is used up: round again
  const many = STRIP_HUES.map((h, i) => newStrip(`T${i}`, h));
  assert.equal(freeHue(many), STRIP_HUES[STRIP_HUES.length % STRIP_HUES.length]);
  p.strips[1].color = 205;
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.deepEqual(back.strips.map((s) => s.color), [STRIP_HUES[0], 205]);
  const strip = parseStrip(serializeStrip(p.strips[1]));
  assert.ok(typeof strip !== "string");
  if (typeof strip !== "string") assert.equal(strip.color, 205);
  // a colour that is not a hue is dropped
  const odd = parseProject(JSON.stringify({ format: "berlin-rack", version: 1, strips: [{ name: "A", color: 999, chain: { modules: [] } }] }));
  assert.ok(typeof odd !== "string");
  if (typeof odd !== "string") assert.equal(odd.strips[0].color, undefined);
});

test("a collapsed Track is saved with the project, an expanded one carries no flag", () => {
  const p = newProject();
  p.strips.push(newStrip("B", 205));
  p.strips[1].collapsed = true;
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.deepEqual(back.strips.map((s) => s.collapsed), [undefined, true]);
});

test("a Track has to stay below the Track whose published name it uses", () => {
  const pub = addPublishRow(demoChain(), "pub", { module: "trans", out: "pitch" });
  const name = publishedNames(pub)[0];
  const base = newStrip("C").chain;
  const user = setConn(addModule(base, "transposer", 0), addModule(base, "transposer", 0).modules[0].id, { knob: "steps" }, { bus: name });
  const a = { name: "A", chain: pub };
  const b = { name: "B", chain: user };
  assert.equal(orderProblem([a, b]), null);
  assert.match(orderProblem([b, a]) ?? "", /B uses .* of A, so it has to stay below A/);
  // a Track in between that uses and publishes nothing can stand anywhere; the Control track's names are free
  const free = { name: "F", chain: newStrip("F").chain };
  assert.equal(orderProblem([free, a, b]), null);
  assert.equal(orderProblem([a, free, b]), null);
  assert.ok(orderProblem([b, free, a]));
});

// --- fixed Track ids -----------------------------------------------------------------------

/** a project file with these Tracks (name, and an id when given) */
const fileWith = (strips: { name: string; id?: string }[]): string =>
  JSON.stringify({ format: "berlin-rack", version: 2, name: "P", settings: {}, strips: strips.map((x) => ({ ...x, chain: { modules: [] } })) });

test("a file without ids: the id is the name", () => {
  const text = fileWith([{ name: "Bass" }, { name: "Lead" }]);
  const a = parseProject(text), b = parseProject(text);
  assert.ok(typeof a !== "string" && typeof b !== "string");
  if (typeof a === "string" || typeof b === "string") return;
  assert.deepEqual(a.strips.map((x) => x.id), ["Bass", "Lead"]);
  assert.deepEqual(b.strips.map((x) => x.id), ["Bass", "Lead"]);
});

test("the id is saved and read back", () => {
  const p = newProject();
  p.strips[0] = { ...newStrip("Bass"), id: "k3f9x2" };
  const back = parseProject(serializeProject(p));
  assert.ok(typeof back !== "string");
  if (typeof back === "string") return;
  assert.equal(back.strips[0].id, "k3f9x2");
  assert.equal(back.strips[0].name, "Bass");
});

test("two strips with the same id are refused", () => {
  assert.equal(parseProject(fileWith([{ name: "Bass", id: "x" }, { name: "Lead", id: "x" }])), "two strips have the same id");
});

test("newTrackId never returns a taken id", () => {
  const taken = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const id = newTrackId(taken);
    assert.match(id, /^[0-9a-z]{6}$/);
    assert.ok(!taken.has(id), `${id} twice`);
    taken.add(id);
  }
  const random = Math.random;
  try {
    Math.random = () => 0.5;
    const first = newTrackId([]);
    // (the same draws again: the first id is taken now, the next one differs)
    let n = 0;
    Math.random = () => (n++ < 6 ? 0.5 : 0.25);
    assert.notEqual(newTrackId([first]), first);
  } finally {
    Math.random = random;
  }
});

test("the run of a Clock: a file opens with it off, the project that plays on the server keeps it on", async () => {
  const { setChoice } = await import("../src/ui/chain.ts");
  const p = newProject();
  const c = setChoice(addModule(p.strips[0].chain, "clock", 0), "clock", "play", 1);
  p.strips[0] = { ...p.strips[0], chain: c };
  const text = serializeProject(p);
  const run = (q: ReturnType<typeof parseProject>): number | undefined => (typeof q === "string" ? undefined : q.strips[0].chain.modules[0].choices?.find((x) => x.id === "play")?.value);
  assert.equal(run(parseProject(text)), 0);
  assert.equal(run(parseProject(text, { playing: true })), 1);
});
