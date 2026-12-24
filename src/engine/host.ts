// The engine frame: a page of its own, loaded by the rack page from the other name of this machine (localhost for 127.0.0.1 and the other way round), so the browser runs it on a
// thread of its own: the drawing of the rack (a zoom, a scroll) never holds up the MIDI. It owns the MIDI ports, a steady timer and the engine; the rack page sends it its commands and gets
// back what it shows. Only the page that loaded it may talk to it.

import { startEngineHost } from "./hostcore.ts";
import type { FromEngine, ToEngine } from "./protocol.ts";
import { WebMidiIO } from "../web/webmidi.ts";

const parentOrigin = (() => {
  try {
    return new URL(document.referrer).origin;
  } catch {
    return "";
  }
})();

const post = (msg: FromEngine): void => {
  if (parentOrigin) window.parent.postMessage(msg, parentOrigin);
};

// the steady timer: in a worker, whose timers are not throttled when the tab is in the background
function every(fn: () => void, ms: number): () => void {
  try {
    const w = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: "text/javascript" })));
    w.onmessage = () => fn();
    return () => w.terminate();
  } catch {
    const timer = setInterval(fn, ms);
    return () => clearInterval(timer);
  }
}

// the engine and all it does are the host's (src/engine/hostcore.ts, shared with the server); the frame gives it Web MIDI, postMessage and a worker timer
const host = startEngineHost({ io: new WebMidiIO(), post, now: () => performance.now(), timeOrigin: performance.timeOrigin, every });

window.addEventListener("message", (ev: MessageEvent<ToEngine>) => {
  if (ev.origin !== parentOrigin || ev.source !== window.parent) return;
  host.receive(ev.data);
});

// The frame goes with the page (a reload, a closed tab): it ends its own notes. The page's request to end them comes in the same moment and was not always handled
// before the frame was gone: notes hung after a reload. The engine in the server does not have this: it plays on through a reload of a screen.
window.addEventListener("pagehide", () => host.receive({ t: "call", m: "releaseNotes", a: [] }));
