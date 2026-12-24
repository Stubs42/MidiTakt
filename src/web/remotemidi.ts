// Remote devices: the page's part. A screen connects its local MIDI devices to the project's remote devices;
// what the patch sends to one is played on the screen's local output at its time + the screen's latency (the clocks compared by pings, so the network's jitter is not heard); what a
// local input plays goes to the server with the engine's time. The notes a screen played end when it lets go (an output disconnected, the page gone, the link lost).

import { storageKey } from "../brand.ts";
import type { FromEngine, ToEngine } from "../engine/protocol.ts";
import { isSysex } from "../engine/remotes.ts";

/** Where a screen keeps its connections (its browser: another laptop has other devices). */
export const REMOTE_KEY = storageKey("remote");
/** The latency of a remote device's output on a screen, unless set (ms). */
export const DEFAULT_LATENCY = 10;
/** How many answers to pings are kept (the one with the smallest round trip is taken). */
const PINGS_KEPT = 8;

/** The screen's own MIDI (Web MIDI in the page; a fake in the tests). `at`: the page's time (performance.now) a message is to be played at. */
export interface LocalMidi {
  inputs(): string[];
  outputs(): string[];
  send(output: string, bytes: number[], at?: number): void;
  onMessage: ((input: string, bytes: number[], at: number) => void) | null;
}

/** what a screen sends for its remote devices */
export type RemoteMessage = Extract<ToEngine, { t: "remote-in" | "remote-plays" | "clock-ping" }>;

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export interface Connection { input?: string; output?: string; latency: number }

export class RemoteMidi {
  private readonly o: { send(m: RemoteMessage): void; now(): number; screen: string; storage: Store | null; midi: LocalMidi };
  private conns: Record<string, Connection> = {};
  /** answers to pings: the round trip and the offset (the engine's time minus the page's) */
  private pongs: { rtt: number; offset: number }[] = [];
  /** the latest time something was scheduled on each local output */
  private last = new Map<string, number>();
  /** the notes on per local output: channel and note */
  private on = new Map<string, Set<number>>();

  constructor(o: { send(m: RemoteMessage): void; now(): number; screen: string; storage: Store | null; midi: LocalMidi }) {
    this.o = o;
    this.conns = this.load();
    o.midi.onMessage = (input, bytes, at) => this.fromInput(input, bytes, at);
  }

  /** the connections of this screen, by remote device */
  connections(): Record<string, Connection> {
    return structuredClone(this.conns);
  }

  /** connect a local input or output to a remote device (null: none), or set its latency; kept in the browser */
  connect(name: string, part: { input?: string | null; output?: string | null; latency?: number }): void {
    const was = this.conns[name] ?? { latency: DEFAULT_LATENCY };
    const next: Connection = { ...was };
    if (part.input !== undefined) {
      if (part.input === null) delete next.input;
      else next.input = part.input;
    }
    if (part.output !== undefined) {
      if (part.output === null) delete next.output;
      else next.output = part.output;
    }
    if (part.latency !== undefined) next.latency = Math.max(0, Math.min(1000, Math.round(part.latency)));
    // (an output let go of: what it plays ends, unless another remote device still plays on it)
    if (was.output !== undefined && was.output !== next.output && !Object.entries(this.conns).some(([n, c]) => n !== name && c.output === was.output)) this.release(was.output);
    if (next.input === undefined && next.output === undefined && next.latency === DEFAULT_LATENCY) delete this.conns[name];
    else this.conns[name] = next;
    this.save();
    if (was.output !== next.output) this.tellPlays();
  }

  /** a remote device renamed or removed in the project: its connection follows (to: null, it goes) */
  renamed(from: string, to: string | null): void {
    const c = this.conns[from];
    if (!c) return;
    if (to === null) this.connect(from, { input: null, output: null, latency: DEFAULT_LATENCY });
    else {
      delete this.conns[from];
      this.conns[to] = c;
      this.save();
      this.tellPlays();
    }
  }

  /** the link to the server is (again) there: compare the clocks, say what this screen plays */
  hello(): void {
    // (the server may have started again since: its clock is another one)
    this.pongs.length = 0;
    for (let k = 0; k < 3; k++) this.ping();
    this.tellPlays();
  }

  ping(): void {
    this.o.send({ t: "clock-ping", screen: this.o.screen, sent: this.o.now() });
  }

  /** a message of the server for the remote devices */
  heard(m: FromEngine): void {
    if (m.t === "clock-pong") {
      const rtt = this.o.now() - m.sent;
      this.pongs.push({ rtt, offset: m.at - (m.sent + rtt / 2) });
      if (this.pongs.length > PINGS_KEPT) this.pongs.shift();
      return;
    }
    if (m.t !== "remote-out" || isSysex(m.bytes)) return;
    const c = this.conns[m.name];
    if (!c?.output) return;
    this.track(c.output, m.bytes);
    const at = this.offset() === null ? undefined : m.at - this.offset()! + c.latency;
    const later = at !== undefined && at > this.o.now();
    if (later) this.last.set(c.output, Math.max(this.last.get(c.output) ?? 0, at));
    this.o.midi.send(c.output, m.bytes, later ? at : undefined);
  }

  /** end the notes this screen played (on one local output, or on all): their note-offs, and sustain off on their channels */
  release(output?: string): void {
    for (const [out, notes] of this.on) {
      if (output !== undefined && out !== output) continue;
      const channels = new Set<number>();
      // (after what is still scheduled there: a note-on due later would else sound on)
      const last = this.last.get(out);
      const at = last !== undefined && last > this.o.now() ? last : undefined;
      for (const k of notes) {
        const ch = k >> 7;
        channels.add(ch);
        this.o.midi.send(out, [0x80 | ch, k & 0x7f, 0], at);
      }
      for (const ch of channels) this.o.midi.send(out, [0xb0 | ch, 64, 0], at);
      this.on.delete(out);
    }
  }

  /** the offset of the engine's clock to the page's: from the answer with the smallest round trip (null: none yet) */
  private offset(): number | null {
    if (this.pongs.length === 0) return null;
    return this.pongs.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  }

  private fromInput(input: string, bytes: number[], at: number): void {
    if (isSysex(bytes)) return;
    const engineAt = at + (this.offset() ?? 0);
    for (const [name, c] of Object.entries(this.conns)) if (c.input === input) this.o.send({ t: "remote-in", screen: this.o.screen, name, bytes: [...bytes], at: engineAt });
  }

  /** the notes on of a local output, as the bytes going there say */
  private track(output: string, bytes: number[]): void {
    const kind = bytes[0] & 0xf0;
    if (kind !== 0x90 && kind !== 0x80) return;
    const key = ((bytes[0] & 0x0f) << 7) | (bytes[1] & 0x7f);
    let notes = this.on.get(output);
    if (kind === 0x90 && bytes[2] > 0) {
      if (!notes) this.on.set(output, (notes = new Set()));
      notes.add(key);
    } else notes?.delete(key);
  }

  private tellPlays(): void {
    this.o.send({ t: "remote-plays", screen: this.o.screen, names: Object.keys(this.conns).filter((n) => this.conns[n].output !== undefined) });
  }

  private load(): Record<string, Connection> {
    try {
      const raw = JSON.parse(this.o.storage?.getItem(REMOTE_KEY) ?? "{}") as Record<string, Partial<Connection>>;
      const out: Record<string, Connection> = {};
      for (const [name, c] of Object.entries(raw)) {
        if (!c || typeof c !== "object") continue;
        out[name] = { ...(typeof c.input === "string" ? { input: c.input } : {}), ...(typeof c.output === "string" ? { output: c.output } : {}), latency: typeof c.latency === "number" ? c.latency : DEFAULT_LATENCY };
      }
      return out;
    } catch {
      return {};
    }
  }

  private save(): void {
    try {
      this.o.storage?.setItem(REMOTE_KEY, JSON.stringify(this.conns));
    } catch {
      // storage may be blocked: the connections last as long as the page
    }
  }
}

/** The screen's own MIDI through Web MIDI (Chrome): asked for only when it is first needed (`start`), without SysEx. The names are those Chrome gives the ports. */
export class WebLocalMidi implements LocalMidi {
  onMessage: ((input: string, bytes: number[], at: number) => void) | null = null;
  /** the ports came or went (the menus follow) */
  onPorts: (() => void) | null = null;
  private access: MIDIAccess | null = null;
  private starting: Promise<string | null> | null = null;

  /** ask the browser for MIDI (once): null, or what went wrong */
  start(): Promise<string | null> {
    this.starting ??= (async () => {
      if (typeof navigator === "undefined" || !navigator.requestMIDIAccess) {
        this.starting = null;
        return window.isSecureContext === false ? `Chrome gives MIDI only to secure pages: open chrome://flags/#unsafely-treat-insecure-origin-as-secure, add ${location.origin}, relaunch Chrome` : "this browser has no Web MIDI (Chrome on a computer has)";
      }
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
      } catch (e) {
        // (asked again on the next click: the user may allow it meanwhile)
        this.starting = null;
        return `no MIDI: ${e instanceof Error ? e.message : String(e)} (allow MIDI devices for this site: the icon left of the address)`;
      }
      const listen = (): void => {
        for (const input of this.access!.inputs.values()) {
          input.onmidimessage = (ev) => {
            if (ev.data) this.onMessage?.(input.name ?? input.id, Array.from(ev.data), ev.timeStamp);
          };
        }
      };
      listen();
      this.access.onstatechange = () => {
        listen();
        this.onPorts?.();
      };
      this.onPorts?.();
      return null;
    })();
    return this.starting;
  }

  get started(): boolean {
    return this.access !== null;
  }

  inputs(): string[] {
    return this.access ? [...this.access.inputs.values()].map((p) => p.name ?? p.id) : [];
  }

  outputs(): string[] {
    return this.access ? [...this.access.outputs.values()].map((p) => p.name ?? p.id) : [];
  }

  send(output: string, bytes: number[], at?: number): void {
    const port = this.access ? [...this.access.outputs.values()].find((p) => (p.name ?? p.id) === output) : undefined;
    try {
      if (at === undefined) port?.send(bytes);
      else port?.send(bytes, at);
    } catch {
      // (a port that went away while it was sent to)
    }
  }
}
