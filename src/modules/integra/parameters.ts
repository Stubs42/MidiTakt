// integra: the device parameters the editor reads and writes by SysEx: their addresses (Studio Set Part, Part EQ, MFX), their sizes and how a value is packed into bytes.

import { addressPlus, type Address } from "./sysex.ts";

export interface Parameter {
  offset: number;
  label: string;
  min: number;
  max: number;
  bias?: number;
  nibbles?: number;
  options?: readonly string[];
}

export interface ParameterBlock {
  size: number;
  fields: Parameter[];
}

export const partAddress = (part: number): Address => [0x18, 0, 0x1f + part, 0];
export const partEqAddress = (part: number): Address => [0x18, 0, 0x4f + part, 0];

export function mfxAddress(part: number, msb: number): Address | null {
  // Temporary Tone offsets from the supported tone families. The same MFX block is at 02 00 in each.
  const family = ({ 86: 0x10, 87: 0, 88: 3, 89: 2, 92: 0x10, 93: 0,
    95: 1, 96: 0x10, 97: 0, 120: 0x10, 121: 0 } as Partial<Record<number, number>>)[msb];
  return family === undefined ? null : addressPlus([0x19, 0, 2, 0], (part - 1) * 32 * 128 ** 2 + family * 128 ** 2);
}

const field = (offset: number, label: string, min = 0, max = 127, bias?: number, nibbles?: number): Parameter =>
  ({ offset, label, min, max, bias, nibbles });
const choice = (offset: number, label: string, options: readonly string[], bias = 0): Parameter =>
  ({ offset, label, min: -bias, max: options.length - 1 - bias, bias, options });
const toggle = (offset: number, label: string): Parameter => choice(offset, label, ["Off", "On"]);
const offset = (at: number, label: string): Parameter => field(at, label, -64, 63, 64);
const toneChoice = ["Off", "On", "Tone"];
const notes = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const receive = ["Program Change", "Bank Select", "Pitch Bend", "Poly Aftertouch", "Channel Pressure", "Modulation", "Volume", "Pan", "Expression", "Hold 1"];
const eqGains = [-15, 15, 15] as const;
const sources = ["Off", ...Array.from({ length: 95 }, (_, i) => i + 1).filter((cc) => cc !== 32).map((cc) => `CC ${cc}`),
  "Pitch Bend", "Aftertouch", "System Control 1", "System Control 2", "System Control 3", "System Control 4"];

export const MFX_TYPES = [
  "Thru", "Equalizer", "Spectrum", "Low Boost", "Step Filter", "Enhancer", "Auto Wah", "Humanizer", "Speaker Simulator",
  "Phaser 1", "Phaser 2", "Phaser 3", "Step Phaser", "Multi Stage Phaser", "Infinite Phaser", "Ring Modulator", "Tremolo",
  "Auto Pan", "Slicer", "Rotary 1", "Rotary 2", "Rotary 3", "Chorus", "Flanger", "Step Flanger", "Hexa-Chorus",
  "Tremolo Chorus", "Space-D", "Overdrive", "Distortion", "Guitar Amp Simulator", "Compressor", "Limiter", "Gate",
  "Delay", "Modulation Delay", "3-Tap Pan Delay", "4-Tap Pan Delay", "Multi-Tap Delay", "Reverse Delay", "Time Control Delay",
  "Lo-Fi Compress", "Bit Crusher", "Pitch Shifter", "2-Voice Pitch Shifter", "Overdrive → Chorus", "Overdrive → Flanger",
  "Overdrive → Delay", "Distortion → Chorus", "Distortion → Flanger", "Distortion → Delay", "OD/DS → Touch Wah",
  "OD/DS → Auto Wah", "Guitar Amp → Chorus", "Guitar Amp → Flanger", "Guitar Amp → Phaser", "Guitar Amp → Delay",
  "EP Amp → Tremolo", "EP Amp → Chorus", "EP Amp → Flanger", "EP Amp → Phaser", "EP Amp → Delay",
  "Enhancer → Chorus", "Enhancer → Flanger", "Enhancer → Delay", "Chorus → Delay", "Flanger → Delay", "Chorus → Flanger",
];

export const PARAMETER_BLOCKS = {
  part: {
    size: 0x4d,
    fields: [
      field(0, "Receive channel", 1, 16, -1), toggle(1, "Receive"),
      field(6, "Tone Bank MSB"), field(7, "Tone Bank LSB"), field(8, "Tone Program", 1, 128, -1),
      field(9, "Level"), offset(0x0a, "Pan"), field(0x0b, "Coarse tune", -48, 48, 64), field(0x0c, "Fine tune", -50, 50, 64),
      choice(0x0d, "Mono / Poly", ["Mono", "Poly", "Tone"]), choice(0x0e, "Legato", toneChoice),
      field(0x0f, "Pitch bend range (25 = Tone)", 0, 25), choice(0x10, "Portamento", toneChoice),
      field(0x11, "Portamento time (128 = Tone)", 0, 128, 0, 2),
      ...["Cutoff", "Resonance", "Attack time", "Decay time", "Release time", "Vibrato rate", "Vibrato depth", "Vibrato delay"]
        .map((label, i) => offset(0x13 + i, label)),
      field(0x1b, "Octave shift", -3, 3, 64), field(0x1c, "Velocity sensitivity", -63, 63, 64),
      field(0x1d, "Key range lower"), field(0x1e, "Key range upper"), field(0x1f, "Key fade lower"), field(0x20, "Key fade upper"),
      field(0x21, "Velocity range lower", 1), field(0x22, "Velocity range upper"), field(0x23, "Velocity fade lower"), field(0x24, "Velocity fade upper"),
      toggle(0x25, "Mute"), field(0x27, "Chorus send"), field(0x28, "Reverb send"), choice(0x29, "Output assignment", ["A", "B", "C", "D", "1", "2", "3", "4", "5", "6", "7", "8"]),
      field(0x2b, "Scale tune type", 0, 8), choice(0x2c, "Scale tune key", notes),
      ...notes.map((note, i) => offset(0x2d + i, `Scale tune ${note}`)),
      ...receive.map((label, i) => toggle(0x39 + i, `Receive ${label}`)),
      choice(0x43, "Velocity curve", ["Off", "1", "2", "3", "4"]),
      offset(0x44, "Motional Surround left/right"), offset(0x46, "Motional Surround front/back"),
      field(0x48, "Motional Surround width", 0, 32), field(0x49, "Ambience send"),
    ],
  },
  eq: {
    size: 8,
    fields: [
      toggle(0, "EQ"), choice(1, "Low frequency", ["200 Hz", "400 Hz"]), field(2, "Low gain", ...eqGains),
      choice(3, "Mid frequency", ["200", "250", "315", "400", "500", "630", "800", "1000", "1250", "1600", "2000", "2500", "3150", "4000", "5000", "6300", "8000"].map((v) => `${v} Hz`)),
      field(4, "Mid gain", ...eqGains), choice(5, "Mid Q", ["0.5", "1", "2", "4", "8"]),
      choice(6, "High frequency", ["2000 Hz", "4000 Hz", "8000 Hz"]), field(7, "High gain", ...eqGains),
    ],
  },
  mfx: {
    size: 0x91,
    fields: [
      choice(0, "MFX type", MFX_TYPES), field(2, "MFX chorus send"), field(3, "MFX reverb send"),
      ...Array.from({ length: 4 }, (_, i) => [
        choice(5 + 2 * i, `Control ${i + 1} source`, sources),
        field(6 + 2 * i, `Control ${i + 1} sensitivity`, -63, 63, 64),
        field(0x0d + i, `Control ${i + 1} assignment (0 = Off)`, 0, 16),
      ]).flat(),
      ...Array.from({ length: 32 }, (_, i) => field(0x11 + i * 4, `Parameter ${i + 1}`, -20000, 20000, 32768, 4)),
    ],
  },
} satisfies Record<string, ParameterBlock>;

export type ParameterGroup = keyof typeof PARAMETER_BLOCKS;

export function readParameter(p: Parameter, data: readonly number[]): number | undefined {
  const bytes = data.slice(p.offset, p.offset + (p.nibbles ?? 1));
  if (bytes.length !== (p.nibbles ?? 1) || p.nibbles && bytes.some((v) => v > 15)) return undefined;
  return bytes.reduce((value, digit) => value * 16 + digit, 0) - (p.bias ?? 0);
}

export function writeParameter(p: Parameter, value: number): number[] {
  if (!Number.isInteger(value) || value < p.min || value > p.max) throw new RangeError(`Invalid value for ${p.label}`);
  const encoded = value + (p.bias ?? 0);
  if (!p.nibbles) return [encoded];
  return Array.from({ length: p.nibbles }, (_, i) => encoded >>> (4 * (p.nibbles! - i - 1)) & 15);
}
