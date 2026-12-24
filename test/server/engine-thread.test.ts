// The engine in its own thread, end to end: a real worker (with fake MIDI) and the main thread's relay. A screen that connects is sent what it was sent before, in that
// order, and then the patches; an edit it sends comes back as edited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { Relay } from "../../src/server/relay.ts";
import type { FromThread } from "../../src/server/thread.ts";
import { serializeProject } from "../../src/ui/project.ts";
import { addModule, emptyChain } from "../../src/ui/strip.ts";

type Fake = { sent: { t: string }[]; send(t: string): void; close(): void; onText: ((t: string) => void) | null; onClose: (() => void) | null };

async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("a screen that connects to the engine in its thread gets project, history, ready, ports, state in that order, then patches; its edit comes back as edited", async (t) => {
  const projectFile = join(mkdtempSync(join(tmpdir(), "berlin-thread-")), "project.json");
  const chain = { ...addModule(addModule(emptyChain(), "sequence", 0), "midi-out", 1), track: "T" };
  writeFileSync(projectFile, serializeProject({ name: "P", settings: {}, strips: [{ id: "T", name: "T", chain }] }));
  t.mock.method(console, "log", () => undefined);
  const worker = new Worker(new URL("./fake-thread.ts", import.meta.url), { workerData: { projectFile } });
  t.after(() => worker.terminate());
  const relay = new Relay({ toThread: (m) => worker.postMessage(m), write: () => undefined, exit: () => undefined });
  worker.on("message", (m: FromThread) => relay.fromThread(m));
  const s: Fake = { sent: [], send: (x) => { s.sent.push(JSON.parse(x)); }, close: () => undefined, onText: null, onClose: null };
  relay.add(s as never);
  await until(() => s.sent.some((m) => m.t === "patch"));
  const kinds = s.sent.map((m) => m.t).filter((k) => k !== "screens" && k !== "load");
  assert.deepEqual(kinds.slice(0, 5), ["project", "history", "ready", "ports", "state"]);
  assert.ok(kinds.slice(5).every((k) => k === "patch" || k === "history"), kinds.slice(5).join());
  s.onText!(JSON.stringify({ t: "edit", screen: "s1", seq: 1, units: [{ at: ["name"], was: "P", set: "Q" }] }));
  await until(() => s.sent.some((m) => m.t === "edited"));
});
