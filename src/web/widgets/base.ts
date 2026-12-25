// What every widget shares: the unit, and the cell with its cursor frame and drawing area
// (see theme.ts for the box model).

import { longPressed } from "../longpress.ts";
import { h } from "../dom.ts";
import { trackKeys } from "../keys.ts";
import { theme } from "./theme.ts";

/** `n` units as a CSS length that follows the strip's scale. */
export const u = (n: number): string => `calc(var(--u) * ${n})`;

/** Put the theme's frame values on the page as CSS variables; call once at start-up. */
export function applyTheme(root: HTMLElement = document.documentElement): void {
  trackKeys();
  const f = theme.frame;
  const set = (k: string, v: string) => root.style.setProperty(k, v);
  if (!root.style.getPropertyValue("--u")) set("--u", `${theme.unit}px`);
  set("--w-gap", u(theme.grid.cellGap));
  set("--w-outer", u(f.outerPadding));
  set("--w-inner", u(f.innerPadding));
  set("--w-frame-width", u(f.width));
  set("--w-frame-style", f.style);
  set("--w-frame-colour", f.colour);
  set("--w-frame-radius", u(f.radius));
  set("--w-body", u(theme.module.bodyHeight));
  set("--w-frame-bg", f.background);
  set("--w-frame-bg-idle", f.idleBackground);
}

/** The size of the drawing area, in u, of a cell of `cols` × `rows`. */
export function areaSize(cols: number, rows: number): { w: number; h: number } {
  const edge = 2 * (theme.frame.outerPadding + theme.frame.width + theme.frame.innerPadding);
  return { w: cols - edge, h: rows - edge };
}

/** The previous tap, to recognise a double tap: the strip is redrawn after the first tap, so the browser's own double click never sees two clicks on the same element. */
let lastTap: { key: string; at: number } | null = null;
export const DOUBLE_TAP_MS = 450;

/** Call on every tap with a key naming the thing tapped: true when this is the second tap on it in quick succession. */
export function doubleTap(key: string): boolean {
  const now = performance.now();
  if (lastTap && lastTap.key === key && now - lastTap.at < DOUBLE_TAP_MS) {
    lastTap = null;
    return true;
  }
  lastTap = { key, at: now };
  return false;
}

/** A drag ended: the next tap is a first tap again. */
export const forgetTap = (): void => {
  lastTap = null;
};

export interface Cell {
  /** the element the grid places */
  el: HTMLElement;
  /** where the widget draws */
  area: HTMLElement;
}

/** A widget cell of `cols` × `rows` units: outer padding, cursor frame, inner padding, drawing area. */
export function cell(cols: number, rows: number, cls: string, data: Record<string, string | number> = {}): Cell {
  const area = h("div", { class: "w-area" });
  const frame = h("div", { class: "w-frame" }, area);
  const el = h("div", { class: `w-cell ${cls}`, style: `width:${u(cols)};height:${u(rows)}`, data }, frame);
  return { el, area };
}

/**
 * Draw `paint` again whenever `el` changes its size: a canvas keeps its pixels when the page zooms, and a display that is drawn only when
 * live state comes (none while stopped) would stay scaled and blurred until the next state.
 */
export function repaintOnResize(el: Element, paint: () => void): void {
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => paint()).observe(el);
}

/**
 * The menu of a button that is held (a gate, a push button): a finger may hold it as long as it likes, so a long press on it opens no menu; a long press on its name does
 * (the name is no part of what is held). The right mouse button opens it anywhere. A button without a name keeps the long press on itself.
 */
export function menuOfHeld(el: HTMLElement, name: HTMLElement | null, open: () => void): void {
  el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    const finger = longPressed.has(ev) || ["touch", "pen"].includes((ev as PointerEvent).pointerType ?? "");
    if (finger && name && !name.contains(ev.target as Node)) {
      ev.stopPropagation();
      return;
    }
    open();
  });
}

/** The press is on the name of a held button: it is not held (a long press there opens the menu). */
export const onNameOf = (name: HTMLElement | null, ev: Event): boolean => !!name && name.contains(ev.target as Node);
