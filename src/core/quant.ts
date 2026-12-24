// Pure pitch-quantizing functions of the Quantizer.

import { CURVE } from "./curve.ts";
/** What a note outside the pool does. */
export type OnMiss = "ignore" | "down" | "up" | "nearest-down" | "nearest-up" | "octave-match";

/** A pool: sorted unique pitches (exact) or pitch classes 0..11 (scale). */
export interface Pool {
  mode: "exact" | "scale";
  sorted: number[];
}

/** Build a pool from pitches and a root: scale mode wraps the root modulo 12. */
export function makePool(pitches: readonly number[], mode: "exact" | "scale", root: number): Pool {
  const set = new Set<number>();
  for (const p of pitches) {
    if (mode === "scale") set.add((((p + root) % 12) + 12) % 12);
    else if (p + root >= 0 && p + root <= 127) set.add(p + root);
  }
  return { mode, sorted: [...set].sort((a, b) => a - b) };
}

function inPool(pool: Pool, p: number): boolean {
  return pool.mode === "exact" ? pool.sorted.includes(p) : pool.sorted.includes(p % 12);
}

function searchDown(pool: Pool, p: number): number | null {
  for (let q = p - 1; q >= 0; q--) if (inPool(pool, q)) return q;
  return null;
}

function searchUp(pool: Pool, p: number): number | null {
  for (let q = p + 1; q <= 127; q++) if (inPool(pool, q)) return q;
  return null;
}

function nearest(pool: Pool, p: number, tiesDown: boolean): number | null {
  const lo = searchDown(pool, p);
  const hi = searchUp(pool, p);
  if (lo === null) return hi;
  if (hi === null) return lo;
  const dl = p - lo;
  const dh = hi - p;
  if (dl < dh) return lo;
  if (dh < dl) return hi;
  return tiesDown ? lo : hi;
}

/** Snap an incoming pitch into the pool by the rule *on miss*; null swallows the voice. */
export function snap(pool: Pool, p: number, onMiss: OnMiss, ifNoHit: "ignore" | "nearest"): number | null {
  if (pool.sorted.length === 0) return null;
  if (inPool(pool, p)) return p;
  switch (onMiss) {
    case "ignore":
      return null;
    case "down":
      return searchDown(pool, p);
    case "up":
      return searchUp(pool, p);
    case "nearest-down":
      return nearest(pool, p, true);
    case "nearest-up":
      return nearest(pool, p, false);
    case "octave-match": {
      // the same pitch class in the nearest octave of the pool (exact mode)
      const same = pool.mode === "exact" ? pool.sorted.filter((q) => q % 12 === p % 12) : [];
      if (same.length > 0) {
        let best = same[0];
        for (const q of same) if (Math.abs(q - p) < Math.abs(best - p)) best = q;
        return best;
      }
      return ifNoHit === "nearest" ? nearest(pool, p, true) : null;
    }
  }
}

/** Value of the curve at distance d of span, interpolated, scaled by span (integer arithmetic). */
export function curveScaled(rise: number, d: number, span: number): number {
  const row = CURVE[Math.max(0, Math.min(127, rise))];
  const x16 = 16 * d;
  const c = Math.floor(x16 / span);
  const rem = x16 - c * span;
  if (c >= 16) return row[16] * span;
  return row[c] * (span - rem) + row[c + 1] * rem;
}

export interface Candidate {
  pitch: number;
  value: number;
}

/**
 * Candidates of the random stage: pool pitches within +-span of the raw pitch with a weight
 * above 0 (scale mode: every octave); value = weight * curve(distance). `weight(pos)` is the
 * weight of the pool position (pitch class position in scale mode).
 */
export function candidates(
  pool: Pool,
  raw: number,
  span: number,
  rise: number,
  weight: (pos: number) => number,
): Candidate[] {
  const out: Candidate[] = [];
  for (let q = Math.max(0, raw - span); q <= Math.min(127, raw + span); q++) {
    const pos = pool.mode === "exact" ? pool.sorted.indexOf(q) : pool.sorted.indexOf(q % 12);
    if (pos < 0) continue;
    const w = weight(pos);
    if (w <= 0) continue;
    const v = w * curveScaled(rise, Math.abs(q - raw), span);
    if (v > 0) out.push({ pitch: q, value: v });
  }
  return out;
}

/** Pick one candidate in proportion to its value from an unsigned 32-bit draw. */
export function pick(cands: Candidate[], r: number): number | null {
  let total = 0n;
  for (const c of cands) total += BigInt(c.value);
  if (total === 0n) return null;
  const target = (BigInt(r) * total) >> 32n;
  let acc = 0n;
  for (const c of cands) {
    acc += BigInt(c.value);
    if (target < acc) return c.pitch;
  }
  return cands[cands.length - 1].pitch;
}

/** The position of a pitch along the pool: pool steps counted from pitch 0 (scale mode wraps octaves). */
function poolPosition(pool: Pool, p: number): number | null {
  const n = pool.sorted.length;
  if (pool.mode === "exact") {
    const i = pool.sorted.indexOf(p);
    return i < 0 ? null : i;
  }
  const i = pool.sorted.indexOf(p % 12);
  return i < 0 ? null : Math.floor(p / 12) * n + i;
}

/**
 * The degree offset of a scale transpose given as a pitch (*pitch* mode): the value is
 * snapped down into the pool and counted in pool steps from the anchor, the lowest pitch of the
 * pool (pitch 60 plus the lowest class in scale mode, so a factory scale is anchored on C4).
 */
export function degreesFromPitch(pool: Pool, value: number): number {
  if (pool.sorted.length === 0) return 0;
  let q = value;
  while (q >= 0 && poolPosition(pool, q) === null) q -= 1;
  if (q < 0) return 0; // no pitch below the value: offset 0
  const anchor = pool.mode === "exact" ? pool.sorted[0] : 60 + pool.sorted[0];
  const a = poolPosition(pool, anchor);
  const b = poolPosition(pool, q);
  return a === null || b === null ? 0 : b - a;
}

/** Scale transpose in degrees along the pool; null swallows the voice. */
export function transposeDegrees(pool: Pool, p: number, degrees: number): number | null {
  const n = pool.sorted.length;
  if (n === 0) return null;
  if (pool.mode === "exact") {
    const idx = pool.sorted.indexOf(p);
    const j = idx + degrees;
    return idx < 0 || j < 0 || j >= n ? null : pool.sorted[j];
  }
  const idx = pool.sorted.indexOf(p % 12);
  if (idx < 0) return null;
  const octave = Math.floor(p / 12);
  const g = octave * n + idx + degrees;
  const oct2 = Math.floor(g / n);
  const idx2 = ((g % n) + n) % n;
  const q = oct2 * 12 + pool.sorted[idx2];
  return q < 0 || q > 127 ? null : q;
}
