// The main thread of the server: the screens' sockets, what the engine says turned into text once (and once lean, for the screens whose
// Monitor is closed), the count of screens, the project file and the restart. Nothing here is on the engine's thread: a connect, a reload or many screens cannot delay a note.
import { leanEvents } from "../engine/protocol.ts";
import type { FromEngine, ToEngine } from "../engine/protocol.ts";
import type { FromThread, ToThread } from "./thread.ts";
import type { Socket } from "./websocket.ts";

/** The exit code of a server that is to be started again (scripts/serve.mjs does that). */
export const RESTART_CODE = 75;

export interface RelayOptions {
  toThread: (m: ToThread) => void;
  /** write the project text to the file (`now`: at once, before the process ends; else off this thread's way) */
  write: (text: string, now: boolean) => void;
  exit: (code: number) => void;
  /** the project is written this long after the last change (ms) */
  writeDelayMs?: number;
}

export class Relay {
  private readonly opts: RelayOptions;
  private nextId = 1;
  /** the screens that are connected, by id (a screen that waits for its welcome too) */
  private readonly byId = new Map<number, Socket>();
  /** the screens that had their welcome: what the engine says to every screen goes to these */
  private readonly joined = new Set<Socket>();
  /** the screens whose Monitor is open (`watch`): only they are sent the MIDI that went out or came in */
  private readonly watching = new Set<Socket>();
  private writeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(opts: RelayOptions) {
    this.opts = opts;
  }

  get screens(): number {
    return this.joined.size;
  }

  /** A screen that connected: the engine's thread is asked for its welcome. */
  add(s: Socket): void {
    const id = this.nextId++;
    this.byId.set(id, s);
    s.onClose = () => {
      this.byId.delete(id);
      this.watching.delete(s);
      if (this.joined.delete(s)) this.count();
      this.opts.toThread({ k: "bye", id });
    };
    s.onText = (text) => this.fromScreen(s, id, text);
    this.opts.toThread({ k: "hello", id });
  }

  fromThread(m: FromThread): void {
    if (m.k === "post") {
      if (m.to !== undefined) this.byId.get(m.to)?.send(JSON.stringify(m.msg));
      else this.broadcast(m.msg);
    } else if (m.k === "welcome") {
      // (in order, then it joins: what the engine says after its welcome reaches it, nothing before)
      const s = this.byId.get(m.id);
      if (!s) return;
      for (const msg of m.msgs) s.send(JSON.stringify(msg));
      this.joined.add(s);
      this.count();
      console.log(`engine: a page connected (${this.joined.size})`);
    } else if (m.k === "changed") {
      // written a moment after the last change, through a file beside it (a crash never leaves half a project)
      clearTimeout(this.writeTimer);
      this.writeTimer = setTimeout(() => this.opts.toThread({ k: "text" }), this.opts.writeDelayMs ?? 1000);
    } else if (m.k === "text") {
      if (m.text !== null) this.opts.write(m.text, !!m.panic);
      // (what sounds was ended, the project is written: the server ends to be started again, a new process has a new connection to the MIDI of the machine)
      if (m.panic) setTimeout(() => this.opts.exit(RESTART_CODE), 200);
    }
  }

  private fromScreen(s: Socket, id: number, text: string): void {
    let t: ToEngine["t"] | undefined;
    let msg: ToEngine | undefined;
    try {
      msg = JSON.parse(text) as ToEngine;
      t = msg.t;
    } catch {
      // (the engine's thread says that it could not be read)
    }
    if (t === "watch" && msg?.t === "watch") {
      if (msg.monitor) this.watching.add(s);
      else this.watching.delete(s);
      return;
    }
    if (t === "restart") {
      console.log("engine: restart asked for by a page");
      clearTimeout(this.writeTimer);
      this.opts.toThread({ k: "text", panic: true });
      return;
    }
    this.opts.toThread({ k: "in", id, text });
  }

  private broadcast(msg: FromEngine): void {
    if (this.joined.size === 0) return;
    const text = JSON.stringify(msg);
    // (a screen whose Monitor is closed is not sent the MIDI that went out or came in at a port)
    let lean: string | undefined;
    const leanText = (p: Extract<FromEngine, { t: "patch" }>): string => {
      const events = leanEvents(p.events);
      return events === p.events ? text : JSON.stringify({ ...p, events });
    };
    for (const s of this.joined) s.send(msg.t === "patch" && !this.watching.has(s) ? (lean ??= leanText(msg)) : text);
  }

  /** how many screens there are, to every screen */
  private count(): void {
    const text = JSON.stringify({ t: "screens", n: this.joined.size } satisfies FromEngine);
    for (const s of this.joined) s.send(text);
  }
}
