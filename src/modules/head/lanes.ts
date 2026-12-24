// head: how the display of a lane writes and draws its tape. A lane takes over what the Turing lane it reads says (the format, the drum bar, the range, bars from the bottom or from the middle)
// and the user can change it for the lane (the tables `fmt`, `overlay`, `fit` and `bipolar` of the Head: -1 is "as the Turing lane"). Pure.

import { numberedSlotIds } from "../slots.ts";
import { noteName } from "../../ui/edit.ts";
import type { Chain, Module } from "../types.ts";
import { scaleHit } from "../drums/tables.ts";
import { fitsLaneRange } from "../turing/ops.ts";
import { keepsLoops } from "../turing/core.ts";

export const VALUE_MAX = 16383;
/** How a lane writes its values and how it draws them (the same as the lanes of a Turing module). */
export const FORMATS = ["14 bit", "7 bit", "pitch", "drum velocity"] as const;
export const OVERLAYS = ["full width", "centre", "left", "right"] as const;
export const STYLES = ["bars", "a stepped line"] as const;

/** What the display of a lane does. */
export interface LaneShow {
  fmt: number;
  overlay: number;
  /** the bars are scaled to the range `low` .. `high` (of the Turing lane) */
  fit: boolean;
  bipolar: boolean;
  /** 0: bars, 1: a stepped line */
  style: number;
  /** show values: the value of each step written on its bar */
  values: boolean;
  low: number;
  high: number;
}

export const DEFAULT_SHOW: LaneShow = { fmt: 0, overlay: 0, fit: false, bipolar: false, style: 0, values: false, low: 0, high: VALUE_MAX };

/** The Turing lane that the lane `i` (0 based) of a Head reads: its settings (the module and the lane), or null (nothing connected, or a published name: no lane to ask). */
function sourceOf(c: Chain, head: Module, i: number): { tables: Record<string, number[]>; lane: number } | null {
  const slot = head.inputs.filter((s) => /^tape \d+$/.test(s.name))[i];
  const cn = slot?.conn;
  if (!cn || typeof cn === "string" || !("module" in cn)) return null;
  const src = c.modules.find((x) => x.id === cn.module);
  const lane = /^tape (\d+)$/.exec(cn.out);
  // a Turing lane, or a lane of a Sequence (the same tables fmt, low, high, fit)
  if (!src || !keepsLoops(src) || !lane || !src.tables) return null;
  const position = numberedSlotIds(src, "in").indexOf(Number(lane[1]));
  return position < 0 ? null : { tables: src.tables, lane: position };
}

/** How lane `i` of the Head is shown: what the Head says for the lane, and where it says "as the Turing lane" what the Turing lane says. */
export function laneShow(c: Chain, head: Module, i: number): LaneShow {
  const own = (name: string): number => head.tables?.[name]?.[i] ?? -1;
  const src = sourceOf(c, head, i);
  const from = (name: string, def: number): number => {
    const v = own(name);
    if (v >= 0) return v;
    const t = src?.tables[name]?.[src.lane];
    return t === undefined ? def : t;
  };
  const range = (name: string, def: number): number => src?.tables[name]?.[src.lane] ?? def;
  return {
    fmt: Math.max(0, Math.min(FORMATS.length - 1, from("fmt", 0))),
    overlay: Math.max(0, Math.min(OVERLAYS.length - 1, from("overlay", 0))),
    fit: own("fit") >= 0 ? own("fit") > 0 : src !== null && fitsLaneRange(src.tables.fit?.[src.lane]),
    bipolar: from("bipolar", 0) > 0,
    style: from("style", 0) > 0 ? 1 : 0,
    values: from("showvalues", 0) > 0,
    low: range("low", 0),
    high: range("high", VALUE_MAX),
  };
}

/** The height (0..1) a value is drawn at: the full range, or the range of the lane when the bars are scaled to it. */
export function normOf(show: Pick<LaneShow, "fit" | "low" | "high">, v: number): number {
  const lo = Math.min(show.low, show.high);
  const span = Math.max(show.low, show.high) - lo;
  if (show.fit && span > 0) return Math.max(0, Math.min(1, (v - lo) / span));
  return Math.max(0, Math.min(1, v / VALUE_MAX));
}

/** The value of a step as the lane writes it (the tooltip): 14 bit, 7 bit, a note name, or the raw drum value and what the Drums module makes of it. */
export function valueText(fmt: number, v: number): string {
  const seven = Math.max(0, Math.min(127, Math.floor(v) >> 7));
  if (fmt === 3) {
    const hit = scaleHit(seven);
    return !hit ? `${seven} → no hit` : hit.always ? `${seven} → ${hit.vel}` : `${seven} → ${hit.vel} (random)`;
  }
  if (fmt === 2) return noteName(seven);
  return String(fmt === 0 ? v : seven);
}

/** The value of a step on its bar (show values): as the tooltip writes it, a drum value as its raw number alone. */
export function labelText(fmt: number, v: number): string {
  return fmt === 3 ? String(Math.max(0, Math.min(127, Math.floor(v) >> 7))) : valueText(fmt, v);
}
