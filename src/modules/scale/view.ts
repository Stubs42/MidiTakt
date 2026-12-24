// scale: the keys. The keys are the piano keys of the strip (the widget of the Scale from the start: a vertical keyboard, the highest key on top, the black keys across the white ones), with the
// weight field beside each one. A press plays the key while it is held; Shift, or latch in the menu (for a finger), latches it (it stays down until it is latched off); a press on a latched key lets it go.
// The name of the lowest key (C4) is a handle: drag it up and down for the octave. Page up and Page down over the keys do the same. The menu (right mouse button) switches the weights on and off. (Web code.)

import { onLetGo } from "../../web/keyholds.ts";
import { keyWidget } from "../../web/widgets/key.ts";
import { noteName } from "../../ui/edit.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { LayoutItem, Module } from "../types.ts";
import { scaleLayout } from "./definition.ts";
import type { NotesInView } from "../notesin.ts";
import { SCALE_VELOCITY, clearScaleLatched, scaleMono, scaleOctave, setScaleKey, setScaleMono } from "./ops.ts";

const weightsOn = (m: Module): boolean => (m.choices?.find((x) => x.id === "weights")?.value ?? 0) === 1;

/** The layout of the module now: the weights are fields beside the keys while they are on. */
export const scaleViewLayout = (m: Module): LayoutItem[] => scaleLayout(weightsOn(m));

/** The keys of each Scale on the page (module id → its key elements by pitch class) and the keys the notes that come in hold down: lit as keys played. */
const keyEls = new Map<string, Map<number, HTMLElement>>();
const incomingOf = new Map<string, ReadonlySet<number>>();
const ownDown = (m: Module | undefined, pc: number): boolean => !!m && ((m.tables?.latched?.[pc] ?? 0) > 0 || (m.tables?.held?.[pc] ?? 0) > 0);

/** What the live path says: the keys that the notes on the inputs hold down light (and go dark when they let go, unless the key is down on the screen). */
export function scaleActivity(state: unknown, _displays: unknown, host: RowHost, id: string): void {
  const st = state as NotesInView | undefined;
  if (!st || !Array.isArray(st.incoming)) return;
  const was = incomingOf.get(id);
  if (was && was.size === st.incoming.length && st.incoming.every((pc) => was.has(pc))) return;
  const now = new Set(st.incoming);
  incomingOf.set(id, now);
  const m = host.chain().modules.find((x) => x.id === id);
  for (const [pc, el] of keyEls.get(id) ?? []) if (el.isConnected) el.classList.toggle("on", ownDown(m, pc) || now.has(pc));
}

/** How far (px) a drag on the name of the lowest key goes for one octave. */
const OCTAVE_PX = 14;

// the keys under the pointer take Page up and Page down (one listener for the page, put on when the module is loaded: before the page's own Page up and Page down, which scroll by a Track)
let hovered: ((by: number) => void) | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (ev) => {
    if (!hovered || (ev.key !== "PageUp" && ev.key !== "PageDown") || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if ((ev.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    hovered(ev.key === "PageUp" ? 1 : -1);
  }, true);
}

/** The menu entries of the module: the weights on and off, and the latched keys let go. They are in the menu of a key, of a weight field and of the module. */
export function scaleMenu(host: RowHost, m: Module): PopupItem[] {
  const now = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  const on = weightsOn(now());
  const latch = (now().choices?.find((x) => x.id === "latch")?.value ?? 0) === 1;
  const mono = scaleMono(now());
  return [
    { label: "weights", key: "weights", value: on ? "on" : "off", enabled: true, run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "weights", on ? 0 : 1), "");
    } },
    { label: "latch", key: "latch", value: latch ? "on" : "off", title: "on: a press toggles a key", enabled: true, run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "latch", latch ? 0 : 1), "");
    } },
    { label: "monophonic", key: "monophonic", value: mono ? "on" : "off", title: "on: only one key is latched at a time", enabled: true, run: () => {
      host.closePopup();
      host.apply(setScaleMono(host.chain(), m.id, !mono), "");
    } },
    { label: "let go of all latched keys", key: "let go of all latched keys", enabled: (now().tables?.latched ?? []).some((v) => v > 0), run: () => {
      host.closePopup();
      host.apply(clearScaleLatched(host.chain(), m.id), "");
    } },
  ];
}

/** The key that a layout item names (`k0` .. `k11`). */
export function scaleKeyEl(mi: number, m: Module, it: LayoutItem, host: RowHost): HTMLElement | null {
  const pc = Number((it.key ?? "").slice(1));
  if (!Number.isInteger(pc) || pc < 0 || pc > 11) return null;
  const latched = (m.tables?.latched?.[pc] ?? 0) > 0;
  const down = latched || (m.tables?.held?.[pc] ?? 0) > 0 || (incomingOf.get(m.id)?.has(pc) ?? false);
  const octave = scaleOctave(m);
  let cur = m;

  const octaveBy = (by: number): void => {
    const now = scaleOctave(host.chain().modules.find((x) => x.id === m.id) ?? cur);
    const next = Math.max(-1, Math.min(8, now + by));
    if (next !== now) host.apply(setKnob(host.chain(), m.id, "octave", next), "");
  };

  let holding = false;
  const letGo = (): void => {
    if (!holding) return;
    holding = false;
    const next = setScaleKey(host.chain(), m.id, "held", pc, 0);
    host.setSilently(next);
    cur = next.modules.find((x) => x.id === m.id) ?? cur;
    widget.el.classList.toggle("on", (cur.tables?.latched?.[pc] ?? 0) > 0 || (incomingOf.get(m.id)?.has(pc) ?? false));
  };
  const widget = keyWidget(
    {
      id: it.key!, on: down, latched, black: !!it.black, extend: it.extend,
      label: pc === 0 ? noteName(12 * (octave + 1)) : undefined,
      title: pc === 0 ? "a press plays the key, Shift latches it (latch in the menu: a press toggles it); the name drags the octave (Page up and down over the keys too)" : "a press plays the key, Shift latches it",
      data: { m: mi },
    },
    {
      press: () => undefined,
      down: (ev) => {
        // the keys are the module's: the Track does not pan under them
        ev.stopPropagation();
        ev.preventDefault();
        const now = host.chain().modules.find((x) => x.id === m.id) ?? cur;
        const isLatched = (now.tables?.latched?.[pc] ?? 0) > 0;
        // with the latch on in the menu a plain press toggles the key, as Shift does
        if (ev.shiftKey || (now.choices?.find((x) => x.id === "latch")?.value ?? 0) === 1) {
          host.apply(setScaleKey(host.chain(), m.id, "latched", pc, isLatched ? 0 : SCALE_VELOCITY), "");
          return;
        }
        // a press on a latched key lets it go
        if (isLatched) {
          host.apply(setScaleKey(host.chain(), m.id, "latched", pc, 0), "");
          return;
        }
        // only the mouse and a pen are captured: a finger stays with what it touched anyway, and Safari on the iPad let a new finger's capture knock out an earlier
        // finger's (lostpointercapture in the touch log), whose events then went missing — its key hung
        if (ev.pointerType !== "touch") try {
          widget.el.setPointerCapture(ev.pointerId);
        } catch {
          // a pointer that is not active (a test): the key is played without the capture
        }
        holding = true;
        const put = (vel: number): void => {
          const next = setScaleKey(host.chain(), m.id, "held", pc, vel);
          host.setSilently(next);
          cur = next.modules.find((x) => x.id === m.id) ?? cur;
          widget.el.classList.toggle("on", vel > 0);
        };
        put(SCALE_VELOCITY);
      },
      up: () => letGo(),
      // the name of the lowest key: a drag up and down is the octave
      label: (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const y0 = ev.clientY;
        const start = scaleOctave(host.chain().modules.find((x) => x.id === m.id) ?? cur);
        const move = (e: PointerEvent): void => {
          const want = Math.max(-1, Math.min(8, start + Math.round((y0 - e.clientY) / OCTAVE_PX)));
          const now = scaleOctave(host.chain().modules.find((x) => x.id === m.id) ?? cur);
          if (want !== now) host.apply(setKnob(host.chain(), m.id, "octave", want), "");
        };
        const end = (): void => {
          document.removeEventListener("pointermove", move);
          document.removeEventListener("pointerup", end);
          document.removeEventListener("pointercancel", end);
        };
        document.addEventListener("pointermove", move);
        document.addEventListener("pointerup", end);
        document.addEventListener("pointercancel", end);
      },
      open: () => {
        // (a finger held on a key on a touch screen opens the menu by itself: not while the key is played)
        if (holding) return;
        const where = `.mod[data-id="${m.id}"] .w-cell.key[data-key="${it.key}"]`;
        host.menu(mi, "scale", where, scaleMenu(host, host.chain().modules.find((x) => x.id === m.id) ?? cur));
      },
    },
  );
  // (the element of this key replaces the one drawn before: one for each key, so nothing piles up)
  const els = keyEls.get(m.id) ?? new Map<number, HTMLElement>();
  els.set(pc, widget.el);
  // (Panic lets go of a key held by hand too)
  onLetGo(widget.el, letGo);
  keyEls.set(m.id, els);
  // the octave: Page up / Page down while the pointer is over the keys
  widget.el.addEventListener("pointerenter", () => {
    hovered = octaveBy;
  });
  widget.el.addEventListener("pointerleave", () => {
    hovered = null;
  });
  return widget.el;
}
