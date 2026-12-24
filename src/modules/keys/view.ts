// keys: the display: a keyboard as the player sees it, the white keys hang down from the top and the black keys are the short ones at the top. A press plays the key while it is held; with Shift the
// key is latched (it stays down until it is latched off), so a chord can be set up. With the velocity from the height (menu, right mouse button) the place on the key is the velocity: the upper end is
// soft, the lower end loud (a black key is shorter: the height is that of the key that is hit). The keys of the notes that come in are lit too. (Web code.)

import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { Fingers, onLetGo } from "../../web/fingers.ts";
import { gesture } from "../../web/gesture.ts";
import { touchNote } from "../../web/touchlog.ts";
import { noteName } from "../../ui/edit.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import type { ModuleDisplay, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { KEYS_COLS, KEYS_ROWS } from "./definition.ts";
import { clearLatched, keysDown, setKey } from "./ops.ts";
import type { NotesInView } from "../notesin.ts";


// the one tip of the page: it goes when the pointer leaves the keyboard
let tip: HTMLElement | null = null;
function hideTip(): void {
  tip?.remove();
  tip = null;
}
if (typeof document !== "undefined") {
  document.addEventListener("pointermove", (ev) => {
    if (tip && !(ev.target as HTMLElement | null)?.closest?.(".kb-keys")) hideTip();
  }, true);
  window.addEventListener("blur", hideTip);
}

/** A knob is being dragged: the keyboard follows it at once. */
export function keysPreview(m: Module, displays: ModuleDisplay[]): void {
  for (const d of displays) d.keysKnobs?.(m);
}

/** The white keys and the black keys between them: the degrees (semitones from the C) of the white keys, and which white keys have a black key to their right. */
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER = [true, true, false, true, true, true, false];
/** The height of the black keys as a part of the white keys, and their width as a part of a white key. */
const BLACK_H = 0.62;
const BLACK_W = 0.58;

/** The part of the height of a key (at the top and at the bottom) where the velocity is already the softest and the loudest: the ends can be set without aiming at the edge of the key. */
export const VELOCITY_EDGE = 0.12;

/** The velocity (1..127) at a height on a key (0: the upper end, 1: the lower end): soft in the top part, loud in the bottom part, and the way between in a line. */
export const velocityAt = (f: number): number => Math.max(1, Math.min(127, Math.round(1 + 126 * Math.max(0, Math.min(1, (f - VELOCITY_EDGE) / (1 - 2 * VELOCITY_EDGE))))));

/** A path of a key with its bottom corners round (the top stays square). */
function keyPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - k);
  ctx.arcTo(x + w, y + h, x + w - k, y + h, k);
  ctx.lineTo(x + k, y + h);
  ctx.arcTo(x, y + h, x, y + h - k, k);
  ctx.closePath();
}

/** The white keys from a C to the last note (127), and in the whole range. */
const whitesFrom = (first: number): number => {
  let n = 0;
  for (let k = first; k <= 127; k++) if (WHITE.includes(k % 12)) n++;
  return n;
};
const WHITES_ALL = whitesFrom(0);

/** The two buttons beside the octave knob: an octave up and an octave down. */
function octaveButtons(mi: number, m: Module, id: string, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(unit.w, 2 * unit.h, "display keys-oct", { display: id, m: mi });
  const step = (by: number): void => {
    const now = host.chain().modules.find((x) => x.id === m.id)?.knobs.find((k) => k.id === "octave")?.value ?? 3;
    const next = Math.max(-1, Math.min(8, Math.round(now) + by));
    if (next !== Math.round(now)) host.apply(setKnob(host.chain(), m.id, "octave", next), "");
  };
  c.area.append(h("div", { class: "kb-oct" },
    h("button", { title: "an octave up", text: "▲", on: { click: () => step(1) } }),
    h("button", { title: "an octave down", text: "▼", on: { click: () => step(-1) } })));
  return { el: c.el, set: () => undefined };
}

/** the fingers on each Keys module (Track id / module id) */
const fingersOf = new Map<string, Fingers<number>>();

export function keysDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  if (id === "octave") return octaveButtons(mi, m, id, host);
  const unit = theme.grid.unit;
  const c = cell((m.width ?? KEYS_COLS) * unit.w, KEYS_ROWS * unit.h, "display keys", { display: id, m: mi });
  const cv = h("canvas", { class: "hd-tape kb-keys", data: { taps: "plain" } });
  const anchor = h("div", { class: "fg-anchor" });
  cv.style.cursor = "crosshair";
  c.area.append(h("div", { class: "ec-frame fg-frame" }, cv, anchor));
  let cur = m;
  /** the notes that come in on the inputs: lit as keys played */
  let incoming = new Set<number>();
  let shownIn: number[] | null = null;
  const knob = (n: string): number => cur.knobs.find((k) => k.id === n)?.value ?? 0;
  const latchMode = (): boolean => (cur.choices?.find((x) => x.id === "latch")?.value ?? 0) === 1;
  const yvel = (): boolean => (cur.choices?.find((x) => x.id === "yvel")?.value ?? 0) === 1;

  /** The keys on the screen: the white keys from the C of the octave (MIDI note 12 * (octave + 1)) across the width, one to a column. A keyboard that would run past the last note (127) moves down by octaves. */
  const geo = () => {
    const width = cv.clientWidth;
    const height = cv.clientHeight;
    // a key has the same width at every width of the module (a wider module has more keys): a column wide, less what the frame takes from the display, spread over the seven keys of the narrowest module
    const cols = Math.max(KEYS_COLS, Math.floor(cur.width ?? KEYS_COLS));
    const column = (parseFloat(getComputedStyle(cv).getPropertyValue("--u")) || 8) * unit.w;
    const kw = column - Math.max(0, cols * column - width) / KEYS_COLS;
    const whites = Math.max(7, Math.min(WHITES_ALL, Math.round(width / kw)));
    let octave = Math.max(-1, Math.min(8, Math.round(knob("octave"))));
    while (octave > -1 && whitesFrom(12 * (octave + 1)) < whites) octave--;
    const first = 12 * (octave + 1);
    /** the MIDI note of the white key `w` (null: beyond the notes there are) */
    const whiteNote = (w: number): number | null => {
      const n = first + 12 * Math.floor(w / 7) + WHITE[w % 7];
      return n <= 127 ? n : null;
    };
    return { width, height, whites, kw, whiteNote };
  };

  /** The key under a place (px in the display) and the velocity that the height on that key says (1..127). */
  const hit = (px: number, py: number): { note: number; vel: number } | null => {
    const g = geo();
    if (g.width < 2 || g.height < 2) return null;
    const bh = g.height * BLACK_H;
    let note: number | null = null;
    let top = 0;
    let keyH = g.height;
    if (py < bh) {
      // a black key: it sits on the line between two white keys
      for (let w = 0; w < g.whites - 1; w++) {
        if (!BLACK_AFTER[w % 7]) continue;
        const centre = (w + 1) * g.kw;
        if (Math.abs(px - centre) <= (g.kw * BLACK_W) / 2) {
          const base = g.whiteNote(w);
          note = base === null || base + 1 > 127 ? null : base + 1;
          keyH = bh;
          break;
        }
      }
    }
    if (note === null) {
      keyH = g.height;
      note = g.whiteNote(Math.max(0, Math.min(g.whites - 1, Math.floor(px / g.kw))));
    }
    if (note === null) return null;
    const vel = yvel() ? velocityAt(Math.max(0, Math.min(1, (py - top) / keyH))) : Math.round(knob("velocity"));
    return { note, vel };
  };

  const paint = (): void => {
    const g = geo();
    if (g.width < 2 || g.height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(g.width * dpr) || cv.height !== Math.round(g.height * dpr)) {
      cv.width = Math.round(g.width * dpr);
      cv.height = Math.round(g.height * dpr);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.width, g.height);
    ctx.fillStyle = "#1b1b1d";
    ctx.fillRect(0, 0, g.width, g.height);
    const radius = Math.max(2, Math.min(7, g.kw * 0.16));
    const colour = getComputedStyle(cv).getPropertyValue("--c").trim() || "#4dff6e";
    const down = keysDown(cur);
    const latched = cur.tables?.latched ?? [];
    const lit = (n: number): "down" | "latched" | null => ((latched[n] ?? 0) > 0 ? "latched" : down.has(n) || incoming.has(n) ? "down" : null);
    const bh = g.height * BLACK_H;
    // a key that is down is filled all over with a darker colour of the module (a latched key a little stronger; a note that comes in as a key held)
    const fill = (s: "down" | "latched" | null, rest: string): string => (s ? `color-mix(in srgb, ${colour} ${s === "latched" ? 75 : 60}%, #000)` : rest);
    // the white keys
    for (let w = 0; w < g.whites; w++) {
      const n = g.whiteNote(w);
      if (n === null) break;
      const x = w * g.kw;
      const s = lit(n);
      ctx.fillStyle = fill(s, "#e9e9e6");
      keyPath(ctx, x, 0, g.kw, g.height, radius);
      ctx.fill();
      if (n % 12 === 0) {
        ctx.fillStyle = s ? "#fff" : "#555";
        ctx.font = `${Math.max(8, Math.round(g.kw * 0.4))}px sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(noteName(n), x + g.kw / 2, g.height - 4);
      }
    }
    // the gaps between the white keys
    ctx.strokeStyle = "#1b1b1d";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let w = 0; w <= g.whites; w++) {
      const lx = Math.min(g.width - 0.5, Math.round(w * g.kw) + 0.5);
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, g.height);
    }
    ctx.stroke();
    // the black keys
    for (let w = 0; w < g.whites - 1; w++) {
      if (!BLACK_AFTER[w % 7]) continue;
      const base = g.whiteNote(w);
      if (base === null || base + 1 > 127) continue;
      const s = lit(base + 1);
      const bw = g.kw * BLACK_W;
      const x = (w + 1) * g.kw - bw / 2;
      ctx.fillStyle = fill(s, "#1b1b1d");
      keyPath(ctx, x, 0, bw, bh, radius * 0.7);
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      keyPath(ctx, x + 0.5, 0.5, bw - 1, bh - 1, radius * 0.7);
      ctx.stroke();
    }
  };

  const local = (ev: MouseEvent): { x: number; y: number } => {
    const r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const put = (table: "held" | "latched", note: number, vel: number): void => {
    touchNote(`keys ${table} ${note} ${vel}`);
    const next = setKey(host.chain(), m.id, table, note, vel);
    host.setSilently(next);
    cur = next.modules.find((x) => x.id === m.id) ?? cur;
    paint();
  };

  // each pointer plays one key while it is down (moving over the keys plays them one after the other); the fingers are the module's, not this drawing's: a Track drawn
  // anew while a key is held (a short tap of a second finger on a slot) gives them to the new keyboard, which hears their lift
  const fingerKey = `${host.trackId()}/${m.id}`;
  const playing = fingersOf.get(fingerKey) ?? new Fingers<number>();
  fingersOf.set(fingerKey, playing);
  const release = (pointer: number): void => {
    const note = playing.up(pointer);
    if (note !== undefined) put("held", note, 0);
  };
  // a finger's end is heard on the whole page (wherever it comes up), and a first finger down anywhere lets go of keys whose lift was never heard; a keyboard that is
  // gone stops listening (the one drawn after it has its fingers)
  // With three fingers iPadOS stops sending pointer events for some of them, their lift included, and their own touch events too; the
  // touch events of the other fingers still list every finger on the screen: a touchstart names the fingers that came down, and a held finger missing from the list of
  // any later touch event (a move of another finger, a lift) came up.
  const PAGE_EVENTS = ["pointerdown", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "touchcancel"];
  const touchesOf = (l: TouchList): { id: number; x: number; y: number }[] => Array.from(l, (t) => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
  const onPage = (ev: Event): void => {
    if (!cv.isConnected) {
      for (const t of PAGE_EVENTS) document.removeEventListener(t, onPage, true);
      return;
    }
    if (ev.type === "touchstart") playing.touched(touchesOf((ev as TouchEvent).changedTouches));
    else if (ev.type.startsWith("touch")) {
      for (const note of playing.lifted(touchesOf((ev as TouchEvent).touches))) put("held", note, 0);
    } else if (ev.type === "pointerdown") for (const note of playing.down((ev as PointerEvent).isPrimary)) put("held", note, 0);
    else release((ev as PointerEvent).pointerId);
  };
  for (const t of PAGE_EVENTS) document.addEventListener(t, onPage, { capture: true, passive: true });
  // Panic lets go of every key held by hand, a finger the touch lost included (src/web/fingers.ts letGoAll)
  onLetGo(cv, () => {
    playing.down(true);
    const held = host.chain().modules.find((x) => x.id === m.id)?.tables?.held ?? [];
    held.forEach((v, n) => {
      if (v > 0) put("held", n, 0);
    });
  });
  // the keyboard claims its touches: with a third finger Safari on the iPad took fingers away from the page for gestures of its own (text editing), and the page heard
  // nothing more of them, not even their lift — their keys hung; the pointer events still come
  cv.addEventListener("touchstart", (ev) => ev.preventDefault(), { passive: false });
  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // the keyboard is the display's: the Track does not pan under it
    ev.stopPropagation();
    ev.preventDefault();
    // a second finger of a pinch (the first one was elsewhere) is no key (src/web/gesture.ts)
    if (gesture.pinching) return;
    const { x, y } = local(ev);
    const k = hit(x, y);
    if (!k) return;
    if (ev.shiftKey || latchMode()) {
      // a latch: the key stays down until it is latched off (this is a change of the project)
      const on = (cur.tables?.latched?.[k.note] ?? 0) > 0;
      touchNote(`keys latched ${k.note} ${on ? 0 : k.vel}`);
      host.apply(setKey(host.chain(), m.id, "latched", k.note, on ? 0 : k.vel), "");
      return;
    }
    // a press on a latched key lets it go (with the latch off too)
    if ((cur.tables?.latched?.[k.note] ?? 0) > 0) {
      host.apply(setKey(host.chain(), m.id, "latched", k.note, 0), "");
      return;
    }
    playing.set(ev.pointerId, k.note, ev.clientX, ev.clientY);
    // only the mouse and a pen are captured: a finger stays with what it touched anyway, and Safari on the iPad let a new finger's capture knock out an earlier
    // finger's (lostpointercapture in the touch log), whose events then went missing — its key hung
    if (ev.pointerType !== "touch") try {
      cv.setPointerCapture(ev.pointerId);
    } catch {
      // a pointer that is not active (a test): the key is played without the capture
    }
    put("held", k.note, k.vel);
  });
  /** the key under the pointer and the velocity it would play with */
  const showTip = (x: number, y: number, ev: PointerEvent): void => {
    const k = hit(x, y);
    if (!k) {
      hideTip();
      return;
    }
    // (the same tip as the value of a lane: the one of the page, at the pointer)
    if (!tip) {
      tip = h("div", { class: "tu-tip" });
      document.body.append(tip);
    }
    tip.textContent = `${noteName(k.note)} (${k.note}) · velocity ${k.vel}`;
    tip.style.left = `${ev.clientX + 12}px`;
    tip.style.top = `${ev.clientY - 26}px`;
  };
  cv.addEventListener("pointerleave", hideTip);
  cv.addEventListener("pointermove", (ev) => {
    const { x, y } = local(ev);
    showTip(x, y, ev);
    playing.at(ev.pointerId, ev.clientX, ev.clientY);
    const now = playing.get(ev.pointerId);
    if (now === undefined) return;
    const k = hit(x, y);
    if (!k || k.note === now) return;
    put("held", now, 0);
    playing.set(ev.pointerId, k.note, ev.clientX, ev.clientY);
    put("held", k.note, k.vel);
  });

  // the menu
  cv.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    // (a finger held on a key on a touch screen opens the menu by itself: not while a key is played)
    if (playing.size > 0) return;
    const fr = cv.parentElement!.getBoundingClientRect();
    anchor.style.left = `${ev.clientX - fr.left}px`;
    anchor.style.top = `${ev.clientY - fr.top}px`;
    const where = `.mod[data-id="${m.id}"] .fg-anchor`;
    const run = (f: () => void) => (): void => {
      host.closePopup();
      f();
    };
    host.menu(mi, "keys", where, [
      { label: "velocity from the click height", key: "velocity from the click height", value: yvel() ? "on" : "off", run: run(() => host.apply(setChoice(host.chain(), m.id, "yvel", yvel() ? 0 : 1), "")) },
      { label: "let go of all latched keys", key: "let go of all latched keys", enabled: (cur.tables?.latched ?? []).some((v) => v > 0), run: run(() => host.apply(clearLatched(host.chain(), m.id), "")) },
    ]);
  });

  if (typeof ResizeObserver !== "undefined") new ResizeObserver(paint).observe(cv);
  queueMicrotask(paint);
  return {
    el: c.el,
    set: () => undefined,
    keysKnobs: (mm) => {
      cur = mm;
      paint();
    },
    notesIn: (st) => {
      // (from a server the state is a new copy at every step of the timer: the keys are painted again only when the notes changed)
      if (shownIn && shownIn.length === st.incoming.length && st.incoming.every((n, i) => n === shownIn![i])) return;
      shownIn = [...st.incoming];
      incoming = new Set(st.incoming);
      paint();
    },
  };
}

/** What the live path says: the notes that come in light their keys. */
export function keysActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as NotesInView | undefined;
  if (st && Array.isArray(st.incoming)) for (const d of displays) d.notesIn?.(st);
}
