// harmony: the two sections that show and edit, next to the knobs: the scale (a keyboard as the Scale module's: a key for each note, a tap switches it on and off, with a bar for its weight)
// and the chord (8 notes, each with its place in the scale, its octave and the pitch that comes out). Both show the harmony that is active: with `control` connected and `follow` on, what the
// control says (they change while it plays); otherwise what the knobs say (they also say what is edited). The keys can only be edited with the child 0 (the mother scale); the weights are the
// weights of the child that is shown. A scale that is played is shown as it is and cannot be edited. (Web code.)

import { fieldItem } from "../../web/menufield.ts";
import { cell } from "../../web/widgets/base.ts";
import { keyWidget } from "../../web/widgets/key.ts";
import { theme } from "../../web/widgets/theme.ts";
import { valueFieldWidget } from "../../web/widgets/valuefield.ts";
import { h } from "../../web/dom.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import { noteName } from "../../ui/edit.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { CHORD_NOTES, OCTAVE_MAX, PC_NAMES, POSITION_MAX, WEIGHT_DEFAULT, defaultTables, harmonyOf, scaleWeight, type HarmonyInput, type HarmonyResult } from "./core.ts";
import { CHORD_WIDTH, SCALE_WIDTH } from "./definition.ts";
import { setHarmonyChord, setHarmonyScale, setHarmonyTable } from "./ops.ts";
import { CHORD_TYPES, chordName, realize } from "./chords.ts";
import { SCALE_NAMES, gapsText, presetPositions, scaleName } from "./scales.ts";
import type { HarmonyViewState } from "./live.ts";

export function harmonyActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as HarmonyViewState | undefined;
  if (!st) return;
  for (const d of displays) d.harmony?.(st);
}

/** A knob of the module is being dragged: the sections follow it at once (the module has the new values). */
export function harmonyPreview(m: Module, displays: ModuleDisplay[]): void {
  for (const d of displays) d.harmonyKnobs?.(m);
}

/** What the menu of the module offers: the octave of the first part of `control` (set once, so it is not on the module). */
export function harmonyMenu(host: RowHost, mi: number, m: Module): PopupItem[] {
  const base = Math.round(knobOf(m, "base"));
  const dnaOn = (m.choices?.find((x) => x.id === "dna")?.value ?? 1) === 1;
  return [
    {
      label: "DNA", key: "DNA",
      value: dnaOn ? "on" : "off",
      title: "on: a child without weights of its own takes a weight of 64 from the mother; off: every child has its own weights",
      enabled: true,
      run: () => {
        host.closePopup();
        host.apply(setChoice(host.chain(), m.id, "dna", dnaOn ? 0 : 1), `DNA ${dnaOn ? "off" : "on"}`);
      },
    },
    fieldItem({ key: "control octave", label: "control octave" }, String(base), "the octave of the scale key of the control (0 to 4); the root, the child and the chord keys are the octaves above it", (text) => {
        const n = Number(text.trim());
        if (text.trim() === "" || !Number.isInteger(n) || n < 0 || n > 4) return "a whole number from 0 to 4";
        host.closePopup();
        host.apply(setKnob(host.chain(), m.id, "base", n), `control octave ${n}`);
        return null;
      }),
  ];
}

const BLACK_KEYS = [1, 3, 6, 8, 10];

/**
 * The last tap on a weight bar: a double tap is noticed here, not by the double click of the browser (the first tap draws the module again, so the second one lands on a new element and
 * the browser does not see a double click). Kept outside the elements for that reason.
 */
const lastTap = { key: "", at: 0 };
const DOUBLE_TAP_MS = 450;
const knobOf = (m: Module, id: string): number => m.knobs.find((k) => k.id === id)?.value ?? 0;

/** The colour of a weight: red at 0, blue at 64 (the DNA), green at 127. */
const COLOUR_STOPS: [number, [number, number, number]][] = [[0, [217, 56, 56]], [64, [66, 110, 225]], [127, [68, 190, 84]]];
export function weightColour(w: number): string {
  const v = Math.max(0, Math.min(127, w));
  const k = v <= 64 ? 0 : 1;
  const [a, ca] = COLOUR_STOPS[k];
  const [b, cb] = COLOUR_STOPS[k + 1];
  const f = (v - a) / (b - a);
  return `rgb(${ca.map((x, i) => Math.round(x + (cb[i] - x) * f)).join(",")})`;
}

/** The tables of the module with what a new module has where it has none. */
function tablesOf(m: Module): Record<string, number[]> {
  const fresh = defaultTables();
  const out: Record<string, number[]> = {};
  for (const k of Object.keys(fresh)) out[k] = fresh[k].map((d, i) => m.tables?.[k]?.[i] ?? d);
  return out;
}

/** What the module's knobs say. */
function knobInput(m: Module): HarmonyInput {
  return {
    scale: Math.max(0, Math.min(11, Math.round(knobOf(m, "scale")) - 1)),
    rootPc: ((Math.round(knobOf(m, "root")) % 12) + 12) % 12,
    center: Math.max(0, Math.min(127, Math.round(knobOf(m, "center")))),
    child: Math.max(0, Math.min(11, Math.round(knobOf(m, "child")))),
    mode: m.choices?.find((x) => x.id === "childmode")?.value ?? 0,
    chord: Math.max(0, Math.min(11, Math.round(knobOf(m, "chord")) - 1)),
    played: null,
    dna: (m.choices?.find((x) => x.id === "dna")?.value ?? 1) === 1,
  };
}

/** What is shown: the live state when it is to be followed (a scale that is played always), otherwise what the knobs say. */
function inputOf(m: Module, st: HarmonyViewState | undefined): HarmonyInput {
  if (st?.input.played) return st.input;
  const controlled = (m.inputs.find((i) => i.name === "control")?.conn ?? "none") !== "none";
  const follow = (m.choices?.find((x) => x.id === "follow")?.value ?? 1) === 1;
  return st && controlled && follow ? st.input : knobInput(m);
}

export function harmonyDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const scalePart = id === "scale";
  const c = cell((scalePart ? SCALE_WIDTH : CHORD_WIDTH) * unit.w, 6 * unit.h, `display harmony ${id}`, { display: id, m: mi });
  const tables = tablesOf(m);
  const page = h("div", { class: "hm-page" });
  c.area.append(page);
  /** the module as it is now (a knob that is dragged changes it without a redraw) and the live state that came last */
  let cur = m;
  let lastState: HarmonyViewState | undefined;
  let input = inputOf(cur, undefined);
  let shown = "";
  /** a pointer is down in the section, or a field is being typed in: the section is not redrawn from under it */
  let busy = false;

  /**
   * A horizontal bar for a weight, drawn from the middle (64) like a bipolar value: tap or drag sets it (0..127, a value near 64 snaps to it), a double click puts back 64. Its colour goes from
   * red (0) over blue (64) to green (127). 64 is the DNA: with a child other than 0 the weight is taken from the mother scale, the bar says so.
   */
  const fader = (pos: number, value: number, locked: boolean, dna: boolean, inherited: number | null, title: string, set: (v: number) => void, done: () => void, reset: () => void): HTMLElement => {
    let v = value;
    const fill = h("div", { class: "hm-fill" });
    const label = h("div", { class: "hm-dna", text: "DNA" });
    // the DNA is the middle of the bar: its colour is the colour of 64
    label.style.color = weightColour(WEIGHT_DEFAULT);
    const midLine = h("div", { class: "hm-mid" });
    // the weight that the DNA stands for (taken from the mother scale): a thin bar under the label, in its colour
    const ghost = h("div", { class: "hm-ghost" });
    const track = h("div", { class: `hm-fader${locked ? " locked" : ""}`, data: { slot: `w${pos}` }, title }, fill, ghost, midLine, label);
    const show = (): void => {
      const mid = (WEIGHT_DEFAULT / 127) * 100;
      const at = (v / 127) * 100;
      fill.style.left = `${Math.min(mid, at)}%`;
      fill.style.width = `${Math.abs(at - mid)}%`;
      fill.style.background = weightColour(v);
      // 64 in a child other than 0 is the DNA: the text says so, in place of the middle line; in the mother (child 0) it is only a weight, the middle line is blue there (the colour of 64)
      const isDna = dna && v === WEIGHT_DEFAULT;
      label.style.display = isDna ? "" : "none";
      ghost.style.display = isDna && inherited !== null ? "" : "none";
      if (inherited !== null) {
        const gat = (inherited / 127) * 100;
        ghost.style.left = `${Math.min(mid, gat)}%`;
        ghost.style.width = `${Math.abs(gat - mid)}%`;
        // the colour of the label: a thin line under it
        ghost.style.background = weightColour(WEIGHT_DEFAULT);
      }
      midLine.style.display = isDna ? "none" : "";
      midLine.style.background = v === WEIGHT_DEFAULT ? weightColour(WEIGHT_DEFAULT) : "";
    };
    show();
    if (locked) return track;
    const from = (ev: PointerEvent): number => {
      const r = track.getBoundingClientRect();
      const n = Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * 127);
      // near the middle the weight snaps to 64, the DNA
      return Math.abs(n - WEIGHT_DEFAULT) <= 2 ? WEIGHT_DEFAULT : n;
    };
    let dragging = false;
    track.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      // the drag is the bar's: the Track does not pan under it
      ev.stopPropagation();
      // the second tap of a double tap puts the weight back to the DNA
      const key = `${m.id}/${scalePart ? "s" : "c"}${pos}`;
      const now = performance.now();
      if (lastTap.key === key && now - lastTap.at < DOUBLE_TAP_MS) {
        lastTap.key = "";
        reset();
        return;
      }
      lastTap.key = key;
      lastTap.at = now;
      dragging = true;
      try {
        track.setPointerCapture(ev.pointerId);
      } catch {
        // a pointer that is not active (a test): the drag goes on without it
      }
      v = from(ev);
      show();
      set(v);
    });
    track.addEventListener("pointermove", (ev) => {
      if (!dragging) return;
      const n = from(ev);
      if (n === v) return;
      v = n;
      show();
      set(v);
    });
    const end = (): void => {
      if (!dragging) return;
      dragging = false;
      done();
    };
    track.addEventListener("pointerup", end);
    track.addEventListener("pointercancel", end);
    return track;
  };

  const scaleRows = (inp: HarmonyInput, res: HarmonyResult): HTMLElement => {
    const rows = h("div", { class: "hm-rows hm-scale-rows" });
    const played = inp.played !== null;
    for (let pc = 11; pc >= 0; pc--) {
      // the row of a pitch class is the position of its note relative to the root
      const pos = (pc - inp.rootPc + 12) % 12;
      const noteIndex = inp.scale * 12 + pos;
      const on = res.positions.includes(pos);
      const weightIndex = (inp.scale * 12 + res.child.pos) * 12 + pos;
      const weight = inp.played ? inp.played.weights[inp.played.positions.indexOf(pos)] ?? 0 : scaleWeight(tables, inp.scale, res.child.pos, pos);
      const black = BLACK_KEYS.includes(pc);
      // the notes can only be switched with the child 0 (the mother scale), and the root is always on
      const lockedKey = played || res.child.pos !== 0 || pos === 0;
      // the white keys continue behind the black key above and below them, as on a real keyboard
      const extend: ("up" | "down")[] = black ? [] : [...(BLACK_KEYS.includes(pc + 1) ? ["up" as const] : []), ...(BLACK_KEYS.includes(pc - 1) ? ["down" as const] : [])];
      const key = keyWidget(
        {
          id: String(pc), on, black, ...(extend.length > 0 ? { extend } : {}),
          title: `${PC_NAMES[pc]}: ${on ? "in" : "not in"} the scale${played ? " that is played" : ` ${inp.scale + 1}`}${pos === 0 ? " (the root is always on)" : lockedKey && !played ? "; the notes can only be switched with the child 0" : lockedKey ? "" : "; a tap switches it"}`,
        },
        { press: () => { if (!lockedKey) host.apply(setHarmonyTable(host.chain(), m.id, "notes", noteIndex, on ? 0 : 1), ""); } },
      ).el;
      key.classList.toggle("keylocked", lockedKey);
      const dna = res.child.pos !== 0 && !played && inp.dna !== false;
      // the weight the DNA stands for: the weight of the note of the mother scale that is at the same place counted from the tonic
      const place = res.positions.indexOf(pos);
      const inherited = dna && place >= 0 ? scaleWeight(tables, inp.scale, 0, res.positions[(((place - res.positions.indexOf(res.child.pos)) % res.positions.length) + res.positions.length) % res.positions.length]) : null;
      const bar = fader(pos, weight, played, dna, inherited,
        `${PC_NAMES[pc]}: its weight in the mode ${PC_NAMES[(inp.rootPc + res.child.pos) % 12]} (${weight === WEIGHT_DEFAULT && dna ? "DNA: taken from the mother scale" : `${weight} of 127`}); drag, double click for ${dna ? `the DNA (${WEIGHT_DEFAULT})` : String(WEIGHT_DEFAULT)}`,
        (v) => host.setSilently(setHarmonyTable(host.chain(), m.id, "weights", weightIndex, v)),
        () => host.apply(host.chain(), ""),
        () => host.apply(setHarmonyTable(host.chain(), m.id, "weights", weightIndex, WEIGHT_DEFAULT), ""));
      // a note that is not in the scale has no weight bar
      rows.append(h("div", { class: `hm-row${on ? "" : " off"}${pos === 0 ? " root" : ""}${pos === res.child.pos ? " tonic" : ""}`, data: { pc, pos } }, key, ...(on ? [bar] : [])));
    }
    return rows;
  };

  /**
   * The name of the scale (the mode of the child) as the repository of known scales has it, or the semitone gaps when the pattern is not known (as MOTHER shows it). A tap or the right mouse
   * button opens the list of the scales of the repository: the notes of the scale are set to the one that is picked. Only with the child 0 (the notes are shared by all modes of a scale);
   * with another child or a scale that is played the list says why it is not offered.
   */
  const nameField = (inp: HarmonyInput, res: HarmonyResult): HTMLElement => {
    const known = scaleName(res.positions, res.child.pos);
    const editable = res.child.pos === 0 && inp.played === null;
    // the effective root (the tonic of the child) comes before the name: the root C and the child D of the major scale is D Dorian
    const tonic = PC_NAMES[(inp.rootPc + res.child.pos) % 12];
    const field = h("div", { class: `hm-scalename${editable ? "" : " readonly"}`, text: `${tonic} ${known.text}`, data: { field: "scalename" },
      title: `${tonic} ${known.name ?? "(not in the list)"}: the semitone gaps from the tonic are ${known.gaps}${editable ? "; a tap or the right mouse button opens the list of scales" : ""}` });
    // the Track does not take the pointer for panning: the click comes to the field
    field.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    const open = (ev: Event): void => {
      ev.preventDefault();
      ev.stopPropagation();
      const anchor = `.mod[data-id="${m.id}"] .hm-scalename`;
      if (!editable) {
        host.menu(mi, "scale", anchor, [{ label: inp.played ? "a scale that is played cannot be set from the list" : "the notes can only be set with the child 0 (the mother scale)", key: "scale not settable", enabled: false, run: () => undefined }]);
        return;
      }
      host.menu(mi, "set the notes to the scale", anchor, SCALE_NAMES.map((name, i) => ({
        label: `${name}  (${gapsText(presetPositions(i).map((p, k, all) => (k + 1 < all.length ? all[k + 1] - p : 12 - p)))})`, key: "scale preset", series: true,
        enabled: known.name !== name,
        run: () => host.apply(setHarmonyScale(host.chain(), m.id, inp.scale, presetPositions(i)), `scale ${inp.scale + 1}: ${name}`),
      })));
    };
    field.addEventListener("click", open);
    field.addEventListener("contextmenu", open);
    return field;
  };

  /**
   * The name of the chord that comes out (on the child), like Cmaj7 or Emin7/11, found from its notes in the dictionary of common chords, or the places of its notes in the scale, separated by
   * commas, when it is not in the dictionary. A tap or the right mouse button opens the list of the chords of the dictionary that the scale (seen from the tonic of the child) has all the notes
   * of; picking one sets the notes of the chord.
   */
  const chordNameField = (inp: HarmonyInput, res: HarmonyResult): HTMLElement => {
    const places: number[] = [];
    for (let n = 0; n < CHORD_NOTES; n++) {
      const p = tables.cpos[inp.chord * CHORD_NOTES + n];
      if (p >= 0) places.push(p + 1);
    }
    const name = chordName(res.childChord, res.tonic % 12);
    const field = h("div", { class: "hm-scalename hm-chordname", text: name ?? (places.length > 0 ? places.join(",") : "–"), data: { field: "chordname" },
      title: `${name ?? "not in the list"}: the places in the scale are ${places.length > 0 ? places.join(",") : "none"}; a tap or the right mouse button opens the list of chords` });
    field.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    const open = (ev: Event): void => {
      ev.preventDefault();
      ev.stopPropagation();
      const tonic = PC_NAMES[res.tonic % 12];
      // the scale seen from the tonic of the child: the semitones of its notes above the tonic
      const steps = res.childScale.map((p) => p - res.tonic);
      const items = CHORD_TYPES.flatMap((t) => {
        const notes = realize(t, steps);
        return notes ? [{ t, notes }] : [];
      }).map(({ t, notes }) => ({
        // the notes it makes, by name: Cmaj9 (C E G B D)
        key: "chord type", series: true, label: `${tonic}${t.name}   (${t.voicing.map((i) => PC_NAMES[(res.tonic + i) % 12]).join(" ")})`,
        enabled: name !== `${tonic}${t.name}`,
        run: () => host.apply(setHarmonyChord(host.chain(), m.id, inp.chord, notes), `chord ${inp.chord + 1}: ${tonic}${t.name}`),
      }));
      host.menu(mi, "load a chord", `.mod[data-id="${m.id}"] .hm-chordname`, items.length > 0 ? items : [{ label: "no chord of the list fits this scale", key: "no chord of the list fits this scale", enabled: false, run: () => undefined }]);
    };
    field.addEventListener("click", open);
    field.addEventListener("contextmenu", open);
    return field;
  };

  const chordRows = (inp: HarmonyInput, res: HarmonyResult): HTMLElement => {
    const rows = h("div", { class: "hm-rows hm-chord-rows" });
    let used = 0;
    for (let n = 0; n < CHORD_NOTES; n++) {
      const index = inp.chord * CHORD_NOTES + n;
      const pos = tables.cpos[index];
      // the row follows a drag of its place at once: it is dimmed while the place is – (no note)
      let rowEl: HTMLElement | null = null;
      // what a tap puts in the field to be edited is what the field shows (the place is counted from 1, the stored number from 0)
      const field = (table: "cpos" | "coct", min: number, max: number, toText: (v: number) => string, parse: (text: string) => number | null, def: number, title: string): HTMLElement =>
        valueFieldWidget(
          { id: `${table}${n}`, value: tables[table][index], min, max, toText, toEdit: toText, step: 0.25, fine: 0.05, title },
          {
            change: (v) => {
              host.setSilently(setHarmonyTable(host.chain(), m.id, table, index, v));
              if (table === "cpos") rowEl?.classList.toggle("off", v < 0);
            },
            release: () => host.apply(host.chain(), ""),
            reset: () => host.apply(setHarmonyTable(host.chain(), m.id, table, index, def), ""),
            commit: (text) => {
              const v = parse(text);
              if (v === null || v < min || v > max) host.apply(host.chain(), `a whole number: ${toText(min)} … ${toText(max)}`);
              else host.apply(setHarmonyTable(host.chain(), m.id, table, index, v), "");
            },
          },
        ).el;
      const num = (text: string): number | null => {
        const v = Number(text.trim().replace(/^\+/, ""));
        return text.trim() !== "" && Number.isInteger(v) ? v : null;
      };
      const place = field("cpos", -1, POSITION_MAX, (v) => (v < 0 ? "–" : String(v + 1)),
        (text) => (["", "-", "–"].includes(text.trim()) ? -1 : num(text) === null ? null : (num(text) as number) - 1), n < 3 ? [0, 2, 4][n] : -1,
        `note ${n + 1}: its place in the scale counted from the tonic (1 is the tonic, 3 the third, 5 the fifth, 8 the tonic an octave up; – is no note); drag, tap and type, double click for the start value`);
      const octave = field("coct", -OCTAVE_MAX, OCTAVE_MAX, (v) => (v > 0 ? `+${v}` : String(v)), num, 0, `note ${n + 1}: its octave (-${OCTAVE_MAX} to +${OCTAVE_MAX}); drag, tap and type, double click for 0`);
      // the pitch that comes out (the chord on the child): a field like the other two, only to read
      const pitch = valueFieldWidget({ id: `p${n}`, value: pos >= 0 ? (res.childChord[used++] ?? -1) : -1, min: -1, max: 127, toText: (v) => (v < 0 ? "–" : noteName(v)), readOnly: true, title: `note ${n + 1}: the pitch that comes out` }, { change: () => undefined, release: () => undefined, commit: () => undefined }).el;
      rowEl = h("div", { class: `hm-row${pos >= 0 ? "" : " off"}`, data: { note: n } }, place, octave, pitch);
      rows.append(rowEl);
    }
    return rows;
  };

  const render = (): void => {
    const res = harmonyOf(tables, input);
    const title = scalePart ? `scale ${input.scale + 1}${input.played ? " · played" : ""}` : `chord ${input.chord + 1}`;
    // a group with a frame and a title, as the memory, edit and record sections of the Turing module
    page.replaceChildren(h("div", { class: `tu-group hm-group ${scalePart ? "hm-scale" : "hm-chord"}` }, h("div", { class: "tu-grouptitle", text: title }), ...(scalePart ? [nameField(input, res), scaleRows(input, res)] : [chordNameField(input, res), chordRows(input, res)])));
    shown = JSON.stringify(input);
  };
  render();

  // a pointer down in the section (a drag on a field): no redraw from the live state until it is up
  page.addEventListener("pointerdown", () => {
    busy = true;
    const up = (): void => {
      busy = false;
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });

  /** show what is active now, if it is not what is shown */
  const follow = (): void => {
    const next = inputOf(cur, lastState);
    if (JSON.stringify(next) === shown || busy || page.contains(document.activeElement)) return;
    input = next;
    render();
  };

  return {
    el: c.el,
    set: () => undefined,
    harmony: (st) => {
      lastState = st;
      follow();
    },
    harmonyKnobs: (next) => {
      cur = next;
      follow();
    },
  };
}
