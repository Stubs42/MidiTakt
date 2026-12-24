// crossfader: the slim module: the button of the scene B on top, a vertical fader under it (the top is the end B, the bottom is A), the button of the scene A at the bottom. One display fills the module.
//
// - The fader: a drag sets `position` (with a cable the bar only shows where it is). The rail is a gradient from the colour of A to the colour of B, and a line across the grip has the colour of where it is between them.
// - A scene button shows the number of its scene in the colour of the scene. A drag on it up and down steps the number (one step is a few pixels), a click opens the list of scenes (colour, number, name), the right mouse
//   button opens the menu of the knob (connect it: the number on the cable is the scene number, and the button shows it and cannot be dragged).
// A drag is one step of the undo history. A drag goes on when the Track is drawn again under it (the morph writes the knobs of the scenes, which draws the Track): it listens on the page, not on the widget. (Web code.)

import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { colourOf, setKnob } from "../../ui/chain.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import type { CrossfaderViewState } from "./live.ts";

/** Pixels of dragging for one step of a scene number. */
const STEP_PX = 10;
let counter = 0;

const knobOf = (m: Module, id: string) => m.knobs.find((k) => k.id === id);

export function crossfaderDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(2 * unit.w, 6 * unit.h, "display crossfader", { display: id, m: mi });
  const uid = `cf${++counter}`;
  let cur = m;
  let live: CrossfaderViewState | null = null;

  const connected = (knob: string): boolean => (knobOf(cur, knob)?.conn ?? "none") !== "none";
  /** The number of the scene at an end: the one on the cable (live), else the knob. */
  const sceneAt = (which: "a" | "b"): number => Math.max(1, Math.round(connected(which) && live ? live[which] : knobOf(cur, which)?.value ?? 1));
  const sceneInfo = (n: number): { name: string; hue?: number; empty?: boolean } | undefined => host.scenes()[Math.min(n, host.scenes().length) - 1];
  const hueOf = (n: number): number | undefined => (n <= host.scenes().length ? sceneInfo(n)?.hue : undefined);

  const button = (which: "a" | "b"): HTMLButtonElement => h("button", { class: `cf-btn cf-${which}`, attrs: { "data-cf": `${uid}${which}` } }) as HTMLButtonElement;
  const btnA = button("a");
  const btnB = button("b");
  const cv = h("canvas", { class: "hd-tape cf-fader" });
  // the frame of the fader has the width of the buttons and the colour of the place between the two scenes
  // (the thin grey line across its middle is the switch point: the choices jump from the value of A to that of B there; it goes from border to border and lies behind the grip)
  const frame = h("div", { class: "cf-frame" }, h("div", { class: "cf-mid" }), cv);
  c.area.append(h("div", { class: "cf-col" }, btnB, frame, btnA));

  /** The face of a scene button: the number and the name of the scene, in its colour (the name in the tooltip too). */
  const face = (which: "a" | "b"): void => {
    const b = which === "a" ? btnA : btnB;
    const n = sceneAt(which);
    const there = n <= host.scenes().length;
    const hue = hueOf(n);
    // the number and the name of the scene (a button that a cable drives is in the colour of its source)
    const src = connected(which) ? host.knobColour(mi, which) : null;
    b.replaceChildren(String(n), ...(there ? [h("span", { class: "cf-name", text: sceneInfo(n)?.name ?? "" })] : []));
    if (src) b.style.setProperty("--src", src);
    else b.style.removeProperty("--src");
    b.classList.toggle("none", !there);
    b.classList.toggle("locked", connected(which));
    b.classList.toggle("coloured", hue !== undefined && there);
    // a scene with no widget in it: no background (its colour stays on the border)
    b.classList.toggle("empty", there && !!sceneInfo(n)?.empty);
    if (hue !== undefined && there) b.style.setProperty("--sc", colourOf(hue));
    else b.style.removeProperty("--sc");
    const end = which === "a" ? "A (the bottom of the fader)" : "B (the top of the fader)";
    const name = there ? sceneInfo(n)?.name ?? "" : "there is no such scene";
    b.title = connected(which) ? `scene ${end}: ${n} ${name} (from the cable; right mouse button: the menu of the knob)` : `scene ${end}: ${n} ${name}\ndrag up and down to change it, click for the list of scenes, right mouse button to connect it`;
  };

  /** The position the fader shows: the one that is live (with a cable), else the knob. */
  const shown = (): number => Math.max(0, Math.min(1, (live ? live.position : knobOf(cur, "position")?.value ?? 0) / 16383));
  const PAD = 12;

  const paint = (): void => {
    const w = cv.clientWidth;
    const hh = cv.clientHeight;
    if (w < 2 || hh < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(hh * dpr);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    const neutral = "#8a8a92";
    const ha = hueOf(sceneAt("a"));
    const hb = hueOf(sceneAt("b"));
    const ca = ha === undefined ? neutral : colourOf(ha);
    const cb = hb === undefined ? neutral : colourOf(hb);
    const p = shown();
    const top = PAD;
    const span = hh - 2 * PAD;
    const y = top + span * (1 - p);
    const x = w / 2;
    // the rail: dark, with a faint gradient from the colour of A (bottom) to the colour of B (top)
    ctx.fillStyle = "#26262a";
    ctx.fillRect(x - 3, top, 6, span);
    const g = ctx.createLinearGradient(0, top + span, 0, top);
    g.addColorStop(0, ca);
    g.addColorStop(1, cb);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = g;
    ctx.fillRect(x - 3, top, 6, span);
    ctx.globalAlpha = 1;
    // the grip, and across it a line in the colour of the place between the two scenes
    const gw = Math.max(12, w - 6);
    const gh = 16;
    ctx.fillStyle = "#3a3a40";
    ctx.strokeStyle = "#101014";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - gw / 2, y - gh / 2, gw, gh, 3);
    ctx.fill();
    ctx.stroke();
    const blend = `color-mix(in srgb, ${cb} ${Math.round(p * 100)}%, ${ca})`;
    ctx.fillStyle = blend;
    ctx.fillRect(x - gw / 2 + 3, y - 1.5, gw - 6, 3);
    frame.style.borderColor = ha === undefined && hb === undefined ? "" : blend;
  };

  const refresh = (): void => {
    face("a");
    face("b");
    paint();
    cv.style.cursor = connected("position") ? "default" : "ns-resize";
    cv.title = connected("position") ? "the position comes from the cable (right mouse button: the menu of the knob)" : "drag to morph between the scene A (bottom) and the scene B (top); right mouse button to connect it";
  };

  // --- the fader ---
  cv.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    host.knobMenu(mi, "position");
  });
  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || connected("position")) return;
    // the fader is the display's: the Track does not pan under it
    ev.stopPropagation();
    ev.preventDefault();
    const r = cv.getBoundingClientRect();
    const at = (clientY: number): number => Math.max(0, Math.min(16383, Math.round((1 - (clientY - r.top - PAD) / Math.max(1, r.height - 2 * PAD)) * 16383)));
    let last = at(ev.clientY);
    const set = (v: number, final: boolean): void => {
      const next = setKnob(host.chain(), m.id, "position", v);
      if (final) host.apply(next, "");
      else host.setSilently(next);
    };
    set(last, false);
    const move = (e: PointerEvent): void => {
      last = at(e.clientY);
      set(last, false);
      cur = host.chain().modules.find((x) => x.id === m.id) ?? cur;
      paint();
    };
    const up = (): void => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      set(last, true);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });

  // --- the scene buttons ---
  const wire = (which: "a" | "b"): void => {
    const b = which === "a" ? btnA : btnB;
    b.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      host.knobMenu(mi, which);
    });
    b.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      if (connected(which)) return;
      ev.preventDefault();
      const count = Math.max(1, host.scenes().length);
      const y0 = ev.clientY;
      const v0 = sceneAt(which);
      let last = v0;
      let moved = false;
      const set = (v: number, final: boolean): void => {
        const next = setKnob(host.chain(), m.id, which, v);
        if (final) host.apply(next, "");
        else host.setSilently(next);
      };
      const move = (e: PointerEvent): void => {
        const dy = y0 - e.clientY;
        if (!moved && Math.abs(dy) < 4) return;
        moved = true;
        const v = Math.max(1, Math.min(count, v0 + Math.round(dy / STEP_PX)));
        if (v === last) return;
        last = v;
        set(v, false);
        cur = host.chain().modules.find((x) => x.id === m.id) ?? cur;
        face(which);
        paint();
      };
      const up = (): void => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        if (moved) {
          set(last, true);
          return;
        }
        // a click: the list of scenes
        const list = host.scenes();
        host.menu(mi, `scene ${which.toUpperCase()}`, `[data-cf="${uid}${which}"]`, list.length === 0
          ? [{ label: "no scene yet", key: "no scene yet", enabled: false, run: () => undefined }]
          : list.map((s, i) => ({
            label: `${i + 1}  ${s.name}`, key: "scene", series: true,
            ...(s.hue !== undefined ? { colour: colourOf(s.hue) } : {}),
            run: () => host.apply(setKnob(host.chain(), m.id, which, i + 1), `scene ${which.toUpperCase()}: ${s.name}`),
          })));
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
  };
  wire("a");
  wire("b");

  let seen = "";
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(paint).observe(cv);
  face("a");
  face("b");
  queueMicrotask(refresh);
  return {
    el: c.el,
    set: () => undefined,
    crossfader: (st: CrossfaderViewState) => {
      live = st;
      // the faces and the fader follow the position, the numbers on the cables and the scenes (their colours, names and count) as they are now
      const sig = [st.position, st.a, st.b, host.scenes().map((s) => `${s.name}|${s.hue ?? ""}`).join(";")].join("/");
      if (sig === seen) return;
      seen = sig;
      refresh();
    },
  };
}

export function crossfaderActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as CrossfaderViewState | undefined;
  if (!st) return;
  for (const d of displays) d.crossfader?.(st);
}

/** The menu of the module: write the morph now, so that every widget it reaches has the value it writes (after some were turned by hand). */
export const crossfaderMenu = (host: RowHost, _mi: number, m: Module): PopupItem[] => [
  { label: "write the morph now", key: "write the morph now", enabled: host.scenes().length > 0, run: () => {
    host.closePopup();
    host.sceneEditor()?.writeMorph(host.trackId(), m.id);
  } },
];
