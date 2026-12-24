// Step conditions. A condition is one 14-bit lane value:
// bits 13–11 the kind, bits 10–8 the length − 1 (step select's cycle in passes), bits 7–0 the passes that play (bit 0 = pass 1).
// Value 0 is "none" and always true. Pure helpers; the Sequencer's node turns the condition at the head into a gate, the page draws and edits it.

export const KINDS = ["none", "step select", "fill", "!fill", "pre", "!pre", "first", "!first"] as const;
export const STEP_SELECT = 1;
const MAX = 16383;

export interface Condition { kind: number; length: number; passes: number }

/** What a condition is judged against: the lane's pass (from 1), the fill level, and the voice's latest random decision (null: not known). */
export interface ConditionInputs { pass: number; fill: boolean; pre: boolean | null }

export function decodeCondition(v: number): Condition {
  const n = Math.max(0, Math.min(MAX, Math.round(v) || 0));
  return { kind: (n >> 11) & 7, length: ((n >> 8) & 7) + 1, passes: n & 0xff };
}

/** Kinds other than step select carry no length or passes. */
export function encodeCondition(c: Condition): number {
  const kind = Math.max(0, Math.min(7, Math.round(c.kind) || 0));
  if (kind !== STEP_SELECT) return kind << 11;
  const length = Math.max(1, Math.min(8, Math.round(c.length) || 1));
  return (kind << 11) | ((length - 1) << 8) | (Math.round(c.passes) & 0xff);
}

export function conditionTrue(v: number, at: ConditionInputs): boolean {
  const c = decodeCondition(v);
  switch (c.kind) {
    case 1: return ((c.passes >> ((Math.max(1, at.pass) - 1) % c.length)) & 1) === 1;
    case 2: return at.fill;
    case 3: return !at.fill;
    case 4: return at.pre !== false;
    case 5: return at.pre !== true;
    case 6: return at.pass === 1;
    case 7: return at.pass !== 1;
    default: return true;
  }
}

/** Which dot of a step select the pass reads (0 based; the others: 0): the dot that makes a true step select true. */
export const conditionDot = (v: number, pass: number): number => { const c = decodeCondition(v); return c.kind === 1 ? (Math.max(1, pass) - 1) % c.length : 0; };

/** A condition that decides whether a step plays from something of its own (step select, fill, first and their opposites): it sets the lane's pre flag. `pre` and `!pre`
 * only read the flag; none decides nothing. */
export const decides = (v: number): boolean => { const k = decodeCondition(v).kind; return k !== 0 && k !== 4 && k !== 5; };

/** The full name: "" for none, "1,5,6:8" for a step select, else the kind's name. */
export function conditionName(v: number): string {
  const c = decodeCondition(v);
  if (c.kind === 0) return "";
  if (c.kind !== STEP_SELECT) return KINDS[c.kind];
  const on: number[] = [];
  for (let i = 0; i < c.length; i++) if ((c.passes >> i) & 1) on.push(i + 1);
  return `${on.join(",")}:${c.length}`;
}

const CHARS: Record<number, [string, string]> = { 2: [" ", "f"], 3: ["!", "f"], 4: [" ", "p"], 5: ["!", "p"], 6: [" ", "1"], 7: ["!", "1"] };

/** The two characters the page stacks in a step (upper, lower); none and step select draw no characters. */
export function conditionChars(v: number): [string, string] {
  return CHARS[decodeCondition(v).kind] ?? ["", ""];
}

/** Flips pass `pass` (from 1) of a step select; other kinds come back unchanged. */
export function togglePass(v: number, pass: number): number {
  const c = decodeCondition(v);
  if (c.kind !== STEP_SELECT || pass < 1 || pass > 8) return v;
  return encodeCondition({ ...c, passes: c.passes ^ (1 << (pass - 1)) });
}

/** A condition from its name (`1,5,6:8`, `:4`, `!fill`, `first`; blank or `none`: 0); null when the text names none. */
export function parseCondition(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t || t === "none") return 0;
  const kind = KINDS.indexOf(t as (typeof KINDS)[number]);
  if (kind > 1) return kind << 11;
  const m = /^((?:\d\s*,\s*)*\d)?\s*:\s*(\d)$/.exec(t);
  if (!m) return null;
  const length = Number(m[2]);
  if (length < 1 || length > 8) return null;
  let passes = 0;
  for (const p of (m[1] ?? "").split(",").filter((x) => x.trim())) {
    const n = Number(p);
    if (n < 1 || n > length) return null;
    passes |= 1 << (n - 1);
  }
  return encodeCondition({ kind: STEP_SELECT, length, passes });
}
