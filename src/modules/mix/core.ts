// mix: the bank of mutes, solos, levels and pans. The pure part: the gate of a channel, the levels and the pans on the wire, and the shape of what a memory slot
// holds and of what the live path keeps (no chain, no browser; tested on its own).
//
// A channel **is a voice** of the five lists (`gates`, `volumes`, `pans`, `mutes`, `solos`), and it keeps its voice index for its whole life: `Remove Voice` frees the index and the
// lists stay as long as the highest index ever used plus one, so nothing that reads them shifts. The order of the columns on screen is a map of its own (`tables.order`), so a drag
// changes no output at all.
//
// The gate is `soloed or (not muted and no solo on)`: a solo beats a mute. A level travels as every list does, 14 bit, and its 7 bit step is 128: a list that carries 0
// inside itself writes a real 0, a voice past the end of a list writes nothing at all (the fader keeps what the hand left). A pan travels as a level does, and 64 is the middle
// (a conductor's centre: ±0 %).

import { SIGNAL_HALF, SIGNAL_MAX } from "../../platform/signal.ts";

/** The memory slots of the module (as the Turing's and Progress's). */
export const MIX_SLOTS = 16;
/** The sync inputs (`sync 1` .. `sync 6`), one of which lands what is armed. */
export const MIX_SYNCS = 6;
/** The fader's range: 7 bit, as a MIDI volume is. */
export const MIX_LEVEL_MAX = 127;
/** Where a fader stands when nothing moved it: unity, the 0 dB mark of the rail. */
export const MIX_LEVEL_DEF = 100;
/** A step of a level on a cable (14 bit, as every list). */
export const MIX_LEVEL_STEP = SIGNAL_MAX / MIX_LEVEL_MAX;
/** The pan's range: 7 bit as a MIDI pan is, 64 in the middle (a conductor's centre: ±0 %). */
export const MIX_PAN_MAX = 127;
export const MIX_PAN_DEF = 64;

/** A shade of a hue: `light` per cent (55 is the bright shade — a name; 18 the dark one — a frame or a button). A channel with no colour (`hue` = -1) wears the colour of the module. */
export const hueColour = (hue: number, light = 55): string => `hsl(${((Math.round(hue) % 360) + 360) % 360} 62% ${light}%)`;

/** What a channel's buttons stand at, by voice: the bank as it sounds. */
export interface MixBank {
  mute: boolean[];
  solo: boolean[];
}

/** What a memory slot holds of the bank: the buttons and the faders, by voice. */
export interface MixSlotData {
  mute: boolean[];
  solo: boolean[];
  levels: number[];
  pans: number[];
}

/** A pending value of a button: 1 will be on, -1 will be off, 0 nothing is pending. */
export type MixArmed = 0 | 1 | -1;

export const emptyBank = (): MixBank => ({ mute: [], solo: [] });
export const emptySlotData = (): MixSlotData => ({ mute: [], solo: [], levels: [], pans: [] });

/** Is any channel soloed? (While one is, the channels that are not are not heard.) */
export const anySoloOf = (solos: readonly boolean[]): boolean => solos.some((s) => s);

/** The gate of one channel: `soloed or (not muted and no solo on)` — a solo beats a mute. */
export const gateOf = (muted: boolean, soloed: boolean, anySolo: boolean): boolean => soloed || (!muted && !anySolo);

/** The four outputs: the gate of each channel as a list (high 16383 while it is heard). */
export const gatesOf = (bank: MixBank, voices: number): number[] => {
  const any = anySoloOf(bank.solo);
  return Array.from({ length: voices }, (_x, i) => (gateOf(!!bank.mute[i], !!bank.solo[i], any) ? SIGNAL_MAX : 0));
};

/** A list as a gate: high from the half on (as every gate is read). */
export const isHigh = (v: number): boolean => v >= SIGNAL_HALF;

/** A level on a cable (14 bit) as the fader's 7 bit step. */
export const levelOfSignal = (v: number): number => Math.max(0, Math.min(MIX_LEVEL_MAX, Math.round(v / MIX_LEVEL_STEP)));

/** The 7 bit level of a fader as it goes out on a cable (14 bit). */
export const signalOfLevel = (level: number): number => Math.round(Math.max(0, Math.min(MIX_LEVEL_MAX, level)) * MIX_LEVEL_STEP);

/** A pan on a cable (14 bit) as the fader's 7 bit value (a pan travels as a level does). */
export const panOfSignal = levelOfSignal;

/** The 7 bit pan of a fader as it goes out on a cable (14 bit). */
export const signalOfPan = signalOfLevel;

/** A pan as the tip of its rail says it: `100:0` at the left, `50:50` in the middle (64), `0:100` at the right. */
export function panText(pan: number): string {
  const v = Math.max(0, Math.min(MIX_PAN_MAX, Math.round(pan)));
  const right = Math.round((v / MIX_PAN_MAX) * 100);
  return `${100 - right}:${right}`;
}

/** `n` entries of a list, made by `make` when it is shorter (the arrays of the live state follow the voices). */
export function sized<T>(list: readonly T[], n: number, make: (i: number) => T): T[] {
  return Array.from({ length: Math.max(0, n) }, (_x, i) => (i < list.length ? list[i] : make(i)));
}

/** A slot's data as the live path and the page read it (missing values are off, at unity, or centered). */
export const slotData = (mute: readonly number[], solo: readonly number[], levels: readonly number[], pans: readonly number[], voices: number): MixSlotData => ({
  mute: sized(mute, voices, () => 0).map((v) => v > 0),
  solo: sized(solo, voices, () => 0).map((v) => v > 0),
  levels: sized(levels, voices, () => MIX_LEVEL_DEF).map((v) => Math.max(0, Math.min(MIX_LEVEL_MAX, Math.round(v)))),
  pans: sized(pans, voices, () => MIX_PAN_DEF).map((v) => Math.max(0, Math.min(MIX_PAN_MAX, Math.round(v)))),
});

/** A slot is visually empty when it would recall the initialized bank. */
export function slotIsDefault(data: MixSlotData): boolean {
  return !data.mute.some(Boolean) && !data.solo.some(Boolean)
    && data.levels.every((level) => level === MIX_LEVEL_DEF)
    && data.pans.every((pan) => pan === MIX_PAN_DEF);
}
