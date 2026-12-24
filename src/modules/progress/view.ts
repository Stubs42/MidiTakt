// progress: the chord row and the menu (web code). The chord row shows every step of the progression: each written chord by its name (and, with Roman numerals on, its numeral under it), an
// empty step as a line that goes on from the chord before it. A press on a step puts the cursor on it and lets its chord be heard on `pitch` / `gate` while the button is held; with the cursor
// on a step (the mouse over the row), a letter A..G begins a chord name in a field on the step, Enter edits the chord that is there, Delete empties the step, the arrows move the cursor.
// The right mouse button on a step offers the chords of the home.

import { copyMemorySlot, putMemorySlot } from "../memslot.ts";
import { cell, u } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import type { MenuItem, ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { MemorySlot, Module } from "../types.ts";
import { CHORD_TYPES, MODES, chordName, chordNumeral, parseChord, stackedChord } from "./standard.ts";
import { methodItems } from "./methodmenu.ts";
import type { Write } from "./methodmenu.ts";
import type { Chord, Home } from "./standard.ts";
import { LOCKABLE, chordAt, clearLocks, hasLocks, homeOf, isFixed, lengthOf, lockAt, lockedSteps, setLock, setStepChord, shownSteps, writtenAt, setStyle, stylesOf, isFree, setFree, PROGRESS_SLOTS, clearSteps, differsFrom, loadSlot, reverseSteps, shiftSteps, selectSlot, slotFilled, storeSlot } from "./ops.ts";
import { PROGRESS_STEPS_X, PROGRESS_STEP_W } from "./definition.ts";
import { groupBtn, groupEl, memoryGroup, rowEl } from "../../web/widgets/memgroup.ts";
import { SLOT_PLAY_HINT, cueOnShift, slotPlayItems } from "../../web/slotplay.ts";
import type { ProgressViewState } from "./live.ts";
import { DEFAULT_WEIGHTS, notesOf, rank, signatureWeight, surpriseBackoff, tensionWeight } from "./rank.ts";
import { STYLES } from "./styles.ts";
import { menuChoiceItems } from "../head/playview.ts";
import { loadCorpus } from "./corpus.ts";
import { explain, explainReplacement } from "./explain.ts";

/** Each Track can have its own Progress with the same module id. */
interface ProgressPage {
  cursor: number;
  slot: number;
  active: number;
  autolock?: boolean;
  loads?: number;
  /** the slot that plays (red, as on the Sequencer; -1: none known): follow on, the one the editor was loaded from or stored into; off, the tape's */
  playing?: number;
  /** the slot that waits for the cue point and the steps until it (as on the Sequencer: it blinks and counts down) */
  pending?: number | null;
  left?: number | null;
  paintMemory?: () => void;
}

const views = new WeakMap<RowHost, Map<string, ProgressPage>>();
function viewOf(host: RowHost, id: string, slot = 0): ProgressPage {
  let track = views.get(host);
  if (!track) views.set(host, (track = new Map()));
  let view = track.get(id);
  if (!view) track.set(id, (view = { cursor: -1, slot, active: -1 }));
  return view;
}

/** What shows the steps where a knob is locked, by module (the chord row that is drawn now). */
const lockHints = new Map<string, (knob: string | null) => void>();

/**
 * The Progress whose chord row the mouse is over (its module id): what the keys act on. The keys go to the chord row of that module that is drawn now (a change redraws the Track under the mouse,
 * and no new pointerenter comes: the row of before is gone).
 */
let hover: string | null = null;
const keyHandlers = new Map<string, (ev: KeyboardEvent) => boolean>();
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (ev) => {
    if ((ev.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    const keys = hover !== null ? keyHandlers.get(hover) : undefined;
    if (!keys || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (!keys(ev)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
}

/** The chords of a home on its degrees: the triad and the seventh chord stacked in its mode (a mode of fewer or more than seven notes has none). */
export function homeChords(home: Home): Chord[] {
  const steps = MODES[home.mode].steps;
  if (steps.length !== 7) return [];
  const out: Chord[] = [];
  for (let d = 0; d < 7; d++) {
    for (const size of [3, 4]) {
      const pcs = Array.from({ length: size }, (_x, k) => steps[(d + 2 * k) % 7] + (d + 2 * k >= 7 ? 12 : 0));
      const iv = pcs.map((p) => (p - pcs[0] + 12) % 12).sort((a, b) => a - b);
      const type = CHORD_TYPES.findIndex((t) => t.iv.length === iv.length && t.iv.every((x, k) => x === iv[k]));
      if (type >= 0) out.push({ root: steps[d], type });
    }
  }
  return out;
}

export function progressDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  if (id === "styles") return progressStyles(mi, m, host);
  const unit = theme.grid.unit;
  const c = cell(shownSteps(m) * PROGRESS_STEP_W * unit.w, 2 * unit.h, "display progress", { display: id, m: mi });
  const page = h("div", { class: "pg-page" });
  c.area.append(page);
  const view = viewOf(host, m.id, m.memorySelection?.slot);
  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  let playing = -1;
  let editing = false;
  let shownPlan = "";

  const stepEl = (i: number): HTMLElement | null => page.querySelector<HTMLElement>(`.pg-step[data-step="${i}"]`);

  /**
   * Put the cursor on a step (-1: none). The knobs show the locks of the step with the cursor, so the module is drawn again when the step left or the step reached has locks (the knobs,
   * their brighter ground); `refocus`: the field of that step takes the focus again after it is drawn. Every way the cursor moves comes here (a press on the step or into its field, Enter, the
   * arrows, Escape).
   */
  const moveCursor = (to: number, refocus = false): void => {
    const was = view.cursor;
    if (to === was) return;
    view.cursor = to;
    const locks = (s: number): boolean => s >= 0 && LOCKABLE.some((k) => lockAt(mine(), k, s) !== null);
    if (locks(was) || locks(to)) {
      if (refocus && to >= 0) focusNext.set(m.id, to);
      host.apply(host.chain(), "");
      return;
    }
    page.querySelectorAll(".pg-step.cursor").forEach((x) => x.classList.remove("cursor"));
    if (to >= 0) stepEl(to)?.classList.add("cursor");
  };

  /** The entry field of a step: its chord written, by name. */
  const fieldOf = (step: number): HTMLInputElement | null => page.querySelector<HTMLInputElement>(`.pg-step[data-step="${step}"] .pg-entry`);
  /** Put the focus into the field of a step (with this text, or the chord written selected). */
  const focusField = (step: number, text?: string): void => {
    const f = fieldOf(step);
    if (!f) return;
    f.focus({ preventScroll: true });
    if (text !== undefined) {
      f.value = text;
      f.setSelectionRange(text.length, text.length);
    } else f.select();
  };
  /** Take what is typed into the field of a step: a chord by name, or empty (the step emptied); a name that is no chord is refused (the field marked, the focus stays). Then the next step's field. */
  const commitField = (step: number, f: HTMLInputElement): void => {
    const mod = mine();
    const home = homeOf(mod);
    const text = f.value.trim();
    const chord = text === "" || text === "-" ? null : parseChord(text, home);
    if (text !== "" && text !== "-" && !chord) {
      f.classList.add("bad");
      f.select();
      return;
    }
    const w = writtenAt(mod, step);
    // the focus goes on to the next step, so a progression is typed in a row (after the module is drawn again)
    const next = Math.min(lengthOf(mod) - 1, step + 1);
    const same = (!w && !chord) || (!!w && !!chord && w.root === chord.root && w.type === chord.type);
    if (same) {
      f.blur();
      moveCursor(next, true);
      // (not drawn again: the focus to the next field at once)
      if (view.cursor === next && !focusNext.has(m.id)) focusField(next);
      return;
    }
    view.cursor = next;
    focusNext.set(m.id, next);
    host.apply(setStepChord(host.chain(), m.id, step, chord), chord ? `step ${step + 1}: ${chordName(chord, home)}` : `step ${step + 1}: empty`);
  };

  /**
   * The menu of a step: ranked in the context of the written progression (`rank`, the table of the corpus), the name and the numeral in two columns and what the chord is in its
   * place (`explain`). First emptying it (always in the same place); on a step that holds a chord, the chords that could replace it (the chord as the anchor), then other chords that fit; on an
   * empty step, the chords that fit; then the chords of the home as a submenu (the fixed list).
   */
  const stepMenu = async (step: number): Promise<void> => {
    const mod = mine();
    const home = homeOf(mod);
    const put = (chord: Chord | null) => (): void => host.apply(setStepChord(host.chain(), m.id, step, chord), chord ? `step ${step + 1}: ${chordName(chord, home)}` : `step ${step + 1}: empty`);
    const now = writtenAt(mod, step);
    const same = (a: Chord, b: Chord): boolean => a.root === b.root && a.type === b.type;
    const n = lengthOf(mod);
    const written = Array.from({ length: n }, (_x, s) => writtenAt(mod, s));
    // the chord after the step (for what a chord is there: the dominant of it …)
    let next: Chord | null = null;
    for (let k = 1; k < n && !next; k++) next = written[(step + k) % n];
    const entry = (ch: Chord): MenuItem => {
      const why = explain(ch, next, home);
      return { label: `${chordName(ch, home)}  · ${why[0]}`, key: "chord choice", series: true, value: `${chordNumeral(ch)}${now && same(now, ch) ? " ✓" : ""}`, title: why.join("; "), run: put(ch) };
    };
    // (instead of the chord there: how it relates to it first, what it is in its place in the tooltip)
    const insteadEntry = (ch: Chord, of: Chord): MenuItem => {
      const rel = explainReplacement(ch, of, next, home);
      return { label: `${chordName(ch, home)}  · ${rel[0]}`, key: "chord choice", series: true, value: chordNumeral(ch), title: [...rel, ...explain(ch, next, home)].join("; "), run: put(ch) };
    };
    const table = await loadCorpus();
    // the styles chosen, with the weight of the step (its lock, else the knob)
    const chosen = stylesOf(mod);
    const weight = (lockAt(mod, "style", step) ?? mod.knobs.find((k) => k.id === "style")?.value ?? 0) / 127;
    const style = chosen.length > 0 && weight > 0 ? { genres: chosen, weight } : null;
    // the character of the mode and the complexity of the step
    const atStep = (id: string, def: number): number => lockAt(mod, id, step) ?? mod.knobs.find((k) => k.id === id)?.value ?? def;
    const w = { ...DEFAULT_WEIGHTS, mode: signatureWeight(atStep("signature", 64)), tension: tensionWeight(atStep("tension", 64)), backoff: surpriseBackoff(atStep("surprise", 64)) };
    const most = Math.round(atStep("complexity", 7));
    const ok = (r: { chord: Chord }): boolean => notesOf(r.chord) <= most;
    const sep: MenuItem = { label: "", key: "chord choice", series: true, enabled: false, sep: true };
    // emptying the step first, always in the same place (the number of proposals varies)
    // and the tonic chord of the home, always in the same place under it (the home chord quickly)
    const tonic = stackedChord(home, 0, 3);
    const items: MenuItem[] = [
      { label: "clear", key: "empty the step", title: "empty the step: the chord before goes on", enabled: now !== null, run: put(null) },
      ...(tonic ? [{ label: `${chordName(tonic, home)}  · the tonic`, key: "chord choice", series: true, value: `${chordNumeral(tonic)}${now && same(now, tonic) ? " ✓" : ""}`, title: "the chord on the root of the home", run: put(tonic) }] : []),
      sep,
    ];
    if (!table) items.push({ label: "(the ranking could not be loaded)", key: "chord choice", series: true, enabled: false });
    else if (now) {
      const instead = rank(written, step, home, w, table, style, now).filter((r) => ok(r) && !same(r.chord, now)).slice(0, PALETTE_INSTEAD).map((r) => r.chord);
      const fits = rank(written, step, home, w, table, style).filter((r) => ok(r) && !same(r.chord, now) && !instead.some((c) => same(c, r.chord))).slice(0, PALETTE_FITS).map((r) => r.chord);
      items.push({ label: `instead of ${chordName(now, home)}`, key: "chord choice", series: true, enabled: false }, ...instead.map((c) => insteadEntry(c, now)), sep, { label: "fits here", key: "chord choice", series: true, enabled: false }, ...fits.map(entry));
    } else {
      items.push({ label: "fits here", key: "chord choice", series: true, enabled: false }, ...rank(written, step, home, w, table, style).filter(ok).slice(0, PALETTE_SIZE).map((r) => entry(r.chord)));
    }
    // the methods (substitute, colour, borrow, lead into, cadence, turnaround): what each offers here, the single chords in the order of the ranking of the place; an entry writes all its steps
    // in one edit (one step of the undo history), never over another step that holds a chord and is fixed (its switch off)
    const ranked = table ? rank(written, step, home, w, table, style) : [];
    const order = (cs: Chord[]): Chord[] => {
      const at = (c: Chord): number => {
        const k = ranked.findIndex((r) => same(r.chord, c));
        return k < 0 ? ranked.length : k;
      };
      return [...cs].sort((a, b) => at(a) - at(b));
    };
    const writeAll = (wr: Write): void => host.apply(wr.reduce((c, x) => setStepChord(c, m.id, x.step, x.chord), host.chain()),
      wr.map((x) => `step ${x.step + 1}: ${x.chord ? chordName(x.chord, home) : "empty"}`).join(", "));
    items.push(sep, ...methodItems(written, step, home, (s) => !isFree(mod, s), order, writeAll));
    items.push(sep, { label: "chords of the home", key: "chords of the home", children: homeChords(home).map(entry) });
    host.menu(mi, `step ${step + 1}`, `.mod[data-id="${m.id}"] .pg-step[data-step="${step}"]`, items);
  };

  /** Hear the chord of a step while the dot is held (only there, not at every press on a step); the step gets the cursor. */
  const hear = (i: number, ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    moveCursor(i);
    host.setSilently(setKnob(host.chain(), m.id, "listen", i + 1));
    // the dot of the step as it is in the page now (moving the cursor to a step with locks draws the module again), lit while it is held
    const dotNow = (): HTMLElement | null => document.querySelector<HTMLElement>(`.mod[data-id="${m.id}"] .pg-step[data-step="${i}"] .pg-hear`);
    held.set(m.id, i);
    dotNow()?.classList.add("on");
    const downAt = performance.now();
    const up = (): void => {
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      // (a short click sounds for at least auditionMin.ms, as the push buttons do)
      const off = (): void => {
        held.delete(m.id);
        dotNow()?.classList.remove("on");
        host.setSilently(setKnob(host.chain(), m.id, "listen", 0));
      };
      const wait = auditionMin.ms - (performance.now() - downAt);
      if (wait > 0) setTimeout(off, wait);
      else off();
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  };

  /** Write the chord the plan plays on a step into it. */
  const takePlan = (i: number): void => {
    const mod = mine();
    const planned = i < lengthOf(mod) ? (lastPlan?.[i] ?? null) : null;
    if (!planned) return;
    // (and the step is as written from now on: the chord was chosen, the plan does not change it again)
    host.apply(setFree(setStepChord(host.chain(), m.id, i, planned), m.id, i, false), `step ${i + 1}: ${chordName(planned, homeOf(mod))} (from the plan)`);
  };

  /** the plan of this round as the live state told it last (null: none yet: then the chords as written sound); kept by module, so a chord row drawn again shows it at once (no flash of the
   * written chords until the next state) */
  let lastPlan: (Chord | null)[] | null = lastPlans.get(m.id) ?? null;
  /** Write the plan under every step: the chord it plays there in this round; a chord held on from the step before dimmer; one that is not the written one marked. */
  const showPlan = (): void => {
    const mod = mine();
    const home = homeOf(mod);
    const n = lengthOf(mod);
    const played = (i: number): Chord | null => (i < n ? (lastPlan?.[i] ?? chordAt(mod, i)) : null);
    page.querySelectorAll<HTMLElement>(".pg-step").forEach((el) => {
      const i = Number(el.dataset.step);
      const planned = played(i);
      const before = i > 0 ? played(i - 1) : null;
      const w = chordAt(mod, i);
      const p = el.querySelector<HTMLElement>(".pg-plan");
      if (p) {
        p.textContent = planned ? chordName(planned, home) : "";
        p.classList.toggle("long", (p.textContent ?? "").length > LONG_NAME);
        p.classList.toggle("held", !!planned && !!before && planned.root === before.root && planned.type === before.type);
        // a chord the plan chose instead of what is there: how it relates to it, the chord after it in the plan as its next
        if (planned && w && (planned.root !== w.root || planned.type !== w.type)) {
          let after: Chord | null = null;
          for (let k = 1; k < n && !after; k++) {
            const c = played((i + k) % n);
            if (c && (c.root !== planned.root || c.type !== planned.type)) after = c;
          }
          p.title = `${chordName(w, home)} → ${chordName(planned, home)}: ${explainReplacement(planned, w, after, home).join("; ")}`;
        } else p.removeAttribute("title");
      }
      el.classList.toggle("changed", !!planned && !!w && (planned.root !== w.root || planned.type !== w.type));
      // the triangle: the plan plays another chord than what is written here, or a chord of its own on an empty step (not the one held on from the step before)
      const writtenHere = i < n ? writtenAt(mod, i) : null;
      const differs = !!planned && (writtenHere ? planned.root !== writtenHere.root || planned.type !== writtenHere.type : !(before && planned.root === before.root && planned.type === before.type));
      el.classList.toggle("takeable", differs);
    });
  };

  const render = (): void => {
    const mod = mine();
    const n = lengthOf(mod);
    const home = homeOf(mod);
    const numerals = (mod.choices?.find((x) => x.id === "numerals")?.value ?? 0) === 1;
    // every step of the progression, no pages: the row is as long as the progression, at least PROGRESS_MIN_STEPS (the steps past the length are dimmed)
    const count = shownSteps(mod);
    // (the step buttons look as the buttons of the modules do: their colours from the theme)
    const bb = theme.button.box;
    const row = h("div", { class: "pg-row", style: `grid-template-columns: repeat(${count}, 1fr); --b-fill: ${bb.fill}; --b-stroke: ${bb.stroke}; --b-lit: ${bb.litFill}; --b-lit-stroke: ${bb.litStroke}; --b-radius: calc(var(--u) * ${bb.radius}); --b-width: calc(var(--u) * ${bb.strokeWidth})` });
    for (let i = 0; i < count; i++) {
      const inside = i < n;
      const written = inside ? writtenAt(mod, i) : null;
      const goesOn = inside && !written && chordAt(mod, i) !== null;
      const el = h("div", { class: `pg-step${i > 0 && i % 4 === 0 ? " beat" : ""}${inside ? "" : " out"}${written ? " written" : goesOn ? " on" : ""}${i === view.cursor ? " cursor" : ""}${i === playing ? " playing" : ""}`, data: { step: i } },
        // three areas: above, the chord written on the step (empty on a held step); under it, the chord the plan plays on the step in this round (always); at the bottom the number
        // (a held step shows the chord that goes on, dimmed; nothing when no chord is written at all)
        h("div", { class: "pg-top" },
          // the chord written, in an entry field with a frame; on a held step empty, the chord that goes on its placeholder (dimmed)
          inside
            ? h("input", { class: `pg-entry${written ? "" : " held"}${written && chordName(written, home).length > LONG_NAME ? " long" : ""}`, attrs: { type: "text", value: written ? chordName(written, home) : "", placeholder: !written && goesOn ? chordName(chordAt(mod, i)!, home) : "", spellcheck: "false", autocomplete: "off", maxlength: "12", title: "the chord of this step: type a name (Dm7, Bb, F#m7b5 …), Enter takes it, empty: the chord before goes on; Escape: as it was" } })
            : written ? h("div", { class: "pg-name", text: chordName(written, home) }) : null,
          written && numerals ? h("div", { class: "pg-num", text: chordNumeral(written) }) : null),
        h("div", { class: "pg-plan" }),
        // the plan's chord taken into the step: shown where the plan plays another chord than what is written there (or a chord of its own on an empty step)
        // the middle row: at the left the dot to hear the chord of the step (while it is held), in the middle the triangle
        inside
          ? h("div", { class: "pg-mid" },
              h("button", { class: `pg-hear${held.get(m.id) === i ? " on" : ""}`, title: `step ${i + 1}: hold to hear its chord`, on: { pointerdown: (ev: Event) => { ev.stopPropagation(); hear(i, ev as PointerEvent); } } }),
              h("button", { class: "pg-take", text: "▲", title: "write the chord of the plan into this step", on: { pointerdown: (ev: Event) => ev.stopPropagation(), click: (ev: Event) => { ev.stopPropagation(); takePlan(i); } } }))
          : null,
        // a step with locks has a dot; a fixed point (its span locked to 0) a ring
        inside && hasLocks(mod, i) ? h("div", { class: `pg-lock${isFixed(mod, i) ? " fixed" : ""}`, title: isFixed(mod, i) ? "a fixed point: the span is locked to 0 here" : "a knob is locked on this step" }) : null,
        // the number of the step is its switch: lit, the plan may change the step (a written chord be replaced, a held step take a chord of its own); dark, it is as written
        inside
          ? h("button", { class: `pg-index pg-free${isFree(mod, i) ? " on" : ""}`, text: String(i + 1), title: isFree(mod, i) ? `step ${i + 1} is free: the plan may change it (click: as written)` : `step ${i + 1} is as written (click: let the plan change it)`,
              on: { pointerdown: (ev: Event) => ev.stopPropagation(), click: (ev: Event) => { ev.stopPropagation(); host.apply(setFree(host.chain(), m.id, i, !isFree(mine(), i)), `step ${i + 1} ${isFree(mine(), i) ? "as written" : "free"}`); } } })
          : h("div", { class: "pg-index", text: String(i + 1) }));
      if (inside) {
        const f = el.querySelector<HTMLInputElement>(".pg-entry");
        if (f) {
          const was = f.value;
          // a press into the field takes the focus as in any entry field: no audition; the step gets the cursor
          f.addEventListener("pointerdown", (ev) => {
            ev.stopPropagation();
            if (view.cursor !== i) {
              // (the module may be drawn again for the knobs: the field of the new one takes the focus then, not this one)
              moveCursor(i, true);
              if (focusNext.has(m.id)) ev.preventDefault();
            }
          });
          f.addEventListener("focus", () => {
            editing = true;
          });
          f.addEventListener("blur", () => {
            editing = false;
            // (left without Enter: as it was)
            if (f.isConnected) {
              f.value = was;
              f.classList.remove("bad");
            }
          });
          f.addEventListener("input", () => {
            f.classList.remove("bad");
            f.classList.toggle("long", f.value.length > LONG_NAME);
          });
          f.addEventListener("keydown", (ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter") {
              ev.preventDefault();
              commitField(i, f);
            } else if (ev.key === "Escape") {
              f.value = was;
              f.blur();
            }
          });
        }
        el.title = written ? `step ${i + 1}: ${chordName(written, home)} (${chordNumeral(written)}); hold the dot to hear it, type a name to change it, Delete empties it, right click for the chords that fit` : `step ${i + 1}: the chord before goes on; type a name to write a chord here`;
        el.addEventListener("pointerdown", (ev) => {
          // (a press into the field of the step does not come here: the field keeps it)
          if (ev.button !== 0) return;
          ev.stopPropagation();
          // (the knobs show the locks of the step with the cursor: see moveCursor); a press on the step that has the cursor takes it away: the knobs are the knobs of all steps again
          moveCursor(view.cursor === i ? -1 : i);
          // (no audition any more: the dot of the step does that)
        });
        el.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          view.cursor = i;
          void stepMenu(i);
        });
      }
      row.append(el);
    }
    page.replaceChildren(row);
    showPlan();
    // a field to take the focus after the module was drawn again (the next step after Enter)
    const pending = focusNext.get(m.id);
    if (pending !== undefined) {
      focusNext.delete(m.id);
      requestAnimationFrame(() => focusField(pending));
    }
  };
  render();
  // while length is dragged the row grows and shrinks with it: the module is not drawn again (that would end the drag), the display takes its new width and draws its steps
  resizers.set(m.id, () => {
    const w = progressGrowWidth(mine());
    c.el.style.width = u(w * unit.w);
    c.el.style.gridColumn = `${PROGRESS_STEPS_X + 1} / span ${w}`;
    render();
  });
  lockHints.set(m.id, (knob) => {
    const steps = knob ? new Set(lockedSteps(mine(), knob)) : new Set<number>();
    page.querySelectorAll<HTMLElement>(".pg-step").forEach((el) => el.classList.toggle("lockhint", steps.has(Number(el.dataset.step))));
  });

  keyHandlers.set(m.id, (ev) => {
        const mod = mine();
        const n = lengthOf(mod);
        if (view.cursor < 0 || view.cursor >= n || editing) return false;
        const move = (to: number): boolean => {
          moveCursor(Math.max(0, Math.min(n - 1, to)));
          return true;
        };
        if (/^[A-Ga-g]$/.test(ev.key)) {
          focusField(view.cursor, ev.key.toUpperCase());
          return true;
        }
        if (ev.key === "Enter") {
          focusField(view.cursor);
          return true;
        }
        if (ev.key === "Delete" || ev.key === "Backspace") {
          host.apply(setStepChord(host.chain(), m.id, view.cursor, null), `step ${view.cursor + 1}: empty`);
          return true;
        }
        if (ev.key === "ArrowRight") return move(view.cursor + 1);
        if (ev.key === "ArrowLeft") return move(view.cursor - 1);
        if (ev.key === "Escape") {
          moveCursor(-1);
          return true;
        }
        return false;
  });
  /**
   * What differs from the slot last loaded or stored, red: the knobs, fields and buttons of another value, the styles, the steps whose chord, free flag or a lock changed (their
   * number), and the chords of the plan shown (follow off: the editor's) that are not the ones stored. Marked again when it changes (a knob turned is not drawn again; the next state marks it).
   */
  let marked = "";
  const markDiffs = (): void => {
    const root = c.el.closest<HTMLElement>(".mod");
    if (!root) return;
    const mod = mine();
    const snap = view.active >= 0 ? (mod.memory?.[view.active] ?? null) : null;
    const d = snap ? differsFrom(mod, snap) : null;
    const n = lengthOf(mod);
    const plan: number[] = [];
    // (follow on too, a reseed or a knob changes the progression that plays, not the slot: red until store)
    if (snap && lastPlan)
      for (let i = 0; i < n; i++) {
        const p = lastPlan[i];
        const r = snap.tables.planroot?.[i] ?? -1;
        if ((p ? p.root : -1) !== r || (p && p.type !== (snap.tables.plantype?.[i] ?? 0))) plan.push(i);
      }
    const key = JSON.stringify([d ? [[...d.knobs], [...d.choices], d.styles, [...d.steps]] : null, plan]);
    if (key === marked && root.dataset.pgMarked === "1") return;
    marked = key;
    root.dataset.pgMarked = "1";
    root.querySelectorAll<HTMLElement>(".w-cell.knob[data-knob], .w-cell.vfield[data-field]").forEach((el) => el.classList.toggle("differs", !!d?.knobs.has(el.dataset.knob ?? el.dataset.field ?? "")));
    root.querySelectorAll<HTMLElement>(".w-cell.button[data-slot]").forEach((el) => el.classList.toggle("differs", !!d?.choices.has(el.dataset.slot ?? "")));
    root.querySelector<HTMLElement>('.w-cell[data-display="styles"]')?.classList.toggle("differs", !!d?.styles);
    page.querySelectorAll<HTMLElement>(".pg-step").forEach((el) => {
      const i = Number(el.dataset.step);
      el.classList.toggle("differs", !!d?.steps.has(i));
      el.querySelector(".pg-plan")?.classList.toggle("differs", plan.includes(i));
    });
  };
  queueMicrotask(markDiffs);
  c.el.addEventListener("pointerenter", () => {
    hover = m.id;
  });
  c.el.addEventListener("pointerleave", () => {
    if (hover === m.id) hover = null;
  });

  return {
    el: c.el,
    set: () => undefined,
    scope: (state: unknown) => {
      const st = state as ProgressViewState | undefined;
      // the memory: a load the live path made (a change on `mem`) is loaded into the editing area here (the first state the page sees only tells it the count)
      if (st?.mem) {
        const seen = view.loads;
        view.loads = st.mem.loads;
        if (st.mem.slot >= 0 && st.mem.slot !== view.slot) {
          view.slot = st.mem.slot;
          view.paintMemory?.();
        }
        const loaded = st.mem.loadedSlot;
        // (the first state too while the node plays the slot it loaded, unchanged: a first number on `mem` plays its slot)
        if ((seen !== undefined ? st.mem.loads !== seen : st.mem.plays === true && loaded !== view.active) && loaded !== null) {
          view.playing = loaded;
          view.active = loaded;
          host.apply(loadSlot(host.chain(), m.id, loaded), `slot ${loaded + 1} loaded (mem)`);
          return;
        }
      }
      // the plan: under a written chord the chord it plays instead, in the colour of the module
      // (a state without a plan keeps the last one shown)
      // (follow off, the editor's plan, drawn with the dice: what a store keeps; what plays is the slot's)
      const shown = st?.follow === false ? st.editPlan : st?.plan;
      const planKey = JSON.stringify(shown ?? null);
      if (shown && planKey !== shownPlan) {
        shownPlan = planKey;
        lastPlan = shown;
        lastPlans.set(m.id, lastPlan);
        showPlan();
      }
      markDiffs();
      // the slot that plays: follow on, the editor's slot; off, the tape's (what played when follow went off stays)
      const plays = st?.follow === false ? (st.mem?.tape ?? view.playing ?? -1) : view.active;
      const pending = st?.mem?.pending ?? null;
      const left = st?.mem?.left ?? null;
      if (plays !== view.playing || pending !== view.pending || left !== view.left) {
        view.playing = plays;
        view.pending = pending;
        view.left = left;
        view.paintMemory?.();
      }
      const now = st && st.running ? st.step : -1;
      if (now === playing) return;
      stepEl(playing)?.classList.remove("playing");
      playing = now;
      stepEl(playing)?.classList.add("playing");
    },
  };
}

/** The memory slot `copy slot` took (null: an empty slot), kept by the page until the next copy; undefined: nothing copied yet. */
let copiedSlot: MemorySlot | null | undefined;

/**
 * The side right of the parameter area (a column of the module of its own), as the side of the Turing: the memory (16 slots; load and store act on the selected one with the whole editing area) and the edit actions on the
 * progression (clear; shift left and right; the selection of steps, to come; the menu of the operations).
 */
export function progressSide(mi: number, m: Module, host: RowHost): HTMLElement {
  const view = viewOf(host, m.id, m.memorySelection?.slot);
  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  const paint = (): void => memory.paint((s) => slotFilled(mine(), s), view.active, view.slot, { playing: view.playing ?? -1, pending: view.pending ?? null, marked: () => false, ...(view.pending !== null && view.pending !== undefined ? { left: view.left ?? null } : {}) });
  const memory = memoryGroup({
    count: PROGRESS_SLOTS,
    slotTitle: (s) => `memory slot ${s + 1}: click to select it for load and store (it holds the whole editing area: the chords, the knobs, the locks); ${SLOT_PLAY_HINT}; it also copies, pastes or clears it`,
    pick: (s, ev) => {
      // (a shift-click cues the slot, on every module with a slot switch)
      if (cueOnShift(host, m.id, s, ev)) return;
      view.slot = s;
      host.apply(selectSlot(host.chain(), m.id, s), `slot ${s + 1} selected`);
    },
    // copy, paste and clear a slot as a whole, also into another Progress (as every module with memory slots)
    slotMenu: (s) => host.menu(mi, `memory slot ${s + 1}`, `.mod[data-id="${m.id}"] .tu-slot[data-slot="${s}"]`, [
      // (play now, cue legato, cue restart: as on every module with a slot switch)
      ...slotPlayItems(host, m.id, s),
      { label: "copy slot", key: "copy slot", run: () => { host.closePopup(); copiedSlot = copyMemorySlot(mine(), s); } },
      { label: "paste slot", key: "paste slot", enabled: copiedSlot !== undefined, run: () => {
        host.closePopup();
        if (copiedSlot !== undefined) host.apply(putMemorySlot(host.chain(), m.id, s, copiedSlot, PROGRESS_SLOTS), `pasted into slot ${s + 1}`);
      } },
      { label: "clear slot", key: "clear slot", title: "the slot empty: it holds nothing", enabled: slotFilled(mine(), s), run: () => {
        host.closePopup();
        host.apply(putMemorySlot(host.chain(), m.id, s, null, PROGRESS_SLOTS), `slot ${s + 1} cleared`);
      } },
    ]),
    buttons: [
      groupBtn("load", "load the selected slot into the editing area: the chords, the knobs and the locks (an empty slot changes nothing)", () => {
        if (!slotFilled(mine(), view.slot)) return;
        view.active = view.slot;
        host.apply(loadSlot(host.chain(), m.id, view.slot), `slot ${view.slot + 1} loaded`);
      }),
      groupBtn("store", "store the editing area into the selected slot: the chords, the knobs and the locks, and the progression as it plays now (a load plays it as it was)", () => {
        view.active = view.slot;
        // (the chords the plan plays now go with it: a load plays them, not a new draw)
        host.apply(storeSlot(host.chain(), m.id, view.slot, lastPlans.get(m.id) ?? null), `stored in slot ${view.slot + 1}`);
      }),
    ],
  });
  paint();
  view.paintMemory = paint;
  const gear = groupBtn("⚙", "operations on the progression", () => host.menu(mi, "operations", `.mod[data-id="${m.id}"] .pg-side .tu-gear`, [
    { label: "    reverse", key: "reverse", keepOpen: true, run: () => host.apply(reverseSteps(host.chain(), m.id), "reversed") },
  ]), "tu-gear");
  const noneBtn = groupBtn("", "the selection of steps (to come: copy and paste)", () => undefined, "tu-clrsel");
  const followOn = (mine().choices?.find((x) => x.id === "follow")?.value ?? 1) !== 0;
  noneBtn.innerHTML = SELECT_ICON;
  const edit = groupEl("tu-editgroup", "edit",
    rowEl(
      groupBtn("clear", "clear the progression: every step empty, no locks", () => host.apply(clearSteps(host.chain(), m.id), "cleared"), "tu-act"),
      // autolock: on, a knob turned with the cursor on a step locks it there (or changes its lock)
      groupBtn("autolock", "on: a knob that can be locked, turned while a step has the cursor, is locked to that step (or its lock is changed); off: the knobs are the knobs of all steps", () => {
        view.autolock = !view.autolock;
        host.apply(host.chain(), view.autolock ? "autolock on: a knob turned is locked to the step with the cursor" : "autolock off");
      }, `pg-autolock${view.autolock ? " on" : ""}`),
    ),
    rowEl(
      groupBtn("◀", "shift the progression one step left (round its length; the locks go with their steps)", () => host.apply(shiftSteps(host.chain(), m.id, -1), "shifted left"), "tu-tri"),
      groupBtn("▶", "shift the progression one step right (round its length; the locks go with their steps)", () => host.apply(shiftSteps(host.chain(), m.id, 1), "shifted right"), "tu-tri"),
      noneBtn,
      gear,
    ),
    // follow and the dice: follow off edits offline (what plays goes on: the slot, its plan); the dice throw a new plan for the editor then, the seed input does not
    rowEl(
      groupBtn("follow", "on: what the editor holds plays, an edit is heard at once; off: the edits are offline, what played goes on (a mem change plays its slot, the editor stays as it is) until follow is on again", () => {
        const on = (mine().choices?.find((x) => x.id === "follow")?.value ?? 1) !== 0;
        host.apply(setChoice(host.chain(), m.id, "follow", on ? 0 : 1), on ? "follow off: the edits are offline" : "follow on: the editor plays");
      }, `pg-follow${followOn ? " on" : ""}`),
      groupBtn("dice", "follow off: throw a new seed for the editor's plan (what plays does not change; the seed input draws what plays)", () => {
        if (followOn) return;
        host.apply(setKnob(host.chain(), m.id, "dice", 1 + Math.floor(Math.random() * 16383)), "dice thrown");
      }, `pg-dice${followOn ? " off" : ""}`),
      // freeze (the Head's choice): the step events are ignored, the chord holds, no step goes out
      groupBtn("freeze", "on: the step events are ignored, the chord that plays holds and no step goes out (reset and mem still act); off: it steps on", () => {
        const on = (mine().choices?.find((x) => x.id === "freeze")?.value ?? 0) === 1;
        host.apply(setChoice(host.chain(), m.id, "freeze", on ? 0 : 1), on ? "freeze off" : "freeze on: the steps are ignored");
      }, `pg-freeze${(mine().choices?.find((x) => x.id === "freeze")?.value ?? 0) === 1 ? " on" : ""}`),
    ));
  return h("div", { class: "tu-side pg-side" }, memory.el, edit);
}

/** The sign of the selection (as on the Turing). */
const SELECT_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.2 1.6"/></svg>';

/** The width of the chord row in grid columns: the steps it shows, two columns each. */
export const progressGrowWidth = (m: Module): number => shownSteps(m) * PROGRESS_STEP_W;

/** The step whose dot is held, by module id (a redraw while it is held draws it lit). */
const held = new Map<string, number>();

/** How long a click on the dot of a step sounds at least (ms); the self test sets it to 0 (it cannot wait). */
export const auditionMin = { ms: 150 };

/** A chord name longer than this is written smaller, in the field and in the plan each by its own: the field has the less room, its frame. */
const LONG_NAME = 6;

/** The field of a step that takes the focus when the chord row is drawn next (by module id; after Enter, the next step). */
const focusNext = new Map<string, number>();

/** The last plan of each Progress the page was told (by module id): see the chord row. */
const lastPlans = new Map<string, (Chord | null)[] | null>();

/** The display of each Progress resizes itself (by module id): see `progressPreview`. */
const resizers = new Map<string, () => void>();

/** A knob of the module changed while it is dragged: the chord row follows the length at once. */
export function progressPreview(m: Module): void {
  resizers.get(m.id)?.();
}

/** How many lines the list of the styles has (no scrolling; when they are full there is no + any more). */
const STYLE_LINES = 5;

/**
 * The styles chosen: a list one knob cell high (four styles and the +), a style a line in the order they were added, a + on the last line opens the styles to add; a click on a style opens the menu to take it
 * away. They weigh the ranking of the chords by the knob `style`.
 */
function progressStyles(mi: number, m: Module, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(2 * unit.w, 2 * unit.h, "display progress-styles", { display: "styles", m: mi });
  const chosen = stylesOf(m);
  const where = (sel: string): string => `.mod[data-id="${m.id}"] .progress-styles ${sel}`;
  const list = h("div", { class: "pg-styles" }, h("div", { class: "pg-st-title", text: "styles" }),
    ...chosen.map((st) => h("button", { class: "pg-st", text: st, data: { style: st }, title: `${st}: click to take it away`,
      on: { click: () => host.menu(mi, st, where(`.pg-st[data-style="${st}"]`), [{ label: `remove ${st}`, key: "remove n", run: () => host.apply(setStyle(host.chain(), m.id, st, false), `style ${st} removed`) }]) } })),
    chosen.length < STYLE_LINES - 1
      ? h("button", { class: "pg-st add", text: "+", title: "add a style: the chords the songs of the chosen styles use rank higher (the knob style: how much)",
          on: { click: () => host.menu(mi, "add a style", where(".pg-st.add"), STYLES.filter((st) => !chosen.includes(st)).map((st) => ({ label: st, key: "style", series: true, run: () => host.apply(setStyle(host.chain(), m.id, st, true), `style ${st}`) }))) } })
      : null);
  c.area.append(list);
  return { el: c.el, set: () => undefined };
}

/** How many ranked chords the menu of a step shows (10; later a setting of the module). */
const PALETTE_SIZE = 10;

/** On a step that holds a chord: how many chords that could replace it, and how many other chords that fit. */
const PALETTE_INSTEAD = 6;
const PALETTE_FITS = 5;

export function progressActivity(state: unknown, displays: ModuleDisplay[]): void {
  for (const d of displays) d.scope?.(state);
}

/** The menu of the module: the choices not on its face (follow, slot change, cue at, cue steps: shared with the Sequencer and the Turing), the Roman numerals under the names. */
export const progressMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const on = (m.choices?.find((x) => x.id === "numerals")?.value ?? 0) === 1;
  return [
    ...menuChoiceItems(host, mi, m),
    { label: "Roman numerals", key: "Roman numerals", value: on ? "on" : "off", title: "the Roman numeral of each chord under its name (the degree from the root of the home)", enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "numerals", on ? 0 : 1), ""); } },
  ];
};

/** A knob locked on the step with the cursor: the value there, and a turn changes the lock. */
export function progressKnobLock(host: RowHost, _mi: number, m: Module, knob: string): { value: number; set(value: number): void; fresh?: boolean } | null {
  const view = viewOf(host, m.id, m.memorySelection?.slot);
  const cursor = view.cursor;
  if (!LOCKABLE.includes(knob) || cursor < 0) return null;
  const value = lockAt(m, knob, cursor);
  const set = (v: number): void => host.setSilently(setLock(host.chain(), m.id, knob, cursor, Math.round(v * 4) / 4));
  if (value !== null) return { value, set };
  // autolock: a knob turned with the cursor on a step locks it there (from the value it shows)
  // (fresh: not locked yet; the knob looks as it is until it is turned)
  if (view.autolock) return { value: m.knobs.find((k) => k.id === knob)?.value ?? 0, set, fresh: true };
  return null;
}

/** The mouse over a knob: the steps where it is locked are lit in the chord row. */
export function progressKnobHover(moduleId: string, knob: string | null): void {
  lockHints.get(moduleId)?.(knob !== null && LOCKABLE.includes(knob) ? knob : null);
}

/** The menu of a lockable knob: lock it to the step with the cursor (or unlock it there), take all its locks away. */
export const progressKnobMenu = (host: RowHost, _mi: number, m: Module, knob: string): PopupItem[] => {
  if (!LOCKABLE.includes(knob)) return [];
  const cursor = viewOf(host, m.id, m.memorySelection?.slot).cursor;
  const k = m.knobs.find((x) => x.id === knob);
  const locked = cursor >= 0 ? lockAt(m, knob, cursor) : null;
  const count = lockedSteps(m, knob).length;
  const done = (next: ReturnType<RowHost["chain"]>, what: string) => (): void => { host.closePopup(); host.apply(next, what); };
  const items: PopupItem[] = [];
  if (cursor >= 0 && locked === null) items.push({ label: `lock to step ${cursor + 1}`, key: "lock to step n", title: "this value on that step overrides the knob and its cable; turn the knob while the cursor is on the step to change it", enabled: true, run: done(setLock(host.chain(), m.id, knob, cursor, k?.value ?? 0), `${knob} locked on step ${cursor + 1}`) });
  if (cursor >= 0 && locked !== null) items.push({ label: `unlock step ${cursor + 1}`, key: "unlock step n", enabled: true, run: done(setLock(host.chain(), m.id, knob, cursor, null), `${knob} unlocked on step ${cursor + 1}`) });
  if (cursor < 0) items.push({ label: "lock to a step", key: "lock to a step", enabled: false, run: () => undefined });
  items.push({ label: `remove all locks${count > 0 ? ` (${count})` : ""}`, key: "remove all locks", enabled: count > 0, run: done(clearLocks(host.chain(), m.id, knob), `all locks of ${knob} removed`) });
  return items;
};
