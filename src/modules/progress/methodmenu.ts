// progress: the methods as submenus of the menu of a step. No page code: the view passes how the chords of a submenu are
// ordered (the ranking of the place) and what a write does (one edit of the chain for all the steps of an entry, so one step of the undo history).

import type { MenuItem } from "../../web/moduleviews.ts";
import { explainReplacement } from "./explain.ts";
import { borrowOffers, cadenceOffers, colourOffers, leadIntoOffers, substituteOffers, turnaroundOffers } from "./methods.ts";
import type { Offer } from "./methods.ts";
import { chordName, chordNumeral } from "./standard.ts";
import type { Chord, Home } from "./standard.ts";

/** What an entry writes: a chord on each of its steps. */
export type Write = { step: number; chord: Chord | null }[];

/** How many chords borrow shows at most. */
const BORROW_MAX = 10;

/** The steps of an entry as the menu says them (counted from 1): `step 5`, `steps 13–16`, `steps 6, 9`. */
function stepsText(steps: number[]): string {
  const n = steps.map((s) => s + 1);
  if (n.length === 1) return `step ${n[0]}`;
  const consecutive = n.every((s, k) => k === 0 || s === n[k - 1] + 1);
  return consecutive ? `steps ${n[0]}–${n[n.length - 1]}` : `steps ${n.join(", ")}`;
}

/**
 * The six submenus for step `step` (substitute, colour, borrow, lead into, cadence, turnaround): substitute and colour only on a step that holds a chord. `fixed(s)`: the plan may not change step
 * s (its switch is off); an entry that would write over another such step that holds a chord is greyed and says which. `order` sorts the chords of substitute, colour and borrow (the ranking of the place).
 */
export function methodItems(written: readonly (Chord | null)[], step: number, home: Home, fixed: (s: number) => boolean, order: (chords: Chord[]) => Chord[], write: (w: Write) => void): MenuItem[] {
  const n = written.length;
  const name = (c: Chord): string => chordName(c, home);
  const now = written[step] ?? null;
  let next: Chord | null = null;
  for (let k = 1; k < n && !next; k++) next = written[(step + k) % n];
  const one = (c: Chord, why: string, title?: string): MenuItem => ({ label: `${name(c)} · ${why}`, key: "chord choice", series: true, value: chordNumeral(c), ...(title ? { title } : {}), run: () => write([{ step, chord: c }]) });
  const replacing = (cs: Chord[], of: Chord): MenuItem[] => order(cs).map((c) => {
    const rel = explainReplacement(c, of, next, home);
    return one(c, rel[0], rel.join("; "));
  });
  const entry = (o: Offer): MenuItem => {
    const over = o.writes.flatMap((w) => {
      const there = written[w.step];
      return there && w.step !== step ? [`over ${name(there)} on step ${w.step + 1}`] : [];
    });
    const title = [o.blocked !== null ? `step ${o.blocked + 1} is fixed` : "", ...over].filter(Boolean).join("; ");
    return { label: `${o.name} · ${o.why}`, key: "chord choice", series: true, value: stepsText(o.writes.map((w) => w.step)), enabled: o.blocked === null, ...(title ? { title } : {}), run: () => write(o.writes) };
  };
  const none = (why: string): MenuItem[] => [{ label: why, key: "nothing to offer", enabled: false }];
  const items: MenuItem[] = [];
  if (now) {
    items.push({ label: "substitute", key: "substitute", children: replacing(substituteOffers(now, home), now) });
    items.push({ label: "colour", key: "colour chords", children: replacing(colourOffers(now), now) });
  }
  // borrow: the chords on the root of the step's chord first (F → Fm), the others as the place ranks them
  const borrowed = borrowOffers(now, home);
  const fromOf = (c: Chord): string => borrowed.find((b) => b.chord.root === c.root && b.chord.type === c.type)?.from ?? "";
  const sameRoot = now ? borrowed.filter((b) => b.chord.root === now.root).map((b) => b.chord) : [];
  const others = order(borrowed.map((b) => b.chord).filter((c) => !sameRoot.includes(c)));
  items.push({ label: "borrow", key: "borrow", children: [...sameRoot, ...others].slice(0, BORROW_MAX).map((c) => one(c, `from ${fromOf(c)}`)) });
  const lead = leadIntoOffers(written, step, home, fixed, name);
  items.push({ label: lead.target ? `lead into ${name(lead.target.chord)}` : "lead into", key: "lead into", children: lead.target ? lead.offers.map(entry) : none("no next chord") });
  const cad = cadenceOffers(written, step, home, fixed, name);
  items.push({ label: "cadence", key: "cadence", children: cad.tonic !== null ? cad.offers.map(entry) : none("the next chord is not the tonic") });
  const turn = turnaroundOffers(written, step, home, fixed, name);
  items.push({ label: "turnaround", key: "turnaround", children: turn.length > 0 ? turn.map(entry) : none("nothing written to lead back into") });
  return items;
}
