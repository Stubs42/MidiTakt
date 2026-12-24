// head: the playback controls on a display, shared by the Head and the Sequencer: whether goto mode is on, which steps take a goto,
// what a click sends, the outline of the step a goto waits for, and the module menu's entries of the choices that are not on the face (`menu`: goto lands, ...).

import type { Module } from "../types.ts";
import type { NodeCommand } from "../../platform/live.ts";
import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import { setChoice } from "../../ui/chain.ts";

/** What a display knows of the head: its loop range and the step a goto waits for. */
export interface GotoView {
  lo: number;
  hi: number;
  goto?: number | null;
}

/** goto mode (the `mode` choice at goto): a click on a step asks the head to go there. */
export const gotoModeOf = (m: Module): boolean => (m.choices?.find((x) => x.id === "mode")?.value ?? 0) === 1;

/** A step that takes a goto: inside the loop range. */
export const takesGoto = (s: number, v: GotoView | null | undefined): boolean => !!v && s >= v.lo && s <= v.hi;

/** What a click on step `s` sends: a goto there, or (a click on the step it waits for) the goto taken back; null: nothing (the step takes no goto). */
export const gotoClick = (s: number, v: GotoView | null | undefined): NodeCommand | null =>
  takesGoto(s, v) ? { op: "goto", pos: v?.goto === s ? null : s } : null;

/** The step a goto waits to land on: a white outline around step `s` (`w` wide) over the height `top`..`top + height`. */
export function drawGotoOutline(g: CanvasRenderingContext2D, s: number, w: number, top: number, height: number, dpr: number, label?: string): void {
  g.globalAlpha = 0.95;
  g.strokeStyle = "#ffffff";
  g.lineWidth = Math.max(1, Math.round(1.5 * dpr));
  g.strokeRect(s * w + g.lineWidth, top + g.lineWidth, Math.max(1, w - 2 * g.lineWidth), height - 2 * g.lineWidth);
  // (a Sequencer's goto cued: the steps until it lands, inside the outline at its top)
  if (label) {
    g.fillStyle = "#ffffff";
    g.font = `${Math.round(9 * dpr)}px sans-serif`;
    g.textBaseline = "top";
    g.fillText(label, s * w + 3 * dpr, top + 3 * dpr, Math.max(1, w - 4 * dpr));
  }
}

/**
 * How far the head is through step `s` (`phase`, 0 .. below 1): a thin white line that runs through the step from its left edge before the next step comes, with a dark
 * edge on each side so it is seen over a white bar too (the Head's bar at the head is white).
 */
export function drawPhaseLine(g: CanvasRenderingContext2D, s: number, phase: number, w: number, top: number, height: number, dpr: number): void {
  const lw = Math.max(1, Math.round(1.5 * dpr));
  const edge = Math.max(1, Math.round(dpr));
  const x = Math.round((s + Math.max(0, Math.min(1, phase))) * w - lw / 2);
  g.globalAlpha = 0.8;
  g.fillStyle = "#000000";
  g.fillRect(x - edge, top, lw + 2 * edge, height);
  g.globalAlpha = 0.95;
  g.fillStyle = "#ffffff";
  g.fillRect(x, top, lw, height);
}

/** The keys of the choices a menu shows (`menu`), for the menu order (src/ui/menuorder.ts). */
const CHOICE_KEYS: Record<string, { key: string }> = { slotchange: { key: "on slot change" }, writethrough: { key: "write through" }, gotolands: { key: "goto lands" }, cuesteps: { key: "cue steps" }, cueat: { key: "cue at" }, follow: { key: "follow" } };

/** a choice shown only with another choice on some options (`when`; cue steps with cue at steps) */
const shownNow = (m: Module, when: { choice: string; values: number[] } | { knob: string; above: number } | undefined): boolean =>
  !when || !("choice" in when) || when.values.includes(m.choices?.find((x) => x.id === when.choice)?.value ?? -1);

/** The module's choices that are not on its face (`menu`): each a list of its options in the module menu. */
export const menuChoiceItems = (host: RowHost, mi: number, m: Module): PopupItem[] => (m.choices ?? []).filter((ch) => ch.menu && shownNow(m, ch.when)).map((ch) => {
  // a choice of off and on is one item with a checkmark; a click switches it (write through)
  if (ch.options.length === 2 && ch.options[0] === "off" && ch.options[1] === "on")
    return { label: `${ch.value === 1 ? "✓ " : "    "}${ch.label}`, key: CHOICE_KEYS[ch.id]?.key ?? ch.id, enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, ch.id, ch.value === 1 ? 0 : 1), ""); } };
  const kids = ch.options.map((name, k) => ({ label: `${ch.value === k ? "✓ " : "    "}${name}`, key: "option", series: true, enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, ch.id, k), ""); } }));
  return { label: `${ch.label} ▸`, key: CHOICE_KEYS[ch.id]?.key ?? ch.id, enabled: true, sub: true, children: kids, run: () => host.menu(mi, ch.label, `.mod[data-id="${m.id}"]`, kids) };
});

/** The loop markers (`from`, `to`) of a Head and a Sequencer: a line with a small triangle at the top. The triangle's size for a display `height` high (in the unit of the height:
 * device pixels to draw, CSS pixels to grab) with `rows` lanes (the Head's rule, which the user found right). */
export const markerTri = (height: number, rows: number): number => Math.max(3, Math.round((height * 0.12) / Math.max(1, rows * 0.6)));

/** How far (CSS pixels) from a marker's line a press still takes the marker. */
export const markerReach = (height: number, rows: number): number => markerTri(height, rows) + 4;

/** How far from a marker's line a press takes it where a press on a step edits the step (a Sequencer lane): a quarter of a step on each side, so the middle half of
 * every step always edits. */
export const markerReachInStep = (stepW: number): number => stepW / 4;

/** Where a press can take a marker when a press lower down does something else (a Sequencer lane draws, a Head in goto mode sends a goto): the top of the display, this many CSS pixels of `height`. */
export const markerBand = (height: number): number => Math.max(20, height * 0.45);

/** A loop marker at `x` (device pixels): its line over `height`, its triangle (`tri` device pixels) pointing into the loop (`dir` 1: from, -1: to). */
export function drawLoopMarker(g: CanvasRenderingContext2D, x: number, dir: 1 | -1, height: number, tri: number, dpr: number): void {
  g.fillRect(Math.round(x) - 0.5, 0, 1.5 * dpr, height);
  g.beginPath();
  g.moveTo(x, 0);
  g.lineTo(x + dir * tri, 0);
  g.lineTo(x, tri);
  g.closePath();
  g.fill();
}
