// scale: the keys. The keys are the piano keys of the strip (the widget of the Scale from the start: a vertical keyboard, the highest key on top, the black keys across the white ones), with the
// weight field beside each one. A press plays the key while it is held; Shift, or latch in the menu (for a finger), latches it (it stays down until it is latched off); a press on a latched key lets it go.
// The name of the lowest key (C4) is a handle: drag it up and down for the octave. Page up and Page down over the keys do the same. The menu (right mouse button) switches the weights on and off. (Web code.)

import { keyboardOf } from "../../web/keyboard.ts";
import { keyFace, showKeyFace } from "../../web/widgets/key.ts";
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
  const now = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? cur;

  const octaveBy = (by: number): void => {
    const was = scaleOctave(now());
    const next = Math.max(-1, Math.min(8, was + by));
    if (next !== was) host.apply(setKnob(host.chain(), m.id, "octave", next), "");
  };

  // the key is the module's, the same element in every drawing of the Track: a finger's events go to the element it went down on (src/web/keyboard.ts)
  const view = {
    id: it.key!, on: down, latched, black: !!it.black, extend: it.extend,
    label: pc === 0 ? noteName(12 * (octave + 1)) : undefined,
    title: pc === 0 ? "a press plays the key, Shift latches it (latch in the menu: a press toggles it); the name drags the octave (Page up and down over the keys too)" : "a press plays the key, Shift latches it",
    data: { m: mi },
  };
  const board = keyboardOf(`${host.trackId()}/${m.id}/${it.key}`, () => keyFace(view));
  const el = board.el;
  showKeyFace(el, view);
  const lit = (): void => {
    el.classList.toggle("on", ownDown(cur, pc) || (incomingOf.get(m.id)?.has(pc) ?? false));
  };
  board.view = {
    // the whole key is the key (a finger that slides off keeps it until it lifts)
    hit: () => ({ pos: pc, note: pc, vel: SCALE_VELOCITY }),
    // with Shift or the latch on in the menu a press toggles the key; a press on a latched key lets it go
    latchPress: (_k, shift) => {
      const isLatched = (now().tables?.latched?.[pc] ?? 0) > 0;
      if (!shift && !isLatched && (now().choices?.find((x) => x.id === "latch")?.value ?? 0) !== 1) return false;
      host.apply(setScaleKey(host.chain(), m.id, "latched", pc, isLatched ? 0 : SCALE_VELOCITY), "");
      return true;
    },
    apply: (changes) => {
      for (const [note, vel] of changes) {
        const next = setScaleKey(host.chain(), m.id, "held", note, vel);
        host.setSilently(next);
        cur = next.modules.find((x) => x.id === m.id) ?? cur;
      }
      lit();
    },
    menu: () => {
      const where = `.mod[data-id="${m.id}"] .w-cell.key[data-key="${it.key}"]`;
      host.menu(mi, "scale", where, scaleMenu(host, now()));
    },
    // the octave: Page up / Page down while the pointer is over the keys
    hover: () => {
      hovered = octaveBy;
    },
    leave: () => {
      hovered = null;
    },
    // the name of the lowest key: a drag up and down is the octave
    ...(pc === 0 ? {
      label: (ev: PointerEvent) => {
        ev.stopPropagation();
        ev.preventDefault();
        const y0 = ev.clientY;
        const start = scaleOctave(now());
        const move = (e: PointerEvent): void => {
          const want = Math.max(-1, Math.min(8, start + Math.round((y0 - e.clientY) / OCTAVE_PX)));
          if (want !== scaleOctave(now())) host.apply(setKnob(host.chain(), m.id, "octave", want), "");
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
    } : {}),
  };
  const els = keyEls.get(m.id) ?? new Map<number, HTMLElement>();
  els.set(pc, el);
  keyEls.set(m.id, els);
  return el;
}
