// The MIDI monitor (for timing tests): a list of what came in and what went out, each with the time it was seen, and a note when
// a chord of a Scale Track changed. For every note-on it says how long ago the last chord came in (on another channel or port), and for
// every chord note whether a note-on of another channel or port came in just before it: that note was quantized with the old scale.
// Pure: record the messages, read the entries.

import { describeMessage } from "./live.ts";

export type MonitorKind = "note" | "cc" | "clock" | "transport" | "chord" | "other";

export interface MonitorEntry {
  id: number;
  /** when it was seen, in ms (the time stamp of the message; the clock of performance.now) */
  t: number;
  dir: "in" | "out" | "mark";
  port: string;
  kind: MonitorKind;
  text: string;
  /** the timing note: how long ago the last chord came in, or that a note came in before the chord */
  info: string;
}

/** The kind of a message, for the filter (the clock is 24 messages a quarter note and would drown everything). */
export function kindOf(bytes: ArrayLike<number>): MonitorKind {
  const s = bytes[0] ?? 0;
  if (s === 0xf8) return "clock";
  if (s === 0xfa || s === 0xfb || s === 0xfc || s === 0xf2) return "transport";
  const k = s & 0xf0;
  if (k === 0x90 || k === 0x80) return "note";
  if (k === 0xb0) return "cc";
  return "other";
}

const channelOf = (bytes: ArrayLike<number>): number => ((bytes[0] ?? 0) < 0xf0 ? (bytes[0] & 0x0f) + 1 : 0);

/** How a time between two entries is written: 3.2 ms, 0.4 ms, 12 ms. */
export const ms = (v: number): string => (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v).toString()) + " ms";

export class MidiMonitor {
  readonly entries: MonitorEntry[] = [];
  /** how many entries are kept */
  max = 800;
  private nextId = 1;
  private chord: { t: number; port: string; channel: number } | null = null;
  private lastNoteOn: { t: number; port: string; channel: number } | null = null;

  private add(e: Omit<MonitorEntry, "id">): MonitorEntry {
    const entry = { ...e, id: this.nextId++ };
    this.entries.push(entry);
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    return entry;
  }

  /** A message came in (`dir` "in", `t` its time stamp) or went out (`dir` "out", `t` the time it was sent). */
  record(dir: "in" | "out", t: number, port: string, bytes: ArrayLike<number>): MonitorEntry {
    const kind = kindOf(bytes);
    const channel = channelOf(bytes);
    let info = "";
    if (dir === "in" && kind === "note" && (bytes[0] & 0xf0) === 0x90 && (bytes[2] ?? 0) > 0) {
      const own = this.chord && this.chord.port === port && this.chord.channel === channel;
      if (this.chord && !own) info = `chord ${ms(t - this.chord.t)} earlier`;
      if (!own) this.lastNoteOn = { t, port, channel };
    }
    return this.add({ t, dir, port, kind, text: describeMessage(bytes), info });
  }

  /**
   * The chord of a Scale Track changed (a chord note came in on this port and channel): a mark with the notes. If a note-on of
   * another channel or port came in a moment before, it was quantized with the old chord: the mark says so.
   */
  markChord(t: number, port: string, channel: number, track: string, notes: string[]): MonitorEntry {
    let info = "";
    const n = this.lastNoteOn;
    if (n && !(n.port === port && n.channel === channel) && t - n.t >= 0 && t - n.t < 100) info = `a note came in ${ms(t - n.t)} BEFORE this chord`;
    this.chord = { t, port, channel };
    return this.add({ t, dir: "mark", port, kind: "chord", text: `chord of ${track}: ${notes.join(" ")}`, info });
  }

  clear(): void {
    this.entries.length = 0;
    this.chord = null;
    this.lastNoteOn = null;
  }
}
