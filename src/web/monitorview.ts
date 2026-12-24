// The MIDI monitor panel: a list under the strips with the time of each message, the time since the one before (of the messages shown),
// the direction, the port and what it is; the notes about the chord of a Scale Track are marked. Pause, clear, show the clock.

import { storageKey } from "../brand.ts";
import { MidiMonitor, ms } from "../platform/monitor.ts";
import type { MonitorEntry } from "../platform/monitor.ts";
import { h } from "./dom.ts";

export interface MonitorView {
  el: HTMLElement;
  /** open or close the panel */
  toggle(): boolean;
  isOpen(): boolean;
  /** something was recorded: show it (batched) */
  changed(): void;
}

export function createMonitorView(monitor: MidiMonitor): MonitorView {
  let open = false;
  let paused = false;
  let showClock = false;
  /** the notes about the chord of a Scale Track (the chord lines and "chord 12 ms earlier" on a note): off to begin with */
  let showChords = false;
  let zero: number | null = null;
  let drawn = 0;
  let lastShown: MonitorEntry | null = null;
  const list = h("div", { class: "mlist" });
  // the separator at the top edge: drag it to make the list taller or shorter (the height is remembered)
  const split = h("div", { class: "monsplit", title: "drag to change the height of the monitor" });
  const count = h("span", { class: "mcount" });
  const pause = h("button", { text: "Pause", title: "stop adding lines (the messages are still recorded)", on: { click: () => { paused = !paused; pause.textContent = paused ? "Resume" : "Pause"; if (!paused) changed(); } } });
  const clear = h("button", { text: "Clear", title: "empty the list and start the time at 0", on: { click: () => { monitor.clear(); zero = null; redraw(); } } });
  const clock = h("input", { attrs: { type: "checkbox" }, on: { change: () => { showClock = (clock as HTMLInputElement).checked; redraw(); } } });
  const chords = h("input", { attrs: { type: "checkbox" }, on: { change: () => { showChords = (chords as HTMLInputElement).checked; redraw(); } } });
  const el = h("section", { class: "monitor", attrs: { hidden: "" } },
    split,
    h("div", { class: "monhead" }, h("strong", { text: "MIDI monitor" }), pause, clear, h("label", {}, clock, " clock"), h("label", { title: "the lines about the chord of a Scale Track, and how long before a note the chord came in" }, chords, " chords"), count,
      h("span", { class: "mhint", text: "time · since the line before · ← in, → out · port · message" })),
    list);

  try {
    const saved = Number(localStorage.getItem(storageKey("monitorHeight")));
    if (saved >= 90) el.style.height = `${saved}px`;
  } catch {
    /* no storage: the default height */
  }
  split.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    ev.preventDefault();
    const y0 = ev.clientY;
    const h0 = el.getBoundingClientRect().height;
    const move = (e: PointerEvent) => {
      // up makes it taller: not lower than a few lines, not higher than the page leaves room for the header and a strip
      const max = Math.max(120, window.innerHeight - 200);
      el.style.height = `${Math.round(Math.max(90, Math.min(max, h0 + (y0 - e.clientY))))}px`;
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      try {
        localStorage.setItem(storageKey("monitorHeight"), String(Math.round(el.getBoundingClientRect().height)));
      } catch {
        /* nothing to remember it in */
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });

  const visible = (e: MonitorEntry): boolean => (showClock || e.kind !== "clock") && (showChords || e.kind !== "chord");

  const row = (e: MonitorEntry): HTMLElement => {
    if (zero === null) zero = e.t;
    const delta = lastShown ? e.t - lastShown.t : 0;
    lastShown = e;
    return h("div", { class: `mrow dir-${e.dir} kind-${e.kind}${showChords && e.info ? " noted" : ""}${showChords && e.info.includes("BEFORE") ? " late" : ""}` },
      h("span", { class: "mt", text: ((e.t - zero) / 1000).toFixed(3) }),
      h("span", { class: "md", text: lastShown && delta > 0 ? `+${ms(delta)}` : "" }),
      h("span", { class: "mdir", text: e.dir === "in" ? "←" : e.dir === "out" ? "→" : "•" }),
      h("span", { class: "mport", text: e.port }),
      h("span", { class: "mtext", text: e.text }),
      h("span", { class: "minfo", text: showChords ? e.info : "" }));
  };

  /** the whole list again (the filter changed, or the list was cleared) */
  function redraw(): void {
    list.replaceChildren();
    lastShown = null;
    drawn = 0;
    fill();
  }

  function fill(): void {
    const stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
    const add = monitor.entries.filter((e) => e.id > drawn && visible(e));
    if (monitor.entries.length > 0) drawn = monitor.entries[monitor.entries.length - 1].id;
    for (const e of add) list.append(row(e));
    // a long list is cut at the top
    while (list.childElementCount > 500) list.firstElementChild?.remove();
    count.textContent = `${monitor.entries.length} recorded`;
    if (stick) list.scrollTop = list.scrollHeight;
  }

  let scheduled = false;
  function changed(): void {
    if (!open || paused || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      fill();
    });
  }

  return {
    el,
    toggle: () => {
      open = !open;
      el.toggleAttribute("hidden", !open);
      // a remembered height that the page has no room for any more (a smaller window) is cut
      if (open && el.style.height) el.style.height = `${Math.min(parseFloat(el.style.height), Math.max(120, window.innerHeight - 200))}px`;
      if (open) redraw();
      return open;
    },
    isOpen: () => open,
    changed,
  };
}
