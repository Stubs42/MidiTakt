// integra: what the INTEGRA-7 does with each controller number, for the list of all CCs in Add control.

import type { ToneControl } from "./catalog.ts";

// INTEGRA-7 MIDI Implementation, Data Reception: Control Change and Channel Mode Messages.
// https://cdn.roland.com/assets/media/pdf/INTEGRA-7_MI.pdf
const meanings: Partial<Record<number, string>> = {
  0: "Bank Select MSB", 1: "Modulation", 2: "Breath Type", 4: "Foot Type",
  5: "Portamento Time", 6: "Data Entry MSB", 7: "Volume", 10: "Panpot", 11: "Expression",
  12: "Motional Surround Left–Right", 13: "Motional Surround Front–Back", 14: "Motional Surround Ambience Send",
  16: "Tone Modify 1", 17: "Tone Modify 2", 18: "Tone Modify 3", 19: "Tone Modify 4",
  28: "External Part Left–Right", 29: "External Part Front–Back", 30: "External Part Ambience Send",
  32: "Bank Select LSB", 38: "Data Entry LSB",
  64: "Hold 1", 65: "Portamento", 66: "Sostenuto", 67: "Soft", 68: "Legato Foot Switch", 69: "Hold 2",
  71: "Resonance", 72: "Release Time", 73: "Attack Time", 74: "Cutoff", 75: "Decay Time",
  76: "Vibrato Rate", 77: "Vibrato Depth", 78: "Vibrato Delay",
  80: "Tone Variation 1", 81: "Tone Variation 2", 82: "Tone Variation 3", 83: "Tone Variation 4",
  84: "Portamento Control", 91: "Reverb Send Level", 93: "Chorus Send Level",
  100: "RPN LSB", 101: "RPN MSB",
  120: "All Sounds Off", 121: "Reset All Controllers", 123: "All Notes Off",
  124: "Omni Off", 125: "Omni On", 126: "Mono", 127: "Poly",
};

export const ccMeaning = (cc: number): string | undefined => meanings[cc];

export function rawCC(cc: number): ToneControl {
  const toggle = cc >= 64 && cc <= 68;
  const offset = (cc >= 71 && cc <= 78) || [10, 12, 13, 28, 29].includes(cc);
  return {
    cc,
    id: `raw-cc${cc}`,
    label: meanings[cc] ?? `CC ${cc}`,
    initial: cc === 7 ? 100 : cc === 11 ? 127 : offset ? 64 : 0,
    toggle,
  };
}
