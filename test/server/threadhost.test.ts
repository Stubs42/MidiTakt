// The engine in its own thread: the host behind a thread port. A screen that connects is answered with one welcome (what it is sent today, in that order), a screen's
// message goes to the host with the screen's id and its answer back to that id, the project text is given for the file, and a change is told so the main thread writes it.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runThreadHost } from "../../src/server/threadhost.ts";
import type { FromThread, ThreadPort, ToThread } from "../../src/server/thread.ts";
import type { HostIO } from "../../src/engine/hostcore.ts";
import { serializeProject } from "../../src/ui/project.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

const base = { ...addModule(addModule(emptyChain(), "sequence", 0), "midi-out", 1), track: "T" };
// (the MIDI out on the port "Out": a panic has somewhere to send its all notes off)
const chain = { ...base, modules: base.modules.map((m) => (m.type !== "midi-out" ? m : { ...m, device: "Out", choices: m.choices!.map((c) => (c.id === "device" ? { ...c, options: [...c.options, "Out"], value: c.options.length } : c)) })) };

function rig(t: TestContext, withFile = true) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const posts: FromThread[] = [];
  const port: ThreadPort = { post: (m) => { posts.push(JSON.parse(JSON.stringify(m))); }, onMessage: null };
  const sent: { port: string; bytes: number[]; at: number }[] = [];
  const io: HostIO = { connected: true, error: "", inputs: () => [], outputs: () => [{ id: "o1", name: "Out" }], connect: async () => null, recheck() {}, onPorts: null, onMessage: null,
    sendTo: (p, bytes) => { sent.push({ port: p, bytes, at: posts.length }); return true; } };
  let projectFile: string | null = null;
  if (withFile) {
    projectFile = join(mkdtempSync(join(tmpdir(), "berlin-thread-")), "project.json");
    writeFileSync(projectFile, serializeProject({ name: "P", settings: {}, strips: [{ id: "T", name: "T", chain }] }));
  }
  const h = runThreadHost(port, io, { projectFile, now: () => 0, timeOrigin: 1234 });
  t.after(() => h.stop());
  const send = (m: ToThread): void => port.onMessage!(m);
  const said = (id: number, msg: object): void => send({ k: "in", id, text: JSON.stringify(msg) });
  posts.splice(0);
  return { posts, send, said, sent, h };
}

test("hello is answered with one welcome: project, history, ready, ports, state, in that order", (t) => {
  const r = rig(t);
  r.send({ k: "hello", id: 5 });
  const w = r.posts.filter((p) => p.k === "welcome");
  assert.equal(w.length, 1);
  assert.equal(w[0].k === "welcome" && w[0].id, 5);
  const msgs = w[0].k === "welcome" ? w[0].msgs : [];
  assert.deepEqual(msgs.map((m) => m.t), ["project", "history", "ready", "ports", "state"]);
  const ready = msgs.find((m) => m.t === "ready");
  assert.equal(ready?.t === "ready" && ready.timeOrigin, 1234);
});

test("a hello before any project has no project in its welcome", (t) => {
  const r = rig(t, false);
  r.send({ k: "hello", id: 1 });
  const w = r.posts.find((p) => p.k === "welcome");
  assert.deepEqual(w?.k === "welcome" && w.msgs.map((m) => m.t), ["history", "ready", "ports", "state"]);
});

test("a screen's message goes to the host with the screen's id: its answer is posted to that id", (t) => {
  const r = rig(t);
  r.said(3, { t: "saves", id: "q1", track: "T" });
  const answers = r.posts.filter((p) => p.k === "post" && p.msg.t === "saves-result");
  assert.equal(answers.length, 1);
  assert.equal(answers[0].k === "post" && answers[0].to, 3);
});

test("whole and resync are answered to the screen that asked", (t) => {
  const r = rig(t);
  r.said(4, { t: "whole" });
  r.said(4, { t: "resync" });
  const to4 = r.posts.filter((p) => p.k === "post" && p.to === 4).map((p) => (p.k === "post" ? p.msg.t : ""));
  assert.deepEqual(to4, ["project", "state"]);
});

test("an edit applied posts changed", (t) => {
  const r = rig(t);
  r.said(2, { t: "edit", screen: "s", seq: 1, units: [{ at: ["name"], was: "P", set: "Q" }] });
  assert.ok(r.posts.some((p) => p.k === "changed"));
});

test("a message that cannot be read is dropped, the next one is taken", (t) => {
  const r = rig(t);
  t.mock.method(console, "error", () => undefined);
  r.send({ k: "in", id: 1, text: "{not json" });
  r.said(1, { t: "whole" });
  assert.ok(r.posts.some((p) => p.k === "post" && p.msg.t === "project" && p.to === 1));
});

test("text answers the project text; with panic, what sounds ends first", (t) => {
  const r = rig(t);
  r.send({ k: "text" });
  const plain = r.posts.find((p) => p.k === "text");
  assert.ok(plain?.k === "text" && typeof plain.text === "string" && plain.text.includes('"P"'));
  assert.equal(plain?.k === "text" && plain.panic, undefined);
  r.posts.splice(0);
  r.send({ k: "text", panic: true });
  const at = r.posts.findIndex((p) => p.k === "text");
  const reply = r.posts[at];
  assert.equal(reply?.k === "text" && reply.panic, true);
  assert.ok(r.sent.length > 0, "the panic sent its all notes off");
  assert.ok(r.sent.every((s) => s.at <= at), "before the text was posted");
});

test("stop ends the timers", (t) => {
  const r = rig(t);
  r.h.stop();
  r.posts.splice(0);
  t.mock.timers.tick(5000);
  assert.equal(r.posts.length, 0);
});
