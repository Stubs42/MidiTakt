// How busy the engine is. The engine times its own work on its one thread: no figure of the operating system, so the number of cores never enters into it. No DOM, no Node here.

/** What the engine tells once a second. */
export interface EngineLoad {
  /** the share of the time the thread of the engine was working, in percent: 100 is busy all the time */
  load: number;
  /** the longest single piece of work, ms */
  peak: number;
  /** how much later than planned the timer or a wake-up ran, the worst, ms */
  late: number;
  /** how many times the timer or a wake-up ran more than 4 ms late (server processing, stage 1: the baseline) */
  over4: number;
  /** the MIDI messages that came in */
  midiIn: number;
  /** the worst time from a MIDI message's handling (its timestamp; in the server taken in the MIDI callback) to the first message it sent out, ms (0: none sent). The wait of a message behind a running tick or a GC pause is not in it: `late` and `over4` show that */
  inOut: number;
  /** the share of each Track, percent of the same time, the busiest first */
  tracks: [string, number][];
  /** the whole process (engine in the server only): its CPU in percent of one core, its memory in MB */
  process?: { cpu: number; memory: number };
  /** the garbage collections of the last second (engine in the server only): how many, the longest and all pauses in ms, how many were major */
  gc?: { count: number; worst: number; total: number; major: number };
}

export class LoadMeter {
  private now: () => number;
  private since: number;
  private busy = 0;
  private peak = 0;
  private worstLate = 0;
  private over4 = 0;
  private midiIn = 0;
  private inOut = 0;
  private depth = 0;
  private tracks = new Map<string, number>();

  constructor(now: () => number) {
    this.now = now;
    this.since = now();
  }

  /** Do `work` and count its time (work inside work counts once). */
  run<T>(work: () => T): T {
    if (this.depth > 0) return work();
    const start = this.now();
    this.depth++;
    try {
      return work();
    } finally {
      this.depth--;
      const ms = this.now() - start;
      this.busy += ms;
      if (ms > this.peak) this.peak = ms;
    }
  }

  /** Something ran `ms` later than it was planned. */
  late(ms: number): void {
    if (ms > this.worstLate) this.worstLate = ms;
    if (ms > 4) this.over4++;
  }

  /** A MIDI message that came in at `at` was handled; when it sent something, the first send was at `firstSendAt`. */
  handled(at: number, sent: boolean, firstSendAt: number): void {
    this.midiIn++;
    if (sent && firstSendAt - at > this.inOut) this.inOut = firstSendAt - at;
  }

  /** The time a Track took (part of the work that is running). */
  track(name: string, ms: number): void {
    this.tracks.set(name, (this.tracks.get(name) ?? 0) + ms);
  }

  /** What happened since the last time this was asked, and start over. */
  take(): EngineLoad {
    const now = this.now();
    const span = Math.max(1, now - this.since);
    const share = (ms: number): number => Math.round((ms / span) * 1000) / 10;
    const out: EngineLoad = {
      load: share(this.busy),
      peak: Math.round(this.peak * 10) / 10,
      late: Math.round(this.worstLate * 10) / 10,
      over4: this.over4,
      midiIn: this.midiIn,
      inOut: Math.round(this.inOut * 10) / 10,
      tracks: [...this.tracks].map(([name, ms]): [string, number] => [name, share(ms)]).sort((a, z) => z[1] - a[1]),
    };
    this.since = now;
    this.busy = this.peak = this.worstLate = this.over4 = this.midiIn = this.inOut = 0;
    this.tracks.clear();
    return out;
  }
}
