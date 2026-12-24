// The header in one line: the tempo with its transport as a sign and a colour, the engine's load short or in full.

/** What the header shows of the Clock: its tempo ("…" while a device clock is measured, null when none comes) and whether it runs. */
export interface ClockShown {
  tempo: string | null;
  running: boolean;
}

export interface ClockBadge {
  text: string;
  /** the class of the badge: green running, red stopped, dim when no clock comes */
  state: "running" | "stopped" | "none";
}

/** The tempo badge: "▶ 120.0" running, "■ 120.0" stopped, "no clock" when a device clock sends nothing; nothing without a Clock module. */
export function clockBadge(v: ClockShown | null): ClockBadge | null {
  if (!v) return null;
  if (v.tempo === null) return { text: "no clock", state: "none" };
  return v.running ? { text: `▶ ${v.tempo}`, state: "running" } : { text: `■ ${v.tempo}`, state: "stopped" };
}

/** The engine's load: "cpu 2 %" in the collapsed header, the full line with peak and late when it is expanded. */
export function loadLabel(l: { load: number; peak: number; late: number }, compact: boolean): string {
  if (compact) return `cpu ${Math.round(l.load)} %`;
  return `engine ${Math.round(l.load)} % · peak ${l.peak.toFixed(1)} ms · late ${l.late.toFixed(1)} ms`;
}

/** The state of MIDI as the header's MIDI button shows it ("none": the page has no engine). */
export interface MidiShown {
  state: "ok" | "error" | "connecting" | "none";
  ins: number;
  outs: number;
}

/** The MIDI button: its ports when connected (only in the expanded header), its trouble in full or, collapsed, short. */
export function midiLabel(m: MidiShown, compact: boolean): string {
  switch (m.state) {
    case "ok": return `MIDI ✓ ${m.ins} in · ${m.outs} out`;
    case "error": return compact ? "MIDI ✗" : "MIDI: not connected (click to retry)";
    case "connecting": return compact ? "MIDI …" : "MIDI: connecting…";
    case "none": return compact ? "no engine" : "MIDI: no engine";
  }
}
