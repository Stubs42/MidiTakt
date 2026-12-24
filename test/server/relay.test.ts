// The engine in its own thread: the main thread's relay. A screen joins the broadcasts only after its welcome (no patch before its state, none missed after it), answers go
// to their screen alone, a screen without the Monitor gets the lean patch, the project is written a second after the last change, and a restart writes it at once and ends.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { Relay } from "../../src/server/relay.ts";
import type { FromThread, ToThread } from "../../src/server/thread.ts";
import type { FromEngine } from "../../src/engine/protocol.ts";

type Fake = { sent: string[]; send(t: string): void; close(): void; onText: ((t: string) => void) | null; onClose: (() => void) | null };
const socket = (): Fake => {
  const s: Fake = { sent: [], send: (t) => { s.sent.push(t); }, close: () => s.onClose?.(), onText: null, onClose: null };
  return s;
};
const patch = (rev: number): FromEngine => ({ t: "patch", rev, events: [{ e: "sent", track: "T", port: "Out", bytes: [144, 60, 100], ok: true, why: "", quiet: false, at: 0 }, { e: "clock", bytes: [248] }], done: [] });
const welcomeMsgs: FromEngine[] = [{ t: "ready", timeOrigin: 1 }, { t: "state", rev: 1, tracks: {}, events: [], done: [] }];

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const toThread: ToThread[] = [];
  const writes: [string, boolean][] = [];
  const exits: number[] = [];
  const relay = new Relay({ toThread: (m) => { toThread.push(m); }, write: (text, now) => { writes.push([text, now]); }, exit: (c) => { exits.push(c); } });
  const from = (m: FromThread): void => relay.fromThread(m);
  const join = (): { s: Fake; id: number } => {
    const s = socket();
    relay.add(s as never);
    const hello = toThread.filter((m) => m.k === "hello").at(-1);
    const id = hello?.k === "hello" ? hello.id : -1;
    from({ k: "welcome", id, msgs: welcomeMsgs });
    return { s, id };
  };
  const types = (s: Fake): string[] => s.sent.map((x) => (JSON.parse(x) as { t: string }).t);
  return { relay, toThread, writes, exits, from, join, types };
}

test("a screen joins the broadcasts only after its welcome", (t) => {
  const r = rig(t);
  const s = socket();
  r.relay.add(s as never);
  const hello = r.toThread.find((m) => m.k === "hello");
  assert.ok(hello?.k === "hello");
  r.from({ k: "post", msg: patch(1) });
  assert.equal(s.sent.length, 0, "nothing before its welcome");
  r.from({ k: "welcome", id: hello.id, msgs: welcomeMsgs });
  r.from({ k: "post", msg: patch(2) });
  const got = s.sent.map((x) => JSON.parse(x) as { t: string; rev?: number }).filter((m) => m.t !== "screens");
  assert.deepEqual(got.map((m) => m.t), ["ready", "state", "patch"]);
  assert.equal(got[2].rev, 2);
});

test("the welcome of a screen that closed is dropped; it is no screen", (t) => {
  const r = rig(t);
  const s = socket();
  r.relay.add(s as never);
  const hello = r.toThread.find((m) => m.k === "hello");
  s.close();
  r.from({ k: "welcome", id: hello?.k === "hello" ? hello.id : -1, msgs: welcomeMsgs });
  r.from({ k: "post", msg: patch(1) });
  assert.equal(s.sent.length, 0);
  assert.equal(r.relay.screens, 0);
  const next = r.join();
  assert.ok(r.types(next.s).includes("state"), "the next connect works");
});

test("every screen is told the count when one joins or leaves", (t) => {
  const r = rig(t);
  const a = r.join();
  const b = r.join();
  const counts = (s: Fake): number[] => s.sent.map((x) => JSON.parse(x) as { t: string; n?: number }).filter((m) => m.t === "screens").map((m) => m.n!);
  assert.deepEqual(counts(a.s), [1, 2]);
  b.s.close();
  assert.deepEqual(counts(a.s), [1, 2, 1]);
  assert.equal(r.relay.screens, 1);
});

test("an answer goes to its screen alone, and nowhere once it closed", (t) => {
  const r = rig(t);
  const a = r.join();
  const b = r.join();
  const answer: FromEngine = { t: "saves-result", id: "q", saves: {} };
  r.from({ k: "post", msg: answer, to: a.id });
  assert.ok(r.types(a.s).includes("saves-result"));
  assert.ok(!r.types(b.s).includes("saves-result"));
  a.s.close();
  assert.doesNotThrow(() => r.from({ k: "post", msg: answer, to: a.id }));
});

test("a screen without the Monitor gets the lean patch; watch is kept here and not sent to the thread", (t) => {
  const r = rig(t);
  const a = r.join();
  const b = r.join();
  b.s.onText!(JSON.stringify({ t: "watch", monitor: true }));
  r.from({ k: "post", msg: patch(3) });
  const last = (s: Fake) => JSON.parse(s.sent.at(-1)!) as Extract<FromEngine, { t: "patch" }>;
  assert.deepEqual(last(a.s).events.map((e) => e.e), ["clock"], "no MIDI sent for a screen without the Monitor");
  assert.deepEqual(last(b.s).events.map((e) => e.e), ["sent", "clock"]);
  assert.ok(!r.toThread.some((m) => m.k === "in" && m.text.includes("watch")));
});

test("a screen's message goes to the thread as it came, with its id", (t) => {
  const r = rig(t);
  const a = r.join();
  const text = JSON.stringify({ t: "whole" });
  a.s.onText!(text);
  assert.deepEqual(r.toThread.at(-1), { k: "in", id: a.id, text });
});

test("changed writes the project text a second after the last change, not at once", (t) => {
  const r = rig(t);
  r.from({ k: "changed" });
  t.mock.timers.tick(500);
  r.from({ k: "changed" });
  t.mock.timers.tick(999);
  assert.ok(!r.toThread.some((m) => m.k === "text"));
  t.mock.timers.tick(1);
  assert.equal(r.toThread.filter((m) => m.k === "text").length, 1);
  r.from({ k: "text", text: "P" });
  assert.deepEqual(r.writes, [["P", false]]);
});

test("restart: the thread is asked for the text with panic, it is written at once, then exit 75 after 200 ms", (t) => {
  const r = rig(t);
  t.mock.method(console, "log", () => undefined);
  const a = r.join();
  a.s.onText!(JSON.stringify({ t: "restart" }));
  assert.deepEqual(r.toThread.at(-1), { k: "text", panic: true });
  r.from({ k: "text", text: "P", panic: true });
  assert.deepEqual(r.writes, [["P", true]]);
  t.mock.timers.tick(199);
  assert.deepEqual(r.exits, []);
  t.mock.timers.tick(1);
  assert.deepEqual(r.exits, [75]);
});

test("a text of null writes nothing", (t) => {
  const r = rig(t);
  r.from({ k: "text", text: null });
  assert.deepEqual(r.writes, []);
});

test("a screen that closes is told to the thread (bye), so the engine forgets it", (t) => {
  const r = rig(t);
  const a = r.join();
  a.s.close();
  assert.deepEqual(r.toThread.at(-1), { k: "bye", id: a.id });
});
