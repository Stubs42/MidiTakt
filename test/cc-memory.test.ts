import { addModule } from "../src/ui/strip.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { legacyRoute } from "./legacy.ts";
import { checkCcs, newStrip, parseProject, parseStrip, serializeProject, serializeStrip } from "../src/ui/project.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";

const route = legacyRoute({ outChannel: 2, inCcs: [20], ccRows: [{ cc: 7, key: "midi-in.cc 20", read: (ctx: { stream?: Stream; buses?: { read(h: number): readonly number[] | undefined } }) => ctx.stream?.read(handleOf("midi-in.cc 20")) ?? ctx.buses?.read(handleOf("midi-in.cc 20")) ?? null }] });

test("the controllers that came in are remembered; a new live path that gets them back sends its CC rows at once", () => {
  const p = new LivePath();
  p.handle(route, [0xb0, 20, 100]);
  p.handle(route, [0xb0, 74, 33]);
  // another channel is not the Track's
  p.handle(route, [0xb3, 75, 9]);
  const saved = p.saves()["midi-in"];
  assert.deepEqual(saved, { ccs: { 20: 100, 74: 33 } });
  // a reload: a new path, the values put back; the row reads controller 20 and sends it without anything coming in (at the first evaluation)
  const q = new LivePath();
  q.load({ "midi-in": JSON.parse(JSON.stringify(saved)) });
  assert.deepEqual(q.tick(route, 10), [[0xb1, 7, 100]]);
  assert.deepEqual(q.saves()["midi-in"], { ccs: { 20: 100, 74: 33 } });
  // what is not a controller value is ignored
  const r = new LivePath();
  r.load({ "midi-in": { ccs: { 200: 5, 3: 128, 4: -1, 5: 1.5, 6: 64 } } });
  r.tick(route, 10);
  assert.deepEqual(r.saves()["midi-in"], { ccs: { 6: 64 } });
});

test("the controller values of a Track survive saving and loading a project and a Track file; invalid ones are dropped", () => {
  // (the values are the data of the Track's MIDI in)
  const blank = newStrip("Track 1");
  const plain = { ...blank, chain: addModule(blank.chain, "midi-in", 0) };
  const inId = plain.chain.modules.find((m) => m.type === "midi-in")!.id;
  const s = { ...plain, saves: { [inId]: { ccs: { "7": 100, "74": 0 } } } };
  const back = parseProject(serializeProject({ name: "P", strips: [s], settings: {} }));
  assert.ok(typeof back !== "string", String(back));
  if (typeof back === "string") return;
  assert.deepEqual(back.strips[0].saves?.[inId], { ccs: { "7": 100, "74": 0 } });
  const strip = parseStrip(serializeStrip(s));
  assert.ok(typeof strip !== "string", String(strip));
  if (typeof strip === "string") return;
  assert.deepEqual(strip.saves?.[inId], { ccs: { "7": 100, "74": 0 } });
  // a Track without controllers has no field for them
  assert.ok(JSON.parse(serializeProject({ name: "P", strips: [newStrip("A")], settings: {} })).strips[0].chain.modules.every((m: object) => !("saved" in m)));
  assert.deepEqual(checkCcs({ "1": 5, "128": 5, "x": 5, "2": 300, "3": 2.5, "4": "7", "05": 9 }), { "1": 5, "5": 9 });
  assert.deepEqual(checkCcs(null), {});
});
