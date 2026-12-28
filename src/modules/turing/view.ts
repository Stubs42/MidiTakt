// turing: its page (one): a row for each lane with its lock and edit buttons and its loop, the 16 memory slots, the source button and the edit actions; a lane's
// length, range, name, colour and gated are in its lane menu. (Web code.)

import { LINE, placeLabels } from "../../ui/steplabel.ts";
import { addLaneLike } from "./transfer.ts";
import { numberedSlotIds } from "../slots.ts";
import { laneCursors } from "../sequence/cursors.ts";
import { SLOT_PLAY_HINT, cueOnShift, slotPlayItems } from "../../web/slotplay.ts";
import type { LaneCursor, ReaderAt } from "../sequence/cursors.ts";
import { DOUBLE_TAP_MS, cell, doubleTap, forgetTap, repaintOnResize } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { fieldWidget } from "../../web/widgets/field.ts";
import { h } from "../../web/dom.ts";
import { isHeld } from "../../web/keys.ts";
import { groupBtn, memoryGroup } from "../../web/widgets/memgroup.ts";
import { turingBridge } from "../../web/turingbridge.ts";
import { laneLabel } from "./files.ts";
import { colourOf, describe, inputScaleOf, modeOf, resetKnob, resolve, setChoice, setKnob, setScale } from "../../ui/chain.ts";
import { moveLoopMarker } from "../head/ops.ts";
import { laneLoopRange, laneLoopText, loopRange, parseLaneLoop } from "../head/core.ts";
import type { MenuItem, ModuleDisplay, PopupItem, RowHost, RowView } from "../../web/moduleviews.ts";
import { drawGotoOutline, drawLoopMarker, drawPhaseLine, markerBand, markerReachInStep, markerTri, menuChoiceItems, takesGoto } from "../head/playview.ts";
import type { Chain, LaneView, Module } from "../types.ts";
import { LANES_MAX, SLOTS, isStepless, STEPS_MAX, VALUE_MAX, gridLines, laneGridLines, clipboardEditLength, editLaneClipboard, planStepSlide, applyStepSlide, rubberBandSteps, writeSelectedSteps } from "./core.ts";
import type { ClipboardCell, LaneClipboardEdit, StepValue } from "./core.ts";
import { TURING_WIDTH } from "./definition.ts";
import { EDGE_CELLS, EMPTY, discardEdgeBuffer, edgesChanged, edgesHold, edgesOf, editEdgeCell, editTake, editorEdges, setEdgeLength, storeEdgeBuffer } from "../sequencer/edges.ts";
import type { Edge } from "../sequencer/edges.ts";
import type { LaneEdges } from "../sequencer/core.ts";
import type { SequencerViewState } from "../sequencer/live.ts";
import { sameMain, settingsInto, settingsOf } from "../sequencer/slotsettings.ts";
import type { SlotSettings } from "./core.ts";
import { KINDS, STEP_SELECT, conditionChars, conditionName, decides, decodeCondition, encodeCondition, togglePass } from "../sequencer/conditions.ts";
import { cycleWidgetDefault, parseDefaults } from "../../ui/widget-defaults.ts";
import { noteName } from "../../ui/edit.ts";
import { scaleHit } from "../drums/tables.ts";
import { DRUM_HITS_FORMAT, clickHit, drawHit, hitOf, hitText } from "./drumhits.ts";
import { drawStepLine } from "../../ui/laneline.ts";
import type { LineStep } from "../../ui/laneline.ts";
import { laneNumber } from "./output-names.ts";
import { CONDITION_FORMAT, FORMATS, formatsOf, OVERLAYS, NAME_LENGTH, GROUPS_MAX, addGroup, groupCountOf, laneGroup, laneNameProblem, laneVoice, removeGroup, setLaneGroup, setLaneVoice, swapVoices, usedVoices, voiceHolder, addLane, defaultTables, fitsLaneRange, toDisplay, laneCountOf, laneDisplay, laneYGridLines, laneMiddle, laneStepDefaults, gridSetting, parseGridSetting, setGridSetting, parseLaneRange, parseLaneValue, pastShown, removeLane, setLaneStepDefaults, setStepLocks, stepsAverage, setTuringName, setTuringTable, isMainLane, laneFixed, snapDown, snapStep, GROUP_NAME_MAX, groupLook, groupName, groupNameProblem, setGroupLook } from "./ops.ts";
import { VIEWS, VIEW_NAME_LENGTH, moveInView, orderedLanes, pasteView, selectView, setView, setViewHidden, setViewName, shownLanes, toggleViewGroup, viewIndex, viewOf } from "./views.ts";

/** What the live path tells about a module: the loops with their heads, which memory slots hold something and which one is active. */
export interface TuringViewState {
  rev: number;
  /** counts the views the live path built: it changes whenever something that is shown changed */
  vrev: number;
  /** the record action is on now (held, toggled on, or for one round) */
  rec: boolean;
  /** `ref`: what the tape is compared with, for each step: the steps of the active memory slot, or the value of the input (the source of the lane) */
  lanes: { steps: number[]; length: number; head: number; ref?: number[]; marks?: number[]; locks?: number[] }[];
  filled: boolean[];
  active: number;
  /** the slot that is selected for recall, load and store (a click on the page, or the number on `mem`) */
  selected: number;
  /** the slot that plays (a Turing with follow off: the tape's, apart from the editor's `active`) */
  playing?: number;
  /** a Turing's cue: the slot that waits for the cue point, and the steps until it */
  pending?: number | null;
  left?: number | null;
  /** a Sequence: the masters as they play, how many loads there were, and the masters the last load brought (the page puts them into the knobs) */
  masters?: number[];
  loads?: number;
  loadedMasters?: number[] | null;
  /** a Sequence: the Heads that play its tapes (also on other Tracks, through a published name), where each plays and its colour */
  readers?: ReaderAt[];
  /** a module with a node of its own (a Sequencer): what the node shows (the slot that plays, the pending one, the head, the stored slot of `on store`) */
  node?: SequencerViewState;
  /** a Sequencer: how many times a load or a show handed the editor a slot's loop settings, the last ones (null: the slot has none, the
   * knobs stay) and whether that was playback (follow: no undo step) */
  settingsTaken?: number;
  takenSettings?: SlotSettings | null;
  takenByPlayback?: boolean;
  /** the slot loaded was one nobody stored into: its lanes have no step locks */
  takenEmpty?: boolean;
  /** a Turing: how far it is through its step and the div that plays (the line inside a step; a Sequencer has them in `node`) */
  phase?: number;
  div?: number;
}

/** The Sequencers whose master column was shown (it stays while the page is open). */
const masterColumns = new Set<string>();
/** The loads of each Sequence the page has seen, so a load is put into the knobs once, also when the display is drawn again. */
const seenLoads = new Map<string, number>();
/** The same for a Sequencer's slot settings: the count of the hand-overs the page has seen. */
const seenTaken = new Map<string, number>();

/** The sign of a selection: a square with a dashed outline (the select mode button of a lane and the button that clears the selection). */
/** The gear of the steps menu (the ⚙ glyph was too detailed and too big): a ring with six teeth, drawn as the select icon is. */
const GEAR_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.12 7.80L10.50 8.60 M6.00 9.60L6.00 11.20 M2.88 7.80L1.50 8.60 M2.88 4.20L1.50 3.40 M6.00 2.40L6.00 0.80 M9.12 4.20L10.50 3.40" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const rotateIcon = (direction: -1 | 1): string =>
  `<svg viewBox="0 0 20 14" aria-hidden="true"><g${direction === -1 ? ' transform="translate(20 0) scale(-1 1)"' : ""}><path d="M16 4a3.5 3.5 0 0 1 0 7H4a3.5 3.5 0 0 1 0-7h6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="m9 1 5 3-5 3z" fill="currentColor"/></g></svg>`;
const SELECTION_EDIT_MODES = ["single", "set all", "rubber band"];
const SELECT_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.2 1.6"/></svg>';

/**
 * The colours of the drum velocity display (one place, to polish them): the thin bar of a fixed hit (the raw value 64 and up: it always plays), that of a random hit (1..63: it plays by the heat),
 * the line at 64, and how much of the raw bar's width the thin bar takes (a bar that is not full width).
 */
const DRUM_VIEW = { fixed: "#ffd24a", random: "#4ad7ff", line: "rgba(190,190,190,.45)", alpha: 0.2, share: 0.45 };
/** The `drum hits` display: the hit button of a step, grey without a hit, green for a fixed hit, blue for a random one; its height is a share of the lane. */
const DRUM_HITS = { none: "#5a5a5a", fixed: "#4dd96e", random: "#4a8dff", share: 0.16 };
/** The height (in the canvas's pixels) of the hit buttons of a lane `height` high, and the gap above them. */
const hitButtonOf = (height: number): { btn: number; gap: number } => ({ btn: Math.max(3, Math.round(height * DRUM_HITS.share)), gap: Math.max(1, Math.round(height * 0.03)) });

/**
 * Step indexes and the lane where the selection started. Global selections also cover lanes of the same length.
 * The selection stays across redraws and is kept outside the project.
 */
interface StepSel { steps: Set<number>; anchor: number; laneId: number; global: boolean; participatingIds?: number[] }
const stepSelections = new Map<string, StepSel>();
/** the choice of a condition a click on a condition step opens, waiting for a second click */
let conditionOpen: ReturnType<typeof setTimeout> | null = null;
/** The hits last typed for the Euclidean pattern, by module (the field starts with them). */
const euclidHits = new Map<string, number>();
/** Which button turns drawing into selection, by Track and module. */
const selectModes = new Map<string, number | "global">();
/** The view that `copy view` took: one for all modules. */
let viewClip: LaneView | null = null;
/** Clipboard lanes in lane order, with step offsets from the first copied column. */
let stepClip: ClipboardCell[][] | null = null;
/** the lanes the rows of `stepClip` were copied from (a paste on main lanes gives each lane its own row) */
let stepClipLanes: number[] = [];
/** What the keys act on: the display that the mouse is over, and the lane under it. */
interface HoverActions { has(): boolean; copy(lane: number): void; cut(lane: number): void; remove(lane: number): void; paste(lane: number): void; all(lane: number): void; drop(): void; page(dir: 1 | -1, whole: boolean): boolean; edge(end: boolean): boolean }
let hover: { actions: HoverActions; lane: number } | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (ev) => {
    if ((ev.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    const hv = hover;
    if (!hv) return;
    const a = hv.actions;
    const ctrl = ev.ctrlKey || ev.metaKey;
    const k = ev.key.toLowerCase();
    let run: (() => void) | null = null;
    if (k === "pageup" || k === "pagedown") {
      // the lanes scroll (by one lane, with Shift by a page) when there are more than are in view; otherwise the keys go on to the Tracks
      if (!ctrl && !ev.altKey && a.page(k === "pagedown" ? 1 : -1, ev.shiftKey)) run = () => undefined;
    } else if (k === "home" || k === "end") {
      // Home and End: the first or the last lane; with all lanes in view the keys go on to the Track (its start or end)
      if (!ctrl && !ev.altKey && !ev.shiftKey && a.edge(k === "end")) run = () => undefined;
    } else if (ctrl && k === "a") run = () => a.all(hv.lane);
    else if (a.has() && ctrl && k === "c") run = () => a.copy(hv.lane);
    else if (a.has() && ctrl && k === "x") run = () => a.cut(hv.lane);
    else if (a.has() && !ctrl && k === "delete") run = () => a.remove(hv.lane);
    else if (a.has() && ctrl && k === "v") run = () => a.paste(hv.lane);
    else if (a.has() && k === "escape") run = a.drop;
    else if (!ctrl && !ev.altKey && isSelectionEditKey(ev.code)) {
      // A and 1–8 over a lane are held for the edit: they press no button of the same hotkey; the held keys are still seen (stopPropagation, not the immediate one)
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    if (!run) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    run();
  }, true);
}

/** The keys held over a lane that edit the selection as another mode: A set all, 1–8 (also on the number pad) a rubber band that moves as many steps on either side. */
const SPAN_KEYS = Array.from({ length: 8 }, (_x, k) => k + 1);
const isSelectionEditKey = (code: string): boolean => code === "KeyA" || SPAN_KEYS.some((n) => code === `Digit${n}` || code === `Numpad${n}`);
interface HeldEdit { edit: 1 | 2; span?: number }
function heldSelectionEdit(): HeldEdit | null {
  const span = SPAN_KEYS.find((n) => isHeld(`Digit${n}`) || isHeld(`Numpad${n}`));
  // (key n moves n steps on either side: the span reaches one step further, where the band has no pull left; 1 moves only the neighbours)
  if (span !== undefined) return { edit: 2, span: span + 1 };
  return isHeld("KeyA") ? { edit: 1 } : null;
}

/** The memory slot that is selected for recall, load and store, by Track and module (the page is drawn again often). */
const selected = new Map<string, number>();

// the one value tooltip of the page (shared, so a left over one is always found); it goes when the pointer is not over a loop, when it is let go, and when the page loses the focus
let tip: HTMLElement | null = null;
let tipDragging = false;
function hideTip(): void {
  tip?.remove();
  tip = null;
}
if (typeof document !== "undefined") {
  document.addEventListener("pointermove", (ev) => {
    if (tip && !tipDragging && !(ev.target as HTMLElement | null)?.closest?.(".tu-loop, .tu-master")) hideTip();
  }, true);
  document.addEventListener("pointerup", () => { tipDragging = false; hideTip(); }, true);
  window.addEventListener("blur", hideTip);
}

export function turingActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as TuringViewState | undefined;
  if (!st?.lanes) return;
  for (const d of displays) d.turing?.(st);
}

export function turingDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  if (id === "cueleft") return cueLeftDisplay(mi);
  const c = cell((m.width ?? TURING_WIDTH) * unit.w, 6 * unit.h, "display turing", { display: id, m: mi });
  const track = host.trackId();
  const key = `${track}/${m.id}`;
  const tables = { ...defaultTables(), ...(m.tables ?? {}) };
  const names = m.names ?? [];
  const laneIds = numberedSlotIds(m, "in");
  const laneCount = Math.max(1, Math.min(LANES_MAX, laneCountOf(m)));
  const colourOfLane = (i: number): string => (tables.hue[i] >= 0 ? colourOf(tables.hue[i]) : "var(--c)");
  const sel = (): StepSel | null => {
    const s = stepSelections.get(key);
    if (!s) return null;
    const lane = laneIds.indexOf(s.laneId);
    return lane >= 0 && [...s.steps].some((at) => at < laneLen(lane)) ? s : null;
  };
  const globalMode = (): boolean => selectModes.get(key) === "global";
  const localMode = (i: number): boolean => selectModes.get(key) === laneIds[i];
  // the view that is shown: which lanes, in which order, how many at once and from which one
  const view = viewOf(m);
  const showHidden = view.showHidden;
  const isHidden = (k: number): boolean => view.hidden.includes(laneIds[k]);
  const eligible = shownLanes(m, view);
  const groups = groupCountOf(m);
  const inView = Math.min(eligible.length, view.inView || eligible.length);
  let first = view.start;
  // one page: the lanes on the left, the memory and the actions on the right; a lane's settings are in its lane menu
  const body = h("div", { class: "dr-body" });
  c.area.append(h("div", { class: "dr-page" }, body));

  const bridge = turingBridge;
  const lanesEl = h("div", { class: "tu-lanes" });
  const canvases: HTMLCanvasElement[] = [];
  const yGridValues: Map<number, number>[] = [];
  const laneEls: HTMLElement[] = [];
  const selectBtns: HTMLButtonElement[] = [];
  // the master cells of the lanes with step locks: drawn again with the live path's master
  const masterPaints: (() => void)[] = [];
  // the one button that clears the selection (it spans all lanes): dim while nothing is selected
  let noneBtn: HTMLButtonElement | null = null;
  let gearBtn: HTMLElement | null = null;
  let last: TuringViewState | null = null;
  let lastKey = "";
  // the length of a lane before the live path says: its own, or the length knob of the module for `main`
  const lengthOf = (i: number): number => (tables.length[i] > 0 ? tables.length[i] : Math.round(m.knobs.find((k) => k.id === "length")?.value ?? 16));
  const moduleColour = (): string => getComputedStyle(c.el).getPropertyValue("--c").trim() || "#7cf";
  const laneColourValue = (i: number): string => (tables.hue[i] >= 0 ? colourOf(tables.hue[i]) : moduleColour());
  // how a lane maps values to the height of its bars: 0..VALUE_MAX over the height, or (scale to range) low at the bottom and high at the top; `value` is the way back (for drawing)
  const scaleOf = (i: number): { norm(v: number): number; value(n: number): number } => {
    // a lane with `snap`: a stored value is drawn rounded down to a number of the display, a drag goes to the nearest one
    const step = snapStep(tables.fmt[i], tables.snap[i]);
    const plain = plainScaleOf(i);
    return step === 1 ? plain : { norm: (v) => plain.norm(snapDown(v, step)), value: (n) => Math.min(VALUE_MAX - (VALUE_MAX % step), Math.round(plain.value(n) / step) * step) };
  };
  const plainScaleOf = (i: number): { norm(v: number): number; value(n: number): number } => {
    const lo = Math.min(tables.low[i], tables.high[i]);
    const span = Math.max(tables.low[i], tables.high[i]) - lo;
    if (fitsLaneRange(tables.fit[i]) && span > 0) return { norm: (v) => Math.max(0, Math.min(1, (v - lo) / span)), value: (n) => Math.round(lo + n * span) };
    return { norm: (v) => v / VALUE_MAX, value: (n) => Math.round(n * VALUE_MAX) };
  };
  const dprOf = (): number => window.devicePixelRatio || 1;
  /** For each canvas with show values: the columns whose value is written whole on its bar (show values, the hover) */
  const labelled = new WeakMap<HTMLCanvasElement, boolean[]>();
  // the value of a step as the lane shows it (its display, a note name, a number): the edit field's text and the label of show values
  const stepText = (i: number, value: number): string => {
    const display = laneDisplay(tables, i);
    if (display) return display.format(value);
    const fmt = tables.fmt[i];
    // (drum hits: the velocity the hit plays with)
    if (fmt === DRUM_HITS_FORMAT) return String(hitOf(value).vel);
    const shown = toDisplay(fmt, value);
    return fmt === 2 ? noteName(shown) : String(shown);
  };
  // a condition lane (step conditions): its steps are conditions, drawn as dots or two characters
  const condLane = (i: number): boolean => tables.fmt[i] === CONDITION_FORMAT;
  // (`pre` and `!pre` are drawn dimmed while they are not known and play: the module's `pre` has no cable and the lane has no step that decides)
  const preFed = (): boolean => {
    const ch = host.chain();
    const at = ch.modules.findIndex((x) => x.id === m.id);
    const slot = ch.modules[at]?.inputs.find((x) => x.name === "pre");
    return !!slot && resolve(ch, at, "pre", slot.conn) !== null;
  };
  /** The pass (from 1, pass 1 at the bottom) under the pointer in a step select step; 0 for the other kinds. */
  const passAt = (v: number, y: number, r: DOMRect): number => {
    const c0 = decodeCondition(v);
    return c0.kind !== STEP_SELECT ? 0 : Math.max(1, Math.min(c0.length, Math.floor(((r.bottom - y) / r.height) * c0.length) + 1));
  };
  // step locks: a Sequence lane that has them on, whether a step is locked, and its master as it plays (the live path's value, else the knob's); never a condition lane
  /** a Sequencer lane whose loop is free */
  // (a lane of `main` length always plays the main loop)
  const freeLane = (i: number): boolean => !isMainLane(m, i) && (m.tables?.freeloop?.[i] ?? 0) > 0;
  const stepLocksOn = (i: number): boolean => isStepless(m) && tables.steplocks[i] > 0 && !condLane(i);
  // (the column stays once shown: a slot without step locks does not take it away, no jump of the layout when the slots switch)
  const masterColumn = laneIds.some((_id, i) => stepLocksOn(i)) || masterColumns.has(key);
  if (masterColumn) masterColumns.add(key);
  const autoLockOn = (i: number): boolean => tables.autolock[i] > 0;
  const isLocked = (i: number, s: number): boolean => (last?.lanes[i]?.locks?.[s] ?? 0) > 0;
  const masterKnobOf = (i: number) => m.knobs.find((k) => k.id === `master ${laneIds[i]}`);
  // (while a master is dragged: the value under the pointer)
  const draggedMaster: (number | undefined)[] = [];
  /** the colour of a step-lock lane's master: green at the master the playing slot stored, red when not, the lane's colour without a stored slot */
  const masterFill = (i: number): string => {
    const stored = last?.node?.storedMasters?.[i];
    // (follow and write through on: the master is in the slot as it is, green)
    if (last?.node?.through) return "#4dff6e";
    if (stored === undefined || stored === null || !last?.node?.stored) return laneColourValue(i);
    return Math.round(masterKnobOf(i)?.value ?? 0) === Math.round(stored) ? "#4dff6e" : "#ff4d4d";
  };
  const masterOf = (i: number): number => draggedMaster[i] ?? (host.knobColour(mi, `master ${laneIds[i]}`) !== null ? last?.masters?.[i] : undefined) ?? masterKnobOf(i)?.value ?? 0;
  /**
   * The steps of lane `i` on a canvas (the whole canvas, `length` steps across it): the C lines of a pitch lane, the middle line of a lane from the middle, each step as a bar or as the
   * stepped line, the velocity a Drums module makes of it over a drum lane's bar, and its line at 64. What a step shows and how bright it is comes from `step`. The lane's loop and its
   * master (a step of its own) are drawn by it.
   */
  const drawSteps = (i: number, cv: HTMLCanvasElement, g: CanvasRenderingContext2D, length: number, step: (s: number) => { v: number; fill: string; bar: number; line: number; dim?: boolean; repeat?: boolean }): void => {
    if (condLane(i)) {
      drawConditions(i, cv, g, length, step);
      return;
    }
    const w = cv.width / length;
    // drum hits: a hit button at the bottom of each step, the velocity as a bar above it (from the bottom, the whole 1..127)
    const hits = tables.fmt[i] === DRUM_HITS_FORMAT;
    const bipolar = !hits && tables.bipolar[i] > 0;
    const drum = tables.fmt[i] === 3;
    const hb = hitButtonOf(cv.height);
    const zone = cv.height - hb.btn - hb.gap;
    // the top and the height of a bar for a value 0..VALUE_MAX (scaled to the range of the lane when that is on: low is the bottom, high the top)
    const rect = (v: number): { top: number; hgt: number } => {
      if (hits) {
        const hh = (hitOf(v).vel / 127) * zone;
        return { top: zone - hh, hgt: hh };
      }
      const n = scaleOf(i).norm(v);
      return {
        top: bipolar ? Math.min(cv.height / 2, (1 - n) * cv.height) : cv.height - Math.max(1, n * cv.height),
        hgt: bipolar ? Math.max(1, Math.abs(cv.height / 2 - (1 - n) * cv.height)) : Math.max(1, n * cv.height),
      };
    };
    // a pitch lane: a faint line at every C that is in view (behind the bars, so a bar covers it), the middle C a little stronger: the octaves can be seen without hovering
    if (tables.fmt[i] === 2) {
      g.fillStyle = "#ffffff";
      for (let note = 0; note <= 127; note += 12) {
        const n = scaleOf(i).norm(note * 128);
        if (n <= 0 || n >= 1) continue;
        g.globalAlpha = note === 60 ? 0.3 : 0.16;
        g.fillRect(0, Math.round((1 - n) * cv.height), cv.width, Math.max(1, Math.round(dprOf())));
      }
    }
    if (bipolar) {
      // the middle line
      g.globalAlpha = 0.25;
      g.fillStyle = "#ffffff";
      g.fillRect(0, Math.round(cv.height / 2), cv.width, 1);
    }
    // the line format: a horizontal line at the value of every step, joined to its neighbours on the gaps between the steps (instead of bars)
    const line = !hits && tables.style[i] === 1;
    const steps: LineStep[] = [];
    for (let s = 0; s < length; s++) {
      const { v, fill: fill0, bar, line: lineAlpha, dim, repeat } = step(s);
      const opacity = repeat ? 0.25 : 1;
      // a value past what the lane shows (a master a cable takes there, a step outside a range made narrower): at the edge, red
      const fill = pastShown(m, i, v) ? "#ff4d4d" : fill0;
      // unipolar: a bar from the bottom; bipolar: from the middle line up (above the middle) or down
      const { top, hgt } = rect(v);
      g.globalAlpha = bar * opacity;
      g.fillStyle = fill;
      const x0 = s * w + (w > 3 ? 0.5 : 0);
      const bw = Math.max(1, w - (w > 3 ? 1 : 0));
      if (line) steps.push({ y: (1 - scaleOf(i).norm(v)) * cv.height, fill, alpha: lineAlpha * opacity });
      else g.fillRect(x0, top, bw, hgt);
      if (hits) {
        // the hit button: off, fixed or random (bright on the head's step, dim on an unlocked step and past the loop)
        g.globalAlpha = Math.min(1, 0.45 + bar) * opacity * (dim ? 0.35 : 1);
        // (a step changed to no hit has no bar to be red: its button is red)
        const kind = hitOf(v).kind;
        g.fillStyle = kind === "none" && fill0 === "#ff4d4d" ? "#ff4d4d" : DRUM_HITS[kind];
        g.fillRect(x0, cv.height - hb.btn, bw, hb.btn);
      }
      if (drum && !line) {
        // the velocity the Drums module makes of the raw value, as a thin bar over the raw one (a fixed hit and a random hit in their own colours)
        const hit = scaleHit(toDisplay(1, v));
        if (hit) {
          const place = tables.overlay[i];
          const ow = place === 0 ? bw : Math.max(1, bw * DRUM_VIEW.share);
          const ox = place === 2 ? x0 : place === 3 ? x0 + bw - ow : x0 + (bw - ow) / 2;
          const o = rect(hit.vel * 128);
          g.globalAlpha = DRUM_VIEW.alpha * opacity * (dim ? 0.35 : 1);
          g.fillStyle = hit.always ? DRUM_VIEW.fixed : DRUM_VIEW.random;
          g.fillRect(ox, o.top, ow, o.hgt);
        }
      }
    }
    if (line) drawStepLine(g, steps, w, Math.max(1, Math.round(2 * dprOf())), 0, cv.height);
    // show values: the value of each step on its bar, the bars as they are: inside below the top (from the middle down: above the lower end), else beyond the bar;
    // dark on the bar, in the bar's colour beside it
    if (tables.showvalues[i] > 0) {
      const dpr = dprOf();
      // (in the unit of the strips, so the labels zoom with them: 0.7 to 1.5 units, no more than half a lane can take; half a unit from the bar's end, less in a low lane, past the
      // stepped line's thickness)
      const u = (parseFloat(getComputedStyle(cv).getPropertyValue("--u")) || 8) * dpr;
      const gap = Math.max(1, Math.round(Math.min(0.5 * u, 0.05 * cv.height) + (line ? 2 * dpr : 0)));
      const sizes = { max: Math.round(1.5 * u), min: Math.round(0.7 * u), pad: Math.max(1, Math.round(0.15 * u)), gap };
      const font = (size: number): string => `bold ${size}px sans-serif`;
      const measure = (t: string, size: number): number => {
        g.font = font(size);
        return g.measureText(t).width;
      };
      g.textAlign = "center";
      g.textBaseline = "top";
      const shown = Array.from({ length }, (_x, s) => step(s));
      const bars = shown.map((x) => rect(x.v));
      const downs = shown.map((x) => bipolar && (1 - scaleOf(i).norm(x.v)) * cv.height > cv.height / 2);
      // (one size for the lane: calm to read)
      const texts = shown.map((x) => stepText(i, x.v));
      const placed = placeLabels(texts, w, bars, cv.height, downs, measure, sizes);
      // (which columns show their value whole: the hover leaves it out there)
      labelled.set(cv, placed.map((p, s) => p !== null && p.lines.join("") === texts[s]));
      for (let s = 0; s < length; s++) {
        const { bar, dim, repeat, fill } = shown[s];
        const p = placed[s];
        if (!p) continue;
        const onBar = p.inside && !line;
        g.font = font(p.size);
        // (beside the bar in its colour; on it dark: the bar's colour on itself cannot be read. A dimmed lane (locked) dims its text beside the bar with its bars)
        g.fillStyle = onBar ? "#000000" : pastShown(m, i, shown[s].v) ? "#ff4d4d" : fill;
        g.globalAlpha = (onBar ? 0.8 : 0.9 * Math.min(1, bar / 0.55)) * (repeat ? 0.35 : 1) * (dim ? 0.5 : 1);
        p.lines.forEach((l, k) => g.fillText(l, s * w + w / 2, p.y + k * p.size * LINE));
      }
    }
    if (drum && !bipolar) {
      // the thin grey line at 64: from there up the hits always play, below it they are random
      g.globalAlpha = 1;
      g.fillStyle = DRUM_VIEW.line;
      g.fillRect(0, Math.round(cv.height * (1 - scaleOf(i).norm(64 * 128))), cv.width, 1);
    }
    g.globalAlpha = 1;
  };
  /**
   * The steps of a condition lane: a step select as `length` dots stacked from the bottom (pass 1 lowest), the passes that play bigger and brighter; the other kinds as two characters, the
   * upper above the lower; none as nothing. `pre` and `!pre` dimmed while they are not known (no cable on `pre`, no step of the lane that decides). A step whose last decision was true
   * is bright, else normal; on a step select only the dot that made it true.
   */
  const drawConditions = (i: number, cv: HTMLCanvasElement, g: CanvasRenderingContext2D, length: number, step: (s: number) => { v: number; fill: string; bar: number; dim?: boolean; repeat?: boolean }): void => {
    const w = cv.width / length;
    const hgt = cv.height;
    const fed = preFed() || Array.from({ length }, (_x, s) => step(s).v).some(decides);
    // the last decisions the node keeps (while the editor shows the playing slot): -1 none, 0 false, 1 + the dot of a step select that made it true
    const n = last?.node;
    const decided = n && last?.active === n.playing ? n.decided?.[i] ?? null : null;
    for (let s = 0; s < length; s++) {
      const { v, fill, bar, dim, repeat } = step(s);
      if (bar <= 0) continue;
      const c0 = decodeCondition(v);
      const decision = repeat || !decided ? -1 : decided[s % laneLen(i)] ?? -1;
      // the step under the cursor (its bar is 1) is drawn at full strength, as a value lane lights its bar there; the others as their last decision says
      const head = bar >= 1 && !repeat;
      const alpha = Math.min(1, 0.45 + bar) * (repeat ? 0.3 : 1) * (dim ? 0.35 : 1) * ((c0.kind === 4 || c0.kind === 5) && !fed ? 0.35 : 1) * (head || c0.kind === STEP_SELECT || decision > 0 ? 1 : 0.5);
      const cx = s * w + w / 2;
      g.fillStyle = fill;
      if (c0.kind === STEP_SELECT) {
        const band = hgt / c0.length;
        const base = Math.max(1, Math.min(w, band) / 2);
        for (let k = 0; k < c0.length; k++) {
          const on = ((c0.passes >> k) & 1) === 1;
          g.globalAlpha = alpha * (on ? (head || decision === 1 + k ? 1 : 0.5) : 0.25);
          g.beginPath();
          g.arc(cx, hgt - (k + 0.5) * band, Math.max(1, base * (on ? 0.7 : 0.35)), 0, Math.PI * 2);
          g.fill();
        }
        continue;
      }
      const [upper, lower] = conditionChars(v);
      if (!lower) continue;
      g.globalAlpha = alpha;
      g.font = `bold ${Math.max(6, Math.floor(Math.min(w * 0.9, hgt * 0.42)))}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      if (upper.trim()) g.fillText(upper, cx, hgt * 0.28);
      g.fillText(lower, cx, hgt * 0.72);
    }
    g.globalAlpha = 1;
  };
  const drawLoop = (i: number): void => {
    const cv = canvases[i];
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    const lane = last?.lanes[i];
    const length = laneLen(i);
    const columns = displayColumns(i);
    const w = cv.width / columns;
    const colour = laneColourValue(i);
    const [xInterval, xAccent] = gridSetting(m, "x", i, true);
    const grid = xInterval === -1
      ? gridLines(length, m.knobs.find((k) => k.id === "div")?.value ?? 1)
      : laneGridLines(length, xInterval, xAccent);
    g.fillStyle = "#ffffff";
    const gridWidth = Math.max(1, Math.round(dpr));
    for (const line of grid) {
      g.globalAlpha = line.bar ? 0.2 : 0.08;
      g.fillRect(line.at * w - gridWidth / 2, 0, gridWidth, cv.height);
    }
    const valueScale = plainScaleOf(i);
    const gridValues = new Map<number, number>();
    for (const line of laneYGridLines(tables, i, valueScale.value(0), valueScale.value(1), cv.height, 3 * dpr, gridSetting(m, "y", i, true))) {
      const top = cv.height - line.at;
      g.globalAlpha = line.bar ? 0.2 : 0.08;
      g.fillRect(0, top, cv.width, gridWidth);
      for (let row = top; row < top + gridWidth; row++) gridValues.set(row, line.value);
    }
    yGridValues[i] = gridValues;
    // the selected steps: a faint column behind the bars
    const chosen = selectionFor(i);
    if (chosen) {
      g.globalAlpha = 0.2;
      g.fillStyle = "#ffffff";
      for (const s of chosen.steps) if (s < length) g.fillRect(s * w, 0, Math.max(1, w), cv.height);
    }
    // the step cursor: a column over the whole height of every lane, behind its steps (a value lane had only its lit bar; a condition lane's steps are not bars)
    const cursor = lane ? headOf(i, length) : -1;
    if (cursor >= 0) {
      // (stronger than before,: next to the lit bars of the value lanes it was hardly seen)
      g.globalAlpha = 0.32;
      g.fillStyle = "#ffffff";
      g.fillRect(cursor * w, 0, Math.max(1, w), cv.height);
    }
    // the Heads that play the tapes: a step cursor in each Head's colour, behind the steps as the own one
    for (const k of readerCursorsOf(last)[i] ?? []) {
      if (k.step >= length) continue;
      g.globalAlpha = 0.45;
      g.fillStyle = colourOf(k.hue);
      g.fillRect(k.step * w, 0, Math.max(1, w), cv.height);
    }
    // the steps themselves: as the lane says (its format, bars or a line, from the bottom or the middle); a Sequence lane with step locks shows an unlocked step at its master, dimmed
    const locked = tables.lock[i] > 0;
    const locksOn = stepLocksOn(i);
    drawSteps(i, cv, g, columns, (column) => {
      const s = column % length;
      const repeat = column >= length;
      const own = !locksOn || isLocked(i, s);
      const v = own ? lane?.steps[s] ?? 0 : masterOf(i);
      // a step that equals the source is green, one that differs is red: how far the tape is from the source (the lane colour only before the first step). With the input as
      // source there is only the input of now: a step is marked when it is visited (green if it equals the input then, red if not) and keeps its colour until it is visited again
      const ref = lane?.ref ?? last?.node?.stored?.[i];
      const mark = lane?.marks?.[s];
      // a step without a mark (not visited yet, or changed by hand, shift, randomize) is compared with the input of now
      // (a step-lock lane's slot plays its steps snapped, as `lockedStep`: compared the same way)
      const cmp = locksOn ? snapDown(v, snapStep(tables.fmt[i], tables.snap[i])) : v;
      // (an unlocked step of a step-lock lane plays the master: its colour, dimmed by its bar)
      const fill = locksOn && !own ? masterFill(i) : lane?.marks && mark !== undefined && mark >= 0 ? (mark === 1 ? "#4dff6e" : "#ff4d4d") : ref ? (ref[s] === cmp ? "#4dff6e" : "#ff4d4d") : last?.node?.through ? "#4dff6e" : colour;
      // (the step the head is on is bright; an unlocked step of a step-lock lane is not: it plays the master, its value is not the step's)
      const head = !repeat && !!lane && own && s === headOf(i, length);
      return { v, fill, bar: head ? 1 : locked ? 0.28 : locksOn ? (own ? 0.9 : 0.25) : 0.55, line: head ? 1 : locked ? 0.4 : locksOn && !own ? 0.3 : 0.85,
        dim: locksOn && !own, repeat };
    });
    // how far the head is through its step (a div above 1): a line that runs through the step the lane reads (a Sequencer's node, or a Turing's own view)
    const at = headOf(i, length);
    const through = last?.node ?? last;
    if (at >= 0 && through && (through.div ?? 1) > 1) drawPhaseLine(g, at, through.phase ?? 0, w, 0, cv.height, dpr);
    // the step a goto waits to land on: an outline in the colour of the head (on the lanes whose steps are the head's positions)
    const waiting = last?.node?.goto;
    // (with the steps until it lands, as a pending slot)
    const gotoLeft = last?.node?.gotoLeft;
    if (waiting !== null && waiting !== undefined && laneLen(i) === laneLen(0) && waiting < length) drawGotoOutline(g, waiting, w, 0, cv.height, dpr, gotoLeft === undefined ? undefined : gotoLeft === null ? "?" : `\u2212${gotoLeft}`);
    // a Turing's kept steps: a white mark along the bottom of the step
    if (!isStepless(m)) {
      g.globalAlpha = 0.85;
      g.fillStyle = "#ffffff";
      const mark = Math.max(2, Math.round(cv.height * 0.06));
      for (let s = 0; s < length; s++) if (isLocked(i, s)) g.fillRect(s * w + 1, cv.height - mark, Math.max(1, w - 2), mark);
    }
    // a module that plays with its own head (a Sequencer): the markers of its loop, `from` and `to`, a line with a small triangle at the top (as a Head's)
    // (a lane loop's markers in the lane's colour)
    const range = loopMarks(i);
    if (range) {
      g.globalAlpha = 0.9;
      // (red: not as the slot that plays keeps them)
      g.fillStyle = loopDiffers(i) ? "#ff4d4d" : freeLane(i) ? laneColourValue(i) : "#ffffff";
      const tri = markerTri(cv.height, 1);
      drawLoopMarker(g, range[0] * w, 1, cv.height, tri, dpr);
      drawLoopMarker(g, range[1] * w, -1, cv.height, tri, dpr);
    }
    g.globalAlpha = 1;
  };
  // the loop markers of a module with its own head: the range being dragged, else the one the head plays
  let markerPreview: [number, number] | null = null;
  /** a lane loop's markers being dragged: the lane and its first and last step so far */
  let lanePreview: { lane: number; range: [number, number] } | null = null;
  /** The loop markers of lane `i` are not as the slot that plays keeps them (while the editor holds it and write through is off): a lane loop's own settings, else the main loop's
   * or the lane's length and loop. */
  const loopDiffers = (i: number): boolean => {
    const keep = last?.node?.storedSettings;
    if (!keep) return false;
    const now = settingsOf(m);
    const a = now.lanes[i];
    const b = keep.lanes[i];
    const lane = !!a && !!b && (a.length !== b.length || a.loop !== b.loop || a.from !== b.from || a.to !== b.to);
    return lane || (!freeLane(i) && !sameMain(now, keep));
  };
  /** The first and the last step of lane `i`'s own loop. */
  const laneRange = (i: number): [number, number] => laneLoopRange(laneLen(i), m.tables?.loopfrom?.[i] ?? 0, m.tables?.loopto?.[i] ?? 0);
  /** Where lane `i` draws the markers, in its steps: `from` before the loop's first step, `to` after its last (a lane of another length: the head's position on it); null: no head of its own. */
  const loopMarks = (i: number): [number, number] | null => {
    const n = last?.node;
    if (!n || n.len <= 0) return null;
    // a lane loop has markers of its own
    if (freeLane(i)) {
      const [lo, hi] = lanePreview?.lane === i ? lanePreview.range : laneRange(i);
      return [lo, hi + 1];
    }
    const length = Math.max(1, laneLen(i));
    const [lo, hi] = markerPreview ?? [n.lo, n.hi];
    const end = (hi + 1) % length;
    return [lo % length, end === 0 ? length : end];
  };
  /** The marker under the pointer on lane `i`: near its line in the upper part of the lane (below it a press draws the step); not one whose knob takes a cable. */
  const markerAt = (i: number, ev: PointerEvent): "from" | "to" | null => {
    const range = loopMarks(i);
    const cv = canvases[i];
    if (!range || !cv) return null;
    const box = cv.getBoundingClientRect();
    if (box.width <= 0 || ev.clientY < box.top || ev.clientY - box.top > markerBand(box.height)) return null;
    const stepW = box.width / displayColumns(i);
    const x = ev.clientX - box.left;
    const dFrom = Math.abs(x - range[0] * stepW);
    const dTo = Math.abs(x - range[1] * stepW);
    if (Math.min(dFrom, dTo) > markerReachInStep(stepW)) return null;
    const marker = dFrom < dTo ? "from" : "to";
    if (freeLane(i)) return marker;
    const knob = m.knobs.find((k) => k.id === marker);
    if (knob && modeOf(knob) === 0 && resolve(host.chain(), mi, marker, knob.conn)) return null;
    return marker;
  };
  /** A drag of a loop marker on lane `i`: the markers follow on every lane; let go, the knob is set (one undo step). */
  const dragLoopMarker = (i: number, cv: HTMLCanvasElement, ev: PointerEvent, marker: "from" | "to"): void => {
    if (freeLane(i)) return dragLaneLoop(i, cv, ev, marker);
    const n = last?.node;
    if (!n) return;
    const box = cv.getBoundingClientRect();
    const stepsPerPx = displayColumns(i) / Math.max(1, box.width);
    const { lo, hi, len } = n;
    const candidate = (e: PointerEvent) => moveLoopMarker(host.chain(), m.id, marker, lo, hi, len, (e.clientX - ev.clientX) * stepsPerPx);
    const repaint = (): void => laneIds.forEach((_id, k) => drawLoop(k));
    markerPreview = [lo, hi];
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      if (e.pointerType === "mouse" && e.buttons === 0) {
        end(e);
        return;
      }
      const next = candidate(e);
      const module = next?.modules.find((x) => x.id === m.id);
      markerPreview = module ? loopRange(len, module.knobs.find((k) => k.id === "from")?.value ?? 1, module.knobs.find((k) => k.id === "to")?.value ?? 0) : [lo, hi];
      repaint();
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", end);
      cv.removeEventListener("pointercancel", end);
      cv.removeEventListener("lostpointercapture", end);
      markerPreview = null;
      const next = e.type === "pointerup" || e.type === "pointermove" ? candidate(e) : null;
      if (next) host.apply(next, "");
      else repaint();
    };
    if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("lostpointercapture", end);
  };
  /** A drag of a lane loop's marker on lane `i`: let go, the lane's loop steps are set (one undo step). */
  const dragLaneLoop = (i: number, cv: HTMLCanvasElement, ev: PointerEvent, marker: "from" | "to"): void => {
    const stepsPerPx = displayColumns(i) / Math.max(1, cv.getBoundingClientRect().width);
    const length = Math.max(1, laneLen(i));
    const [lo, hi] = laneRange(i);
    const candidate = (e: PointerEvent): [number, number] => {
      const d = Math.round((e.clientX - ev.clientX) * stepsPerPx);
      return marker === "from" ? [Math.max(0, Math.min(hi, lo + d)), hi] : [lo, Math.max(lo, Math.min(length - 1, hi + d))];
    };
    lanePreview = { lane: i, range: [lo, hi] };
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      if (e.pointerType === "mouse" && e.buttons === 0) {
        end(e);
        return;
      }
      lanePreview = { lane: i, range: candidate(e) };
      drawLoop(i);
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", end);
      cv.removeEventListener("pointercancel", end);
      cv.removeEventListener("lostpointercapture", end);
      lanePreview = null;
      const next = e.type === "pointerup" || e.type === "pointermove" ? candidate(e) : null;
      if (next && (next[0] !== lo || next[1] !== hi)) host.apply(setTuringTable(setTuringTable(host.chain(), m.id, "loopfrom", i, next[0] + 1), m.id, "loopto", i, next[1] + 1), "");
      else drawLoop(i);
    };
    if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("lostpointercapture", end);
  };
  /** The step of lane `i` the head is on: a module with a node of its own (a Sequencer) says where its head is; else the lane's own head. */
  // (a Sequencer draws its head only while the editor shows the slot that plays)
  // (the cursors of the Heads, worked out once for each state)
  let cursorsFor: { st: TuringViewState | null; list: LaneCursor[][] } = { st: null, list: [] };
  const readerCursorsOf = (st: TuringViewState | null): LaneCursor[][] => {
    if (cursorsFor.st !== st) cursorsFor = { st, list: st?.readers?.length ? laneCursors(m, st.lanes.map((l) => l.length), st.readers) : [] };
    return cursorsFor.list;
  };
  const headOf = (i: number, length: number): number => (last?.node ? (last.active === last.node.playing ? (last.node.at?.[i] ?? last.node.pos) % Math.max(1, length) : -1) : last?.lanes[i]?.head ?? -1);
  /** A step that takes a goto (a Sequencer's step menu): on a lane as long as the first (its steps are the head's positions), inside the loop range. */
  const gotoStep = (i: number, s: number): boolean => laneLen(i) === laneLen(0) && takesGoto(s, last?.node);
  // the lead and tail areas of a Sequencer : the lead left of the loop (its last cell meets the loop), the tail right of it; each area as wide as the
  // longest lead or tail of the module, none when no lane has one. The cells are those of the slot the editor shows (they live in the slots: an edit goes there at
  // once, never red); while a drag goes on, the cells drawn so far.
  const edged = !!m.laneSlots?.edges;
  const shownSlot = (): number => last?.active ?? 0;
  // (the cells the editor shows: its edits of the slot, else the slot's; the lead and tail are in the edit buffer as the steps)
  const nowModule = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  let edges: LaneEdges[] = edged ? editorEdges(m, shownSlot()) : [];
  /** an edit of a cell or a take flag: into the edit buffer (follow and write through on: into the slot too) */
  const through = (): boolean => !!last?.node?.through;
  const putCell = (c: Chain, i: number, which: Edge, k: number, value: number | null): Chain => editEdgeCell(c, m.id, i, which, k, value, shownSlot(), through());
  const edgeLen = (i: number, which: Edge): number => (which === "lead" ? edges[i]?.leadLen : edges[i]?.tailLen) ?? 0;
  const areaMax = { lead: Math.max(0, ...laneIds.map((_id, i) => edgeLen(i, "lead"))), tail: Math.max(0, ...laneIds.map((_id, i) => edgeLen(i, "tail"))) };
  const edgeCanvases: Record<Edge, HTMLCanvasElement[]> = { lead: [], tail: [] };
  /** The cell of lane `i` in column `column` of an area (null: a column past the lane's own lead or tail). */
  const cellAt = (i: number, which: Edge, column: number): number | null => {
    const n = edgeLen(i, which);
    const k = which === "lead" ? column - (areaMax.lead - n) : column;
    return k >= 0 && k < n ? k : null;
  };
  const edgeColumnAt = (which: Edge, x: number, r: DOMRect): number => Math.max(0, Math.min(areaMax[which] - 1, Math.floor(((x - r.left) / r.width) * areaMax[which])));
  const edgeValue = (i: number, which: Edge, k: number): number => edges[i]?.[which][k] ?? EMPTY;
  const drawEdge = (i: number, which: Edge): void => {
    const cv = edgeCanvases[which][i];
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    const colour = laneColourValue(i);
    // (as the steps: a cell as its slot keeps it green, one not stored red)
    const kept = edgesOf(nowModule(), shownSlot())[i];
    // the cursor: on the cell the lane plays while the editor shows the slot whose cells they are, as the loop's step cursor
    const on = last?.node?.edgeAt?.[i];
    const cursor = on && on.edge === which && on.slot === shownSlot() ? (which === "lead" ? areaMax.lead - edgeLen(i, which) + on.k : on.k) : -1;
    if (cursor >= 0) {
      g.globalAlpha = 0.32;
      g.fillStyle = "#ffffff";
      const w = cv.width / Math.max(1, areaMax[which]);
      g.fillRect(cursor * w, 0, Math.max(1, w), cv.height);
      g.globalAlpha = 1;
    }
    drawSteps(i, cv, g, areaMax[which], (column) => {
      const k = cellAt(i, which, column);
      const v = k === null ? EMPTY : edgeValue(i, which, k);
      const changed = k !== null && kept !== undefined && kept[which][k] !== v;
      // (an empty cell plays the loop's step: nothing is drawn; emptied, not stored: its button red on a drum hits lane)
      if (k === null || v === EMPTY) return { v: tables.low[i], fill: changed ? "#ff4d4d" : colour, bar: 0, line: 0 };
      const head = column === cursor;
      return { v, fill: changed ? "#ff4d4d" : "#4dff6e", bar: head ? 1 : 0.55, line: head ? 1 : 0.85 };
    });
  };
  /** Write cell `k` of lane `i`'s lead or tail while a drag goes on (kept without a step of the history; the drag's end makes the step) and draw the area at once. */
  const dragEdge = (i: number, which: Edge, k: number, value: number | null): void => {
    const cells = (edges[i]?.[which] ?? []).slice();
    cells[k] = value ?? EMPTY;
    if (edges[i]) edges[i] = { ...edges[i], [which]: cells };
    host.setSilently(putCell(host.chain(), i, which, k, value));
    drawEdge(i, which);
  };
  // the loop and the areas share the width of a lane by their columns: a column of an area is as wide as one of the loop's grid
  const layoutEdges = (): void => {
    if (areaMax.lead + areaMax.tail === 0) return;
    const columns = String(Math.max(1, ...laneIds.map((_id, lane) => laneLen(lane))));
    canvases.forEach((cv, k) => {
      if (cv.style.flexGrow !== columns) cv.style.flexGrow = columns;
      for (const which of ["lead", "tail"] as const) {
        const area = edgeCanvases[which][k];
        if (area && area.style.flexGrow !== String(areaMax[which])) area.style.flexGrow = String(areaMax[which]);
      }
    });
  };
  const redrawSel = (): void => {
    layoutEdges();
    for (let k = 0; k < canvases.length; k++) drawLoop(k);
    for (let k = 0; k < laneIds.length; k++) for (const which of ["lead", "tail"] as const) drawEdge(k, which);
    updateSelectionButtons();
  };
  const laneLen = (i: number): number => last?.lanes[i]?.length ?? lengthOf(i);
  const displayColumns = (i: number): number => tables.stepDisplay[i] === 1
    ? laneLen(i)
    : Math.max(1, ...laneIds.map((_id, lane) => laneLen(lane)));
  // (a main lane and a lane of its own length are never of one shape, even with the same number of steps)
  const fixedLane = (i: number): boolean => laneFixed(m, i);
  const sameLaneShape = (a: number, b: number): boolean =>
    isMainLane(m, a) === isMainLane(m, b) && laneLen(a) === laneLen(b) && fixedLane(a) === fixedLane(b);
  const mainLanes = (): number[] => laneIds.flatMap((_id, lane) => (isMainLane(m, lane) ? [lane] : []));
  const selectionFor = (i: number): StepSel | null => {
    const chosen = sel();
    if (!chosen) return null;
    const origin = laneIds.indexOf(chosen.laneId);
    if (chosen.participatingIds && !chosen.participatingIds.includes(laneIds[i])) return null;
    return origin === i || (chosen.global && sameLaneShape(origin, i)) ? chosen : null;
  };
  const sortedSel = (i: number): number[] =>
    [...(selectionFor(i)?.steps ?? [])].filter((at) => at < laneLen(i)).sort((a, b) => a - b);
  function setSel(i: number, steps: Set<number>, anchor: number): void {
    if (steps.size === 0) stepSelections.delete(key);
    else stepSelections.set(key, { steps, anchor, laneId: laneIds[i], global: globalMode() });
    redrawSel();
  }
  // the lanes in view: a window of `inView` lanes over the lanes that can be shown; the thin bar at the right edge shows where it is
  const thumb = h("div", { class: "tu-thumb" });
  const scrollbar = h("div", { class: "tu-scroll" }, thumb);
  const startNow = (): number => Math.max(0, Math.min(eligible.length - inView, first));
  const showWindow = (): void => {
    const start = startNow();
    laneEls.forEach((el, k) => {
      const pos = eligible.indexOf(k);
      el.style.display = pos >= start && pos < start + inView ? "" : "none";
    });
    scrollbar.style.display = eligible.length > inView ? "" : "none";
    thumb.style.top = `${(start / Math.max(1, eligible.length)) * 100}%`;
    thumb.style.height = `${(inView / Math.max(1, eligible.length)) * 100}%`;
    requestAnimationFrame(() => (last ? paint(last) : redrawSel()));
  };
  const scrollTo = (start: number): boolean => {
    const next = Math.max(0, Math.min(eligible.length - inView, start));
    if (next === startNow()) return false;
    first = next;
    // (where it is scrolled to is kept with the view, without a redraw)
    host.setSilently(setView(host.chain(), m.id, { start: next }));
    showWindow();
    return true;
  };
  lanesEl.addEventListener("wheel", (ev) => {
    if (eligible.length <= inView || ev.shiftKey || ev.ctrlKey || ev.deltaY === 0 || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    ev.preventDefault();
    ev.stopPropagation();
    scrollTo(startNow() + Math.sign(ev.deltaY));
  }, { passive: false });
  const editTargets = (i: number): number[] => {
    const selection = selectionFor(i);
    if (!(selection?.global || globalMode())) return [i];
    return laneIds.flatMap((_id, lane) =>
      tables.edit[lane] && sameLaneShape(i, lane) && (!selection || selectionFor(lane)) ? [lane] : []);
  };
  // insert, delete and record: on a main lane every main lane, whatever its edit says, so they keep one length. On a lane of its own length:
  // in select mode as the other edits; without it, on every such lane whose edit is on and that has the same shape, when the clicked lane's edit is on (no column has to be selected
  // first), else on the clicked lane alone
  const stepTargets = (i: number): number[] => {
    if (isMainLane(m, i)) return mainLanes();
    if (selectionFor(i) || globalMode() || localMode(i)) return editTargets(i);
    if (!(tables.edit[i] > 0)) return [i];
    return laneIds.flatMap((_id, lane) => (lane === i || (tables.edit[lane] > 0 && sameLaneShape(i, lane)) ? [lane] : []));
  };
  // (the step menu without a selection copies the clicked step: `at`; on a main lane of every main lane)
  const copySteps = (i: number, at?: number, lanes = editTargets(i)): boolean => {
    const steps = at === undefined ? sortedSel(i) : [at];
    if (!steps.length || !lanes.length || !last) return false;
    const tapes = lanes.map((lane) => last?.lanes[lane]);
    if (tapes.some((tape) => !tape)) return false;
    stepClip = tapes.map((tape) => steps.map((at): ClipboardCell => [at - steps[0], tape!.steps[at] ?? 0, tape!.locks?.[at] ?? 0]));
    stepClipLanes = lanes;
    return true;
  };
  const clipboardEdit = (i: number, lanes: { lane: number; edit: LaneClipboardEdit }[], highlight: number[] = []): void => {
    const engine = bridge.current;
    if (!engine || !lanes.length) return;
    const length = laneLen(i);
    const fixed = fixedLane(i);
    if (lanes.some(({ edit }) => clipboardEditLength(length, fixed, edit) === null)) return;
    if (highlight.length) {
      stepSelections.set(key, {
        steps: new Set(highlight), anchor: highlight[0], laneId: laneIds[lanes[0].lane],
        global: lanes.length > 1, participatingIds: lanes.map(({ lane }) => laneIds[lane]),
      });
    } else stepSelections.delete(key);

    for (const { lane, edit } of lanes) {
      const tape = last?.lanes[lane];
      if (tape?.length !== length) continue;
      const next = editLaneClipboard(tape, length, fixed, edit, tables.low[lane]);
      if (next !== null) tape.length = next;
    }
    engine.command(track, m.id, { op: "editClipboard", lanes, length, fixed });
    redrawSel();
  };
  // (cut copies the lanes of the selection; it takes the steps out of every main lane on a main lane)
  const deleteSteps = (i: number, steps: number[], cut = false, lanes = isMainLane(m, i) ? mainLanes() : editTargets(i)): void => {
    const edit = { kind: "delete", steps } as const;
    if (clipboardEditLength(laneLen(i), fixedLane(i), edit) === null) return;
    if (cut && !copySteps(i)) return;
    clipboardEdit(i, lanes.map((lane) => ({ lane, edit })));
  };
  const pastePlan = (i: number, at: number, insert: boolean) => {
    if (!stepClip) return null;
    const rows = stepClip;
    const main = isMainLane(m, i);
    // a main lane: the main lanes whose edit is on, each its own lane's row; one lane copied goes onto the clicked lane alone (a single value changes a single
    // value). Else the lanes of the selection rule, the rows in order
    const lanes = main ? (rows.length === 1 ? [i] : mainLanes().filter((lane) => tables.edit[lane] > 0)) : editTargets(i);
    const rowOf = (lane: number, index: number): ClipboardCell[] | null => {
      if (rows.length === 1) return rows[0];
      if (main) {
        const k = stepClipLanes.indexOf(lane);
        return k >= 0 ? rows[k] ?? null : null;
      }
      return rows.length === lanes.length ? rows[index] : null;
    };
    const edits: { lane: number; edit: LaneClipboardEdit }[] = lanes.flatMap((lane, index) => {
      const cells = rowOf(lane, index);
      return cells ? [{ lane, edit: { kind: "paste", at, cells, ...(insert ? { insert: true as const } : {}) } as const }] : [];
    });
    if (!edits.length || (!main && edits.length !== lanes.length)) return null;
    const first = (edits[0].edit as { cells: readonly ClipboardCell[] }).cells;
    // a paste insert on a main lane: every other main lane gets as many steps at the same place, copies of the step there
    if (insert && main) {
      const span = Math.max(...first.map(([offset]) => offset)) + 1;
      for (const lane of mainLanes()) {
        const tape = last?.lanes[lane];
        if (edits.some((e) => e.lane === lane) || !tape) continue;
        const copy = Array.from({ length: span }, (_x, offset): ClipboardCell => [offset, tape.steps[at] ?? 0, tape.locks?.[at] ?? 0]);
        edits.push({ lane, edit: { kind: "paste", at, cells: copy, insert: true } });
      }
    }
    const next = clipboardEditLength(laneLen(i), fixedLane(i), edits[0].edit);
    return next === null ? null : { edits, highlight: first.map(([offset]) => at + offset).filter((step) => step < next) };
  };
  const pasteSteps = (i: number, at: number, insert: boolean): void => {
    const plan = pastePlan(i, at, insert);
    if (plan) clipboardEdit(i, plan.edits, plan.highlight);
  };
  // the actions on the selection and on the window (the menu of a lane and the keys)
  const actions: HoverActions = {
    has: (): boolean => sel() !== null,
    copy: (lane) => { copySteps(lane); },
    cut: (lane) => deleteSteps(lane, sortedSel(lane), true),
    remove: (lane) => deleteSteps(lane, sortedSel(lane)),
    paste: (lane) => {
      const at = sortedSel(lane)[0];
      if (at !== undefined) pasteSteps(lane, at, false);
    },
    all: (lane): void => setSel(lane, new Set(Array.from({ length: laneLen(lane) }, (_x, step) => step)), 0),
    drop: (): void => {
      stepSelections.delete(key);
      redrawSel();
    },
    page: (dir, whole): boolean => {
      if (eligible.length <= inView) return false;
      scrollTo(startNow() + dir * (whole ? inView : 1));
      return true;
    },
    edge: (end): boolean => {
      if (eligible.length <= inView) return false;
      scrollTo(end ? eligible.length : 0);
      return true;
    },
  };
  // the gesture of a selection in a lane in select mode (or with Shift or Ctrl): a click selects a step, a drag a range; Shift extends from the last click, Ctrl adds (or removes, when it starts on a selected step)
  const selectGesture = (i: number, el: HTMLElement, ev: PointerEvent): void => {
    ev.preventDefault();
    const len = laneLen(i);
    const r = el.getBoundingClientRect();
    const start = columnAt(i, ev.clientX, r);
    if (start >= len) return;
    if (ev.isTrusted) el.setPointerCapture(ev.pointerId);
    const cur = selectionFor(i);
    const sameScope = cur?.global === globalMode() ? cur : null;
    const additive = ev.ctrlKey || ev.metaKey;
    const selectedSteps = sameScope ? sortedSel(i) : [];
    const base = new Set<number>(additive ? selectedSteps : []);
    const anchor = ev.shiftKey && sameScope ? Math.min(len - 1, sameScope.anchor) : start;
    const removing = additive && !ev.shiftKey && !!sameScope && sameScope.steps.has(start);
    // Defer toggling a lone step until release so a drag can still start from it.
    let toggle = !additive && !ev.shiftKey && selectedSteps.length === 1 && selectedSteps[0] === start;
    const endpoint = (e: PointerEvent): number => columnAt(i, e.clientX, r);
    const apply = (column: number): void => {
      const to = Math.min(len - 1, column);
      const next = new Set(base);
      for (let s = Math.min(anchor, to); s <= Math.max(anchor, to); s++) removing ? next.delete(s) : next.add(s);
      setSel(i, next, anchor);
    };
    if (!toggle) apply(start);
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) {
        up();
        return;
      }
      const to = endpoint(e);
      if (toggle && to === start) return;
      toggle = false;
      apply(to);
    };
    const up = (e?: PointerEvent): void => {
      if (toggle && e?.type === "pointerup") {
        const to = endpoint(e);
        if (to === start) actions.drop();
        else apply(to);
      }
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  // dragging a lane header scrolls the lanes (by whole lanes)
  /**
   * Shift + drag on the name of a lane moves the lane, as Shift + drag on a module moves its Track: it follows the pointer, and where it is let go it takes the place of the lane
   * under the pointer (above all lanes in view: the first of them, below: the last). Only the view that is shown changes: the lanes themselves keep their places.
   */
  const moveGesture = (ev: PointerEvent, from: number): void => {
    if ((ev.target as HTMLElement).closest("button")) return;
    ev.preventDefault();
    ev.stopPropagation();
    const el = laneEls[from];
    if (!el) return;
    try {
      el.setPointerCapture(ev.pointerId);
    } catch {
      /* a synthetic pointer (tests) cannot be captured */
    }
    const y0 = ev.clientY;
    el.classList.add("tu-moving");
    // the lanes in view, by their place on the screen
    const shown = (laneEls.map((e, k) => ({ k, r: e?.getBoundingClientRect() })).filter((x) => !!x.r && x.r.height > 0 && laneEls[x.k]?.style.display !== "none") as { k: number; r: DOMRect }[]).sort((a, z) => a.r.top - z.r.top);
    const placeAt = (y: number): number => {
      if (shown.length === 0) return from;
      if (y < shown[0].r.top) return shown[0].k;
      for (const x of shown) if (y >= x.r.top && y <= x.r.bottom) return x.k;
      return shown[shown.length - 1].k;
    };
    let last = y0;
    const move = (e: PointerEvent): void => {
      last = e.clientY;
      el.style.transform = `translateY(${e.clientY - y0}px)`;
    };
    const up = (): void => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.classList.remove("tu-moving");
      el.style.transform = "";
      const to = placeAt(last);
      if (to === from) return;
      const before = host.chain();
      const next = moveInView(before, m.id, from, to);
      host.apply(next, next === before ? "sorted by voice: a lane moves only among the lanes of its voice" : "");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const scrollGesture = (ev: PointerEvent, el: HTMLElement): void => {
    if (eligible.length <= inView || (ev.target as HTMLElement).closest("button")) return;
    ev.preventDefault();
    ev.stopPropagation();
    el.setPointerCapture?.(ev.pointerId);
    const laneH = Math.max(8, lanesEl.getBoundingClientRect().height / Math.max(1, inView));
    const y0 = ev.clientY;
    const s0 = startNow();
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) up();
      else scrollTo(s0 + Math.round((y0 - e.clientY) / laneH));
    };
    const up = (): void => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const laneSteps = (lane: number): { steps?: number[] } => {
    const steps = sortedSel(lane);
    return steps.length ? { steps } : {};
  };
  // Bulk edits use the highlighted lanes and columns, or the usual Edit buttons when there is no selection.
  // (`values`: an edit that makes values, randomize and euclid: never on a condition lane; without a selection the live path leaves those lanes out)
  const editSelection = (run: (args: { lane?: number; steps?: number[] }) => void, values = false): void => {
    const chosen = sel();
    if (!chosen) {
      run({});
      return;
    }
    laneIds.forEach((_id, lane) => {
      if (chosen.global && !tables.edit[lane]) return;
      if (values && condLane(lane)) return;
      const steps = sortedSel(lane);
      if (steps.length) run({ lane, steps });
    });
  };
  const movableSelection = () => {
    const chosen = sel();
    if (!chosen) return null;
    const origin = laneIds.indexOf(chosen.laneId);
    const length = laneLen(origin);
    if (length <= 1) return null;
    const lanes = chosen.global
      ? laneIds.flatMap((_id, lane) => tables.edit[lane] && selectionFor(lane) ? [lane] : [])
      : [origin];
    return lanes.length ? { chosen, length, lanes, steps: sortedSel(origin) } : null;
  };
  const moveSelection = (direction: -1 | 1, distance = 1): void => {
    const move = movableSelection();
    const engine = bridge.current;
    if (!move || !engine) return;
    const { chosen, steps, length, lanes } = move;
    const slide = planStepSlide(length, steps, direction, distance);
    if (!slide.sources.length) return;
    engine.command(track, m.id, { op: "moveSteps", lanes, length, steps, direction, distance });
    for (const index of lanes) {
      const lane = last?.lanes[index];
      if (lane?.length === length) applyStepSlide(lane, slide);
    }
    stepSelections.set(key, {
      ...chosen,
      laneId: laneIds[lanes[0]],
      steps: new Set(slide.steps),
      anchor: slide.steps[steps.indexOf(chosen.anchor)] ?? slide.steps[0],
      participatingIds: lanes.map((lane) => laneIds[lane]),
    });
    redrawSel();
  };
  const laneEditText = (i: number, value: number): string => (condLane(i) ? conditionName(value) : stepText(i, value));
  // the value of a step as the lane shows values (the format of its menu): 14 bit, 7 bit or a pitch quantized to semitones
  const valueText = (i: number, v: number): string => {
    if (condLane(i)) return conditionName(v) || "none";
    const display = laneDisplay(tables, i);
    if (display) return display.format(v);
    const f = tables.fmt[i];
    if (f === DRUM_HITS_FORMAT) return hitText(v);
    if (f === 3) {
      // the raw value and what the Drums module makes of it; a random hit (below 64) plays by the heat
      const raw = toDisplay(1, v);
      const hit = scaleHit(raw);
      return !hit ? `${raw} → no hit` : hit.always ? `${raw} → ${hit.vel}` : `${raw} → ${hit.vel} (random)`;
    }
    return f === 2 ? noteName(toDisplay(2, v)) : String(toDisplay(f, v));
  };
  const columnAt = (i: number, x: number, r: DOMRect): number => {
    const columns = displayColumns(i);
    return Math.max(0, Math.min(columns - 1, Math.floor(((x - r.left) / r.width) * columns)));
  };
  const pointedValue = (i: number, y: number, r: DOMRect): { value: number; label: string } => {
    const position = (y - r.top) / r.height;
    const row = Math.floor(position * canvases[i].height);
    const grid = yGridValues[i]?.get(row);
    if (grid !== undefined) {
      const label = String(grid);
      const display = laneDisplay(tables, i);
      const raw = display ? display.parse(label, true) : parseLaneValue(tables.fmt[i], label);
      if (raw !== null) return { value: raw, label };
    }
    const value = scaleOf(i).value(1 - Math.max(0, Math.min(1, position)));
    return { value, label: valueText(i, value) };
  };
  // a tooltip of our own (a title does not show while the mouse is down): the value of the step under the pointer, while hovering and while dragging
  const showTip = (i: number, ev: PointerEvent, column?: number): void => {
    const cv = canvases[i];
    const r = cv.getBoundingClientRect();
    const at = column ?? columnAt(i, ev.clientX, r);
    if (at >= laneLen(i)) return hideTip();
    const v = last?.lanes[i]?.steps[at];
    if (v === undefined) return;
    if (!tip) {
      tip = h("div", { class: "tu-tip" });
      document.body.append(tip);
    }
    // (a lane with step locks: an unlocked step says the master it plays)
    if (stepLocksOn(i) && !isLocked(i, at)) {
      tipAt(valueText(i, masterOf(i)), ev);
      return;
    }
    // a lane in edit mode: the value the pointer points at (what a click sets), the value of the step under it in brackets below (a condition lane: its condition)
    // the value the pointer points at (what a click or a drag sets: edit on or off), the value of the step under it in brackets below; with show values the step's value is on its
    // bar, so only what a click sets, unless the column was too slim to show it. A condition lane: its condition
    if (!condLane(i)) {
      // (drum hits: what a press there gives, on the hit button the click, above it the step's kind at that velocity; not the height as a raw drum value)
      const place = tables.fmt[i] === DRUM_HITS_FORMAT ? hitPlace(cv, ev.clientY) : null;
      const pointed = place ? hitText(place.button ? clickHit(v) : drawHit(v, place.vel)) : pointedValue(i, ev.clientY, r).label;
      tip.textContent = tables.showvalues[i] > 0 && labelled.get(cv)?.[at] ? pointed : `${pointed}\n(${valueText(i, v)})`;
    } else tip.textContent = valueText(i, v);
    if (tables.selectionEdit[i] > 0 && selectionFor(i)?.steps.has(at)) {
      tip.textContent += `
${SELECTION_EDIT_MODES[tables.selectionEdit[i]]}`;
    }
    tip.style.left = `${ev.clientX + 12}px`;
    tip.style.top = `${ev.clientY - 26}px`;
  };
  // the tooltip with a text beside the pointer (the value of a step, of a master)
  const tipAt = (text: string, ev: PointerEvent): void => {
    if (!tip) {
      tip = h("div", { class: "tu-tip" });
      document.body.append(tip);
    }
    tip.textContent = text;
    tip.style.left = `${ev.clientX + 12}px`;
    tip.style.top = `${ev.clientY - 26}px`;
  };
  // a page that is drawn again (the canvas is gone, no pointerleave comes) starts without a tooltip
  hideTip();
  /**
   * A press on a `drum hits` lane. On a step's hit button: a click makes no hit a fixed hit at 100, and switches a hit between fixed and random (its velocity
   * stays); a double click is no hit. Above it: a drag draws the velocity of the steps it passes (a step keeps its kind, no hit becomes fixed; the bottom is no hit).
   */
  /** Where a press on a `drum hits` canvas is: on the hit buttons (`button`), else the velocity its height gives (0..127) — the steps and the lead and tail cells alike. */
  const hitPlace = (cv: HTMLCanvasElement, y: number, r: DOMRect = cv.getBoundingClientRect()): { button: boolean; vel: number } => {
    const k = r.height / Math.max(1, cv.height);
    const hb = hitButtonOf(cv.height);
    const zone = Math.max(1, r.height - (hb.btn + hb.gap) * k);
    return { button: y >= r.bottom - hb.btn * k, vel: Math.round((1 - Math.max(0, Math.min(1, (y - r.top) / zone))) * 127) };
  };
  const hitsPress = (i: number, cv: HTMLCanvasElement, ev: PointerEvent, at: number): void => {
    const r = cv.getBoundingClientRect();
    const stepAt = (s: number): number => last?.lanes[i]?.steps[s] ?? 0;
    // the selection edit: the lane's mode or a held key, on the selection or the whole lane
    if (hitPlace(cv, ev.clientY).button) {
      const key = JSON.stringify([track, m.id, laneIds[i], at, "hit"]);
      const value = doubleTap(key) ? 0 : clickHit(stepAt(at));
      const selected = selectionWriter(i, at, true, "button");
      if (selected) selected(value);
      else writeStep(i, at, value);
      showTip(i, ev, at);
      return;
    }
    const selected = selectionWriter(i, at, true, "velocity");
    // (with the selection edit the drag stays on the pressed step: its velocity goes to the others)
    const column = selected || tables.columnlock[i] > 0 ? at : undefined;
    const draw = (e: PointerEvent): void => {
      if (selected) {
        if (selected(hitPlace(cv, e.clientY).vel)) showTip(i, e, at);
        return;
      }
      const s = column ?? columnAt(i, e.clientX, r);
      if (s >= laneLen(i)) return;
      const next = drawHit(stepAt(s), hitPlace(cv, e.clientY).vel);
      if (next !== stepAt(s) && writeStep(i, s, next)) showTip(i, e, s);
    };
    tipDragging = true;
    if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
    draw(ev);
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) up();
      else draw(e);
    };
    const up = (): void => {
      tipDragging = false;
      hideTip();
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
    };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
  };
  const setStep = (i: number, ev: PointerEvent, column?: number, selectedWrite?: (value: number) => boolean): void => {
    const cv = canvases[i];
    const r = cv.getBoundingClientRect();
    const at = column ?? columnAt(i, ev.clientX, r);
    if (at >= laneLen(i)) return hideTip();
    const { value } = pointedValue(i, ev.clientY, r);
    if (selectedWrite ? selectedWrite(value) : writeStep(i, at, value)) showTip(i, ev, at);
  };
  /**
   * The lane `i` of the last view as the page's own copy, to draw an edit into at once: the view it was given is the engine's (or the proxy's copy of it, which the engine's patches
   * apply to) and stays as it came. The next view from the engine replaces the copy.
   */
  const owned = new WeakSet<object>();
  const ownLane = (i: number): TuringViewState["lanes"][number] | undefined => {
    if (!last?.lanes[i]) return undefined;
    if (!owned.has(last)) {
      last = { ...last, lanes: last.lanes.slice() };
      owned.add(last);
    }
    const l = last.lanes[i];
    if (owned.has(l)) return l;
    const own = { ...l, steps: l.steps.slice(), ...(l.locks ? { locks: l.locks.slice() } : {}) };
    owned.add(own);
    last.lanes[i] = own;
    return own;
  };
  const writeStep = (i: number, at: number, value: number): boolean => {
    // a lane with step locks: an unlocked step is not edited with auto lock off; with auto lock on the change locks it
    if (stepLocksOn(i) && !isLocked(i, at)) {
      if (!autoLockOn(i)) return false;
      const l = ownLane(i);
      if (l) (l.locks ??= new Array<number>(STEPS_MAX).fill(0))[at] = 1;
    }
    bridge.current?.command(track, m.id, { op: "set", lane: i, at, value });
    const l = ownLane(i);
    if (l) {
      l.steps[at] = value;
      drawLoop(i);
    }
    return true;
  };
  // `hits`: a drum hits lane; "button": the value is the pressed step's new hit, set all gives it to every step (a rubber band cannot bend a kind: the step alone);
  // "velocity": the value is a velocity (0..127), set all gives it to every step (a step without a hit becomes a fixed hit, as drawn), a rubber band bends the velocities of the hits
  // `keys`: true reads the keys held now; a step menu passes the keys that were held as it opened, the value is typed after they are let go
  const selectionWriter = (i: number, at: number, keys: boolean | HeldEdit | null = false, hits?: "button" | "velocity"): ((value: number) => boolean) | undefined => {
    // a held A (set all) or 1–8 (rubber band of that span) edits as that mode for this edit, the selection or without one the whole lane
    const held = keys === true ? heldSelectionEdit() : keys || null;
    const edit = held?.edit ?? tables.selectionEdit[i];
    const lane = last?.lanes[i];
    if (!edit || !lane || (edit === 2 && (hits === "button" || tables.rubberCurve[i] === -100))) return undefined;
    const chosen = sortedSel(i);
    const selected = held && chosen.length === 0 ? Array.from({ length: laneLen(i) }, (_x, step) => step) : chosen;
    if (selected.length < 2 || !selected.includes(at)) return undefined;
    const mode = !stepLocksOn(i) ? "all" : autoLockOn(i) ? "auto" : "locked";
    const length = laneLen(i);
    const original = Array.from({ length }, (_x, step) =>
      mode === "auto" && !isLocked(i, step) ? masterOf(i) : lane.steps[step] ?? 0);
    const previous = original.slice();
    const rubber = { span: held?.span ?? tables.rubberSpan[i], curve: tables.rubberCurve[i], boundary: tables.rubberBoundary[i] };
    const bent = hits === "velocity" ? original.map((v) => hitOf(v).vel) : original;
    const asHits = (result: StepValue[]): StepValue[] => hits !== "velocity" ? result
      : result.flatMap(([step, vel]): StepValue[] => (edit === 2 && step !== at && hitOf(original[step]).kind === "none" ? [] : [[step, drawHit(original[step], vel)]]));
    return (value) => {
      if (mode === "locked" && !isLocked(i, at)) return false;
      const result = asHits(edit === 1 ? selected.map((step): StepValue => [step, value]) : rubberBandSteps(bent, selected, at, value, rubber));
      const values = result.filter(([step, next]) =>
        (mode !== "locked" || isLocked(i, step)) && (next !== previous[step] || (step === at && mode === "auto" && !isLocked(i, step))));
      if (values.length) {
        bridge.current?.command(track, m.id, { op: "setSteps", lane: i, length, values, mode });
        for (const [step, next] of values) previous[step] = next;
        const current = ownLane(i);
        if (current) {
          writeSelectedSteps(current, length, values, mode);
          drawLoop(i);
        }
      }
      return true;
    };
  };
  /** Write one condition into steps of a condition lane (one step: as a click sets it; several: one command). */
  const writeConditions = (i: number, targets: readonly number[], value: number): void => {
    if (targets.length === 1) {
      writeStep(i, targets[0], value);
      return;
    }
    const length = laneLen(i);
    const values = targets.filter((at) => at < length).map((at): StepValue => [at, value]);
    if (!values.length) return;
    bridge.current?.command(track, m.id, { op: "setSteps", lane: i, length, values, mode: "all" });
    const current = ownLane(i);
    if (current) {
      writeSelectedSteps(current, length, values, "all");
      drawLoop(i);
    }
  };
  /** The items that edit a condition (a step's or a lead or tail cell's): its kind, and for a step select its length and the passes that play. */
  /** The conditions to choose from at once (a click on a condition step), for the step, or the selection that holds it; then the settings of a step select. */
  const conditionChoice = (i: number, at: number): MenuItem[] => {
    const chosen = sortedSel(i);
    const targets = chosen.includes(at) ? chosen : [at];
    const [kinds, ...rest] = conditionItems(last?.lanes[i]?.steps[at] ?? 0, (next) => writeConditions(i, targets, next));
    return [...(kinds.children ?? []), ...rest];
  };
  const conditionItems = (v: number, set: (next: number) => void): MenuItem[] => {
    const tick = (on: boolean): string => (on ? "✓ " : "    ");
    const c0 = decodeCondition(v);
    return [
      { label: "    condition", key: "condition", children: KINDS.map((name, k) => ({ label: `${tick(c0.kind === k)}${name}`, key: "option", series: true, run: () => {
        if (k !== c0.kind) set(encodeCondition(k === STEP_SELECT ? { kind: k, length: 2, passes: 1 } : { kind: k, length: 1, passes: 0 }));
      } })) },
      ...(c0.kind === STEP_SELECT ? [
        { label: "    length", key: "condition length", children: Array.from({ length: 8 }, (_x, n) => ({ label: `${tick(c0.length === n + 1)}${n + 1}`, key: "option", series: true, run: () => set(encodeCondition({ ...c0, length: n + 1 })) })) },
        ...Array.from({ length: c0.length }, (_x, n): MenuItem => ({ label: `pass ${n + 1}`, key: "pass n", series: true, value: ((c0.passes >> n) & 1) === 1 ? "on" : "off", run: () => set(togglePass(v, n + 1)) })),
      ] : []),
    ];
  };
  /**
   * A press on a step of a condition lane: a click on a step select toggles the pass under the pointer (pass 1 at the bottom), a click on any other condition opens the choice of the
   * condition (`open`); a drag paints the condition of the step it started on onto the steps it passes; a double click sets none (with a selection that holds the step: on all
   * of them).
   */
  const conditionPress = (i: number, cv: HTMLCanvasElement, ev: PointerEvent, at: number, open?: () => void): void => {
    ev.preventDefault();
    const start = last?.lanes[i]?.steps[at] ?? 0;
    const pass = passAt(start, ev.clientY, cv.getBoundingClientRect());
    // (a double click is two presses on the same dot: quick clicks on two dots toggle both)
    if (doubleTap(JSON.stringify([track, m.id, laneIds[i], at, pass, "condition"]))) {
      // (the choice the first click would open is not opened: a double click sets none)
      if (conditionOpen !== null) clearTimeout(conditionOpen);
      conditionOpen = null;
      const chosen = sortedSel(i);
      writeConditions(i, chosen.includes(at) ? chosen : [at], 0);
      return;
    }
    let moved = false;
    if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) return up(e);
      const column = columnAt(i, e.clientX, cv.getBoundingClientRect());
      if (column === at && !moved) return;
      moved = true;
      forgetTap();
      if (column < laneLen(i) && (last?.lanes[i]?.steps[column] ?? 0) !== start) writeStep(i, column, start);
    };
    const up = (e: PointerEvent): void => {
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
      if (moved || e.type === "pointercancel") return;
      if (pass > 0) writeStep(i, at, togglePass(start, pass));
      // (the choice opens once no second click has come: a double click sets none without it)
      else if (open) {
        if (conditionOpen !== null) clearTimeout(conditionOpen);
        conditionOpen = setTimeout(() => { conditionOpen = null; open(); }, DOUBLE_TAP_MS);
      }
    };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
  };
  /**
   * The master of a lane with step locks: the knob `master n`, drawn as one step of the lane (its colour, format and range). A drag sets it (one step of the history), `S` +
   * drag the input scale (a thin bar on its right), a double click the middle of the lane's range, the right mouse button opens the knob's menu (connect, scenes …).
   */
  /** The master cell of lane `i`; `scope`: the lane menu, which its knob menu reaches by `Lane ▸`. */
  const masterCell = (i: number, scope: () => MenuItem[]): HTMLElement => {
    const id = `master ${laneIds[i]}`;
    const cv = h("canvas", { class: "tu-mcv" }) as HTMLCanvasElement;
    const scaleFill = h("span", { class: "tu-mscale-fill" });
    const scaleBar = h("span", { class: "tu-mscale" }, scaleFill);
    const knob = masterKnobOf(i);
    const chain = host.chain();
    const source = knob ? resolve(chain, mi, id, knob.conn) : null;
    const sourceName = source ? describe(chain, source) : "";
    const el = h("div", { class: "tu-master", title: sourceName ? `master: ${sourceName}` : `lane ${laneNumber(m, i)}: the master, what the unlocked steps play (drag; S + drag: how strongly its cable drives it; a double click: the middle of the lane's range; the right mouse button: its menu)` }, cv, scaleBar);
    let shown = masterOf(i);
    let scale = (() => { const k = masterKnobOf(i); return k ? inputScaleOf(k, true) : 0; })();
    const connected = (): boolean => host.knobColour(mi, id) !== null;
    const paintScale = (): void => {
      scaleBar.style.display = connected() ? "" : "none";
      const hgt = Math.abs(scale) * 50;
      scaleFill.style.bottom = `${scale < 0 ? 50 - hgt : 50}%`;
      scaleFill.style.height = `${hgt}%`;
      scaleFill.style.background = host.knobColour(mi, id) ?? "transparent";
    };
    const paint = (): void => {
      const r = cv.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
        cv.width = Math.round(r.width * dpr);
        cv.height = Math.round(r.height * dpr);
      }
      const g = cv.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, cv.width, cv.height);
      // one step of the lane, drawn as the lane draws its steps (a joker step:)
      drawSteps(i, cv, g, 1, () => ({ v: shown, fill: draggedMaster[i] === undefined ? masterFill(i) : "#ff4d4d", bar: 0.9, line: 0.9 }));
    };
    masterPaints[i] = () => { shown = masterOf(i); paint(); };
    // its value beside the pointer, as a step's (the lane's format), while hovered and while dragged
    // (drum hits, as on the lane's steps: what a press there gives, the master below in brackets)
    const hits = tables.fmt[i] === DRUM_HITS_FORMAT;
    const masterText = (ev: PointerEvent): string => {
      if (!hits) return valueText(i, shown);
      const place = hitPlace(cv, ev.clientY);
      return `${hitText(place.button ? clickHit(shown) : drawHit(shown, place.vel))}\n(${valueText(i, shown)})`;
    };
    const masterTip = (ev: PointerEvent): void => tipAt(sourceName ? `${masterText(ev)}\n${sourceName}` : masterText(ev), ev);
    el.addEventListener("pointerenter", masterTip);
    el.addEventListener("pointermove", (ev) => { if (!tipDragging) masterTip(ev); });
    el.addEventListener("pointerleave", () => { if (!tipDragging) hideTip(); });
    // (the place of the cell is taken when the press begins: a press may put the cursor on the module, which draws it again while the drag goes on)
    const valueAtY = (y: number, r: DOMRect): number => scaleOf(i).value(1 - Math.max(0, Math.min(1, (y - r.top) / Math.max(1, r.height))));
    // the time of the last press (none yet: a press early after the page opened is not the second of a double click)
    let lastTap = Number.NEGATIVE_INFINITY;
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      // drum hits (as on the lane's steps): a click on the hit button makes no hit a fixed hit at 100 and switches a hit between fixed and random; a double click there is no hit
      if (hits && !(connected() && isHeld(theme.knob.scaleKey)) && hitPlace(cv, ev.clientY).button) {
        const double = ev.timeStamp - lastTap < 400;
        lastTap = double ? Number.NEGATIVE_INFINITY : ev.timeStamp;
        shown = double ? 0 : clickHit(shown);
        paint();
        host.apply(setKnob(host.chain(), m.id, id, shown), "");
        masterTip(ev);
        return;
      }
      // a double click: the middle of the lane's range (drum hits: none, a press above the button sets the velocity as on the steps)
      if (!hits && ev.timeStamp - lastTap < 400) {
        lastTap = Number.NEGATIVE_INFINITY;
        host.apply(resetKnob(host.chain(), m.id, id, undefined, undefined, [laneMiddle(m, i)], shown, host.knobSample?.(mi, id)), "");
        return;
      }
      lastTap = ev.timeStamp;
      tipDragging = true;
      const scaling = connected() && isHeld(theme.knob.scaleKey);
      const rect = cv.getBoundingClientRect();
      // (drum hits: the master keeps its kind, no hit becomes a fixed hit; the bottom is no hit)
      const base = shown;
      const valueAt = (y: number): number => (hits ? drawHit(base, hitPlace(cv, y, rect).vel) : valueAtY(y, rect));
      const y0 = ev.clientY;
      const s0 = scale;
      let moved = false;
      const move = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        if (!moved && Math.abs(e.clientY - y0) <= 3) return;
        moved = true;
        if (scaling) {
          scale = Math.round(Math.max(-1, Math.min(1, s0 + ((y0 - e.clientY) * 2) / (e.shiftKey ? theme.knob.dragPxFine : theme.knob.dragPx))) * 100) / 100;
          paintScale();
          host.setSilently(setScale(host.chain(), m.id, id, scale));
          return;
        }
        shown = valueAt(e.clientY);
        draggedMaster[i] = shown;
        paint();
        masterTip(e);
        drawLoop(i);
        host.setSilently(setKnob(host.chain(), m.id, id, shown));
      };
      const up = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        draggedMaster[i] = undefined;
        tipDragging = false;
        hideTip();
        // (a click sets the value under the pointer, as a click on a lane's step)
        if (!moved) {
          if (scaling || e.type === "pointercancel") return;
          shown = valueAt(e.clientY);
          paint();
          host.apply(setKnob(host.chain(), m.id, id, shown), "");
          return;
        }
        lastTap = Number.NEGATIVE_INFINITY;
        host.apply(scaling ? setScale(host.chain(), m.id, id, scale) : setKnob(host.chain(), m.id, id, shown), "");
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      host.knobMenu(mi, id, scope());
    });
    paintScale();
    requestAnimationFrame(paint);
    return el;
  };
  /**
   * The lead or tail area of lane `i`: a drag draws its cells as on the loop (one step of the history at its end), the right mouse button opens the
   * step menu of a cell (its value; blank empties it, so the loop's step plays; no lock, insert, delete or paste: the cells are not part of the loop) with `Lane ▸` and the scopes
   * around it. Past the lane's own lead or tail the lane menu opens, as anywhere else on the lane.
   */
  function edgeCanvas(i: number, which: Edge, anchor: string, scope: () => MenuItem[]): HTMLCanvasElement {
    const cv = h("canvas", { class: `tu-${which}`, title: which === "lead" ? `lane ${laneNumber(m, i)}: the lead, which plays before the loop when its slot is entered` : `lane ${laneNumber(m, i)}: the tail, which plays after the loop when its slot is left` }) as HTMLCanvasElement;
    edgeCanvases[which][i] = cv;
    const cellUnder = (x: number): number | null => cellAt(i, which, edgeColumnAt(which, x, cv.getBoundingClientRect()));
    const edgeTip = (ev: PointerEvent): void => {
      const k = cellUnder(ev.clientX);
      if (k === null) return hideTip();
      const v = edgeValue(i, which, k);
      tipAt(v === EMPTY ? "empty: the loop's step plays" : valueText(i, v), ev);
    };
    cv.addEventListener("pointerenter", edgeTip);
    cv.addEventListener("pointermove", (ev) => { if (!tipDragging) edgeTip(ev); });
    cv.addEventListener("pointerleave", () => { if (!tipDragging) hideTip(); });
    cv.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || cellUnder(ev.clientX) === null) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (condLane(i)) {
        conditionCellPress(ev);
        return;
      }
      // a drum hits lane: its cells as its steps: the button switches the hit (a double click empties the cell), a drag draws the velocity
      const hits = tables.fmt[i] === DRUM_HITS_FORMAT;
      const cellNow = (k: number): number => { const v = edgeValue(i, which, k); return v === EMPTY ? 0 : v; };
      if (hits && hitPlace(cv, ev.clientY).button) {
        const k = cellUnder(ev.clientX)!;
        const empty = doubleTap(JSON.stringify([track, m.id, laneIds[i], which, k, "hit"]));
        host.apply(putCell(host.chain(), i, which, k, empty ? null : clickHit(cellNow(k))), "");
        edgeTip(ev);
        return;
      }
      tipDragging = true;
      if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
      let lastCell: { k: number; value: number } | null = null;
      const draw = (e: PointerEvent): void => {
        const k = cellUnder(e.clientX);
        if (k === null) return;
        const value = hits ? drawHit(cellNow(k), hitPlace(cv, e.clientY).vel) : pointedValue(i, e.clientY, cv.getBoundingClientRect()).value;
        lastCell = { k, value };
        dragEdge(i, which, k, value);
        edgeTip(e);
      };
      draw(ev);
      const move = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        if (e.pointerType === "mouse" && e.buttons === 0) up(e);
        else draw(e);
      };
      const up = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        tipDragging = false;
        hideTip();
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        const done = lastCell as { k: number; value: number } | null;
        if (done) host.apply(putCell(host.chain(), i, which, done.k, done.value), "");
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    });
    /** A press on a cell of a condition lane, as on its steps: a click on a step select toggles a pass, a drag paints the first cell's condition, a double click sets none. */
    const conditionCellPress = (ev: PointerEvent): void => {
      const k0 = cellUnder(ev.clientX)!;
      const put = (k: number, value: number | null): void => host.apply(putCell(host.chain(), i, which, k, value), "");
      const start = edgeValue(i, which, k0);
      const pass = start === EMPTY ? 0 : passAt(start, ev.clientY, cv.getBoundingClientRect());
      if (doubleTap(JSON.stringify([track, m.id, laneIds[i], which, k0, pass, "condition"]))) {
        put(k0, 0);
        return;
      }
      const value = start === EMPTY ? null : start;
      let moved = false;
      let lastK = k0;
      const move = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        if (e.pointerType === "mouse" && e.buttons === 0) return up(e);
        const k = cellUnder(e.clientX);
        if (k === null || (k === k0 && !moved)) return;
        moved = true;
        forgetTap();
        lastK = k;
        dragEdge(i, which, k, value);
      };
      const up = (e: PointerEvent): void => {
        if (e.pointerId !== ev.pointerId) return;
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        if (moved) put(lastK, value);
        else if (pass > 0 && e.type !== "pointercancel") put(k0, togglePass(start, pass));
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
    };
    /** The step menu of cell `k`: its value (with the loop's warning for a value outside the lane range); blank empties it. A condition lane: its condition, or empty. */
    const cellMenu = (k: number): MenuItem[] => {
      if (condLane(i)) {
        const v = edgeValue(i, which, k);
        const put = (value: number | null): void => host.apply(putCell(host.chain(), i, which, k, value), "");
        return [...conditionItems(v === EMPTY ? 0 : v, put), { label: "empty", key: "empty", enabled: v !== EMPTY, run: () => put(null) }];
      }
      const display = laneDisplay(tables, i);
      const fmt = tables.fmt[i];
      const v = edgeValue(i, which, k);
      const text = v === EMPTY ? "" : laneEditText(i, v);
      const parse = (t: string): number | null => display ? display.parse(t, true) : parseLaneValue(fmt, t);
      const invalid = `Enter a value representable in the lane's ${FORMATS[fmt]} format, or leave it blank for empty.`;
      return [{
        label: "value", key: "value", run: () => undefined, input: {
          value: text,
          hint: "Blank: empty, the loop's step plays.",
          validate: (t: string) => t.trim() && parse(t) === null ? invalid : null,
          warn: (t: string) => {
            const value = t.trim() ? parse(t) : null;
            const [a, b] = [tables.low[i], tables.high[i]];
            return value !== null && (value < Math.min(a, b) || value > Math.max(a, b)) ? "Outside the lane range. This value can still be entered." : null;
          },
          commit: (t: string) => {
            if (t.trim() === text) return null;
            const value = t.trim() ? parse(t) : null;
            if (t.trim() && value === null) return invalid;
            host.apply(putCell(host.chain(), i, which, k, value), "");
            return null;
          },
        },
      }];
    };
    cv.addEventListener("contextmenu", (ev) => {
      const k = cellUnder(ev.clientX);
      if (k === null) return;
      ev.preventDefault();
      ev.stopPropagation();
      hideTip();
      host.menu(mi, `lane ${laneNumber(m, i)}`, anchor, [{ label: "", key: "cell rows", rows: () => cellMenu(k) }], scope(), undefined, "step");
    });
    return cv;
  }
  for (let i = 0; i < laneCount; i++) {
    const lock = h("button", { class: `tu-btn${tables.lock[i] > 0 ? " on" : ""}`, text: "lock", title: `lane ${laneNumber(m, i)}: freeze its loop (nothing changes it, not even the edit actions)`,
      on: { click: () => host.apply(setTuringTable(host.chain(), m.id, "lock", i, tables.lock[i] > 0 ? 0 : 1), "") } });
    const edit = h("button", { class: `tu-btn${tables.edit[i] > 0 ? " on" : ""}`, text: "edit", title: `lane ${laneNumber(m, i)}: select it for the edit actions (randomize, clear, record, shift)`,
      on: { click: () => host.apply(setTuringTable(host.chain(), m.id, "edit", i, tables.edit[i] > 0 ? 0 : 1), "") } });
    const cv = h("canvas", { class: "tu-loop" }) as HTMLCanvasElement;
    cv.addEventListener("pointerenter", (ev) => showTip(i, ev));
    cv.addEventListener("pointermove", (ev) => {
      if (markerPreview) return;
      // over a loop marker's triangle: it can be dragged
      const marker = markerAt(i, ev);
      cv.style.cursor = marker ? "ew-resize" : "";
      cv.title = marker ? `Drag to set ${marker === "from" ? "From" : "To"}` : "";
      if (marker) hideTip();
      else if (!tipDragging) showTip(i, ev);
    });
    cv.addEventListener("pointerleave", () => { if (!tipDragging) hideTip(); });
    // the two menus of a lane: the step menu on its steps (what acts on a step or the selection) and the lane menu anywhere else on the lane, or from the step menu's
    // `Lane ▸` (its settings, then what acts on the whole lane); both end with the scopes around them (the page adds Module, Track and Project)
    const anchor = `.mod[data-id="${m.id}"] .tu-lane[data-lane="${i}"]`;
    const ck = (on: boolean): string => (on ? "✓ " : "    ");
    const laneName = (): string => names[i] || String(laneIds[i]);
    /** The name of lane `k` as the menus and titles say it. */
    const nameOf = (k: number): string => names[k] || `lane ${laneNumber(m, k)}`;
    const lanesWith = (v: number): number[] => Array.from({ length: laneCount }, (_x, k) => k).filter((k) => k !== i && laneVoice(m, k) === v);
    /** The voice menu: swap two voices (all lanes of both, in all groups), or give this lane one of the numbers that are free in its group (the lanes of other groups that have one are named). */
    const voiceMenu = (): MenuItem[] => {
      const own = laneVoice(m, i);
      const others = usedVoices(m).filter((v) => v !== own);
      const free = Array.from({ length: LANES_MAX }, (_x, k) => k + 1).filter((v) => voiceHolder(m, laneGroup(m, i), v, i) < 0);
      return [
        { label: "    swap voices", key: "swap voices", enabled: others.length > 0, title: `every lane of voice ${own} gets the other number, and every lane of that one gets ${own}`,
          children: others.map((v) => ({ label: `    ${own} with ${v}`, key: "n with n", series: true, value: lanesWith(v).map(nameOf).join(", "), run: () => host.apply(swapVoices(host.chain(), m.id, own, v), "") })) },
        ...free.map((v) => ({ label: `    ${v}`, key: "n", series: true, value: [lanesWith(v).map(nameOf).join(", "), v === own ? "✓" : ""].filter(Boolean).join("  "), run: () => host.apply(setLaneVoice(host.chain(), m.id, i, v), "") })),
      ];
    };
    const defaultsItem = (): MenuItem => {
      const defaultText = laneStepDefaults(m, i).map((value) => laneEditText(i, value)).join(" ");
      return { label: "defaults", key: "defaults", run: () => undefined, input: {
        value: defaultText,
        hint: "Space-separated defaults for double-clicking a step. Empty clears the list.",
        commit: (text) => {
          const c = host.chain();
          const liveTables = { ...tables, ...c.modules.find((item) => item.id === m.id)?.tables };
          const currentDisplay = laneDisplay(liveTables, i);
          const values = parseDefaults(text, (token) => currentDisplay ? currentDisplay.parse(token) : parseLaneValue(liveTables.fmt[i], token));
          if (!values) return "Enter values in the lane's display format, separated by spaces.";
          if (text.trim() !== defaultText) host.apply(setLaneStepDefaults(c, m.id, i, values), "");
          return null;
        },
      } };
    };
    const selectionEditSettings = (): MenuItem => ({
      label: "selection edit", key: "selection edit",
      rows: () => {
        const current = host.chain().modules.find((module) => module.id === m.id)?.tables;
        const valueOf = (table: string): number => current?.[table]?.[i] ?? tables[table][i];
        const save = (table: string, value: number): void => {
          if (value !== valueOf(table)) host.apply(setTuringTable(host.chain(), m.id, table, i, value), "");
        };
        const options = ({ key, label }: { key: string; label: string }, table: string, choices: string[]): MenuItem => ({
          label, key,
          children: choices.map((name, mode) => ({
            label: ck(valueOf(table) === mode) + name, key: "option", series: true,
            keepOpen: true,
            run: () => save(table, mode),
          })),
        });
        const numberField = ({ key, label }: { key: string; label: string }, table: string, min: number, max: number, hint: string): MenuItem => {
          const parse = (text: string): number => /^[+-]?\d+$/.test(text.trim()) ? Number(text) : NaN;
          const validate = (text: string): string | null => {
            const n = parse(text);
            return Number.isInteger(n) && n >= min && n <= max ? null : `Enter a whole number from ${min} to ${max}.`;
          };
          return { label, key, run: () => undefined, keepOpen: true, input: {
            value: String(valueOf(table)), hint, validate,
            commit: (text) => {
              save(table, parse(text));
              return null;
            },
          } };
        };
        return [
          options({ key: "mode", label: "mode" }, "selectionEdit", SELECTION_EDIT_MODES),
          ...(valueOf("selectionEdit") === 2 ? [
            numberField({ key: "span", label: "span" }, "rubberSpan", 1, STEPS_MAX, "Maximum reach in steps on either side of the edited step."),
            numberField({ key: "curve", label: "curve" }, "rubberCurve", -100, 100, "−100 edits only the grabbed step. 0 is linear. +100 sets selected steps within the span to the edited value."),
            options({ key: "boundary", label: "boundary" }, "rubberBoundary", ["cut", "wrap", "anchored"]),
          ] : []),
        ];
      },
    });
    /** The lane menu: the settings of the lane (what the lanes page had), then what acts on the whole lane. */
    const laneMenu = (): MenuItem[] => {
      const lanesNow = view.inView;
      const anyLocked = (last?.lanes[i]?.locks ?? []).some((x) => x > 0);
      const fmt = tables.fmt[i];
      const toText = (n: number): string => (fmt === 2 ? noteName(n) : String(n));
      const rangeText = [tables.low[i], tables.high[i]].map((v) => toText(toDisplay(fmt, v))).join(" ");
      const displayLow = tables.displayLow[i];
      const displayHigh = tables.displayHigh[i];
      return [
        { label: "length", key: "length", run: () => undefined, input: { value: tables.length[i] > 0 ? String(tables.length[i]) : "main", hint: "the length of the lane's loop in steps; main follows the length of the module", commit: (text) => {
          const t = text.trim();
          const n = t === "" || /^main$/i.test(t) ? 0 : Number(t);
          if (!Number.isInteger(n) || n < 0 || n > STEPS_MAX) return `main, or a whole number from 1 to ${STEPS_MAX}`;
          host.apply(setTuringTable(host.chain(), m.id, "length", i, n), "");
          return null;
        } } },
        // (a main lane has no length mode of its own: the module's `length` button is its mode, shown here dimmed)
        { label: "length mode", key: "length mode", enabled: !isMainLane(m, i), children: ["fixed", "dynamic"].map((name, mode) => ({
          label: ck((fixedLane(i) ? 0 : 1) === mode) + name, key: "option", series: true,
          run: () => host.apply(setTuringTable(host.chain(), m.id, "lengthMode", i, mode), ""),
        })) },
        // a Sequencer: the lane's loop: main starts again with the module's loop, lane runs round steps of its own
        // (a main lane: main, dimmed)
        ...(edged ? [{ label: "loop", key: "loop", enabled: !isMainLane(m, i), children: ["main", "lane"].map((name, mode) => ({
          label: ck((freeLane(i) ? 1 : 0) === mode) + name, key: "option", series: true,
          run: () => host.apply(setTuringTable(host.chain(), m.id, "freeloop", i, mode), ""),
        })) }, { label: "loop steps", key: "loop steps", run: () => undefined, enabled: freeLane(i),
          // (a lane on the main loop: the module's `from` / `to`, dimmed; set loop to lane to give it steps of its own)
          input: { value: freeLane(i) ? laneLoopText(m.tables?.loopfrom?.[i] ?? 0, m.tables?.loopto?.[i] ?? 0) : laneLoopText(Math.round(m.knobs.find((k) => k.id === "from")?.value ?? 1), Math.round(m.knobs.find((k) => k.id === "to")?.value ?? 0)),
          hint: freeLane(i) ? "The steps of the lane's own loop: empty the whole lane, one step from it to the end, two the start and the end." : "The module's loop (from, to): the lane plays the main loop. Set loop to lane to give it steps of its own.",
          commit: (text: string) => {
            const r = parseLaneLoop(text);
            if (typeof r === "string") return r;
            host.apply(setTuringTable(setTuringTable(setTuringTable(host.chain(), m.id, "freeloop", i, 1), m.id, "loopfrom", i, r[0]), m.id, "loopto", i, r[1]), "");
            return null;
          } } }] : []),
        // a Sequencer (design §6): the lengths of the lane's lead and tail, and whether its sequence takes the lead and tail of a switch
        ...(edged ? [
          ...([{ which: "lead", key: "lead" }, { which: "tail", key: "tail" }] as const).map(({ which, key }) => ({ label: which, key, run: () => undefined, input: { value: String(edgeLen(i, which)),
            hint: which === "lead" ? "Steps that play before the loop when its slot is entered. 0: none." : "Steps that play after the loop when its slot is left. 0: none.",
            commit: (text: string) => {
              const n = Number(text.trim());
              if (text.trim() === "" || !Number.isInteger(n) || n < 0 || n > EDGE_CELLS) return `a whole number from 0 to ${EDGE_CELLS}`;
              if (n !== edgeLen(i, which)) host.apply(setEdgeLength(host.chain(), m.id, i, which, n), "");
              return null;
            } } })),
          ...(["lead", "tail"] as const).map((which) => {
            const on = which === "lead" ? edges[i]?.takeLead !== false : edges[i]?.takeTail !== false;
            return { label: `take ${which}`, key: "take n", series: true, value: on ? "on" : "off", title: which === "lead" ? "the lead of this sequence plays when its slot is entered" : "the tail of this sequence plays when its slot is left",
              run: () => host.apply(editTake(host.chain(), m.id, i, which, !on, shownSlot(), through()), "") };
          }),
        ] : []),
        { label: "range", key: "range", run: () => undefined, input: { value: rangeText, hint: "Enter low and high in the lane format. Note names such as C3 also work.", commit: (text) => {
          const range = parseLaneRange(fmt, text);
          if (!range) return `Enter two bounds from 0 to ${fmt === 0 ? VALUE_MAX : 127}, or use note names.`;
          // A 7-bit field can display the same number for several underlying values.
          const [low, high] = range.map((value, at) => {
            const previous = at === 0 ? tables.low[i] : tables.high[i];
            return toDisplay(fmt, previous) === toDisplay(fmt, value) ? previous : value;
          });
          const next = setTuringTable(host.chain(), m.id, "low", i, low);
          host.apply(setTuringTable(next, m.id, "high", i, high), "");
          return null;
        } } },
        { label: "display range", key: "display range", run: () => undefined, input: {
          value: displayLow === displayHigh ? "" : `${displayLow} ${displayHigh}`,
          hint: "Two displayed endpoints. Empty restores the lane format.",
          commit: (text) => {
            const values = text.trim() ? text.trim().split(/\s+/).map(Number) : [0, 0];
            if (text.trim() && (values.length !== 2 || !values.every(Number.isSafeInteger) || values[0] === values[1])) return "Enter two different whole numbers.";
            const next = setTuringTable(host.chain(), m.id, "displayLow", i, values[0]);
            host.apply(setTuringTable(next, m.id, "displayHigh", i, values[1]), "");
            return null;
          },
        } },
        defaultsItem(),
        { label: "name", key: "name", run: () => undefined, input: { value: names[i] ?? "", max: NAME_LENGTH, hint: `the name of the lane and its outputs (up to ${NAME_LENGTH} characters)`,
          validate: (text) => laneNameProblem(host.chain().modules.find((item) => item.id === m.id) ?? m, i, text), commit: (text) => {
          host.apply(setTuringName(host.chain(), m.id, i, text), "");
          return null;
        } } },
        { label: `    voice ${laneVoice(m, i)}`, key: "voice n", children: voiceMenu() },
        { label: "colour", key: "colour", run: () => undefined, swatches: { current: tables.hue[i], pick: (hue) => {
          host.closePopup();
          host.apply(setTuringTable(host.chain(), m.id, "hue", i, hue), "");
        } } },
        { label: "the colour of the module", key: "the colour of the module", enabled: tables.hue[i] >= 0, run: () => host.apply(setTuringTable(host.chain(), m.id, "hue", i, -1), "") },
        // (a Sequence puts out whole lanes, no value at a step: no gated)
        ...(isStepless(m) && !m.laneSlots?.gated ? [] : [{ label: "gated", key: "gated", value: tables.gated[i] > 0 ? "on" : "off", title: "a step with a high value pulls the output low for a millisecond before the value, so every such step is a new gate (a gate lane of the played notes: the same pitch twice is two notes)", run: () => host.apply(setTuringTable(host.chain(), m.id, "gated", i, tables.gated[i] > 0 ? 0 : 1), "") }]),
        ...(!isStepless(m)
          ? (anyLocked ? [{ label: "clear all locks", key: "clear all locks", run: () => { bridge.current?.command(track, m.id, { op: "clearLocks", lane: i }); } }] : [])
          : condLane(i) ? [] : [
            { label: "enable step locks", key: "enable step locks", value: stepLocksOn(i) ? "on" : "off", run: () => host.apply(setStepLocks(host.chain(), m.id, i, !stepLocksOn(i), stepsAverage((last?.lanes[i]?.steps ?? []).slice(0, laneLen(i))) ?? undefined), "") },
            ...(stepLocksOn(i) ? [
              { label: "auto lock", key: "auto lock", value: autoLockOn(i) ? "on" : "off", run: () => host.apply(setTuringTable(host.chain(), m.id, "autolock", i, autoLockOn(i) ? 0 : 1), "") },
              { label: "clear all locks", key: "clear all locks", run: () => { bridge.current?.command(track, m.id, { op: "clearLocks", lane: i }); } },
            ] : []),
          ]),
        { label: "snap", key: "snap", value: tables.snap[i] > 0 ? "on" : "off",
          title: fmt === 0 ? "14-bit values are already whole. This setting also applies when you switch formats."
            : "The lane shows and outputs whole values in its format (semitones in pitch).",
          run: () => host.apply(setTuringTable(host.chain(), m.id, "snap", i, tables.snap[i] > 0 ? 0 : 1), "") },
        selectionEditSettings(),
        { label: "step display", key: "step display", children: ["repeated", "stretched"].map((name, mode) => ({
          label: ck(tables.stepDisplay[i] === mode) + name, key: "option", series: true,
          run: () => host.apply(setTuringTable(host.chain(), m.id, "stepDisplay", i, mode), ""),
        })) },
        { label: "    draw as", key: "draw as", children: [
          { label: `${ck(tables.style[i] === 0)}bars`, key: "option", series: true, run: () => host.apply(setTuringTable(host.chain(), m.id, "style", i, 0), "") },
          { label: `${ck(tables.style[i] === 1)}a stepped line`, key: "option", series: true, run: () => host.apply(setTuringTable(host.chain(), m.id, "style", i, 1), "") },
        ] },
        ...(condLane(i) ? [] : [{ label: "show values", key: "show values", value: tables.showvalues[i] > 0 ? "on" : "off",
          run: () => host.apply(setTuringTable(host.chain(), m.id, "showvalues", i, tables.showvalues[i] > 0 ? 0 : 1), "") }]),
        { label: "    show as", key: "show as", children: [
          ...formatsOf(m).map((f) => ({ label: `${ck(tables.fmt[i] === f)}${FORMATS[f]}`, key: "option", series: true, run: () => {
            // a switch to pitch turns `snap` on
            const next = setTuringTable(host.chain(), m.id, "fmt", i, f);
            host.apply(f === 2 && tables.fmt[i] !== 2 ? setTuringTable(next, m.id, "snap", i, 1) : next, "");
          } })),
          ...(tables.fmt[i] === 3 ? OVERLAYS.map((name, o) => ({ label: `${ck(tables.overlay[i] === o)}velocity bar: ${name}`, key: "option", series: true, run: () => host.apply(setTuringTable(host.chain(), m.id, "overlay", i, o), "") })) : []),
        ] },
        gridMenuField(host, m, "x", i),
        ...(fmt <= 1 ? [gridMenuField(host, m, "y", i)] : []),
        { label: "column lock", key: "column lock", value: tables.columnlock[i] > 0 ? "on" : "off",
          run: () => host.apply(setTuringTable(host.chain(), m.id, "columnlock", i, tables.columnlock[i] > 0 ? 0 : 1), "") },
        { label: "scale the bars to the range", key: "scale the bars to the range", value: fitsLaneRange(tables.fit[i]) ? "on" : "off", run: () => host.apply(setTuringTable(host.chain(), m.id, "fit", i, fitsLaneRange(tables.fit[i]) ? 2 : 1), "") },
        // (two options: a field to pick from in the menu)
        { label: "    bars from", key: "bars from", children: [
          { label: `${ck(tables.bipolar[i] === 0)}the bottom`, key: "option", series: true, run: () => host.apply(setTuringTable(host.chain(), m.id, "bipolar", i, 0), "") },
          { label: `${ck(tables.bipolar[i] > 0)}the middle`, key: "option", series: true, run: () => host.apply(setTuringTable(host.chain(), m.id, "bipolar", i, 1), "") },
        ] },
        { label: "    lanes in view", key: "lanes in view", children: Array.from({ length: laneCount + 1 }, (_x, n) => ({ label: `${ck(lanesNow === n)}${n === 0 ? "all lanes" : `${n} lane${n > 1 ? "s" : ""}`}`, key: "option", series: true, run: () => host.apply(setView(host.chain(), m.id, { inView: n }), "") })) },
        isHidden(i)
          ? { label: "    show this lane again", key: "show this lane again", run: () => host.apply(setViewHidden(host.chain(), m.id, i, false), "") }
          : { label: "    hide this lane", key: "hide this lane", enabled: eligible.length > 1, run: () => host.apply(setViewHidden(host.chain(), m.id, i, true), "") },
        { label: "show hidden lanes", key: "show hidden lanes", value: showHidden ? "on" : "off", run: () => host.apply(setView(host.chain(), m.id, { showHidden: !showHidden }), "") },
        // the files of this lane: the whole lane (settings, tape, memory), or its tape alone
        { label: "    export lane…", key: "export lane…", run: () => bridge.current?.exportLane?.(track, m.id, i) },
        { label: "    import lane…", key: "import lane…", run: () => bridge.current?.importLane?.(track, m.id, i) },
        // (a lane at the end with this lane's settings, tape and memory)
        { label: "duplicate lane", key: "duplicate lane", enabled: laneCount < LANES_MAX, run: () => bridge.current?.duplicateLane?.(track, m.id, i) },
        { label: "    export sequence…", key: "export sequence…", run: () => bridge.current?.exportSequence?.(track, m.id, i, null) },
        { label: "    import sequence…", key: "import sequence…", run: () => bridge.current?.importSequence?.(track, m.id, i, null) },
        removeLaneItem(host, mi, m, laneIds[i]),
      ];
    };
    /** `Lane: <name> ▸`: the lane menu from a narrower menu (a step, the master), in place with a way back. */
    const laneScope = (): MenuItem[] => [{ label: `Lane: ${laneName()}`, key: "lane", children: laneMenu() }];
    /** The step menu at step `at`: lock and unlock (with a selection its steps), copy, paste, select all, fill. */
    const stepMenu = (at: number): MenuItem[] => {
      // (the keys held as the menu opens: the value typed in it goes as that mode)
      const heldAtOpen = heldSelectionEdit();
      const fill = (kind: "up" | "down" | "interpolate"): void => bridge.current?.command(track, m.id, { op: "ramp", lane: i, kind, ...laneSteps(i) });
      // a Turing: a locked step is kept, nothing automatic writes over it. With a selection lock and unlock act on its steps; a selection with locked and unlocked
      // steps offers both. A Sequence: when its step locks are on
      const steps = sortedSel(i);
      const targets = steps.length ? steps : [at];
      const toLock = targets.filter((x) => !isLocked(i, x));
      const toUnlock = targets.filter((x) => isLocked(i, x));
      const lockCmd = (steps: number[], on: boolean) => () => { bridge.current?.command(track, m.id, { op: "lock", lane: i, at: steps[0], on, steps }); };
      const several = targets.length > 1;
      const lockPair: MenuItem[] = isStepless(m) && !stepLocksOn(i) ? [] : [
        ...(toLock.length > 0 ? [{ label: several ? "lock steps" : "lock step", key: "lock step", ...(several ? { value: String(toLock.length) } : {}), ...(!isStepless(m) ? { title: "keep the step: chance, randomize, clear and record leave it as it is (by hand it can still be set)" } : {}), run: lockCmd(toLock, true) }] : []),
        ...(toUnlock.length > 0 ? [{ label: several ? "unlock steps" : "unlock step", key: "unlock step", ...(several ? { value: String(toUnlock.length) } : {}), run: lockCmd(toUnlock, false) }] : []),
      ];
      const display = laneDisplay(tables, i);
      const fmt = tables.fmt[i];
      const step = last?.lanes[i]?.steps[at];
      const editable = !stepLocksOn(i) || isLocked(i, at) || autoLockOn(i);
      const stepText = step === undefined ? "" : laneEditText(i, step);
      const parse = (text: string): number | null => display ? display.parse(text, true) : parseLaneValue(fmt, text);
      const length = laneLen(i);
      const dynamic = !fixedLane(i);
      const lanes = editTargets(i);
      const remove = steps.length ? steps : [at];
      const deletable = lanes.length > 0 && clipboardEditLength(length, !dynamic, { kind: "delete", steps: remove }) !== null;
      // insert, delete and record act on the lanes of `stepTargets`
      const stepLanes = stepTargets(i);
      // insert before the step, or after it (the next one's place; after the last step of a lane that grows it appends): the new step is a copy of this one; on a fixed length the
      // last step drops out
      const insertableAt = (place: number): boolean => stepLanes.length > 0 && clipboardEditLength(length, !dynamic, { kind: "insert", at: place, from: at }) !== null;
      const offset = steps.length ? at - steps[0] : 0;
      const insertAt = (place: number, record = false) => (): void =>
        clipboardEdit(i, stepLanes.map((lane) => ({ lane, edit: { kind: "insert", at: place, from: at, ...(record ? { record: true as const } : {}) } })));
      // record before / after: as insert, the new step holding what each lane's input carries now (a lane without input: a copy of this step); offered where a lane reads an input
      const reads = stepLanes.some((lane) => {
        const slot = m.inputs.find((s) => s.name === `${m.laneSlots?.input ?? "in"} ${laneIds[lane]}`);
        return !!slot && resolve(host.chain(), mi, slot.name, slot.conn) !== null;
      });
      const invalid = `Enter a value representable in the lane's ${FORMATS[fmt]} format.`;
      return [
        // a condition lane: the condition of the step (with a selection: of all its steps)
        ...(condLane(i) ? conditionItems(step ?? 0, (next) => writeConditions(i, targets, next)) : []),
        ...(editable && !condLane(i) ? [{
          label: "value", key: "value", run: () => undefined, input: {
            value: stepText,
            hint: display ? "Enter a value in the lane's display units." : `Enter a value in ${FORMATS[fmt]} format.`,
            validate: (text: string) => text.trim() && parse(text) === null ? invalid : null,
            warn: (text: string) => {
              const value = parse(text);
              const [a, b] = [tables.low[i], tables.high[i]];
              return value !== null && (value < Math.min(a, b) || value > Math.max(a, b)) ? "Outside the lane range. This value can still be entered." : null;
            },
            commit: (text: string) => {
              if (text.trim() === stepText && step !== undefined) return null;
              const value = parse(text);
              if (value === null) return invalid;
              const selectedWrite = selectionWriter(i, at, heldAtOpen);
              if (selectedWrite) selectedWrite(value);
              else writeStep(i, at, value);
              return null;
            },
          },
        }] : []),
        ...lockPair,
        // a Sequencer: the head goes to this step at its next step (goto now) or at the cue point (goto cue), as a slot is played or cued; on the step it waits for: taken back
        ...(m.laneSlots?.edges && last?.node && gotoStep(i, at) ? (last.node.goto === at
          ? [{ label: "goto back", key: "goto back", run: () => host.nodeCommand(m.id, { op: "goto", pos: null }) }]
          : [{ label: "goto now", key: "goto now", title: "the head goes to this step at its next step", run: () => host.nodeCommand(m.id, { op: "goto", pos: at, at: "now" }) },
            { label: "goto cue", key: "goto cue", title: "the head goes to this step at the cue point (cue at)", run: () => host.nodeCommand(m.id, { op: "goto", pos: at, at: "cue" }) }]) : []),
        // (the lane's settings and defaults are in the lane menu, one Lane ▸ away:, an item belongs to the narrowest scope it acts on; the selection edit is here too, the one way to
        // switch it on a touch screen without the lane menu; the length mode says
        // whether insert and delete make the lane longer and shorter or rotate its steps)
        { label: "insert before", key: "insert before", title: dynamic ? "a copy of this step goes in before it; the lane gets one step longer" : "a copy of this step goes in before it; the steps after move on, the last one drops out", enabled: insertableAt(at), run: insertAt(at) },
        { label: "insert after", key: "insert after", title: dynamic ? "a copy of this step goes in after it; the lane gets one step longer (after the last step: appended)" : "a copy of this step goes in after it; the steps after move on, the last one drops out (not after the last step)", enabled: insertableAt(at + 1), run: insertAt(at + 1) },
        ...(reads ? [
          { label: "record before", key: "record before", title: "as insert before, the new step holding what each lane's input carries now (a lane without input: a copy of this step)", enabled: insertableAt(at), run: insertAt(at, true) },
          { label: "record after", key: "record after", title: "as insert after, the new step holding what each lane's input carries now (a lane without input: a copy of this step)", enabled: insertableAt(at + 1), run: insertAt(at + 1, true) },
        ] : []),
        { label: "delete", key: "delete", title: dynamic ? "the lane gets shorter" : "the steps after it move back, the first one comes round to the end", enabled: deletable, run: () => deleteSteps(i, remove, false, stepLanes) },
        ...(steps.length ? [
          { label: "move here", key: "move here", enabled: offset !== 0 && movableSelection() !== null, run: () => moveSelection(offset < 0 ? -1 : 1, Math.abs(offset)) },
          { label: "cut", key: "cut", enabled: deletable, run: () => actions.cut(i) },
        ] : []),
        // copy: the selection, or without one the clicked step; on a main lane of every main lane
        { label: "copy", key: "copy", enabled: lanes.length > 0, run: () => { copySteps(i, steps.length ? undefined : at, isMainLane(m, i) ? mainLanes() : steps.length ? lanes : stepLanes); } },
        { label: "paste", key: "paste", enabled: pastePlan(i, at, false) !== null, run: () => pasteSteps(i, at, false) },
        { label: "paste insert", key: "paste insert", title: dynamic ? "the lane gets longer by the pasted steps" : "the steps after it move on by the pasted steps, the last ones drop out", enabled: pastePlan(i, at, true) !== null, run: () => pasteSteps(i, at, true) },
        ...(step !== undefined && !condLane(i) ? [{ label: "set default", key: "set default", run: () => host.apply(setLaneStepDefaults(host.chain(), m.id, i, [stepLocksOn(i) && !isLocked(i, at) ? masterOf(i) : step]), "") }] : []),
        { label: "    select all steps", key: "select all steps", enabled: true, run: () => actions.all(i) },
        selectionEditSettings(),
        // fills of this lane: the selected steps, or the whole loop without a selection (not of conditions)
        ...(condLane(i) ? [] : [{ label: "    fill", key: "fill", children: [
          { label: "    ramp up", key: "ramp up", run: () => fill("up") },
          { label: "    ramp down", key: "ramp down", run: () => fill("down") },
          { label: "    interpolate", key: "interpolate", run: () => fill("interpolate") },
        ] }]),
      ];
    };
    cv.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      hideTip();
      const at = columnAt(i, ev.clientX, cv.getBoundingClientRect());
      if (at < laneLen(i)) host.menu(mi, `lane ${laneNumber(m, i)}`, anchor, [{ label: "", key: "step rows", rows: () => stepMenu(at) }], laneScope(), undefined, "step");
    });
    cv.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      // a loop marker's triangle: the drag moves it, it does not draw
      const marker = markerAt(i, ev);
      if (marker) {
        ev.preventDefault();
        ev.stopPropagation();
        hideTip();
        dragLoopMarker(i, cv, ev, marker);
        return;
      }
      const at = columnAt(i, ev.clientX, cv.getBoundingClientRect());
      if (at >= laneLen(i)) {
        ev.preventDefault();
        return;
      }
      // a Turing: L held and a click locks or unlocks the step (the step is kept)
      if (!isStepless(m) && isHeld("KeyL")) {
        ev.preventDefault();
        ev.stopPropagation();
        bridge.current?.command(track, m.id, { op: "lock", lane: i, at, on: !isLocked(i, at) });
        return;
      }
      // in select mode a drag selects steps instead of drawing (Shift and Ctrl then extend and add; outside the select mode they are left to the fine drag)
      if (globalMode() || localMode(i)) {
        selectGesture(i, cv, ev);
        return;
      }
      if (condLane(i)) {
        conditionPress(i, cv, ev, at, () => host.menu(mi, `lane ${laneNumber(m, i)}: condition`, anchor, conditionChoice(i, at), laneScope(), { x: ev.clientX, y: ev.clientY }));
        return;
      }
      ev.preventDefault();
      if (tables.fmt[i] === DRUM_HITS_FORMAT) {
        hitsPress(i, cv, ev, at);
        return;
      }
      const selectedWrite = selectionWriter(i, at, true);
      const defaults = laneStepDefaults(m, i);
      const key = JSON.stringify([track, m.id, laneIds[i], at]);
      // Pair pointer presses so a rapid third and fourth press form another reset.
      if (defaults.length && doubleTap(key)) {
        if (!stepLocksOn(i) || isLocked(i, at) || autoLockOn(i)) {
          const value = cycleWidgetDefault(host, key, defaults, ev.timeStamp);
          if (selectedWrite) selectedWrite(value);
          else writeStep(i, at, value);
        }
        return;
      }
      tipDragging = true;
      if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
      const column = selectedWrite || tables.columnlock[i] > 0 ? at : undefined;
      setStep(i, ev, column, selectedWrite);
      const move = (e: PointerEvent): void => {
        if (e.pointerType === "mouse" && e.buttons === 0) up();
        else {
          if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 3) forgetTap();
          setStep(i, e, column, selectedWrite);
        }
      };
      const up = (e?: PointerEvent): void => {
        if (e?.type === "pointercancel") forgetTap();
        tipDragging = false;
        hideTip();
        cv.removeEventListener("pointermove", move);
        cv.removeEventListener("pointerup", up);
        cv.removeEventListener("pointercancel", up);
      };
      cv.addEventListener("pointermove", move);
      cv.addEventListener("pointerup", up);
      cv.addEventListener("pointercancel", up);
    });
    canvases.push(cv);
    cv.classList.toggle("selmode", globalMode() || localMode(i));
    const selBtn = h("button", { class: `tu-btn tu-selbtn${localMode(i) ? " on" : ""}`, attrs: { "aria-label": "Row Select", "aria-pressed": String(localMode(i)) },
      title: "Row Select: click a step or drag a range in this lane. Shift extends the selection. Ctrl adds or removes steps.",
      on: { click: () => toggleSelectMode(laneIds[i]) } });
    selectBtns.push(selBtn);
    // a square with a dashed outline (the sign of a selection)
    selBtn.innerHTML = SELECT_ICON;
    const hd = h("div", { class: "tu-hd shift-own", title: eligible.length > inView ? "drag up or down to scroll the lanes; Shift + drag moves the lane" : "Shift + drag moves the lane" },
      h("span", { class: "tu-name", text: names[i] || laneNumber(m, i), style: `color:${colourOfLane(i)}` }));
    // a drag on the name scrolls the lanes (with more lanes than in view); Shift + drag moves the lane
    // (the left button only: the right one opens the lane menu)
    hd.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (ev.shiftKey && laneCount > 1) moveGesture(ev, i);
      else scrollGesture(ev, hd);
    });
    // the voice of the lane, and with groups its group: one of `all` and the groups (a radio choice); one where its voice is taken is dimmed and says by whom
    const voiceBtn = h("button", { class: "tu-btn tu-voice", text: String(laneVoice(m, i)), title: `voice ${laneVoice(m, i)}: the place of this lane in the list of its group; click to change it or to swap voices`,
      on: { click: () => host.menu(mi, `voice of ${nameOf(i)}`, anchor, voiceMenu()) } });
    const groupBtns = groups === 0 ? [] : Array.from({ length: groups + 1 }, (_x, g) => {
      const on = laneGroup(m, i) === g;
      const held = on ? -1 : voiceHolder(m, g, laneVoice(m, i), i);
      const what = groupName(m, g);
      const { hue } = groupLook(m, g);
      return h("button", { class: `tu-btn tu-grp${hue >= 0 ? " tu-hued" : ""}${on ? " on" : ""}${held >= 0 ? " tu-taken" : ""}`, text: String(g), data: { group: g }, ...(hue >= 0 ? { style: `--c:${colourOf(hue)}` } : {}),
        title: on ? `${nameOf(i)} is in ${what}` : held >= 0 ? `voice ${laneVoice(m, i)} of ${what} is ${nameOf(held)}` : `put ${nameOf(i)} into ${what}`,
        on: { click: () => host.apply(setLaneGroup(host.chain(), m.id, i, g), held >= 0 ? `voice ${laneVoice(m, i)} of ${what} is taken by ${nameOf(held)}: change the voice first` : "") } });
    });
    // a Sequence has no lock (nothing replaces its steps); a Sequence lane with step locks has its master right of `edit`
    const masterEl = stepLocksOn(i) ? masterCell(i, laneScope)
      : masterColumn ? h("div", { class: "tu-master-gap", title: `lane ${laneNumber(m, i)}: no step locks (its lane menu: enable step locks)` }) : null;
    const leadEl = areaMax.lead > 0 ? edgeCanvas(i, "lead", anchor, laneScope) : null;
    const tailEl = areaMax.tail > 0 ? edgeCanvas(i, "tail", anchor, laneScope) : null;
    const laneEl = h("div", { class: "tu-lane", data: { lane: i }, style: `--lane:${colourOfLane(i)}` }, hd, voiceBtn, selBtn, ...(isStepless(m) ? [] : [lock]), ...(leadEl ? [leadEl] : []), cv, ...(tailEl ? [tailEl] : []), edit, ...(masterEl ? [masterEl] : []), ...groupBtns);
    // the lane menu anywhere on the lane but its steps and its master (they have their own menus, which reach it by Lane ▸)
    laneEl.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      hideTip();
      host.menu(mi, `lane ${laneNumber(m, i)}`, anchor, laneMenu(), undefined, undefined, "lane");
    });
    laneEl.addEventListener("pointerenter", () => { hover = { actions, lane: i }; });
    laneEls[i] = laneEl;
    lanesEl.append(laneEl);
  }
  // the lanes stand in the order of the view
  for (const k of orderedLanes(m, view)) if (laneEls[k]) lanesEl.append(laneEls[k]);
  lanesEl.append(scrollbar);
  lanesEl.addEventListener("pointerleave", () => { if (hover?.actions === actions) hover = null; });
  showWindow();

  // the views: the sort button and the groups that are shown over the lanes, the eight views at their left
  const anchorViews = `.mod[data-id="${m.id}"] .tu-viewcol`;
  const sortBtn = h("button", { class: `tu-btn tu-sort${view.sort ? " on" : ""}`, text: "⇅", title: view.sort ? "sorted by voice (within a voice by group): click to show the lanes as you arranged them" : "as you arranged them: click to sort by voice",
    on: { click: () => host.apply(setView(host.chain(), m.id, { sort: !view.sort }), "") } });
  const globalSelect = h("button", { class: `tu-btn tu-globalsel${globalMode() ? " on" : ""}`,
    attrs: { "aria-label": "Global Select", "aria-pressed": String(globalMode()) },
    title: "Global Select: select the same real steps in lanes with the clicked lane’s length and length mode.",
    on: { click: () => toggleSelectMode("global") } });
  globalSelect.innerHTML = SELECT_ICON;
  function toggleSelectMode(mode: number | "global"): void {
    if (selectModes.get(key) === mode) selectModes.delete(key);
    else {
      selectModes.set(key, mode);
      actions.drop();
    }
    globalSelect.classList.toggle("on", globalMode());
    globalSelect.setAttribute("aria-pressed", String(globalMode()));
    selectBtns.forEach((button, lane) => {
      button.classList.toggle("on", localMode(lane));
      button.setAttribute("aria-pressed", String(localMode(lane)));
      canvases[lane].classList.toggle("selmode", globalMode() || localMode(lane));
    });
  }
  const anchorGroups = `.mod[data-id="${m.id}"] .tu-filters`;
  const filterBar = h("div", { class: "tu-filters" }, ...(groups === 0 ? [] : Array.from({ length: groups + 1 }, (_x, g) => {
    const shownNow = !view.off.includes(g);
    const look = groupLook(m, g);
    const what = groupName(m, g);
    const used = Array.from({ length: laneCount }, (_x, i) => laneGroup(m, i)).includes(g);
    const btn = h("button", { class: `tu-btn tu-filter${look.hue >= 0 ? " tu-hued" : ""}${shownNow ? " on" : ""}${used ? "" : " tu-empty"}`, text: look.name || String(g), data: { filter: g }, ...(look.hue >= 0 ? { style: `--c:${colourOf(look.hue)}` } : {}),
      title: `the lanes of ${what} are ${shownNow ? "shown" : "not shown"} in this view; the right button names and colours the group`,
      on: { click: () => host.apply(toggleViewGroup(host.chain(), m.id, g), "") } });
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      host.menu(mi, what, anchorGroups, [
        { label: "name", key: "name", run: () => undefined, input: { value: look.name, max: GROUP_NAME_MAX, hint: `the name of group ${g} and its output (up to ${GROUP_NAME_MAX} characters)`,
          validate: (text) => groupNameProblem(host.chain().modules.find((item) => item.id === m.id) ?? m, g, text), commit: (text) => {
          host.apply(setGroupLook(host.chain(), m.id, g, { name: text }), "");
          return null;
        } } },
        { label: "colour", key: "colour", run: () => undefined, swatches: { current: look.hue, pick: (hue) => {
          host.closePopup();
          host.apply(setGroupLook(host.chain(), m.id, g, { hue }), "");
        } } },
        { label: "the colour of the module", key: "the colour of the module", enabled: look.hue >= 0, run: () => host.apply(setGroupLook(host.chain(), m.id, g, { hue: -1 }), "") },
        // only a group that no lane is in can be dropped; group 0 is always there
        ...(g === 0 ? [] : [{ label: "drop group", key: "drop group", enabled: !used, ...(used ? { title: "lanes are in this group: put them into another one first" } : {}), run: () => host.apply(removeGroup(host.chain(), m.id, g), `${what} dropped`) }]),
      ]);
    });
    return btn;
  })),
  // a short cut for `add group` of the module menu, after the groups
  h("button", { class: "tu-btn tu-addgroup", text: "+", ...(groups >= GROUPS_MAX ? { attrs: { disabled: "" } } : {}), title: groups >= GROUPS_MAX ? `a module has at most ${GROUPS_MAX} groups` : `add group ${groups + 1}`,
    on: { click: () => host.apply(addGroup(host.chain(), m.id), `group ${groups + 1} added: click ${groups + 1} in a lane to put the lane into it`) } }), globalSelect);
  const viewCol = h("div", { class: "tu-viewcol" }, ...Array.from({ length: VIEWS }, (_x, i) => {
    const v = viewOf(m, i);
    const label = v.name || String(i + 1);
    const btn = h("button", { class: `tu-btn tu-viewbtn${v.hue >= 0 ? " tu-hued" : ""}${i === viewIndex(m) ? " on" : ""}`, text: label, data: { view: i }, title: `view ${label}: click to show it; the right button names it, colours it, copies and pastes it`,
      ...(v.hue >= 0 ? { style: `--c:${colourOf(v.hue)}` } : {}),
      on: { click: () => host.applyView(selectView(host.chain(), m.id, i)) } });
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      host.menu(mi, `view ${label}`, anchorViews, [
        { label: "name", key: "name", run: () => undefined, input: { value: v.name, max: VIEW_NAME_LENGTH, hint: `the name of the view (up to ${VIEW_NAME_LENGTH} characters; empty: its number)`, commit: (text) => {
          host.apply(setViewName(host.chain(), m.id, i, text), "");
          return null;
        } } },
        { label: "colour", key: "colour", run: () => undefined, swatches: { current: v.hue, pick: (hue) => {
          host.closePopup();
          host.apply(setView(host.chain(), m.id, { hue }, i), "");
        } } },
        { label: "the colour of the module", key: "the colour of the module", enabled: v.hue >= 0, run: () => host.apply(setView(host.chain(), m.id, { hue: -1 }, i), "") },
        { label: "copy view", key: "copy view", run: () => { viewClip = JSON.parse(JSON.stringify(viewOf(host.chain().modules.find((x) => x.id === m.id) ?? m, i))) as LaneView; } },
        { label: "paste view", key: "paste view", enabled: viewClip !== null, run: () => { if (viewClip) host.apply(pasteView(host.chain(), m.id, i, viewClip), "view pasted"); } },
      ]);
    });
    return btn;
  }));
  const viewsEl = h("div", { class: "tu-views" }, sortBtn, filterBar, viewCol, lanesEl);

  // the memory: 16 slots to select from, and three buttons that work on the selected slot with all lanes: recall makes it the source the lanes morph
  // to (nothing is copied), load copies it into the lanes at once, store writes the loops of the lanes into it
  // a module that plays a slot of its own (a Sequencer): a click loads the slot into the edit buffer (follow goes off; edits not stored: store,
  // discard or cancel first) and plays it as `slot change` says, a shift-click cues it; revert loads the buffer's slot again, store writes the buffer into it
  const ownPlayer = (): boolean => !!last?.node;
  const followOff = (): void => {
    const now = host.chain().modules.find((x) => x.id === m.id);
    // (the chain first: the engine never sees the show with follow still on)
    if ((now?.choices?.find((x) => x.id === "follow")?.value ?? 0) === 1) host.apply(setChoice(host.chain(), m.id, "follow", 0), "");
  };
  /** a Sequencer's `on slot change`: 0 ignore, 1 play now, 2 cue restart, 3 cue legato */
  const slotChange = (): number => m.choices?.find((x) => x.id === "slotchange")?.value ?? 0;
  /** A Sequencer's edit buffer holds edits not stored: before it takes another slot a popup asks to store them into its slot, to discard them, or to cancel. */
  const askUnstored = (s: number, then: () => void): void => {
    const from = last?.active ?? 0;
    if (!(last?.node?.changed || (edged && edgesChanged(nowModule(), from))) || s === from) return then();
    host.menu(mi, `slot ${from + 1}: edits not stored`, `.mod[data-id="${m.id}"] .tu-slot[data-slot="${s}"]`, [
      { label: "store", key: "store", title: `write the edits into slot ${from + 1}, then load slot ${s + 1}`, run: () => { host.closePopup(); if (edged) host.apply(storeEdgeBuffer(host.chain(), m.id, from, from), ""); bridge.current?.command(track, m.id, { op: "store", slot: from }); then(); } },
      { label: "discard", key: "discard", title: `drop the edits and load slot ${s + 1}`, run: () => { host.closePopup(); if (edged) host.apply(discardEdgeBuffer(host.chain(), m.id), ""); then(); } },
      { label: "cancel", key: "cancel", title: "keep the edits, load nothing", run: () => { host.closePopup(); } },
    ], null);
  };
  const pick = (s: number, ev?: MouseEvent): void => {
    // (a shift-click cues the slot, on every module with a slot switch)
    if (cueOnShift(host, m.id, s, ev)) return;
    if (ownPlayer()) {
      // (follow on: the tape's edits are in the edit buffer, so the popup asks for them too; follow goes off with the load, cancel leaves it)
      askUnstored(s, () => {
        // (with follow off a click only takes the slot into the edit buffer, nothing is queued; with follow on it plays as `slot change` says)
        const following = (host.chain().modules.find((x) => x.id === m.id)?.choices?.find((x) => x.id === "follow")?.value ?? 0) === 1;
        followOff();
        if (s !== last?.active) bridge.current?.command(track, m.id, { op: "show", slot: s });
        // on slot change play now or a cue: the slot plays then too; ignore: it is only loaded
        const change = slotChange();
        if (following && change !== 0) host.nodeCommand(m.id, { op: "queue", slot: s, at: change === 1 ? "now" : change === 3 ? "legato" : "loopEnd" });
      });
      return;
    }
    selected.set(key, s);
    // (one mark for the slot the editor works on, as on the Sequencer; the slot that plays is red)
    memory.paint((k) => !!last?.filled[k], s, s, plays());
    // the live path knows the selection too (a rise on `recall` or `load` acts on it)
    bridge.current?.command(track, m.id, { op: "select", slot: s });
  };
  const chosen = (): number => (ownPlayer() ? last?.active ?? 0 : selected.get(key) ?? last?.active ?? 0);
  const memBtn = (label: string, title: string, op: "recall" | "load" | "store"): HTMLElement => groupBtn(label, title, () => {
    // (a Sequencer: `load` is revert, the buffer's slot into it again, its edits dropped; `store` writes the buffer into its slot)
    if (ownPlayer() && last?.node) {
      // (the lead and tail with them: store writes the buffer's cells into the slot, revert drops them)
      if (edged) host.apply(op === "load" ? discardEdgeBuffer(host.chain(), m.id) : storeEdgeBuffer(host.chain(), m.id, last.active, last.active), "");
      bridge.current?.command(track, m.id, op === "load" ? { op: "show", slot: last.active } : { op: "store", slot: last.active });
    }
    else bridge.current?.command(track, m.id, { op, slot: chosen() });
  });
  /** A module with a node of its own (a Sequencer): which slot plays, which is pending, and which slots hold a lead or a tail (a mark). */
  const plays = (): { playing: number; pending: number | null; marked: (s: number) => boolean; left?: number | null } | undefined =>
    last?.node ? { playing: last.node.playing, pending: last.node.pending, marked: (s) => edged && edgesHold(m, s), left: last.node.left }
      // (a Turing or a Sequence: its active slot is what its lanes play, red as a Sequencer's playing slot)
      : last ? { playing: last.playing ?? last.active, pending: last.pending ?? null, marked: () => false, ...(last.pending !== null && last.pending !== undefined ? { left: last.left ?? null } : {}) } : undefined;
  const loadBtn = memBtn("load", edged ? "" : "copy the selected slot into the tape of all lanes at once (follow off: into the editor only, what plays goes on)", "load") as HTMLButtonElement;
  const storeBtn = memBtn("store", edged ? "" : "write the tapes of all lanes into the selected slot", "store") as HTMLButtonElement;
  const memory = memoryGroup({
    count: SLOTS,
    slotTitle: (s) => edged
      ? `memory slot ${s + 1}: click to show it in the editor (with follow on it plays as slot change says, and follow goes off; with follow off it is only shown), shift-click to cue it (it plays at the end of the pass); the right mouse button plays it, cues it, copies, pastes, exports or imports`
      : `memory slot ${s + 1}: click to select it for recall, load and store (a slot nobody stored into holds the low values; it is marked when a step is not low); ${SLOT_PLAY_HINT}; it also copies, pastes or clears it, exports or imports the sequence of one lane`,
    pick,
    // the right mouse button: the sequence of one lane in this slot, to a file or from one
    slotMenu: (s) => {
      const lanesOf = (run: (lane: number) => void) => Array.from({ length: laneCount }, (_x, k) => ({ label: `    ${laneLabel(m, k)}`, key: "n", series: true, run: () => run(k) }));
      // a Sequencer's slot: play it (queue, playback)
      // play now: at once, the head plays on; a cue lands at the cue point (`cue at`): restart starts the slot on its first step, legato keeps the
      // position — on every module with a slot switch
      const play = slotPlayItems(host, m.id, s);
      const own = ownPlayer() ? [
        // the edit buffer into this slot (with load: a copy of a slot); the buffer holds this slot then, so follow goes off (what plays
        // stays: the tape keeps the edits)
        { label: "store here", key: "store here", title: `write the edit buffer into slot ${s + 1}`, run: () => { host.closePopup(); followOff(); if (edged) host.apply(storeEdgeBuffer(host.chain(), m.id, s, shownSlot()), ""); bridge.current?.command(track, m.id, { op: "store", slot: s }); } },
      ] : [];
      // copy, paste and clear a slot as a whole: every lane module
      const whole = [
        { label: "copy slot", key: "copy slot", run: () => { host.closePopup(); bridge.current?.copySlot?.(track, m.id, s); } },
        { label: "paste slot", key: "paste slot", enabled: !!bridge.current?.copiedSlot?.(), run: () => { host.closePopup(); bridge.current?.pasteSlot?.(track, m.id, s); } },
        { label: "clear slot", key: "clear slot", title: edged ? "the slot as nobody stored into it: no steps, locks, lead and tail, loop settings" : "the slot as nobody stored into it: no steps, no locks, no loop settings", run: () => { host.closePopup(); bridge.current?.clearSlot?.(track, m.id, s); } },
      ];
      host.menu(mi, `memory slot ${s + 1}`, `.mod[data-id="${m.id}"] .tu-slot[data-slot="${s}"]`, [
        ...play,
        ...own,
        ...whole,
        { label: "    export sequence", key: "export sequence", children: lanesOf((k) => bridge.current?.exportSequence?.(track, m.id, k, s)) },
        { label: "    import sequence", key: "import sequence", children: lanesOf((k) => bridge.current?.importSequence?.(track, m.id, k, s)) },
      ]);
    },
    // a Sequence has no recall (nothing morphs towards a slot): load and store
    buttons: [
      ...(isStepless(m) ? [] : [memBtn("recall", "the selected slot becomes the source of the replacements: the lanes morph towards it (nothing is copied)", "recall")]),
      loadBtn,
      storeBtn,
    ],
  });
  const memGroup = memory.el;
  /** A Sequencer's two memory buttons: revert and store of the edit buffer's slot, dimmed when the buffer is as the slot is stored (or follow and write through on). */
  const paintMemButtons = (): void => {
    if (!ownPlayer() || !last?.node) return;
    const idle = !last.node.changed && !(edged && edgesChanged(nowModule(), last.active ?? 0));
    const s = (last.active ?? 0) + 1;
    const set = (b: HTMLButtonElement, label: string, title: string): void => {
      if (b.textContent !== label) b.textContent = label;
      b.title = title;
      b.disabled = idle;
    };
    set(loadBtn, "revert", `load slot ${s} into the edit buffer again (the steps that differ are dropped)`);
    set(storeBtn, "store", `write the edit buffer into slot ${s} (it plays when the slot is cued again)`);
  };

  // the edit actions work on the lanes whose edit button is on. Momentary on (M): randomize and clear replace the steps while the button is held and the
  // sequence runs; off: a click does the whole loop at once. Record has a mode of its own: toggle, hold or one round
  const momentary = (m.choices?.find((x) => x.id === "momentary")?.value ?? 0) === 1;
  const recMode = Math.max(0, Math.min(2, m.choices?.find((x) => x.id === "recmode")?.value ?? 0));
  let recOn = false;
  const holdBtn = (label: string, action: "rnd" | "clr", cmd: "randomize" | "clear", title: string): HTMLElement => {
    const b = h("button", { class: "tu-btn tu-act", text: label, title });
    b.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      if (!momentary || sel()) {
        editSelection((args) => bridge.current?.command(track, m.id, { op: cmd, ...args }), cmd === "randomize");
        return;
      }
      b.setPointerCapture?.(ev.pointerId);
      b.classList.add("down");
      bridge.current?.hold(track, m.id, action, true);
    });
    for (const t of ["pointerup", "pointercancel"]) b.addEventListener(t, () => {
      if (!b.classList.contains("down")) return;
      b.classList.remove("down");
      bridge.current?.hold(track, m.id, action, false);
    });
    return b;
  };
  const recBtn = h("button", { class: "tu-btn tu-act tu-rec", title: "record the input of the lanes into their tapes (the mode beside it says how: toggle, momentary or cycle)" });
  recBtn.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    if (recMode === 0) {
      recOn = !(last?.rec ?? recOn);
      bridge.current?.hold(track, m.id, "rec", recOn);
    } else if (recMode === 1) {
      recBtn.setPointerCapture?.(ev.pointerId);
      recBtn.classList.add("down");
      bridge.current?.hold(track, m.id, "rec", true);
    } else bridge.current?.command(track, m.id, { op: "recordOnce" });
  });
  for (const t of ["pointerup", "pointercancel"]) recBtn.addEventListener(t, () => {
    if (!recBtn.classList.contains("down")) return;
    recBtn.classList.remove("down");
    bridge.current?.hold(track, m.id, "rec", false);
  });
  const recModes = ["toggle", "momentary", "cycle"];
  const rotationButton = (direction: -1 | 1, label: string): HTMLButtonElement => {
    const button = h("button", { class: "tu-btn tu-rotate", attrs: { "aria-label": label },
      title: `${label} within the selected steps (or within the loop when nothing is selected)`,
      on: { click: () => editSelection((args) => bridge.current?.command(track, m.id, { op: "shift", direction, ...args })) } });
    button.innerHTML = rotateIcon(direction);
    return button;
  };
  const moveButtons = ([-1, 1] as const).map((direction) => {
    const label = direction < 0 ? "Move left" : "Move right";
    return h("button", { class: "tu-btn tu-move", attrs: { "aria-label": label }, text: direction < 0 ? "<" : ">",
      title: `${label} one step around the lane`, on: { click: () => moveSelection(direction) } });
  });
  function updateSelectionButtons(): void {
    const hasSelection = sel() !== null;
    if (noneBtn) {
      noneBtn.disabled = !hasSelection;
      noneBtn.classList.toggle("has", hasSelection);
    }
    const disabled = movableSelection() === null;
    for (const button of moveButtons) button.disabled = disabled;
  }
  const editGroup = h("div", { class: "tu-group tu-editgroup" }, h("div", { class: "tu-grouptitle", text: "edit" }),
    h("div", { class: "tu-row" },
      holdBtn("randomize", "rnd", "randomize", momentary ? "hold: the steps the sequence plays in the selected lanes become random" : "randomize the whole loop of the selected lanes"),
      // (a Sequence has no momentary mode: it steps only to record, so randomize and clear always act at once)
      ...(isStepless(m) ? [] : [h("button", { class: `tu-btn tu-m${momentary ? " on" : ""}`, text: "M", title: "momentary: on, randomize and clear act on the steps while the button is held and the sequence runs; off, a click does the whole loop at once",
        on: { click: () => host.apply(setChoice(host.chain(), m.id, "momentary", momentary ? 0 : 1), "") } })]),
      holdBtn("clear", "clr", "clear", momentary ? "hold: the steps the sequence plays in the selected lanes become low" : "clear the whole loop of the selected lanes (every step becomes low)")),
    h("div", { class: "tu-row tu-edit-actions" },
      rotationButton(-1, "Rotate left"),
      rotationButton(1, "Rotate right"),
      ...moveButtons,
      (noneBtn = h("button", { class: "tu-btn tu-clrsel", title: "clear the selection of steps (Esc, with the mouse over the lanes). Red while there is a selection", on: { click: () => actions.drop() } })),
      // the door to the editing functions on the selection (mirror, reverse, shuffle, ramps, waves ...): the menu is to be designed
      (gearBtn = h("button", { class: "tu-btn tu-gear", title: "functions on the selected steps (or the whole loop) of the lanes marked edit: reverse, shuffle, euclidean", on: { click: () => host.menu(mi, "functions on the steps", `.mod[data-id="${m.id}"] .tu-gear`, [
        // on the selected steps (in order), or the whole loop without a selection, in every lane that is marked edit; the menu stays open for another go
        { label: "    reverse", key: "reverse", keepOpen: true, run: () => editSelection((args) => bridge.current?.command(track, m.id, { op: "reverse", ...args })) },
        { label: "    shuffle", key: "shuffle", keepOpen: true, run: () => editSelection((args) => bridge.current?.command(track, m.id, { op: "shuffle", ...args })) },
        // the Euclidean pattern: the hits typed here, spread evenly from the first step; a hit is the lane's high, a rest its low; the shift buttons rotate it
        { label: "    euclidean", key: "euclidean", run: () => undefined, input: { value: String(euclidHits.get(key) ?? 4), max: 3, hint: "hits: how many steps get the lane's high value, spread evenly from the first (selected) step, the others its low; Enter fills", commit: (text: string) => {
          const n = Number(text.trim());
          if (text.trim() === "" || !Number.isInteger(n) || n < 0 || n > STEPS_MAX) return `a whole number from 0 to ${STEPS_MAX}`;
          euclidHits.set(key, n);
          editSelection((args) => bridge.current?.command(track, m.id, { op: "euclid", hits: n, ...args }), true);
          return null;
        } } },
      ]) } }))),
    );
  if (noneBtn) (noneBtn as HTMLElement).innerHTML = SELECT_ICON;
  if (gearBtn) (gearBtn as HTMLElement).innerHTML = GEAR_ICON;
  const recGroup = h("div", { class: "tu-group tu-recgroup" }, h("div", { class: "tu-grouptitle", text: "record" }),
    h("div", { class: "tu-row" }, recBtn,
      h("button", { class: "tu-btn tu-recmode", text: recModes[recMode], title: "the mode of record: toggle (click on, click off), momentary (while pressed) or cycle (one round of the loop). Click for the next",
        on: { click: () => host.apply(setChoice(host.chain(), m.id, "recmode", (recMode + 1) % 3), "") } })));
  body.append(h("div", { class: "tu-main" }, viewsEl, h("div", { class: "tu-side" }, memGroup, editGroup, recGroup)));

  // the selection that the live path made (the number on `mem`): the page follows it
  let followed = -1;
  const paint = (st: TuringViewState): void => {
    last = st;
    // the cells of the slot the editor shows (a show or a follow move changes it without a change of the chain)
    if (edged) edges = editorEdges(nowModule(), st.active);
    if (st.selected !== followed) {
      // the first time: a selection that the page kept (the live path was made again) is told to it; later: the live path made the selection, the page follows
      if (followed === -1) {
        const kept = selected.get(key);
        if (kept !== undefined && kept !== st.selected) bridge.current?.command(track, m.id, { op: "select", slot: kept });
      } else if (st.selected !== chosen()) selected.set(key, st.selected);
      followed = st.selected;
    }
    memory.paint((s) => !!st.filled[s], chosen(), chosen(), plays());
    paintMemButtons();
    recBtn.classList.toggle("on", st.rec);
    redrawSel();
    for (const p of masterPaints) p?.();
    // a load: the slot's masters go into the knobs, once (the first state only tells the count)
    if (st.loads !== undefined) {
      const seen = seenLoads.get(key);
      seenLoads.set(key, st.loads);
      if (seen !== undefined && st.loads !== seen && st.loadedMasters) {
        let next = host.chain();
        st.loadedMasters.forEach((v, i) => { if (masterKnobOf(i)) next = setKnob(next, m.id, `master ${laneIds[i]}`, v); });
        if (next !== host.chain()) host.apply(next, "the masters of the slot loaded");
      }
    }
    // a Sequencer's slot settings: a load or a show of a slot puts its loop settings into the knobs and lane tables, once; a click is an
    // undo step, follow is playback
    if (st.settingsTaken !== undefined) {
      const seen = seenTaken.get(key);
      seenTaken.set(key, st.settingsTaken);
      if (seen !== undefined && st.settingsTaken !== seen) {
        // (the lead and tail edits are dropped with the steps': the editor shows the slot taken)
        let next = edged ? discardEdgeBuffer(host.chain(), m.id) : host.chain();
        if (st.takenSettings) next = settingsInto(next, m.id, st.takenSettings);
        // (a slot nobody stored into: no step locks on its lanes)
        if (st.takenEmpty) laneIds.forEach((_id, i) => { if (stepLocksOn(i)) next = setStepLocks(next, m.id, i, false); });
        if (next !== host.chain()) {
          if (st.takenByPlayback) host.applyView(next);
          else host.apply(next, "the loop of the slot loaded");
        }
      }
    }
  };
  updateSelectionButtons();
  // the canvases have a size once they are in the page
  requestAnimationFrame(() => (last ? paint(last) : redrawSel()));
  repaintOnResize(c.el, () => { redrawSel(); for (const p of masterPaints) p?.(); });
  return {
    el: c.el,
    set: () => undefined,
    turing: (st) => {
      const n = st.node;
      const k = `${st.vrev}|${st.rev}|${st.rec}|${st.active}|${st.filled.join("")}|${st.lanes.map((l) => l.ref?.[0]).join(",")}|${st.lanes.map((l) => l.head).join(",")}|${n ? `${n.pos}|${n.at?.join(",")}|${n.lo}|${n.hi}|${n.playing}|${n.pending}|${n.goto}|${n.changed}|${n.decided?.map((d) => d?.join(",") ?? "").join("/")}|${n.stored ? n.stored.map((l) => l.join(",")).join("/") : ""}|${n.storedSettings ? JSON.stringify(n.storedSettings) : ""}|${n.phase}|${n.div}|${n.left}|${n.gotoLeft}|${n.through}|${n.edgeAt?.map((a) => (a ? `${a.edge}${a.slot}.${a.k}` : "")).join(",")}` : ""}`;
      const k2 = `${k}|${st.phase}|${st.div}|${st.readers?.map((x) => `${x.out}:${x.pos}:${x.hue}`).join(",") ?? ""}`;
      if (k2 === lastKey) return;
      lastKey = k2;
      paint(st);
    },
  };
}

/** A Sequencer's read-only field right of `cue at`: the steps until the next cue point (`?` while not known). */
function cueLeftDisplay(mi: number): ModuleDisplay {
  // (a read-only field with its label above, as the choices beside it)
  const c = fieldWidget({ id: "cueleft", label: "left", value: "?", editable: false, info: true, active: true, units: 2, title: "the step events until the next cue point", data: { display: "cueleft", m: mi } }, { commit: () => undefined, open: () => undefined });
  c.el.classList.add("cueleft");
  return {
    el: c.el,
    set: () => undefined,
    turing: (st) => {
      const n = st.node?.cueLeft;
      const text = n === undefined || n === null ? "?" : String(n);
      if (c.input.value !== text) c.input.value = text;
    },
  };
}

function gridMenuField(host: RowHost, m: Module, axis: "x" | "y", lane?: number): MenuItem & PopupItem {
  const label = `${axis}-grid`;
  const { key } = { x: { key: "x-grid" }, y: { key: "y-grid" } }[axis];
  const x = axis === "x";
  const local = lane !== undefined;
  const help = local ? " Enter 0 to follow the module, or leave blank for off." : " Leave blank for off.";
  return { label, key, enabled: true, run: () => undefined, rows: () => {
    const current = host.chain().modules.find((module) => module.id === m.id) ?? m;
    const [step, accent, anchor] = gridSetting(current, axis, lane);
    const value = step === -1 ? (local ? "0" : "beats") : step > 0
      ? [step, ...(accent ? [accent] : []), ...(accent && anchor !== undefined ? [anchor] : [])].join(" ") : "";
    const problem = x ? `Enter one or two whole numbers from 1 to ${STEPS_MAX}.`
      : "Enter a positive interval, an optional positive accent interval, and an optional signed whole-number anchor.";
    return [{ label, key, enabled: true, run: () => undefined, keepOpen: true, input: {
      value,
      hint: (x ? "Enter steps between lines and an optional accent interval."
        : "Enter displayed units between lines, an optional accent interval, and an optional displayed value to anchor accents.") + help,
      validate: (text) => parseGridSetting(axis, text, local) ? null : problem + help,
      commit: (text) => {
        const parsed = parseGridSetting(axis, text, local);
        if (!parsed) return problem + help;
        if (parsed[0] === step && parsed[1] === accent && parsed[2] === anchor) return null;
        host.apply(setGridSetting(host.chain(), m.id, axis, parsed, lane), "");
        return null;
      },
    } }];
  } };
}

export const turingMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const groups = groupCountOf(m);
  // the groups: add one (an output `group n`; its lanes are chosen in the display), or remove one (the ones after it move down a number, their cables follow)
  const inUse = new Set(Array.from({ length: laneCountOf(m) }, (_x, i) => laneGroup(m, i)));
  const removeKids = Array.from({ length: groups }, (_x, k) => ({ label: groupName(m, k + 1), key: "group", series: true, enabled: !inUse.has(k + 1), run: () => { host.closePopup(); host.apply(removeGroup(host.chain(), m.id, k + 1), `${groupName(m, k + 1)} removed`); } }));
  // what the menu of a lane offers of the module is here too: the lanes in view, the hidden lanes
  const { inView: lanesNow, showHidden, common } = viewOf(m);
  const viewKids = Array.from({ length: laneCountOf(m) + 1 }, (_x, n) => ({ label: `${lanesNow === n ? "✓ " : "    "}${n === 0 ? "all lanes" : `${n} lane${n > 1 ? "s" : ""}`}`, key: "option", series: true, enabled: true, run: () => { host.closePopup(); host.apply(setView(host.chain(), m.id, { inView: n }), ""); } }));
  // what a change of the number on the slot `mem` does besides selecting the memory slot
  const changeNow = m.choices?.find((x) => x.id === "memchange")?.value ?? 0;
  const changeKids = ["nothing", "recall the slot", "load the slot", "cue restart", "cue legato"].map((name, k) => ({ label: `${changeNow === k ? "✓ " : "    "}${name}`, key: "option", series: true, enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "memchange", k), ""); } }));
  // the module's choices that are not on its face (`menu`; a Sequencer's `on slot change`, `write through`, `goto lands`): each a list of its options (shared with the Head)
  const ownChoices = menuChoiceItems(host, mi, m);
  return [
    ...ownChoices,
    // (a Sequence always loads on a change of the number: no choice)
    ...(isStepless(m) ? [] : [{ label: "on slot change ▸", key: "on slot change", enabled: true, sub: true, children: changeKids, run: () => host.menu(mi, "what a change of the number on the slot mem does", `.mod[data-id="${m.id}"]`, changeKids) }]),
    { label: "lanes in view ▸", key: "lanes in view", enabled: true, sub: true, children: viewKids, run: () => host.menu(mi, "lanes in view", `.mod[data-id="${m.id}"]`, viewKids) },
    { label: "show hidden lanes", key: "show hidden lanes", value: showHidden ? "on" : "off", enabled: true, run: () => { host.closePopup(); host.apply(setView(host.chain(), m.id, { showHidden: !showHidden }), ""); } },
    { label: "common voice order", key: "common voice order", value: common ? "on" : "off", title: "sorted: one order of the groups within a voice for all voices (this view)", enabled: true, run: () => { host.closePopup(); host.apply(setView(host.chain(), m.id, { common: !common }), ""); } },
    gridMenuField(host, m, "x"),
    gridMenuField(host, m, "y"),
    { label: `add group (${groups} of ${GROUPS_MAX})`, key: "add group", enabled: groups < GROUPS_MAX, run: () => { host.closePopup(); host.apply(addGroup(host.chain(), m.id), `group ${groups + 1} added: click ${groups + 1} in a lane to put the lane into it`); } },
    ...(groups > 0 ? [{ label: "remove group ▸", key: "remove group", enabled: true, sub: true, children: removeKids, run: () => host.menu(mi, "remove a group", `.mod[data-id="${m.id}"]`, removeKids) }] : []),
    // all lanes into another lane module, of any kind: each lane with what a lane file carries
    { label: "copy lanes", key: "copy lanes", title: "all lanes with their settings, tapes and memory slots", enabled: true, run: () => { host.closePopup(); turingBridge.current?.copyLanes?.(host.trackId(), m.id); host.applyView(host.chain()); } },
    { label: "paste lanes", key: "paste lanes", title: "the copied lanes replace the lanes of this module", enabled: (turingBridge.current?.copiedLanes?.() ?? 0) > 0, run: () => { host.closePopup(); turingBridge.current?.pasteLanes?.(host.trackId(), m.id); } },
  ];
};

function removeLaneItem(host: RowHost, mi: number, m: Module, laneId: number): MenuItem & PopupItem {
  return { label: "remove this lane", key: "remove this lane", enabled: laneCountOf(m) > 1, run: () => {
    const c = host.chain();
    const current = c.modules.find((module) => module.id === m.id);
    if (!current) return;
    const lane = numberedSlotIds(current, "in").indexOf(laneId);
    const next = removeLane(c, m.id, lane);
    if (next === c) return;
    host.closePopup();
    host.cursorAfterRemove(mi);
    // The engine drops the lane's tape and memory before applying the new chain.
    turingBridge.current?.command(c.track, m.id, { op: "removeLane", lane });
    host.apply(next, "lane removed");
  } };
}

/** The rows of a Turing module: its lane slots; the + slot adds a lane, the menu of a lane slot removes it. */
export const turingRows: RowView = {
  addMenuLabel: "add lane",
  addTitle: "add a lane (an input slot and a cv output)",
  add(host, mi, m) {
    const c = host.chain();
    // (the new lane takes the settings of the last one)
    const next = addLaneLike(c, m.id);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? `a Turing module has at most ${LANES_MAX} lanes` : "lane added");
  },
  menu(host, mi, m, slot) {
    const lane = /^in (\d+)$/.exec(slot);
    if (!lane) return [];
    return [removeLaneItem(host, mi, m, Number(lane[1]))];
  },
};

/** The colour of a lane is the colour of its `cv` output: an input that is connected to it shows its name in that colour. */
export function turingOutputHue(m: Module, out: string): number | null {
  const group = /^group (\d+)$/.exec(out);
  if (group) {
    const { hue } = groupLook(m, Number(group[1]));
    return hue >= 0 ? hue : null;
  }
  const lane = /^(?:cv|tape) (\d+)$/.exec(out);
  if (!lane) return null;
  const hue = m.tables?.hue?.[numberedSlotIds(m, "in").indexOf(Number(lane[1]))];
  return typeof hue === "number" && hue >= 0 ? hue : null;
}
