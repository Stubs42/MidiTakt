// midi-in: a normal module. It listens to its own device and channel; the live path hands it the messages that come from there
// (`StageRuntime.midi`), and at its place in the strip it puts the keys, the controllers and the program on its outputs.

import { SIGNAL_LENGTH_MAX, SIGNAL_MAX, from7 } from "../../platform/signal.ts";
import { systemLength } from "../../platform/live.ts";
import type { LiveListener, LiveNode, StageRuntime } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import { rowsOf } from "./ops.ts";

/** What a MIDI in listens to, as the live path and its runtime see it. */
export interface MidiInListener extends LiveListener {
  /** how many voices the keys have (1: a mono line, the last key that is down) */
  voices: number;
  /** the controller numbers and the key notes of its rows */
  rows: { ccs: number[]; keys: number[] };
}

/** a key: its note, its velocity and its pressure (aftertouch, 0..127) */
type Key = { note: number; vel: number; pressure: number };
type Slot = Key & { held: boolean; age: number };

/** What a MIDI in keeps: the keys that are down, its voices, the last value of each controller, the controllers and program changes that came in this pass. */
export class MidiInRuntime implements StageRuntime {
  private keys: Key[] = [];
  /** the voices of a MIDI in with more than one: the key each holds, its velocity, whether the key is still down, and when it was given (the oldest is taken when all are used) */
  private slots: Slot[] = [];
  private age = 0;
  /** the voices that were down last (their pitch and velocity stay as signals after the keys are up) */
  private lastVoices: Key[] = [];
  /** a note-on that came since the last evaluation / in this one: the gate is high in the evaluation after a key went down, even if the key is up again */
  private pendingOn: Key | null = null;
  private onNow: Key | null = null;
  /** the last value of each controller (number → 0..127): saved with the project */
  ccs: Record<number, number> = {};
  /** the controller messages that came in since the last evaluation, in order, and those that evaluation shows */
  private inbox: [number, number][] = [];
  private shown: [number, number][] = [];
  private bank: { msb?: number; lsb?: number } = {};
  private program: { program: number; msb?: number; lsb?: number } | null = null;
  private programEvents = 0;
  private programShown = 0;
  /** the system messages of its device (song position, song select, MTC quarter frames, tune request, active sensing), raw, since the last evaluation / in this one */
  private sysInbox: number[] = [];
  private sysShown: number[] = [];
  /** the clock ticks and the transport of its device since the last evaluation / in this one (as a Clock module gives them) */
  private beat = { ticks: 0, start: false, stop: false, cont: false };
  private beatShown = { ticks: 0, start: false, stop: false, cont: false };
  /** the channel it listens to (the controllers it passes on keep it; MIDI out puts its own) */
  private channel = 1;
  /** the last channel pressure (a key that goes down starts with it) and the last pitch bend (14 bit; undefined: none came yet) */
  private channelPressure = 0;
  private bend: number | undefined;
  /** what it listens to: another device, channel or number of voices lets go of the keys and forgets the program */
  private settings = "";
  savedRev = 0;

  /** The listener as the chain has it now: a change of device, channel or voices lets go of the keys (the gate falls, MIDI out ends the notes). */
  settle(l: MidiInListener): void {
    this.channel = l.channel;
    const key = `${l.device}|${l.channel}|${l.voices}`;
    if (key === this.settings) return;
    const first = this.settings === "";
    this.settings = key;
    if (first) return;
    this.up();
    this.bank = {};
    this.program = null;
    this.programEvents = 0;
    this.channelPressure = 0;
    this.bend = undefined;
  }

  midi(bytes: readonly number[], listener: LiveListener): boolean {
    const l = listener as MidiInListener;
    this.settle(l);
    if (bytes[0] >= 0xf0) {
      this.system(bytes);
      return false;
    }
    const kind = bytes[0] & 0xf0;
    if (kind === 0xb0 && bytes.length >= 3 && bytes[1] <= 0x7f && bytes[2] <= 0x7f) {
      if (this.ccs[bytes[1]] !== bytes[2]) this.savedRev++;
      this.ccs[bytes[1]] = bytes[2];
      if (this.inbox.length < SIGNAL_LENGTH_MAX) this.inbox.push([bytes[1], bytes[2]]);
      if (bytes[1] === 0) this.bank.msb = bytes[2];
      else if (bytes[1] === 32) this.bank.lsb = bytes[2];
      return false;
    }
    // aftertouch: channel pressure is the pressure of every voice; poly pressure is the pressure of the voice of its key
    if (kind === 0xd0 && bytes.length >= 2 && bytes[1] <= 0x7f) {
      this.channelPressure = bytes[1];
      for (const k of this.keys) k.pressure = bytes[1];
      for (const s of this.slots) s.pressure = bytes[1];
      // (a mono voice whose key is up still sounds its release: it follows the pressure too, as a released voice of several does)
      for (const v of this.lastVoices) v.pressure = bytes[1];
      return false;
    }
    if (kind === 0xa0 && bytes.length >= 3 && bytes[1] <= 0x7f && bytes[2] <= 0x7f) {
      for (const k of this.keys) if (k.note === bytes[1]) k.pressure = bytes[2];
      for (const s of this.slots) if (s.held && s.note === bytes[1]) s.pressure = bytes[2];
      return false;
    }
    if (kind === 0xe0 && bytes.length >= 3 && bytes[1] <= 0x7f && bytes[2] <= 0x7f) {
      this.bend = bytes[1] | (bytes[2] << 7);
      return false;
    }
    if (kind === 0xc0 && bytes.length >= 2 && bytes[1] <= 0x7f) {
      this.program = { program: bytes[1], ...this.bank };
      this.programEvents++;
      return false;
    }
    if ((kind !== 0x90 && kind !== 0x80) || bytes.length < 3 || bytes[1] > 0x7f || bytes[2] > 0x7f) return false;
    const down = kind === 0x90 && bytes[2] > 0;
    // the keys that are down are known whether the notes pass or not
    this.keys = this.keys.filter((k) => k.note !== bytes[1]);
    // the evaluation that saw the key down is over: with the key up the gate is low again
    if (this.onNow?.note === bytes[1]) this.onNow = null;
    if (down) {
      this.keys.push({ note: bytes[1], vel: bytes[2], pressure: this.channelPressure });
      this.pendingOn = { note: bytes[1], vel: bytes[2], pressure: this.channelPressure };
    }
    this.allocate(down, bytes[1], bytes[2], l.voices);
    return down;
  }

  /** A system message of its device (no channel): the clock and the transport, or one that goes on `system` whole. Reset (FF) and SysEx are not taken here. */
  private system(bytes: readonly number[]): void {
    const s = bytes[0];
    if (s === 0xf8) this.beat.ticks = Math.min(SIGNAL_LENGTH_MAX, this.beat.ticks + 1);
    else if (s === 0xfa) this.beat.start = true;
    else if (s === 0xfb) this.beat.cont = true;
    else if (s === 0xfc) this.beat.stop = true;
    else {
      const length = systemLength(s);
      if (length === 0 || bytes.length < length || this.sysInbox.length + length > SIGNAL_LENGTH_MAX) return;
      const message = bytes.slice(0, length);
      if (message.slice(1).some((b) => b > 0x7f)) return;
      this.sysInbox.push(...message);
    }
  }

  /**
   * A key went down or up and the MIDI in has more than one voice: the key gets a voice of its own (the lowest that is free; when all are used the oldest is taken),
   * and when it goes up the voice lets go of the gate but keeps the pitch. With one voice nothing is kept here: the voice is the last key that is down.
   */
  private allocate(down: boolean, note: number, vel: number, voices: number): void {
    if (voices <= 1) {
      this.slots = [];
      return;
    }
    if (down) {
      let i = this.slots.findIndex((s) => s.note === note);
      if (i < 0) {
        for (let k = 0; k < voices && i < 0; k++) if (!this.slots[k] || !this.slots[k].held) i = k;
        if (i < 0) i = this.slots.reduce((best, s, k) => (s.age < this.slots[best].age ? k : best), 0);
      }
      this.slots[i] = { note, vel, pressure: this.channelPressure, held: true, age: ++this.age };
    } else {
      const s = this.slots.find((x) => x.note === note && x.held);
      if (s) s.held = false;
    }
  }

  /** The evaluation begins: the key that went down since the last one is the key of this one; the controllers and program changes since the last one are what it shows (once). */
  begin(): void {
    this.onNow = this.pendingOn;
    this.pendingOn = null;
    this.shown = this.inbox;
    this.inbox = [];
    this.programShown = this.programEvents;
    this.programEvents = 0;
    this.sysShown = this.sysInbox;
    this.sysInbox = [];
    this.beatShown = this.beat;
    this.beat = { ticks: 0, start: false, stop: false, cont: false };
  }

  /** What it puts on its outputs now (the module's own names, without its id). */
  outputs(rows: { ccs: number[]; keys: number[] }, put: (out: string, v: number[]) => void): void {
    // the voices of the keys as signals (one value for each voice): what a module that takes values reads from the pitch, velocity and gate outputs
    let slots: (Key & { held: boolean })[] = this.slots.length > 0 ? this.slots : this.keys.length > 0 ? [{ ...this.keys[this.keys.length - 1], held: true }] : [];
    // a key that went down since the evaluation before is high in this one, even if it is up again already (a gate is never missed)
    const on = this.onNow;
    if (on && this.slots.length === 0 && !slots.some((x) => x.note === on.note && x.held)) slots = [{ ...on, held: true }];
    if (slots.length > 0) this.lastVoices = slots.map((x) => ({ note: x.note, vel: x.vel, pressure: x.pressure }));
    put("gate", slots.length > 0 ? slots.map((x) => (x.held ? SIGNAL_MAX : 0)) : this.lastVoices.map(() => 0));
    const voices: Key[] = slots.length > 0 ? slots : this.lastVoices;
    put("pitch", voices.map((x) => from7(x.note)));
    put("velocity", voices.map((x) => from7(x.vel)));
    // the pressure of each voice, and the bend (14 bit, as it came)
    put("aftertouch", voices.map((x) => from7(x.pressure)));
    put("pitchbend", this.bend === undefined ? [] : [this.bend]);
    put("modwheel", this.ccs[1] !== undefined ? [from7(this.ccs[1])] : []);
    // the controller messages that came in this pass, as two lists of the same length
    put("ccnumber", this.shown.map(([n]) => from7(n)));
    put("ccvalue", this.shown.map(([, v]) => from7(v)));
    // the controllers without a pair of their own (0 and 32 are the bank, 1 the mod wheel), raw
    const status = 0xb0 | (this.channel - 1);
    put("controllers", this.shown.flatMap(([n, v]) => (n === 0 || n === 1 || n === 32 ? [] : [status, n, v])));
    const p = this.program;
    put("program", p ? [from7(p.program)] : []);
    put("bank msb", p?.msb === undefined ? [] : [from7(p.msb)]);
    put("bank lsb", p?.lsb === undefined ? [] : [from7(p.lsb)]);
    put("program change", Array<number>(this.programShown).fill(SIGNAL_MAX));
    for (const n of rows.ccs) put(`cc ${n}`, this.ccs[n] !== undefined ? [from7(this.ccs[n])] : []);
    for (const n of rows.keys) put(`key ${n}`, [this.keys.some((k) => k.note === n) || this.onNow?.note === n ? SIGNAL_MAX : 0]);
    // the system messages, the clock and the transport of its device
    put("system", this.sysShown);
    const b = this.beatShown;
    put("clock", Array<number>(b.ticks).fill(SIGNAL_MAX));
    put("start", b.start ? [SIGNAL_MAX] : []);
    put("stop", b.stop ? [SIGNAL_MAX] : []);
    put("continue", b.cont ? [SIGNAL_MAX] : []);
  }

  /** The pass over the Tracks is over: the controllers and program changes the last evaluation showed are gone. Returns whether there were any. */
  endFrame(): boolean {
    const b = this.beatShown;
    const had = this.shown.length > 0 || this.programShown > 0 || this.sysShown.length > 0 || b.ticks > 0 || b.start || b.stop || b.cont;
    this.shown = [];
    this.programShown = 0;
    this.sysShown = [];
    this.beatShown = { ticks: 0, start: false, stop: false, cont: false };
    return had;
  }

  /** stop, panic, another route: the keys and the voices are gone; the controller values and the program stay */
  up(): void {
    this.keys = [];
    this.slots = [];
    this.pendingOn = null;
    this.onNow = null;
  }

  /** the controller values are kept over a reload */
  save(): unknown {
    return Object.keys(this.ccs).length > 0 ? { ccs: { ...this.ccs } } : undefined;
  }

  load(data: unknown): void {
    const values = (data as { ccs?: unknown } | null)?.ccs;
    if (!values || typeof values !== "object") return;
    for (const [n, v] of Object.entries(values as Record<string, unknown>)) {
      const cc = Number(n);
      if (Number.isInteger(cc) && cc >= 0 && cc <= 127 && typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 127) this.ccs[cc] = v;
    }
  }
}

const channelOf = (c: Chain, at: number): number => Math.round(c.modules[at].knobs.find((k) => k.id === "ch")?.value ?? 1);
const voicesOf = (c: Chain, at: number): number => Math.max(1, Math.min(16, Math.round(c.modules[at].knobs.find((k) => k.id === "voices")?.value ?? 1)));

/** (one factory for every route: two routes of the same chain are equal) */
const makeRuntime = (): MidiInRuntime => new MidiInRuntime();

/** What the MIDI in at `at` listens to (an empty device: nothing comes from a port). */
export function midiInListener(c: Chain, at: number): MidiInListener {
  const m = c.modules[at];
  return { id: m.id, device: m.device ?? "", channel: channelOf(c, at), voices: voicesOf(c, at), rows: rowsOf(m), make: makeRuntime };
}

/** The MIDI in at its place in the strip: what came in is on its outputs. */
export function midiInNode(c: Chain, at: number): LiveNode {
  const l = midiInListener(c, at);
  return {
    id: l.id,
    events: ["ccnumber", "ccvalue", "controllers", "program change", "sysex", "system", "clock", "start", "stop", "continue"],
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(l.id, l.make) as MidiInRuntime | undefined;
      if (!rt) return;
      rt.settle(l);
      rt.begin();
      rt.outputs(l.rows, (out, v) => write(out, v));
    },
  };
}
