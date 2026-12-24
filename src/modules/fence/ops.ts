// fence: its settings and its linked knobs; pure. The menu of the module sets mode (quantized, raw), values (7 or 14 bit) and link (none, range, center); what the knobs are
// follows from them (the hidden choice `cfg`), and a change of them converts the knobs so that the fence stays where it was.

import { mapModule, setChoice, withChoiceRanges } from "../../ui/chain.ts";
import type { Chain, Module } from "../types.ts";
import { OCTAVE, SEMITONE, VALUE_MAX } from "./core.ts";

export interface FenceSettings {
  /** 0 quantized, 1 raw */
  mode: number;
  /** 0 7 bit, 1 14 bit (raw only) */
  bits: number;
  /** 0 none, 1 range, 2 center */
  link: number;
}

const choiceOf = (m: Module, id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;
export const settingsOf = (m: Module): FenceSettings => ({ mode: choiceOf(m, "mode"), bits: choiceOf(m, "bits"), link: choiceOf(m, "link") });

/** What the knobs are (the hidden choice `cfg`): quantized, raw 7 bit, raw 14 bit, each with or without the link center. */
export const cfgOf = (s: FenceSettings): number => (s.mode === 0 ? 0 : s.bits === 0 ? 1 : 2) * 2 + (s.link === 2 ? 1 : 0);

/** One step of a knob of low or high on the 14 bit scale: a note (quantized), 128 (raw 7 bit) or 1 (raw 14 bit). */
const unitOf = (s: FenceSettings): number => (s.mode === 0 || s.bits === 0 ? SEMITONE : 1);

/** The range the knobs say, on the 14 bit scale (the center and the spread worked out): low and high. `low`, `high` are the values of the knobs (or what their cables make of them). */
export function rangeOf(s: FenceSettings, low: number, high: number): [number, number] {
  const u = unitOf(s);
  const lo = s.link === 2 ? (high - low) * u : low * u;
  const hi = s.link === 2 ? (high + low) * u : high * u;
  return [Math.max(0, Math.min(VALUE_MAX, lo)), Math.max(0, Math.min(VALUE_MAX, Math.max(lo, hi)))];
}

/** The step on the 14 bit scale (raw), or the fallback pitch class (quantized: 0 is C). */
export function stepOf(s: FenceSettings, step: number): number {
  if (s.mode === 0) return ((Math.round(step) % 12) + 12) % 12;
  return Math.max(1, Math.round(step * (s.bits === 0 ? SEMITONE : 1)));
}

/**
 * Change mode, values or link (what is not given stays): the knobs are converted so that the range stays where it was (as notes, or values), a raw step keeps its size between 7 and 14 bit,
 * a quantized fallback note becomes a raw step of an octave and back to C. An edit of the project.
 */
export function setFenceSettings(c: Chain, id: string, next: Partial<FenceSettings>): Chain {
  const m = c.modules.find((x) => x.id === id && x.type === "fence");
  if (!m) return c;
  const was = settingsOf(m);
  const now: FenceSettings = { ...was, ...next };
  if (now.mode === was.mode && now.bits === was.bits && now.link === was.link) return c;
  const knob = (k: string): number => m.knobs.find((x) => x.id === k)?.value ?? 0;
  const [lo, hi] = rangeOf(was, knob("low"), knob("high"));
  const u = unitOf(now);
  const round = (v: number): number => Math.round(v / u);
  const low = now.link === 2 ? round((hi - lo) / 2) : round(lo);
  const high = now.link === 2 ? round((hi + lo) / 2) : round(hi);
  const wasStep = knob("step");
  const step = now.mode === 0
    ? (was.mode === 0 ? wasStep : 0)
    : was.mode === 0 ? Math.round(OCTAVE / (now.bits === 0 ? SEMITONE : 1)) : Math.max(1, Math.round((wasStep * (was.bits === 0 ? SEMITONE : 1)) / (now.bits === 0 ? SEMITONE : 1)));
  const cfg = cfgOf(now);
  return mapModule(c, id, (x) => {
    const choices = (x.choices ?? []).map((ch) => (ch.id === "mode" ? { ...ch, value: now.mode } : ch.id === "bits" ? { ...ch, value: now.bits } : ch.id === "link" ? { ...ch, value: now.link } : ch.id === "cfg" ? { ...ch, value: cfg } : ch));
    const knobs = x.knobs.map((k) => (k.id === "low" ? { ...k, value: low } : k.id === "high" ? { ...k, value: high } : k.id === "step" ? { ...k, value: step } : k));
    return { ...x, choices, knobs: withChoiceRanges(knobs, choices) };
  });
}

/** A choice of the module set from its face or its menu (the link button): mode, values and link convert the knobs (`setFenceSettings`); the others are only set. */
export function fenceChoice(c: Chain, id: string, choice: string, value: number): Chain {
  if (choice === "mode" || choice === "bits" || choice === "link") return setFenceSettings(c, id, { [choice]: value });
  return setChoice(c, id, choice, value);
}

/**
 * The link `range`: a turn of `low` or `high` moves the other by as much, so the width of the range stays; it stops where one of them would leave its range (the knob that was turned too).
 * The link `none` and `center` couple nothing (in the center the knobs are the center and the spread themselves).
 */
export function coupleFence(old: Chain, next: Chain, id: string, knob: string): Chain {
  const m = next.modules.find((x) => x.id === id);
  const was = old.modules.find((x) => x.id === id);
  if (!m || !was || m.type !== "fence" || (knob !== "low" && knob !== "high") || settingsOf(m).link !== 1) return next;
  const val = (x: Module, k: string): number => x.knobs.find((y) => y.id === k)?.value ?? 0;
  const lo = m.knobs.find((y) => y.id === "low")!;
  const hi = m.knobs.find((y) => y.id === "high")!;
  const from = val(was, "low");
  const to = val(was, "high");
  const wanted = val(m, knob) - (knob === "low" ? from : to);
  const d = Math.max(Math.max(lo.min - from, hi.min - to), Math.min(Math.min(lo.max - from, hi.max - to), wanted));
  return mapModule(next, id, (x) => ({ ...x, knobs: x.knobs.map((k) => (k.id === "low" ? { ...k, value: from + d } : k.id === "high" ? { ...k, value: to + d } : k)) }));
}
