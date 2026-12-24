// The engine in its own thread: what the main thread (the server's sockets, the file) and the engine's thread (the host, its MIDI, its timers) say to each other. A note
// is sent by the engine's thread when it is due: nothing the screens do (a connect, a reload, the patches to every screen, writing the file) runs on that thread any more.
import type { FromEngine } from "../engine/protocol.ts";

/** To the engine's thread. */
export type ToThread =
  /** a screen connected: it is answered with one `welcome` */
  | { k: "hello"; id: number }
  /** a screen's message as it came (the engine's thread reads it) */
  | { k: "in"; id: number; text: string }
  /** a screen that closed: the engine forgets it (remote devices: nothing more to it, the keys it held let go) */
  | { k: "bye"; id: number }
  /** the project text, for the file (`panic`: before a restart, what sounds ends first) */
  | { k: "text"; panic?: true }
  | { k: "stop" };

/** From the engine's thread. */
export type FromThread =
  /** a message of the engine; `to`: the id of the screen that asked (an answer); none: every screen */
  | { k: "post"; msg: FromEngine; to?: number }
  /** what a screen that connects is sent, in order: the project (if there is one), the history, ready, the ports, the state */
  | { k: "welcome"; id: number; msgs: FromEngine[] }
  /** the project changed: the main thread writes it a moment later */
  | { k: "changed" }
  | { k: "text"; text: string | null; panic?: true };

/** One end of the link between the two threads (a worker's `parentPort`, a test's fake). */
export interface ThreadPort {
  post(m: FromThread): void;
  onMessage: ((m: ToThread) => void) | null;
}
