// funcgen: the pure part of the function generator: a curve of points that is stepped through in time, with one sustain point that is held while a gate is held, a sustain decay, and the
// release; and the waves that are made live (sine, triangle, square) with a skew. No cables, no clock: the time is given in milliseconds.

/** The segments between two points: the level jumps at the end of the time, goes straight, goes in an S curve, or fast at first and then slowly (a decay). */
export const SEGMENTS = ["step", "straight", "smooth", "exp"] as const;
/** The most points of a curve. */
export const POINTS_MAX = 16;
/** The shapes that are made live. */
export const WAVES = ["sine", "triangle", "square"] as const;

/** The level at `x` (0..1) of a segment from level `a` to level `b` of the given shape. */
export function segmentLevel(shape: number, a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, x));
  if (shape === 0) return t < 1 ? a : b;
  if (shape === 2) return a + (b - a) * (t * t * (3 - 2 * t));
  if (shape === 3) return a + (b - a) * (1 - Math.pow(1 - t, 3));
  return a + (b - a) * t;
}

/** A point of the curve: its level, the time (ms) to the next point and the shape of the segment to it. */
export interface CurvePoint {
  level: number;
  time: number;
  shape: number;
}

export interface Curve {
  points: CurvePoint[];
  /** the sustain point, held while a gate is held (-1: none); `susEnd` is the same point */
  susStart: number;
  susEnd: number;
  /** the step points (not the first or the last), where the curve waits for the next step trigger; used only while `step` is connected */
  steps?: number[];
}

export interface EnvSettings {
  curve: Curve;
  /** the curve starts again when it has ended */
  repeat: boolean;
  /** the time (ms) the sustain factor takes to fall from 1 to 0; Infinity: it does not fall */
  decay: number;
}

export interface EnvState {
  mode: "run" | "hold" | "release" | "done";
  /** the segment (the point it starts at) and the time (ms) in it */
  i: number;
  at: number;
  /** the section of the sustain was entered and its gate is held */
  inSection: boolean;
  /** the time (ms) since the section was entered */
  susMs: number;
  /** the sustain factor when the release began, and the level the release starts from */
  relFactor: number;
  from: number;
  /** the level that was given out last */
  level: number;
}

export const newEnv = (curve?: Curve): EnvState => ({ mode: "run", i: 0, at: 0, inSection: false, susMs: 0, relFactor: 1, from: 0, level: curve?.points[0]?.level ?? 0 });

/**
 * Take the time `dt` (ms) further with a gate that is `gate` (any gate is high) now. A gate that falls inside the sustain section starts the release; without a gate the section is passed like the rest
 * of the curve. Returns the level (0..1) and whether the sustain loop or the repeat began again (`loop`) and whether the curve ended (`end`) in this step.
 */
export function stepEnv(st: EnvState, set: EnvSettings, gate: boolean, dt: number): { level: number; loop: boolean; end: boolean } {
  const pts = set.curve.points;
  const n = pts.length;
  const ev = { loop: false, end: false };
  if (n === 0) {
    st.level = 0;
    return { level: 0, ...ev };
  }
  const S = set.curve.susStart;
  const E = set.curve.susEnd;
  const hasSection = S >= 0 && E >= S && E < n;
  const factor = (): number => (!Number.isFinite(set.decay) || set.decay <= 0 ? (set.decay <= 0 && Number.isFinite(set.decay) ? 0 : 1) : Math.max(0, 1 - st.susMs / set.decay));
  const release = (): void => {
    st.relFactor = factor();
    st.from = st.level;
    st.inSection = false;
    st.i = E;
    st.at = 0;
    st.mode = E >= n - 1 ? "done" : "release";
    if (st.mode === "done") {
      st.level = st.from;
      ev.end = true;
    }
  };
  let left = Math.max(0, dt);
  for (let guard = 0; guard < 256; guard++) {
    if (st.mode === "done") break;
    if (st.mode === "hold") {
      if (!gate) {
        release();
        continue;
      }
      st.susMs += left;
      left = 0;
      break;
    }
    const arrived = st.at === 0;
    if (st.mode === "run") {
      if (hasSection && gate && !st.inSection && st.i === S && arrived) {
        st.inSection = true;
        st.susMs = 0;
      }
      if (st.inSection && !gate) {
        release();
        continue;
      }
      if (st.inSection && st.i === E && arrived) {
        st.mode = "hold";
        continue;
      }
    }
    if (st.i >= n - 1) {
      // the last point: the curve has ended
      if (set.repeat) {
        st.i = 0;
        st.at = 0;
        st.mode = "run";
        st.inSection = false;
        st.relFactor = 1;
        ev.loop = true;
        if (left <= 0) break;
        continue;
      }
      st.mode = "done";
      st.level = pts[n - 1].level * (st.relFactor ?? 1);
      ev.end = true;
      break;
    }
    const dur = Math.max(0, pts[st.i].time);
    if (st.at + left >= dur) {
      left -= dur - st.at;
      st.i++;
      st.at = 0;
      continue;
    }
    st.at += left;
    left = 0;
    break;
  }
  // the level now
  const rel = st.relFactor;
  if (st.mode === "done") return { level: st.level, ...ev };
  if (st.mode === "hold") {
    st.level = pts[E].level * factor();
    return { level: st.level, ...ev };
  }
  const p = pts[Math.min(st.i, n - 1)];
  const q = pts[Math.min(st.i + 1, n - 1)];
  const dur = Math.max(0, p.time);
  const x = dur > 0 ? st.at / dur : 1;
  if (st.mode === "release") {
    const a = st.i === E ? st.from : p.level * rel;
    st.level = segmentLevel(p.shape, a, q.level * rel, x);
  } else {
    st.level = segmentLevel(p.shape, p.level, q.level, x) * (st.inSection ? factor() : 1);
  }
  return { level: st.level, ...ev };
}

/** Start again from the first point. */
export function resetEnv(st: EnvState, curve: Curve): void {
  Object.assign(st, newEnv(curve));
}

/**
 * The level (0..1) of a wave at `phase` (0..1 in a cycle). The skew (-1..1) is the place of the turning point in the cycle: 0 is the middle, a symmetric wave; towards the ends a triangle becomes a saw,
 * a square gets a narrow or a wide pulse, a sine leans over. A cycle starts at the bottom (a square starts high: its pulse is the first part).
 */
export function waveLevel(wave: number, phase: number, skew: number): number {
  const turn = Math.max(0.001, Math.min(0.999, 0.5 + 0.5 * Math.max(-1, Math.min(1, skew))));
  const ph = ((phase % 1) + 1) % 1;
  const w = ph < turn ? (0.5 * ph) / turn : 0.5 + (0.5 * (ph - turn)) / (1 - turn);
  if (wave === 0) return 0.5 - 0.5 * Math.cos(2 * Math.PI * w);
  if (wave === 1) return w < 0.5 ? 2 * w : 2 - 2 * w;
  return w < 0.5 ? 1 : 0;
}

/** Where the middle of the curve is in time for a skew (-1..1): 0.5 for 0, towards the ends for the extremes (the same turning point as the skew of a wave). */
const turnOf = (skew: number): number => Math.max(0.001, Math.min(0.999, 0.5 + 0.5 * Math.max(-1, Math.min(1, skew))));

/**
 * The skew of a curve of points: a bend of time round the middle. `place` (0..1) is where a point is in the curve, the result where it is in real time (0..1): the first half of the curve takes the time up to
 * the turning point, the second half the rest. A skew of 0 changes nothing; above 0 the first half takes more time and the second half is squeezed.
 */
export function warpPlace(place: number, skew: number): number {
  const t = turnOf(skew);
  const c = Math.max(0, Math.min(1, place));
  return c < 0.5 ? (c * t) / 0.5 : t + ((c - 0.5) * (1 - t)) / 0.5;
}

/** The other way: the place in the curve (0..1) of a moment in real time (0..1) (the mouse in the display says a time, the point has a place). */
export function unwarpTime(time: number, skew: number): number {
  const t = turnOf(skew);
  const r = Math.max(0, Math.min(1, time));
  return r < t ? (0.5 * r) / t : 0.5 + (0.5 * (r - t)) / (1 - t);
}

/** The most a level of a point can be: its table holds permille (0..1000). */
export const LEVEL_MAX = 1000;
/** The mark of the sustain point in the table `mark`. */
export const MARK_SUSTAIN = 1;
/** The mark of a step point in the table `mark` (a bit of its own: any number of points, and a point can also be the sustain point). */
export const MARK_STEP = 2;
/** The place of the last point, in the table `time` (permille of the length: the first point is at 0, the last at the end). */
export const POSITION_MAX = 1000;

/**
 * The curve of the tables of a module. `time` is the place of each point in permille of the length (the first at 0, the last at the end: it does not move when the points do), `lengthMs` the length of
 * the curve in ms (without the time the sustain point is held). The first point with the sustain mark that is not the first or the last point is the sustain point.
 */
export function buildCurve(tables: Record<string, number[]>, lengthMs: number, skew = 0): Curve {
  const n = Math.max(0, Math.min(POINTS_MAX, Math.round(tables.count?.[0] ?? 0)));
  const place = (i: number): number => (i >= n - 1 ? POSITION_MAX : Math.max(0, Math.min(POSITION_MAX, tables.time?.[i] ?? 0)));
  const points: CurvePoint[] = [];
  for (let i = 0; i < n; i++) {
    points.push({
      level: Math.max(0, Math.min(1, (tables.level?.[i] ?? 0) / LEVEL_MAX)),
      // (the places go through the warp of the skew: a time that is bent round the middle of the curve)
      time: i < n - 1 ? Math.max(0, warpPlace(place(i + 1) / POSITION_MAX, skew) - warpPlace(place(i) / POSITION_MAX, skew)) * Math.max(0, lengthMs) : 0,
      shape: Math.max(0, Math.min(SEGMENTS.length - 1, Math.round(tables.shape?.[i] ?? 1))),
    });
  }
  let s = -1;
  for (let i = 1; i < n - 1; i++) if (s < 0 && (Math.round(tables.mark?.[i] ?? 0) & MARK_SUSTAIN) !== 0) s = i;
  const steps: number[] = [];
  for (let i = 1; i < n - 1; i++) if ((Math.round(tables.mark?.[i] ?? 0) & MARK_STEP) !== 0) steps.push(i);
  return { points, susStart: s, susEnd: s, steps };
}

/** The state of a curve that is played by step triggers. */
export interface SeqState {
  /** the segment (the point it starts at) and the time (ms) in it; while it waits it is at the point `i` */
  i: number;
  at: number;
  /** the point it travels to (a step point or the last point) */
  target: number;
  travelling: boolean;
  /** a trigger came while it was on its way: at the next stop it goes on without waiting (one only; more are ignored) */
  pending: boolean;
  level: number;
}

export const newSeq = (curve?: Curve): SeqState => ({ i: 0, at: 0, target: 0, travelling: false, pending: false, level: curve?.points[0]?.level ?? 0 });

/** Back to the first point, waiting there (what `reset` does while `step` is connected). */
export function resetSeq(st: SeqState, curve: Curve): void {
  st.i = 0;
  st.at = 0;
  st.target = 0;
  st.travelling = false;
  st.pending = false;
  st.level = curve.points[0]?.level ?? 0;
}

/**
 * A curve that is played by step triggers: it waits at the first point; each trigger runs it to the next step point (the last point after the last step point) and it waits there. A trigger on the way is
 * remembered (one only) and the curve goes on at once when it arrives. A trigger at the last point starts again from the first point when `repeat` is on (`loop`), else it is ignored. `end` is true in the
 * step the curve arrives at its last point. Returns the level.
 */
export function stepSeq(st: SeqState, curve: Curve, repeat: boolean, trigger: boolean, dt: number): { level: number; loop: boolean; end: boolean } {
  const pts = curve.points;
  const n = pts.length;
  const ev = { loop: false, end: false };
  if (n === 0) return { level: 0, ...ev };
  const stops = [...(curve.steps ?? []).filter((x) => x > 0 && x < n - 1).sort((a, b) => a - b), n - 1];
  const go = (): void => {
    st.travelling = true;
    st.target = stops.find((x) => x > st.i) ?? n - 1;
    st.at = 0;
  };
  if (trigger) {
    if (st.travelling) st.pending = true;
    else if (st.i < n - 1) go();
    else if (repeat && n > 1) {
      st.i = 0;
      ev.loop = true;
      go();
    }
  }
  let left = Math.max(0, dt);
  for (let guard = 0; guard < 256 && st.travelling; guard++) {
    const dur = Math.max(0, pts[st.i].time);
    if (st.at + left >= dur) {
      left -= dur - st.at;
      st.i++;
      st.at = 0;
      if (st.i >= st.target) {
        st.travelling = false;
        if (st.i >= n - 1) ev.end = true;
        else if (st.pending) go();
        st.pending = false;
      }
      continue;
    }
    st.at += left;
    left = 0;
  }
  if (st.travelling) {
    const dur = Math.max(0, pts[st.i].time);
    st.level = segmentLevel(pts[st.i].shape, pts[st.i].level, pts[st.i + 1].level, dur > 0 ? st.at / dur : 1);
  } else st.level = pts[st.i].level;
  return { level: st.level, ...ev };
}
