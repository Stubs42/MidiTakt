import { SIGNAL_MAX } from "../../platform/signal.ts";
import { OSC_SAMPLE_MS, oscVoiceKey, type OscFrame, type OscPoint, type OscViewState } from "./live.ts";

const HISTORY_MS = 48000;
const MAX_RECORDS = 640000;

export const traceHue = (hue: number, voice: number, slotCount: number): number =>
  (hue + (slotCount === 1 ? 137.5 * voice : 0)) % 360;

export const visibleMs = (scrollStepPx: number, plotWidthPx: number): number =>
  (plotWidthPx * OSC_SAMPLE_MS) / scrollStepPx;

/** The height of a value (0 the bottom, 1 the top): the offset moves the signal first, then the scale zooms around the middle of the display (as an oscilloscope). */
export const traceHeight = (value: number, offset: number, scale: number): number =>
  0.5 + (value / SIGNAL_MAX - 0.5 + offset / 100) * scale / 100;

type Entry = Omit<OscFrame, "seq">;
type Held = Map<string, { point: OscPoint; at: number }>;
/** the held values before entry `abs` (counted from the first entry ever kept), and its time: a scan of a late window starts at the last checkpoint before it */
interface Checkpoint {
  abs: number;
  at: number;
  held: Held;
}
/** a checkpoint every so many entries (the default view shows 64 entries of 48 s: a scan visits at most about this many more) */
const CHECK_EVERY = 100;
type Segment = (point: OscPoint, nextValue: number, from: number, to: number) => void;
type Mark = (point: OscPoint, at: number) => void;

export class OscHistory {
  private epoch: string | undefined;
  private entries: Entry[] = [];
  private baseline = new Map<string, OscPoint>();
  private start = 0;
  private count = 0;
  through: number | undefined;
  private seq = 0;
  /** the entries shifted out since the start (the absolute number of the first entry), the held values after the last entry, and the checkpoints */
  private removed = 0;
  private live: Held = new Map();
  private checkpoints: Checkpoint[] = [];
  /** how many entries the last scan went through (for the tests) */
  visited = 0;

  get size(): number { return this.entries.length; }

  private append(entry: Entry): void {
    const abs = this.removed + this.entries.length;
    if (abs % CHECK_EVERY === 0) this.checkpoints.push({ abs, at: entry.at, held: new Map(this.live) });
    this.entries.push(entry);
    this.count += 1 + entry.changes.length + entry.marks.length;
    OscHistory.step(this.live, entry);
  }

  /** The held values after `entry` (as a scan goes through it, without drawing). */
  private static step(held: Held, entry: Entry): void {
    if (entry.gap) held.clear();
    for (const change of entry.changes) {
      const key = oscVoiceKey(change);
      if (change.value === null) held.delete(key);
      else held.set(key, { point: { ...change, value: change.value }, at: entry.at });
    }
  }

  accept(view: OscViewState): boolean {
    const reset = view.epoch !== this.epoch;
    if (reset) {
      this.epoch = view.epoch;
      this.entries = [];
      this.baseline.clear();
      this.count = 0;
      this.removed = 0;
      this.live = new Map();
      this.checkpoints = [];
      this.through = undefined;
      this.seq = 0;
    }
    // (the engine keeps its frames as a ring: here in the order of their numbers)
    const frames = [...view.frames].sort((a, b) => a.seq - b.seq);
    const first = frames[0];
    if (!first) return reset;
    const transportGap = this.through !== undefined && first.seq > this.seq + 1;
    if (this.through === undefined) {
      this.start = first.gap ? first.at : view.baselineAt ?? first.at;
      if (!first.gap) for (const point of view.baseline) this.baseline.set(oscVoiceKey(point), point);
      this.live = new Map([...this.baseline].map(([key, point]) => [key, { point, at: this.start }]));
    } else if (transportGap) {
      this.append({ at: this.through + OSC_SAMPLE_MS, changes: [], marks: [], gap: true });
      if (!first.gap && view.baseline.length) this.append({ at: first.at, changes: view.baseline, marks: [] });
      this.seq = first.seq - 1;
    }

    let changed = false;
    for (const frame of frames) {
      if (frame.seq <= this.seq) continue;
      if (this.through !== undefined && frame.gap && !(frame === first && transportGap))
        this.append({ at: Math.min(frame.at, this.through + OSC_SAMPLE_MS), changes: [], marks: [], gap: true });
      if (frame.changes.length || frame.marks.length) this.append({ ...frame, gap: false });
      this.through = frame.at;
      this.seq = frame.seq;
      changed = true;
    }
    const cutoff = (this.through ?? 0) - HISTORY_MS;
    while (this.entries.length && (this.entries[0].at < cutoff || this.count > MAX_RECORDS)) {
      const old = this.entries.shift()!;
      this.removed++;
      this.count -= 1 + old.changes.length + old.marks.length;
      if (old.gap) this.baseline.clear();
      for (const change of old.changes) {
        const key = oscVoiceKey(change);
        if (change.value === null) this.baseline.delete(key);
        else this.baseline.set(key, { ...change, value: change.value });
      }
      this.start = old.at;
    }
    this.start = Math.max(this.start, cutoff);
    while (this.checkpoints.length && this.checkpoints[0].abs < this.removed) this.checkpoints.shift();
    return changed;
  }

  /** The segments and marks from `from` on: from the last checkpoint before `from` (`all`: from the start, as a reference for the tests). */
  scan(from: number, segment: Segment, mark: Mark, all = false): void {
    this.visited = 0;
    if (this.through === undefined) return;
    // the last checkpoint at or before `from` (they are in the order of time)
    let lo = 0;
    let hi = all ? -1 : this.checkpoints.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.checkpoints[mid].at <= from) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const cp = found >= 0 ? this.checkpoints[found] : null;
    const held: Held = cp ? new Map(cp.held) : new Map([...this.baseline].map(([key, point]) => [key, { point, at: this.start }]));
    const begin = cp ? cp.abs - this.removed : 0;
    const finish = (point: OscPoint, at: number, end: number, nextValue: number): void => {
      if (end >= from) segment(point, nextValue, Math.max(at, from), end);
    };
    for (let i = begin; i < this.entries.length; i++) {
      const frame = this.entries[i];
      this.visited++;
      if (frame.gap) {
        for (const { point, at } of held.values()) finish(point, at, frame.at, point.value);
        held.clear();
      }
      for (const change of frame.changes) {
        const key = oscVoiceKey(change);
        const old = held.get(key);
        if (old) finish(old.point, old.at, frame.at, old.point.source === change.source ? change.value ?? old.point.value : old.point.value);
        if (change.value === null) held.delete(key);
        else held.set(key, { point: { ...change, value: change.value }, at: frame.at });
      }
      if (frame.at >= from) for (const point of frame.marks) mark(point, frame.at);
    }
    for (const { point, at } of held.values()) finish(point, at, this.through, point.value);
  }
}
