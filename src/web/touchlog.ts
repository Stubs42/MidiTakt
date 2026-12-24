// The touch log: open the page with #touchlog and a small panel lists what the browser sends of the fingers (down, the first move, up, cancel, the capture lost),
// which finger, whether it is the first one on the screen, what it touched, whether a pinch runs, and what the Keys module did. For a tablet, whose browser has no
// console at hand: a screenshot of the panel tells what happened. Without #touchlog nothing of it runs.

import { gesture } from "./gesture.ts";

export interface LoggedPointer {
  type: string;
  id: number;
  primary: boolean;
  kind: string;
  where: string;
  pinching: boolean;
}

const SHORT: Record<string, string> = { pointerdown: "down", pointerup: "up", pointercancel: "cancel", pointermove: "move", lostpointercapture: "lost", gotpointercapture: "got" };

export function logLine(p: LoggedPointer): string {
  const t = (SHORT[p.type] ?? p.type).padEnd(6);
  return [`${t} #${p.id}`, p.primary ? "1st" : "   ", p.kind, p.where, p.pinching ? "· pinch" : ""].filter((x, i) => x !== "" || i === 1).join(" ").trimEnd();
}

export class TouchLog {
  lines: string[] = [];
  private moved: number | null = null;
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }

  /** a line; `id` the finger it is of, `move` a move: a finger's moves are written once until something else is written */
  add(text: string, id: number | null, move: boolean): void {
    if (move && id !== null && this.moved === id) return;
    this.moved = move ? id : null;
    this.lines.push(text);
    if (this.lines.length > this.max) this.lines.splice(0, this.lines.length - this.max);
  }
}

let log: TouchLog | null = null;
let panel: HTMLElement | null = null;

/** A line of a module (the Keys: a key held, let go, latched): only while the log is open. */
export function touchNote(text: string): void {
  if (!log) return;
  log.add(`  ${text}`, null, false);
  show();
}

function show(): void {
  if (panel && log) panel.textContent = log.lines.join("\n");
}

/** what a finger touched, short: the module and the element */
function whereOf(t: EventTarget | null): string {
  if (!(t instanceof Element)) return "";
  const mod = t.closest<HTMLElement>(".mod")?.dataset.type;
  const cls = (typeof t.className === "string" ? t.className : "").split(" ").filter(Boolean)[0] ?? t.tagName.toLowerCase();
  return mod ? `${mod} ${cls}` : cls;
}

export function installTouchLog(win: Window): void {
  if (!/touchlog/.test(win.location.hash)) return;
  log = new TouchLog(28);
  const doc = win.document;
  panel = doc.createElement("pre");
  panel.className = "touchlog";
  doc.body.append(panel);
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"]) {
    win.addEventListener(type, (e) => {
      const ev = e as PointerEvent;
      log!.add(logLine({ type, id: ev.pointerId, primary: ev.isPrimary, kind: ev.pointerType, where: whereOf(ev.target), pinching: gesture.pinching }), ev.pointerId, type === "pointermove");
      show();
    }, { capture: true, passive: true });
  }
  // the touch events too: they list the fingers still on the screen (with three fingers iPadOS stops sending pointer events for some of them)
  // (the moves: a line when the number on the screen changes)
  let shownOn = -1;
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    win.addEventListener(type, (e) => {
      const ev = e as TouchEvent;
      const on = ev.touches.length;
      if (type === "touchmove" && on === shownOn) return;
      shownOn = on;
      log!.add(`${type.padEnd(11)} ${ev.changedTouches.length} changed · ${on} on the screen`, null, false);
      show();
    }, { capture: true, passive: true });
  }
}
