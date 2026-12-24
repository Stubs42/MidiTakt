// Mix: a normal module (stage 3 part B). Its node keeps the bank of mutes and solos in its runtime and applies all armed controls on sync. Level and pan writes
// affect the outputs immediately and stay available to the page until the chain carries the new knob settings.

import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import type { LiveContext, LiveNode, LiveTrigger, NodeCommand, StageRuntime } from "../../platform/live.ts";
import { Rise, triggerLevel } from "../../platform/rise.ts";
import type { Signal } from "../../platform/signal.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { gatesOf, isHigh, levelOfSignal, signalOfLevel, signalOfPan, sized, MIX_LEVEL_DEF, MIX_PAN_DEF, MIX_SLOTS, MIX_SYNCS } from "./core.ts";
import type { MixArmed, MixSlotData } from "./core.ts";
import { chansOf, orderOf, slotFilled, slotOf, voiceCountOf, volumeOn } from "./ops.ts";

/**
 * A Mix module's settings: the channels (voices) of its five lists, the faders, the pans, the memory slots and the cables it reads. The bank of mutes and solos is its runtime's
 * (MixRuntime), so a press lands on its sync event without a round trip to the page.
 */
export interface MixSettings {
  id: string;
  /** the number of voices in the five lists: the highest index ever used plus one (a removed voice keeps its index) */
  voices: number;
  /** which channel stands at each voice (-1: none): a channel whose voice index was set takes its mute and solo along */
  chans: readonly number[];
  /** Null at a removed voice index. Otherwise these are the chain's controls and cables. */
  controls: readonly ({
    level: number;
    pan: number;
    readLevel(ctx: LiveContext, base?: number): number;
    readPan(ctx: LiveContext, base?: number): number;
    muteOn: LiveTrigger | null;
    soloOn: LiveTrigger | null;
  } | null)[];
  /** the 16 memory slots, by voice, including initialized settings for unstored slots */
  slots: readonly MixSlotData[];
  filled: boolean[];
  /** the reference lists in: the mute, the solo and the level of the channel of each voice (null: not connected) */
  refMutes(ctx: LiveContext): Signal | null;
  refSolos(ctx: LiveContext): Signal | null;
  refVolumes(ctx: LiveContext): Signal | null;
  /** the six sync inputs, and the manual one (a rise commits what is armed) */
  syncTriggers: readonly (LiveTrigger | null)[];
  syncOn: LiveTrigger | null;
  /** a rise on `load` loads the selected memory slot */
  loadOn: LiveTrigger | null;
  /** which of the six sync inputs lands a press (the `sync` knob, 1..6; it may come from a cable) */
  sync(ctx: LiveContext): number;
  /** the number on `mem` (1..16; null: not connected) */
  mem(ctx: LiveContext): number | null;
  /** what a change of the number on `mem` does: 0 nothing, 1 load the slot */
  memChange: number;
  /** `hold`: the six sync inputs are ignored (only `Sync` lands what is armed) */
  hold(ctx: LiveContext): boolean;
  /** the `volume` toggle of the memory: on, a load arms the faders and the pans too (off: its mutes and solos alone, and the hand is left where it is) */
  volume: boolean;
}

/** What a Mix keeps over a reload: the bank as it sounds and the selected slot. */
export interface MixKept {
  bank: { mute: boolean[]; solo: boolean[] };
  selected: number;
}

/** A pending value of a button: what it will stand at, or nothing while it stands there already (a press arms one, a load arms every button of a slot). */
const armOf = (now: boolean, target: boolean): MixArmed => (target === now ? 0 : target ? 1 : -1);

/** A slot number as the memory has it (0..15). */
const slotIn = (slot: number): number => Math.max(0, Math.min(MIX_SLOTS - 1, Math.round(slot)));

/** The commands the page sends to the bank of a Mix module. */
export type MixCommand =
  /** arm the mute or the solo of a channel (voice `voice`, 0 based): it lands on the next sync event, or at once on `Sync` */
  | { op: "press"; voice: number; which: "mute" | "solo" }
  /** commit everything pending now (the `Sync` button, whatever the `sync` knob says and while `hold` is on) */
  | { op: "sync" }
  /** arm every channel muted / unmuted, or every solo off */
  | { op: "muteAll" }
  | { op: "unmuteAll" }
  | { op: "clearSolo" }
  /** select a memory slot (the ghost of the channels follows it) — and load it too while `Load on slot change` is on */
  | { op: "select"; slot: number }
  /**
   * arm a memory slot as a press arms a button: its mutes and solos wait for the next sync event (or for `Sync`), and — while the `volume` toggle is on — its faders and pans wait
   * with them: nothing changes until that event lands them
   */
  | { op: "load"; slot: number };

/** What the page may show: the bank as it sounds, what is armed, the memory and the ghost of the selected slot. */
export interface MixViewState {
  /** the mute and the solo of each channel, as they sound (voice i is channel i + 1) */
  mute: boolean[];
  solo: boolean[];
  /** the pending value of each button: 1 will be on, -1 will be off, 0 nothing is pending */
  armedMute: MixArmed[];
  armedSolo: MixArmed[];
  /** `hold` is on: what is armed waits (steady red) instead of blinking until its sync */
  hold: boolean;
  /** the number of the selected sync input (1..6), as the knob says */
  sync: number;
  /** the faders as they are now (the value a `volumes` list wrote is in `took` as well) */
  levels: number[];
  /** the pans as they are now (0 left, 64 the middle, 127 right) */
  pans: number[];
  /** which memory slots hold something, and which one is selected */
  filled: boolean[];
  slot: number;
  /** what the selected slot holds (the ghost), or null when it is empty */
  ghost: MixSlotData | null;
  /** the levels and the pans a `volumes` list wrote, or a loaded memory slot landed on its sync (the page writes them into the faders and the pan knobs) */
  took: { voice: number; level?: number; pan?: number }[];
}

export class MixRuntime implements StageRuntime {
  /** the bank as it sounds, by voice */
  mute: boolean[] = [];
  solo: boolean[] = [];
  /** the pending value of each button */
  armedMute: MixArmed[] = [];
  armedSolo: MixArmed[] = [];
  /** the faders and the pans a load armed (null: nothing pending for that voice): they land with the buttons, on the same sync event */
  armedLevels: (number | null)[] = [];
  armedPans: (number | null)[] = [];
  /** the memory slots as the chain has them, and which one is selected */
  slots: readonly (MixSlotData | null)[] = Array.from({ length: MIX_SLOTS }, () => null);
  filled: boolean[] = Array.from({ length: MIX_SLOTS }, () => false);
  selected = 0;
  /** the number on `mem` at the evaluation before (null: not connected, or not seen yet) */
  memSeen: number | null = null;
  /** the faders as they were at the last evaluation (what a store keeps) */
  levels: number[] = [];
  /** the pans as they were at the last evaluation */
  pans: number[] = [];
  /** The latest engine writes, held until the chain contains the corresponding knob settings. */
  took: { voice: number; level?: number; pan?: number }[] = [];
  /** the number of the selected sync input now */
  sync = 1;
  /** `hold` as the last evaluation read it (the view blinks by it) */
  holdOn = false;
  /** what each reference had at the last evaluation (null: nothing, or a voice past the end of the list) */
  refMute: (boolean | null)[] = [];
  refSolo: (boolean | null)[] = [];
  refVolume: (number | null)[] = [];

  acknowledgeControls(controls: MixSettings["controls"]): void {
    if (!this.took.length) return;
    this.took = this.took.flatMap(({ voice, level, pan }) => {
      const control = controls[voice];
      if (!control) return [];
      const pending = {
        ...(level !== undefined && control.level !== level ? { level } : {}),
        ...(pan !== undefined && control.pan !== pan ? { pan } : {}),
      };
      return pending.level === undefined && pending.pan === undefined ? [] : [{ voice, ...pending }];
    });
  }

  toggleButton(voice: number, which: "mute" | "solo"): void {
    const bank = which === "mute" ? this.mute : this.solo;
    const armed = which === "mute" ? this.armedMute : this.armedSolo;
    const shown = armed[voice] === 0 ? bank[voice] : armed[voice] === 1;
    armed[voice] = shown === bank[voice] ? (shown ? -1 : 1) : 0;
  }

  writeControl(voice: number, level: number | null, pan: number | null = null): void {
    const previous = this.took.find((write) => write.voice === voice);
    const write = { ...previous, voice, ...(level !== null ? { level } : {}), ...(pan !== null ? { pan } : {}) };
    this.took = [...this.took.filter((entry) => entry.voice !== voice), write];
  }

  readControls(controls: MixSettings["controls"], ctx: LiveContext): boolean {
    const writes = new Map(this.took.map((write) => [write.voice, write]));
    const levels = controls.map((control, i) => control?.readLevel(ctx, writes.get(i)?.level) ?? 0);
    const pans = controls.map((control, i) => control?.readPan(ctx, writes.get(i)?.pan) ?? 0);
    const changed = levels.some((v, i) => v !== this.levels[i]) || pans.some((v, i) => v !== this.pans[i]);
    this.levels = levels;
    this.pans = pans;
    return changed;
  }

  view(): MixViewState {
    const n = Math.max(this.mute.length, this.solo.length);
    return {
      mute: sized(this.mute, n, () => false),
      solo: sized(this.solo, n, () => false),
      armedMute: sized(this.armedMute, n, () => 0 as MixArmed),
      armedSolo: sized(this.armedSolo, n, () => 0 as MixArmed),
      hold: this.holdOn,
      sync: this.sync,
      levels: this.levels.slice(0, n),
      pans: sized(this.pans, n, () => MIX_PAN_DEF).slice(0, n),
      filled: this.filled.slice(),
      slot: this.selected,
      ghost: this.slots[this.selected] ?? null,
      took: this.took.map((write) => ({ ...write })),
    };
  }

  /** goes up when the bank or the selected slot changed (a press landed, a slot was selected or loaded): the page saves then, and its history follows it */
  savedRev = 0;
  /** the settings of the last evaluation (a command of the page works with them) */
  private settings: MixSettings | null = null;
  /** the levels each trigger input saw at its last look, by input */
  private rises = new Map<string, Rise>();

  /** The route changes or the sound is released: the bank stays as it is (it is what the project keeps). */
  up(): void {}

  /** A rise on a trigger input at this evaluation (not connected: none). */
  private rose(input: string, t: LiveTrigger | null, ctx: LiveContext): boolean {
    if (!t) return false;
    let rise = this.rises.get(input);
    if (!rise) this.rises.set(input, (rise = new Rise()));
    return rise.of(triggerLevel(ctx, t.key));
  }

  /** which channel stood at each voice at the evaluation before (null: none seen yet) */
  private chans: readonly number[] | null = null;

  /** The arrays as long as the module's voices; a removed voice is off and forgets what it had. */
  private fit(mx: MixSettings): void {
    const n = Math.max(1, Math.round(mx.voices));
    // a channel at another voice now (its voice index was set): what it has as it sounds and what is armed for it go along
    const before = this.chans;
    this.chans = mx.chans.slice();
    if (before && (before.length !== mx.chans.length || before.some((x, i) => x !== mx.chans[i]))) {
      const from = (v: number): number => (mx.chans[v] ?? -1) < 0 ? -1 : before.indexOf(mx.chans[v]);
      const take = <T,>(list: T[], none: T): T[] => Array.from({ length: n }, (_x, v) => (from(v) < 0 ? none : list[from(v)] ?? none));
      this.mute = take(this.mute, false);
      this.solo = take(this.solo, false);
      this.armedMute = take(this.armedMute, 0 as MixArmed);
      this.armedSolo = take(this.armedSolo, 0 as MixArmed);
      this.armedLevels = take(this.armedLevels, null);
      this.armedPans = take(this.armedPans, null);
      this.refMute = take(this.refMute, null);
      this.refSolo = take(this.refSolo, null);
      this.refVolume = take(this.refVolume, null);
      this.levels = take(this.levels, MIX_LEVEL_DEF);
      this.pans = take(this.pans, MIX_PAN_DEF);
      this.took = [];
      this.savedRev++;
    }
    if (this.mute.length !== n || this.armedMute.length !== n) {
      this.mute = sized(this.mute, n, () => false);
      this.solo = sized(this.solo, n, () => false);
      this.armedMute = sized(this.armedMute, n, () => 0 as MixArmed);
      this.armedSolo = sized(this.armedSolo, n, () => 0 as MixArmed);
      this.armedLevels = sized(this.armedLevels, n, () => null);
      this.armedPans = sized(this.armedPans, n, () => null);
      this.refMute = sized(this.refMute, n, () => null);
      this.refSolo = sized(this.refSolo, n, () => null);
      this.refVolume = sized(this.refVolume, n, () => null);
      this.levels = sized(this.levels, n, () => MIX_LEVEL_DEF);
      this.pans = sized(this.pans, n, () => MIX_PAN_DEF);
    }
    for (let i = 0; i < n; i++) {
      if (mx.controls[i]) continue;
      this.mute[i] = this.solo[i] = false;
      this.armedMute[i] = this.armedSolo[i] = 0;
      this.armedLevels[i] = this.armedPans[i] = null;
      this.refMute[i] = this.refSolo[i] = this.refVolume[i] = null;
      this.rises.delete(`mute ${i + 1}`);
      this.rises.delete(`solo ${i + 1}`);
    }
  }

  /** A reference `mutes` / `solos` list writes the bank: a voice past the end of the list is off. False: nothing connected (the bank is left alone). */
  private refGates(mx: MixSettings, sig: Signal | null, last: (boolean | null)[], bank: boolean[]): boolean {
    if (sig === null) {
      last.fill(null);
      return false;
    }
    let touched = false;
    for (let i = 0; i < mx.voices; i++) {
      if (!mx.controls[i]) continue;
      const on = gateAt(sig, i);
      if (last[i] === on) continue;
      last[i] = on;
      if (bank[i] !== on) {
        bank[i] = on;
        touched = true;
      }
    }
    return touched;
  }

  /** A reference `volumes` list: a voice past the end of the list is no write at all, a 0 inside the list is a real 0. */
  private refLevels(mx: MixSettings, sig: Signal | null): void {
    if (sig === null) {
      this.refVolume.fill(null);
      return;
    }
    for (let i = 0; i < mx.voices; i++) {
      if (!mx.controls[i]) continue;
      const level = levelAt(sig, i);
      if (level === null) {
        this.refVolume[i] = null;
        continue;
      }
      if (this.refVolume[i] === level) continue;
      this.refVolume[i] = level;
      this.writeControl(i, level);
    }
  }

  /** Commit armed buttons, levels, and pans on sync. True if the commit changed the bank or wrote a knob. */
  private commit(mx: MixSettings): boolean {
    let changed = false;
    const apply = (armed: MixArmed[], bank: boolean[]): void => {
      for (let i = 0; i < mx.voices; i++) {
        const v = armed[i] ?? 0;
        if (v === 0) continue;
        const on = v === 1;
        if (bank[i] !== on) {
          bank[i] = on;
          changed = true;
        }
        armed[i] = 0;
      }
    };
    apply(this.armedMute, this.mute);
    apply(this.armedSolo, this.solo);
    // Apply the levels and pans with the buttons. The page can persist the writes later.
    for (let i = 0; i < mx.voices; i++) {
      const level = this.armedLevels[i] ?? null;
      const pan = this.armedPans[i] ?? null;
      if (level === null && pan === null) continue;
      this.writeControl(i, level, pan);
      changed = true;
      this.armedLevels[i] = null;
      this.armedPans[i] = null;
    }
    return changed;
  }

  /**
   * A memory slot is armed, as a press arms a button: its mutes and solos wait for the next sync event, and — while the `volume` toggle is on — its faders and pans wait with them (a
   * button that stands where the slot has it is not pending; a pending fader always lands, since the hand may have moved it). An empty slot arms the initialized bank.
   */
  private loadSlot(mx: MixSettings, slot: number): boolean {
    const s = slotIn(slot);
    const data = mx.slots[s];
    if (!data) return false;
    for (let i = 0; i < mx.voices; i++) {
      if (!mx.controls[i]) continue;
      this.armedMute[i] = armOf(!!this.mute[i], !!data.mute[i]);
      this.armedSolo[i] = armOf(!!this.solo[i], !!data.solo[i]);
      this.armedLevels[i] = mx.volume ? data.levels[i] ?? MIX_LEVEL_DEF : null;
      this.armedPans[i] = mx.volume ? data.pans[i] ?? MIX_PAN_DEF : null;
    }
    this.selected = s;
    return true;
  }

  /** One evaluation: the references write the bank, the memory selects a slot, a sync event lands what is armed, and the faders and pans are read. */
  step(mx: MixSettings, ctx: LiveContext): void {
    this.settings = mx;
    this.fit(mx);
    let changed = false;
    this.acknowledgeControls(mx.controls);
    this.holdOn = mx.hold(ctx);
    this.slots = mx.slots;
    this.filled = mx.filled;
    if (this.selected >= this.slots.length) this.selected = Math.max(0, this.slots.length - 1);
    if (this.refGates(mx, mx.refMutes(ctx), this.refMute, this.mute)) changed = true;
    if (this.refGates(mx, mx.refSolos(ctx), this.refSolo, this.solo)) changed = true;
    this.refLevels(mx, mx.refVolumes(ctx));
    for (let i = 0; i < mx.voices; i++) {
      const control = mx.controls[i];
      if (!control) continue;
      for (const [which, trigger] of [["mute", control.muteOn], ["solo", control.soloOn]] as const) {
        const input = `${which} ${i + 1}`;
        if (!trigger) this.rises.delete(input);
        else if (this.rose(input, trigger, ctx)) this.toggleButton(i, which);
      }
    }
    // the number on `mem` selects a slot, and loads it when the choice says so (the first number it sees only selects)
    const num = mx.mem(ctx);
    if (num === null) this.memSeen = null;
    else {
      const slot = slotIn(num - 1);
      if (slot !== this.memSeen) {
        const first = this.memSeen === null;
        this.memSeen = slot;
        this.selected = slot;
        changed = true;
        if (!first && mx.memChange === 1) this.loadSlot(mx, slot);
      }
    }
    // (a load only arms: the bank changes when the sync event lands it, which is `commit` below)
    if (this.rose("load", mx.loadOn, ctx)) this.loadSlot(mx, this.selected);
    // a rise of the selected `sync n` (not while `hold` is on), or of the manual `sync`, commits everything pending
    const sel = Math.max(1, Math.min(MIX_SYNCS, Math.round(mx.sync(ctx))));
    this.sync = sel;
    const manual = this.rose("sync", mx.syncOn, ctx);
    const timed = !mx.hold(ctx) && this.rose(`sync ${sel}`, mx.syncTriggers[sel - 1], ctx);
    if ((manual || timed) && this.commit(mx)) changed = true;
    if (changed) this.savedRev++;
    this.readControls(mx.controls, ctx);
  }

  /**
   * The commands of the page (`{ op: "own", cmd }`, `cmd` a `MixCommand`): `press` arms a mute or a solo (it lands on the next sync event, or at once on `Sync`), `muteAll` / `unmuteAll` / `clearSolo` arm every
   * channel, `sync` commits everything pending now, `select` picks a memory slot (and loads it too when `Load on slot change` is on) and `load` arms a slot (its buttons, and its faders
   * and pans while `volume` is on) to land on that same event. Before the first evaluation there is nothing to command.
   */
  command(c: NodeCommand): void {
    const mx = this.settings;
    if (c.op !== "own" || !mx) return;
    const cmd = c.cmd as MixCommand;
    if (cmd.op === "sync") {
      if (this.commit(mx)) this.savedRev++;
      return;
    }
    if (cmd.op === "select") {
      const slot = slotIn(cmd.slot);
      this.selected = slot;
      // a click on a slot is deliberate, so with `Load on slot change` on it is the load as well including an empty slot. The first
      // number a cable brings still only selects, since connecting one is not a change
      if (mx.memChange === 1) this.loadSlot(mx, slot);
      this.savedRev++;
      return;
    }
    if (cmd.op === "load") {
      if (this.loadSlot(mx, cmd.slot)) this.savedRev++;
      return;
    }
    if (cmd.op === "muteAll" || cmd.op === "unmuteAll" || cmd.op === "clearSolo") {
      const target = cmd.op === "muteAll";
      const bank = cmd.op === "clearSolo" ? this.solo : this.mute;
      const armed = cmd.op === "clearSolo" ? this.armedSolo : this.armedMute;
      for (let i = 0; i < mx.voices; i++) if (mx.controls[i]) armed[i] = armOf(bank[i], target);
      return;
    }
    const i = Math.round(cmd.voice);
    if (mx.controls[i]) this.toggleButton(i, cmd.which);
  }

  /** What the Mix keeps: the bank as it sounds and the selected slot. */
  save(): MixKept {
    return { bank: { mute: this.mute.slice(), solo: this.solo.slice() }, selected: this.selected };
  }

  /** The bank and the slot a save gave: nothing is armed and nothing written waits (a removed voice stays off). */
  load(data: unknown): void {
    if (typeof data !== "object" || data === null) return;
    const s = data as { bank?: { mute?: unknown[]; solo?: unknown[] }; selected?: number };
    const n = this.settings ? this.settings.controls.length : Math.max(s.bank?.mute?.length ?? 0, s.bank?.solo?.length ?? 0);
    this.mute = Array.from({ length: n }, (_x, i) => s.bank?.mute?.[i] === true);
    this.solo = Array.from({ length: n }, (_x, i) => s.bank?.solo?.[i] === true);
    this.armedMute = [];
    this.armedSolo = [];
    this.armedLevels = [];
    this.armedPans = [];
    this.took = [];
    this.selected = slotIn(typeof s.selected === "number" && Number.isFinite(s.selected) ? s.selected : 0);
    if (this.settings) this.fit(this.settings);
  }
}


/** The settings of the Mix module at `at`: the voices, the faders, the pans, the memory and the cables it reads. */
export function mixSettings(c: Chain, at: number): MixSettings {
  const m = c.modules[at];
  const voices = voiceCountOf(m);
  const active = new Set(orderOf(m));
  const controls = Array.from({ length: voices }, (_, i) => {
    if (!active.has(i)) return null;
    const level = `level ${i + 1}`;
    const pan = `pan ${i + 1}`;
    return {
      level: m.knobs.find((k) => k.id === level)?.value ?? MIX_LEVEL_DEF,
      pan: m.knobs.find((k) => k.id === pan)?.value ?? MIX_PAN_DEF,
      readLevel: (ctx: LiveContext, base?: number) => Math.round(liveKnob(c, at, level, ctx, base)),
      readPan: (ctx: LiveContext, base?: number) => Math.round(liveKnob(c, at, pan, ctx, base)),
      muteOn: triggerOf(c, at, `mute ${i + 1}`),
      soloOn: triggerOf(c, at, `solo ${i + 1}`),
    };
  });
  return {
    id: m.id,
    voices,
    chans: chansOf(m),
    controls,
    slots: Array.from({ length: MIX_SLOTS }, (_x, s) => slotOf(m, s)),
    filled: Array.from({ length: MIX_SLOTS }, (_x, s) => slotFilled(m, s)),
    refMutes: (ctx) => liveSlot(c, at, "mutes", ctx),
    refSolos: (ctx) => liveSlot(c, at, "solos", ctx),
    refVolumes: (ctx) => liveSlot(c, at, "volumes", ctx),
    syncTriggers: Array.from({ length: MIX_SYNCS }, (_x, i) => triggerOf(c, at, `sync ${i + 1}`)),
    sync: (ctx) => Math.round(liveKnob(c, at, "sync", ctx)),
    syncOn: triggerOf(c, at, "sync"),
    loadOn: triggerOf(c, at, "load"),
    mem: (ctx) => {
      const v = liveSlot(c, at, "mem", ctx);
      return v === null || v.length === 0 || !Number.isFinite(v[0]) ? null : v[0];
    },
    memChange: m.choices?.find((x) => x.id === "memchange")?.value ?? 0,
    // the hold button takes a cable
    hold: (ctx: LiveContext) => liveChoice(c, at, "hold", ctx) === 1,
    volume: volumeOn(m),
  };
}

/** A list as a gate: high from the half on, and a voice past the end of the list is off ("assume 0 input"). */
export const gateAt = (sig: Signal | null, i: number): boolean => sig !== null && i < sig.length && isHigh(sig[i]);

/** A channel's level from a `volumes` list: null past the end (no write at all; a 0 inside the list is a real 0). */
export const levelAt = (sig: Signal | null, i: number): number | null => (sig === null || i >= sig.length ? null : levelOfSignal(sig[i]));

/** The five lists of a module as they go out (the gates are 16383 or 0, the levels and the pans 14 bit; a channel without a fader has the default level, and without a pan the centre). */
export function mixOutputs(rt: MixRuntime, voices: number, active: readonly boolean[], levels: readonly number[], pans: readonly number[]): { gates: number[]; mutes: number[]; solos: number[]; volumes: number[]; pans: number[] } {
  const bank = { mute: active.map((on, i) => on && !!rt.mute[i]), solo: active.map((on, i) => on && !!rt.solo[i]) };
  return {
    gates: gatesOf(bank, voices).map((gate, i) => active[i] ? gate : 0),
    mutes: bank.mute.map((v) => (v ? SIGNAL_MAX : 0)),
    solos: bank.solo.map((v) => (v ? SIGNAL_MAX : 0)),
    volumes: Array.from({ length: voices }, (_x, i) => active[i] ? signalOfLevel(levels[i] ?? MIX_LEVEL_DEF) : 0),
    pans: Array.from({ length: voices }, (_x, i) => active[i] ? signalOfPan(pans[i] ?? MIX_PAN_DEF) : 0),
  };
}

/** The Mix at `at` in the strip: its five lists (the gate of each channel, its level, its pan, the mutes and the solos as they are pressed) and the selected slot on `mem`. */
export function mixNode(c: Chain, at: number): LiveNode {
  const mx = mixSettings(c, at);
  const active = mx.controls.map(Boolean);
  return {
    id: mx.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(mx.id, () => new MixRuntime());
      if (!rt) return;
      rt.step(mx, ctx);
      const lists = mixOutputs(rt, mx.voices, active, rt.levels, rt.pans);
      write("gates", lists.gates);
      write("volumes", lists.volumes);
      write("pans", lists.pans);
      write("mutes", lists.mutes);
      write("solos", lists.solos);
      write("mem", [rt.selected + 1]);
    },
  };
}
