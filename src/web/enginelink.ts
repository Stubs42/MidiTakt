// The link between the rack page and its engine: plain-data messages both ways (src/engine/protocol.ts). Today the engine frame: the engine
// on a thread of its own in a hidden frame from the other name of this machine; later a socket to the engine in the server, with the same messages. (Web code.)

import type { FromEngine, ToEngine } from "../engine/protocol.ts";

/** A way to the engine: what goes to it, what comes from it, and the end. */
export interface EngineLink {
  send(msg: ToEngine): void;
  /** set by who listens: every message that comes from the engine */
  onMessage: ((msg: FromEngine) => void) | null;
  /** the connection went away or came back (a socket; a frame never goes away) */
  onConnection?: ((up: boolean) => void) | null;
  close(): void;
}

/** The engine in a hidden frame: only the frame that was loaded may talk, only to the page that loaded it. */
export class FrameLink implements EngineLink {
  onMessage: ((msg: FromEngine) => void) | null = null;
  private frame: HTMLIFrameElement;
  private origin: string;
  private listener: (ev: MessageEvent<FromEngine>) => void;

  constructor(url: string) {
    this.origin = new URL(url).origin;
    this.frame = document.createElement("iframe");
    this.frame.src = url;
    // the frame may use MIDI; it is never seen
    this.frame.allow = "midi";
    this.frame.setAttribute("aria-hidden", "true");
    this.frame.tabIndex = -1;
    this.frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none";
    document.body.append(this.frame);
    this.listener = (ev) => {
      if (ev.origin !== this.origin || ev.source !== this.frame.contentWindow) return;
      this.onMessage?.(ev.data);
    };
    window.addEventListener("message", this.listener);
  }

  send(msg: ToEngine): void {
    this.frame.contentWindow?.postMessage(msg, this.origin);
  }

  close(): void {
    window.removeEventListener("message", this.listener);
    this.frame.remove();
  }
}

/**
 * The engine in the server: a WebSocket to `/engine` of the server the page came from. What is sent before the socket is open first waits; the engine says
 * `ready` when a page connects (the proxy waits for that). A socket that closes is opened again every second until the link is closed; while it is away nothing is sent
 * or kept, and who listens is told (`onConnection`).
 */
export class SocketLink implements EngineLink {
  onMessage: ((msg: FromEngine) => void) | null = null;
  onConnection: ((up: boolean) => void) | null = null;
  private ws: WebSocket;
  private waiting: string[] = [];
  private url: string;
  private make: (url: string) => WebSocket;
  /** the socket was open once (what is sent while it is away again is dropped, not kept) */
  private opened = false;
  private closed = false;
  private up = false;
  private again: ReturnType<typeof setTimeout> | null = null;

  constructor(url: string, make: (url: string) => WebSocket = (u) => new WebSocket(u)) {
    this.url = url;
    this.make = make;
    this.ws = this.connect();
  }

  private connect(): WebSocket {
    const ws = this.make(this.url);
    ws.onopen = () => {
      this.opened = true;
      this.up = true;
      for (const t of this.waiting.splice(0)) ws.send(t);
      this.onConnection?.(true);
    };
    ws.onmessage = (ev) => {
      try {
        this.onMessage?.(JSON.parse(String(ev.data)) as FromEngine);
      } catch (e) {
        console.error("engine: a message that could not be read", e);
      }
    };
    ws.onclose = () => {
      if (this.closed || ws !== this.ws) return;
      // (told once when it goes away; tried again every second)
      if (this.up) {
        this.up = false;
        this.onConnection?.(false);
      }
      this.again = setTimeout(() => {
        this.again = null;
        if (!this.closed) this.ws = this.connect();
      }, 1000);
    };
    return ws;
  }

  send(msg: ToEngine): void {
    const text = JSON.stringify(msg);
    if (this.ws.readyState === 1) this.ws.send(text);
    // (before the first open it waits; after a loss nothing typed offline goes later)
    else if (this.ws.readyState === 0 && !this.opened) this.waiting.push(text);
  }

  close(): void {
    this.closed = true;
    this.waiting = [];
    if (this.again !== null) clearTimeout(this.again);
    this.ws.onmessage = null;
    try {
      this.ws.close();
    } catch {
      /* closed already */
    }
  }
}
