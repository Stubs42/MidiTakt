// Probes: a look at what an input gets, live. Hover over a connected input and a small window shows what it is connected to and the values of its voices (14 bit, 7 bit, note), line by line;
// "watch values" in the menu of the input keeps one open (with a cross to close it, movable by its header); several can be open at once. Shift (or a click in the window) freezes the numbers to read them. Web code.

import { colourOf, describe, liveSlot, providerHue, resolve, slotType } from "../ui/chain.ts";
import type { Chain } from "../ui/chain.ts";
import type { LiveContext } from "../platform/live.ts";
import { noteOf, to7 } from "../platform/signal.ts";
import { noteName } from "../ui/edit.ts";
import { h } from "./dom.ts";

/** The most voices (lines) a window shows; the rest is counted. */
export const PROBE_LINES = 16;

interface Probe {
  el: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
  moduleId: string;
  slot: string;
  pinned: boolean;
  frozen: boolean;
  placed: boolean;
  /** the line from a window that stays to the circle of its input */
  line: SVGLineElement | null;
}

// Shift anywhere freezes the numbers (one listener for the page)
let shift = false;
let listening = false;
function listen(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const set = (ev: KeyboardEvent): void => {
    shift = ev.shiftKey;
  };
  window.addEventListener("keydown", set);
  window.addEventListener("keyup", set);
  window.addEventListener("blur", () => {
    shift = false;
  });
}

/** The lines of a window for a signal: a header and a line per voice (at most PROBE_LINES, then the number that is left). */
export function probeLines(signal: readonly number[] | null): string[] {
  if (signal === null) return ["not connected"];
  if (signal.length === 0) return ["no values"];
  const lines = ["    14 bit  7 bit  note"];
  signal.slice(0, PROBE_LINES).forEach((v, i) => {
    const n = noteOf(v);
    lines.push(`${String(i + 1).padStart(2)}  ${String(Math.round(v)).padStart(6)}  ${String(to7(v)).padStart(5)}  ${noteName(n).padEnd(4)}`);
  });
  if (signal.length > PROBE_LINES) lines.push(`… ${signal.length - PROBE_LINES} more`);
  return lines;
}

export interface Probes {
  /** the pointer is on an input: a window follows it until `unhover` */
  hover(anchor: Element, moduleId: string, slot: string): void;
  unhover(): void;
  /** keep a window open for an input (next to its socket when it is found) */
  pin(moduleId: string, slot: string, anchor: Element | null): void;
  /** the numbers of every open window, from the live state (the page does it every step of the timer); the state is only asked for when a window is open */
  update(ctx: () => LiveContext): void;
  /** close them all (the strip goes) */
  clear(): void;
}

export function createProbes(chain: () => Chain, root: ParentNode = document): Probes {
  const all = new Set<Probe>();
  let hovering: Probe | null = null;

  let lines: SVGSVGElement | null = null;
  const close = (p: Probe): void => {
    p.line?.remove();
    p.el.remove();
    all.delete(p);
    if (hovering === p) hovering = null;
  };

  const place = (p: Probe, anchor: Element | null, n: number): void => {
    const r = anchor?.getBoundingClientRect();
    const x = r ? r.left : 40 + n * 16;
    const y = r ? r.bottom + 6 : 80 + n * 16;
    p.el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - 240))}px`;
    p.el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - 60))}px`;
  };

  /** the line from the nearest point of the window to the middle of the circle of its input; none while the input is not on the page (collapsed) */
  const link = (p: Probe): void => {
    if (!p.pinned) return;
    // in this strip only: another track may have a module of the same id
    const sock = root.querySelector(`.mod[data-id="${p.moduleId}"] .sock[data-slot="${p.slot}"]`);
    const r = (sock?.querySelector("circle") ?? sock)?.getBoundingClientRect();
    if (!r || r.width === 0) {
      if (p.line) p.line.style.display = "none";
      return;
    }
    if (!lines) {
      lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      lines.setAttribute("class", "probe-lines");
      document.body.append(lines);
    }
    if (!p.line) {
      p.line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      lines.append(p.line);
    }
    const w = p.el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    p.line.style.display = "";
    p.line.setAttribute("x1", String(Math.max(w.left, Math.min(w.right, cx))));
    p.line.setAttribute("y1", String(Math.max(w.top, Math.min(w.bottom, cy))));
    p.line.setAttribute("x2", String(cx));
    p.line.setAttribute("y2", String(cy));
    p.line.style.stroke = p.el.style.getPropertyValue("--probe") || "currentColor";
  };

  const make = (moduleId: string, slot: string, pinned: boolean, anchor: Element | null): Probe => {
    listen();
    const title = h("div", { class: "probe-title" });
    const body = h("pre", { class: "probe-body" });
    const el = h("div", { class: `probe${pinned ? " pinned" : ""}` }, h("div", { class: "probe-head" }, title), body);
    const p: Probe = { el, title, body, moduleId, slot, pinned, frozen: false, placed: false, line: null };
    document.body.append(el);
    place(p, anchor, all.size);
    all.add(p);
    if (pinned) pinUp(p);
    return p;
  };

  /** the parts of a window that stays: a cross, the header drags it, a click on the numbers freezes them */
  const pinUp = (p: Probe): void => {
    p.pinned = true;
    p.el.classList.add("pinned");
    const head = p.el.firstElementChild as HTMLElement;
    const x = h("button", { class: "probe-x", title: "close" }, "×");
    x.addEventListener("click", () => close(p));
    head.append(x);
    head.addEventListener("pointerdown", (ev) => {
      if ((ev.target as Element).closest(".probe-x")) return;
      const r = p.el.getBoundingClientRect();
      const dx = ev.clientX - r.left;
      const dy = ev.clientY - r.top;
      head.setPointerCapture(ev.pointerId);
      const move = (e: PointerEvent): void => {
        p.el.style.left = `${e.clientX - dx}px`;
        p.el.style.top = `${e.clientY - dy}px`;
        link(p);
      };
      const stop = (): void => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", stop);
        head.removeEventListener("pointercancel", stop);
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", stop);
      head.addEventListener("pointercancel", stop);
      ev.preventDefault();
    });
    p.body.addEventListener("click", () => {
      p.frozen = !p.frozen;
      p.el.classList.toggle("probe-frozen", p.frozen);
    });
  };

  const find = (moduleId: string, slot: string, pinned: boolean): Probe | undefined => [...all].find((p) => p.moduleId === moduleId && p.slot === slot && p.pinned === pinned);

  return {
    hover: (anchor, moduleId, slot) => {
      if (hovering) close(hovering);
      if (find(moduleId, slot, true)) return;
      hovering = make(moduleId, slot, false, anchor);
    },
    unhover: () => {
      if (hovering) close(hovering);
    },
    pin: (moduleId, slot, anchor) => {
      if (find(moduleId, slot, true)) return;
      if (hovering && hovering.moduleId === moduleId && hovering.slot === slot) {
        // the window that follows the pointer stays
        pinUp(hovering);
        hovering = null;
        return;
      }
      make(moduleId, slot, true, anchor);
    },
    update: (getCtx) => {
      if (all.size === 0) return;
      const ctx = getCtx();
      const c = chain();
      for (const p of [...all]) {
        const mi = c.modules.findIndex((m) => m.id === p.moduleId);
        const s = mi < 0 ? undefined : c.modules[mi].inputs.find((x) => x.name === p.slot);
        if (mi < 0 || !s) {
          close(p);
          continue;
        }
        const frozen = shift || p.frozen;
        p.el.classList.toggle("probe-frozen", frozen);
        const prov = resolve(c, mi, s.name, s.conn);
        // the frame and the line wear the colour of the input's provider
        const hue = providerHue(c, prov);
        if (hue === null) p.el.style.removeProperty("--probe");
        else p.el.style.setProperty("--probe", colourOf(hue));
        link(p);
        if (frozen && p.placed) continue;
        p.title.textContent = `${c.modules[mi].title} › ${s.name}  ←  ${describe(c, prov)}${s.conn === "auto" ? " (auto)" : s.conn === "none" ? "" : " (pinned)"}  (${slotType(c, mi, s)})`;
        p.body.textContent = probeLines(prov ? liveSlot(c, mi, s.name, ctx) : null).join("\n");
        p.placed = true;
      }
    },
    clear: () => {
      for (const p of [...all]) close(p);
      lines?.remove();
      lines = null;
    },
  };
}
