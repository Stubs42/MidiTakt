// The engine in the server: the shared host (src/engine/hostcore.ts) with MIDI in Node, and the pages on a WebSocket (`/engine`) instead of the frame. The
// engine, its MIDI and its timers run in a thread of their own (src/server/enginethread.ts); this thread keeps the sockets, the text of what goes to them, the project
// file and the restart (src/server/relay.ts): no screen can delay a note.

import type { Server } from "node:http";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { serverProjectFile, takeOldProject } from "./projectfile.ts";
import { Worker } from "node:worker_threads";
import { fineTiming } from "./timing.ts";
import { Relay, RESTART_CODE } from "./relay.ts";
import type { FromThread, ToThread } from "./thread.ts";
import { acceptSocket } from "./websocket.ts";

export { RESTART_CODE };

/** Where the server keeps the project (src/server/projectfile.ts). */
const projectFile = serverProjectFile(process.env, homedir());

/** An engine thread that ran at least this long is started again when it ends (ms). */
const RAN_MS = 5000;
/** How the server ends when its engine's thread ended after `ranMs`: started again (75) after it ran a while; else ended (1), so a thread that fails at every start (a package
 *  that cannot load, a project that fails) is not started again and again. */
export function workerEndCode(ranMs: number): number {
  return ranMs >= RAN_MS ? RESTART_CODE : 1;
}

/** Start the engine and take the page's sockets on `/engine` of this server. */
export function attachEngine(server: Server): void {
  // (the timer resolution of Windows is the process's, the engine's thread has it too)
  void fineTiming().then((line) => console.log(`engine: ${line}`));
  if (takeOldProject(projectFile, homedir())) console.log(`engine: the project of ~/.berlin copied to ${projectFile}`);
  const startedAt = Date.now();
  const worker = new Worker(new URL("./enginethread.ts", import.meta.url), { workerData: { projectFile } });
  // the project, written through a file beside it (a crash never leaves half a project); off this thread's way, one write after the other, at once before the process ends
  let writing: Promise<void> = Promise.resolve();
  const fail = (e: unknown): void => console.error("engine: the project could not be written", e);
  const write = (text: string, now: boolean): void => {
    if (now) {
      try {
        mkdirSync(dirname(projectFile), { recursive: true });
        writeFileSync(`${projectFile}.new`, text);
        renameSync(`${projectFile}.new`, projectFile);
      } catch (e) {
        fail(e);
      }
      return;
    }
    writing = writing
      .then(async () => {
        await mkdir(dirname(projectFile), { recursive: true });
        await writeFile(`${projectFile}.new`, text);
        await rename(`${projectFile}.new`, projectFile);
      })
      .catch(fail);
  };
  const relay = new Relay({ toThread: (m: ToThread) => worker.postMessage(m), write, exit: (code) => process.exit(code) });
  worker.on("message", (m: FromThread) => relay.fromThread(m));
  // (the engine's thread ended: the server is started again, the screens connect again, or ended if it failed at once; never pages served with no engine)
  let stopping = false;
  worker.on("error", (e) => console.error("engine: the engine's thread failed", e));
  worker.on("exit", (code) => {
    if (stopping) return;
    const end = workerEndCode(Date.now() - startedAt);
    console.error(`engine: the engine's thread ended (${code})${end === RESTART_CODE ? ": the server starts again" : " at its start: the server ends"}`);
    process.exit(end);
  });
  server.once("close", () => {
    stopping = true;
    worker.postMessage({ k: "stop" } satisfies ToThread);
    void worker.terminate();
  });
  server.on("upgrade", (req, wire) => {
    if ((req.url ?? "").split("?")[0] !== "/engine") {
      wire.destroy();
      return;
    }
    const s = acceptSocket(req, wire);
    if (!s) {
      wire.destroy();
      return;
    }
    relay.add(s);
  });
  console.log("engine: running in the server, in its own thread, MIDI through the machine's ports");
}
