import { test } from "node:test";
import assert from "node:assert/strict";
import { describeMessage, LivePath } from "../src/platform/live.ts";
import { legacyRoute } from "./legacy.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";

test("messages are described for the status line", () => {
  assert.equal(describeMessage([0x90, 60, 100]), "note on 60 C4 vel 100 (ch 1)");
  assert.equal(describeMessage([0x90, 60, 0]), "note off 60 C4 (ch 1)");
  assert.equal(describeMessage([0x80, 61, 0]), "note off 61 C#4 (ch 1)");
  assert.equal(describeMessage([0xb1, 74, 12]), "cc 74 = 12 (ch 2)");
  assert.equal(describeMessage([0xe0, 0, 64]), "pitch bend 8192 (ch 1)");
});

const up2 = { title: "Transposer", pitch: (p: number) => p + 2 };
const levels = legacyRoute({ inChannel: 1, outChannel: 3, stages: [up2] });

test("levels: the rise sends a note-on with the mapped pitch, the fall the note-off of that pitch", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(levels, [0x90, 60, 100]), [[0x92, 62, 100]]);
  assert.deepEqual(p.handle(levels, [0x80, 60, 0]), [[0x82, 62, 0]]);
  // note-on with velocity 0 is a note-off
  p.handle(levels, [0x90, 64, 90]);
  assert.deepEqual(p.handle(levels, [0x90, 64, 0]), [[0x82, 66, 0]]);
});

test("levels: the note-off uses the remembered pitch even if the module changed meanwhile", () => {
  const p = new LivePath();
  let shift = 2;
  const route = legacyRoute({ stages: [{ title: "T", pitch: (n: number) => n + shift }] });
  assert.deepEqual(p.handle(route, [0x90, 60, 100]), [[0x90, 62, 100]]);
  shift = 7;
  assert.deepEqual(p.handle(route, [0x80, 60, 0]), [[0x80, 62, 0]]);
});

test("levels: a second key changes the pitch while the gate stays high (the old note-off, then the new note-on); releasing it goes back", () => {
  const p = new LivePath();
  p.handle(levels, [0x90, 60, 100]);
  assert.deepEqual(p.handle(levels, [0x90, 64, 80]), [[0x82, 62, 0], [0x92, 66, 80]]);
  assert.deepEqual(p.handle(levels, [0x80, 64, 0]), [[0x82, 66, 0], [0x92, 62, 100]]);
  assert.deepEqual(p.handle(levels, [0x80, 60, 0]), [[0x82, 62, 0]]);
});

test("levels: two keys that map to the same pitch do not retrigger; swallowed notes are silent", () => {
  const p = new LivePath();
  const same = legacyRoute({ stages: [{ title: "Q", pitch: (n: number) => (n === 61 ? 60 : n) }] });
  assert.deepEqual(p.handle(same, [0x90, 60, 100]), [[0x90, 60, 100]]);
  assert.deepEqual(p.handle(same, [0x90, 61, 100]), []);
  const swallow = legacyRoute({ stages: [{ title: "S", pitch: () => null }] });
  const q = new LivePath();
  assert.deepEqual(q.handle(swallow, [0x90, 60, 100]), []);
});

test("levels: other messages of the channel pass through, other channels are ignored", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(levels, [0xb0, 74, 12]), [[0xb2, 74, 12]]);
  assert.deepEqual(p.handle(levels, [0xe0, 0, 64]), [[0xe2, 0, 64]]);
  assert.deepEqual(p.handle(levels, [0x91, 60, 100]), []);
  assert.deepEqual(p.handle(levels, [0xf8]), []);
});

test("levels: a changed route, a lost route and panic release the sounding note", () => {
  const p = new LivePath();
  p.handle(levels, [0x90, 60, 100]);
  assert.deepEqual(p.handle(null, [0xb0, 1, 1]), [[0x82, 62, 0]]);
  p.handle(levels, [0x90, 60, 100]);
  assert.deepEqual(p.handle(legacyRoute({ inChannel: 1, outChannel: 5, stages: [up2] }), [0xb0, 1, 1]), [[0x82, 62, 0], [0xb4, 1, 1]]);
  assert.deepEqual(p.releaseAll(), []);
  p.handle(levels, [0x90, 60, 100]);
  assert.deepEqual(p.releaseAll(), [[0x82, 62, 0]]);
  assert.deepEqual(p.releaseAll(), []);
});

test("without modules between, notes are passed through raw and nothing is remembered", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(legacyRoute(), [0x90, 60, 100]), [[0x90, 60, 100]]);
  assert.deepEqual(p.releaseAll(), [[0x80, 60, 0]]);
});

const rows = (over: object = {}) => legacyRoute({ outChannel: 2, passNotes: false, ...over });
// a MIDI in with controller rows: what a CC row reads is the cable of such a row (`midi-in.cc n`), as any slot
const ccIn = (...ccs: number[]) => ({ inCcs: ccs });

test("a CC row sends the value of its source when it changes, and not twice in a row", () => {
  const p = new LivePath();
  // row 74 reads controller 21 of the Track's own channel: a remap; controller 21 itself has no row and goes out on the controllers cable as well
  const route = rows({ ...ccIn(21), ccRows: [{ cc: 74, key: "midi-in.cc 21", read: (ctx: { stream?: Stream; buses?: { read(h: number): readonly number[] | undefined } }) => ctx.stream?.read(handleOf("midi-in.cc 21")) ?? ctx.buses?.read(handleOf("midi-in.cc 21")) ?? null }] });
  assert.deepEqual(p.handle(route, [0xb0, 21, 10]), [[0xb1, 21, 10], [0xb1, 74, 10]]);
  assert.deepEqual(p.handle(route, [0xb0, 21, 10]), [[0xb1, 21, 10]]); // the raw controller is not deduplicated, the row is
  assert.deepEqual(p.handle(route, [0xb0, 21, 11]), [[0xb1, 21, 11], [0xb1, 74, 11]]);
  assert.deepEqual(p.handle(route, [0xb0, 22, 11]), [[0xb1, 22, 11]]); // another controller passes through
  // a row that reads its own number replaces the raw controller: the value arrives once, from the row
  const same = rows({ ...ccIn(21), ccRows: [{ cc: 21, key: "midi-in.cc 21", read: (ctx: { stream?: Stream; buses?: { read(h: number): readonly number[] | undefined } }) => ctx.stream?.read(handleOf("midi-in.cc 21")) ?? ctx.buses?.read(handleOf("midi-in.cc 21")) ?? null }] });
  const q = new LivePath();
  assert.deepEqual(q.handle(same, [0xb0, 21, 5]), [[0xb1, 21, 5]]);
  assert.deepEqual(q.handle(same, [0xb0, 21, 5]), []);
});

test("a controller with a row is not sent from the controllers cable, every other one is", () => {
  const p = new LivePath();
  const route = rows({ ccRows: [{ cc: 1, key: null, read: () => null }] });
  assert.deepEqual(p.handle(route, [0xb0, 1, 50]), []); // blocked by its row
  assert.deepEqual(p.handle(route, [0xb0, 7, 50]), [[0xb1, 7, 50]]);
  assert.deepEqual(p.handle(route, [0xb0, 123, 0]), [[0xb1, 123, 0]]); // all notes off passes too
});

test("pitch bend, aftertouch and notes go out only while their input on MIDI out is connected", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(rows({ bend: undefined }), [0xe0, 0, 64]), []);
  assert.deepEqual(p.handle(rows(), [0xe0, 0, 64]), [[0xe1, 0, 64]]);
  assert.deepEqual(p.handle(rows({ pressure: undefined }), [0xd0, 40]), []);
  assert.deepEqual(p.handle(rows({ pressure: undefined }), [0xa0, 60, 40]), []);
  // (pressure is that of the keys that are down)
  const q = new LivePath();
  q.handle(rows(), [0x90, 60, 100]);
  assert.deepEqual(q.handle(rows(), [0xd0, 40]), [[0xd1, 40]]);
  assert.deepEqual(p.handle(rows({ passNotes: false }), [0x90, 60, 100]).filter((m) => (m[0] & 0xe0) === 0x80), []);
  assert.deepEqual(new LivePath().handle(legacyRoute({ outChannel: 2 }), [0x90, 60, 100]), [[0x91, 60, 100]]);
  assert.deepEqual(p.handle(rows(), [0xc0, 5]), [], "program change requires a connected trigger");
});

test("a disconnected velocity input sends a fixed velocity, raw and through modules", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(legacyRoute({ outChannel: 2, fixedVelocity: 100 }), [0x90, 60, 30]), [[0x91, 60, 100]]);
  assert.deepEqual(p.handle(legacyRoute({ outChannel: 2, fixedVelocity: 100 }), [0x80, 60, 0]), [[0x81, 60, 0]]); // a note-off keeps 0
  const q = new LivePath();
  const staged = legacyRoute({ outChannel: 2, fixedVelocity: 90, stages: [{ title: "T", pitch: (n: number) => n }] });
  assert.deepEqual(q.handle(staged, [0x90, 60, 30]), [[0x91, 60, 90]]);
});

test("turning notes off (the gate input disconnected) releases the sounding note", () => {
  const p = new LivePath();
  const staged = legacyRoute({ stages: [{ title: "T", pitch: (n: number) => n }] });
  p.handle(staged, [0x90, 60, 100]);
  const off = p.handle(legacyRoute({ passNotes: false }), [0xb0, 7, 1]);
  assert.deepEqual(off, [[0x80, 60, 0], [0xb0, 7, 1]]);
});

test("a CC row sends its value again to another output device or channel", () => {
  const p = new LivePath();
  const route = rows({ ...ccIn(21), ccRows: [{ cc: 74, key: "midi-in.cc 21", read: (ctx: { stream?: Stream; buses?: { read(h: number): readonly number[] | undefined } }) => ctx.stream?.read(handleOf("midi-in.cc 21")) ?? ctx.buses?.read(handleOf("midi-in.cc 21")) ?? null }] });
  assert.deepEqual(p.handle(route, [0xb0, 21, 65]).filter((m) => m[1] === 74), [[0xb1, 74, 65]]);
  assert.deepEqual(p.update(route), []); // not twice in a row
  // another output device or channel: the row sends its value again to the new place
  assert.deepEqual(p.update({ ...route, outDevice: "OTHER" }), [[0xb1, 74, 65]]);
  assert.deepEqual(p.update({ ...route, outDevice: "OTHER" }), []);
});

test("a route that goes away releases what sounds, also when it is noticed by update() and not by a message", () => {
  const p = new LivePath();
  const staged = legacyRoute({ stages: [{ title: "T", pitch: (n: number) => n }] });
  p.handle(staged, [0x90, 60, 100]);
  assert.deepEqual(p.update(null), [[0x80, 60, 0]]);
  assert.deepEqual(p.update(null), []);
});

const inRange = (lo: number, hi: number) => ({ title: "Range", pitch: (p: number) => (p >= lo && p <= hi ? p : null) });

test("a stage that removes notes (a Range): the voice of a key outside is switched off (gate 0), the other voices go on sounding", () => {
  const p = new LivePath();
  const route = legacyRoute({ stages: [inRange(48, 72)], voices: 4 });
  assert.deepEqual(p.handle(route, [0x90, 40, 100]), []); // below the range: nothing sounds
  assert.deepEqual(p.handle(route, [0x90, 60, 90]), [[0x90, 60, 90]]);
  assert.deepEqual(p.handle(route, [0x90, 36, 100]), []); // a key out of the range: its voice is off, the kept key goes on sounding
  assert.deepEqual(p.handle(route, [0x80, 36, 0]), []);
  assert.deepEqual(p.handle(route, [0x90, 30, 100]), []);
  assert.deepEqual(p.handle(route, [0x80, 60, 0]), [[0x80, 60, 0]]); // the kept key ends, although another (removed) key is still down
  assert.deepEqual(p.handle(route, [0x80, 30, 0]), []);
  assert.deepEqual(p.handle(route, [0x80, 40, 0]), []);
});

test("a key that falls out of the range ends with a note-off at once, one that comes back sounds again", () => {
  const p = new LivePath();
  assert.deepEqual(p.handle(legacyRoute({ inChannel: 1, outChannel: 3, stages: [inRange(48, 72)] }), [0x90, 60, 100]), [[0x92, 60, 100]]);
  // the knob of the Range is turned: no message arrives, the strip changed
  assert.deepEqual(p.frame(legacyRoute({ inChannel: 1, outChannel: 3, stages: [inRange(70, 90)] })), [[0x82, 60, 0]]);
  assert.deepEqual(p.frame(legacyRoute({ inChannel: 1, outChannel: 3, stages: [inRange(70, 90)] })), []); // nothing changed
  assert.deepEqual(p.frame(legacyRoute({ inChannel: 1, outChannel: 3, stages: [inRange(50, 90)] })), [[0x92, 60, 100]]); // the key is still down and is in the range again
  assert.deepEqual(p.handle(legacyRoute({ inChannel: 1, outChannel: 3, stages: [inRange(50, 90)] }), [0x80, 60, 0]), [[0x82, 60, 0]]);
});

test("with one voice the last key that is down is the voice: a Range that takes it away switches it off, there is no falling back to an older key (more voices play them all)", () => {
  const p = new LivePath();
  const route = legacyRoute({ stages: [inRange(48, 72)] });
  assert.deepEqual(p.handle(route, [0x90, 50, 80]), [[0x90, 50, 80]]);
  assert.deepEqual(p.handle(route, [0x90, 100, 80]), [[0x80, 50, 0]]); // the last key is out of the range: the voice is off
  assert.deepEqual(p.handle(route, [0x90, 55, 70]), [[0x90, 55, 70]]); // the new last key is in the range
  assert.deepEqual(p.handle(route, [0x80, 55, 0]), [[0x80, 55, 0]]); // the last key that is down is the one out of the range: nothing sounds
});

test("a CC row sends at most once per interval: values in between are skipped, the latest goes out later", () => {
  let t = 1000;
  const p = new LivePath(() => t);
  const cc7 = (o: number[][]) => o.filter((m) => m[1] === 7);
  const r = legacyRoute({ outChannel: 1, passNotes: false, inCcs: [20], ccRows: [{ cc: 7, key: "midi-in.cc 20", read: (ctx: { stream?: Stream; buses?: { read(h: number): readonly number[] | undefined } }) => ctx.stream?.read(handleOf("midi-in.cc 20")) ?? ctx.buses?.read(handleOf("midi-in.cc 20")) ?? null }] });
  // the controller moves fast: 1, 2, 3 within 30 ms
  assert.deepEqual(cc7(p.handle(r, [0xb0, 20, 1])), [[0xb0, 7, 1]]);
  t = 1010;
  assert.deepEqual(cc7(p.handle(r, [0xb0, 20, 2])), []); // too soon
  t = 1030;
  assert.deepEqual(cc7(p.handle(r, [0xb0, 20, 3])), []); // still too soon
  assert.deepEqual(p.tick(r, 1040), [[0xb0, 7, 3]]); // the latest value; 2 is never sent
  assert.deepEqual(p.tick(r, 1100), []); // nothing new
});

test("voices: a MIDI in with 4 voices plays a chord through the modules, every key a voice of its own; a released key ends its own note; with 1 voice the last key wins as before", async () => {
  const { LivePath } = await import("../src/platform/live.ts");
  const up12 = { title: "Transposer", pitch: (p: number) => (p + 12 <= 127 ? p + 12 : null) };
  const route = (voices: number) => legacyRoute({ inDevice: "A", outDevice: "B", stages: [up12], fixedVelocity: null, voices });
  const on = (n: number, v = 100) => [0x90, n, v];
  const off = (n: number) => [0x80, n, 0];
  // four voices: a chord of three keys sounds as three notes, one octave up
  const live = new LivePath();
  const r4 = route(4);
  assert.deepEqual(live.handle(r4 as never, on(60)), [[0x90, 72, 100]]);
  assert.deepEqual(live.handle(r4 as never, on(64, 90)), [[0x90, 76, 90]]);
  assert.deepEqual(live.handle(r4 as never, on(67, 80)), [[0x90, 79, 80]]);
  // releasing the middle key ends its note only; the others keep sounding
  assert.deepEqual(live.handle(r4 as never, off(64)), [[0x80, 76, 0]]);
  // a new key takes the free voice (the lowest that is free: the voice the released key had)
  assert.deepEqual(live.handle(r4 as never, on(65)), [[0x90, 77, 100]]);
  assert.deepEqual(live.handle(r4 as never, off(60)), [[0x80, 72, 0]]);
  assert.deepEqual(live.handle(r4 as never, off(65)), [[0x80, 77, 0]]);
  assert.deepEqual(live.handle(r4 as never, off(67)), [[0x80, 79, 0]]);
  // all voices used: the oldest is taken (the note of that voice ends, the new one begins)
  const l2 = new LivePath();
  const r2 = route(2);
  l2.handle(r2 as never, on(60));
  l2.handle(r2 as never, on(62));
  assert.deepEqual(l2.handle(r2 as never, on(64)), [[0x80, 72, 0], [0x90, 76, 100]], "the oldest voice (key 60) now plays key 64");
  // one voice: mono, the last key that is down; a release falls back to the key before it
  const l1 = new LivePath();
  const r1 = route(1);
  assert.deepEqual(l1.handle(r1 as never, on(60)), [[0x90, 72, 100]]);
  assert.deepEqual(l1.handle(r1 as never, on(64)), [[0x80, 72, 0], [0x90, 76, 100]]);
  assert.deepEqual(l1.handle(r1 as never, off(64)), [[0x80, 76, 0], [0x90, 72, 100]]);
  assert.deepEqual(l1.handle(r1 as never, off(60)), [[0x80, 72, 0]]);
});
