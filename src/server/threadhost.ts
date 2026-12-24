// The engine's thread: the shared host (src/engine/hostcore.ts) behind a thread port. The screens are ids here; the main thread keeps their sockets.
import { readFileSync } from "node:fs";
import { parentPort } from "node:worker_threads";
import { startEngineHost } from "../engine/hostcore.ts";
import type { HostIO } from "../engine/hostcore.ts";
import type { FromEngine, ToEngine } from "../engine/protocol.ts";
import { parseProject } from "../ui/project.ts";
import type { FromThread, ThreadPort, ToThread } from "./thread.ts";
export { loadCorpus } from "./corpus.ts";

type Load = Extract<FromEngine, { t: "load" }>;

export interface ThreadHostOptions {
  /** the project the server plays from its start (null: none, the first screen gives its own) */
  projectFile: string | null;
  now: () => number;
  /** the time origin of `now` (ms since 1970): the screens put the engine's times into their own with it */
  timeOrigin: number;
  usage?: () => { cpu: number; memory: number };
  /** the load message of each second, with what only the thread knows (its garbage collections) */
  decorateLoad?: (msg: Load) => Load;
}

/** The worker's end of the link to the main thread (the server's engine thread and a test's). */
export function parentThreadPort(): ThreadPort {
  if (!parentPort) throw new Error("the engine's thread runs in a worker");
  const p = parentPort;
  const port: ThreadPort = { post: (m) => p.postMessage(m), onMessage: null };
  p.on("message", (m: ToThread) => port.onMessage?.(m));
  return port;
}

/** Run the host behind `port`, with these MIDI ports. */
export function runThreadHost(port: ThreadPort, io: HostIO, opts: ThreadHostOptions): { stop(): void } {
  const post = (m: FromThread): void => port.post(m);
  const host = startEngineHost({
    io,
    post: (msg, to) => {
      const m = msg.t === "load" && opts.decorateLoad ? opts.decorateLoad(msg) : msg;
      post({ k: "post", msg: m, ...(to !== undefined ? { to: to as number } : {}) });
    },
    now: opts.now,
    timeOrigin: opts.timeOrigin,
    usage: opts.usage,
    // (the screens play the project's remote devices: remote devices)
    remotes: true,
    every: (fn, ms) => {
      const timer = setInterval(fn, ms);
      return () => clearInterval(timer);
    },
    changed: () => post({ k: "changed" }),
  });
  // the server plays its project from the start: a screen that comes shows it and gives the engine nothing of its own
  if (opts.projectFile !== null) {
    try {
      const p = parseProject(readFileSync(opts.projectFile, "utf8"));
      if (typeof p === "string") console.error(`engine: the project of ${opts.projectFile} could not be read: ${p}`);
      else {
        host.open(p);
        console.log(`engine: the project from ${opts.projectFile}`);
      }
    } catch {
      console.log(`engine: no project yet (${opts.projectFile}): the first page gives its own`);
    }
  }
  const projectMsg = (): FromEngine | null => {
    const text = host.projectText();
    return text === null ? null : { t: "project", text, rev: host.rev(), base: host.base() };
  };
  port.onMessage = (m: ToThread) => {
    if (m.k === "hello") {
      // (a page that comes: the project that plays, what the one history can do, the engine is there, these are its ports, the whole state it shows; the patches after it go on
      // from its rev. One message, built in one turn: nothing the engine says comes between)
      const project = projectMsg();
      const msgs: FromEngine[] = [
        ...(project ? [project] : []),
        host.historyState(),
        { t: "ready", timeOrigin: opts.timeOrigin },
        { t: "ports", inputs: io.inputs(), outputs: io.outputs(), connected: io.connected, error: io.error },
        host.full(),
      ];
      post({ k: "welcome", id: m.id, msgs });
    } else if (m.k === "in") {
      let msg: ToEngine;
      try {
        msg = JSON.parse(m.text) as ToEngine;
      } catch (e) {
        console.error("engine: a message that could not be read", e);
        return;
      }
      try {
        if (msg.t === "whole") {
          // a screen that missed an edit or whose edit was refused: the project, to it alone
          const project = projectMsg();
          if (project) post({ k: "post", msg: project, to: m.id });
        } else if (msg.t === "resync") {
          // a page that missed a patch: the whole state, to it alone (the others go on with their patches)
          post({ k: "post", msg: host.full(), to: m.id });
        } else host.receive(msg, m.id);
      } catch (e) {
        console.error("engine: a message that could not be done", e);
      }
    } else if (m.k === "text") {
      if (m.panic) host.receive({ t: "call", m: "panic", a: [] });
      post({ k: "text", text: host.projectText(), ...(m.panic ? { panic: true as const } : {}) });
    } else if (m.k === "bye") host.gone(m.id);
    else if (m.k === "stop") host.stop();
  };
  return { stop: () => host.stop() };
}
