// The module strip page (prototype on the example chain of src/ui/strip.ts): cards with sockets
// and knobs, connect mode, the knob popup, and all of it from the keyboard.

import { buildMenu, warnOnce } from "../ui/menu.ts";
import { fieldItem } from "./menufield.ts";
import type { MenuEntry } from "../ui/menu.ts";
import { menuOrder } from "../ui/menuorder.ts";
import type { SysExReply, SysExResult } from "./device-sysex.ts";
import { parseDefaults } from "../ui/widget-defaults.ts";
import { pruneOscHistories } from "../modules/osc/view.ts";
import { numberedSlotIds } from "../modules/slots.ts";
import {
  busCandidates, candidates, colourOf, rowLabel, outputType, providerType, slotType, addModule, removeModule, MODULE_KINDS, emptyChain, liveRouteOf, liveRouteProblem, connOf, dependencyLimits, describe, moveLimits, moveModule, blockLimits, moveBlock, shownName, setLabel, LABEL_MAX, providerHue,
  knobActive, listModeOf, setListMode, knobOut, inputScaleOf, inputCanScale, setSlotScaling, slotName, outName, nameSource, renameInput, renameOutput, SLOT_NAME_MAX, slotShown, setChoice as setChoicePlain, setCollapsed, setHideIns, setShowOuts, readersOf, isFrozen, setFrozen, setAllCollapsed, setModuleHue, nextDefault, resetKnob, resolve, setConn, setKnob as setKnobPlain, setModuleWidth, setScale,
  setUserRange,
  withChoiceRanges,
  mapModule,
} from "../ui/strip.ts";
import { heldKnobInput, setChoiceMode, setKnobSettings } from "../ui/chain.ts";
import { mathBits, mathFieldDisplay, mathOperand, mathText } from "../modules/math/model.ts";
import { canSnap, knobDisplay, snapKnob } from "../ui/knob-display.ts";
import { KNOB_STYLES, LIST_MODES, isSysExDevice } from "../modules/types.ts";
import type { Chain, Choice, Conn, InSlot, Knob, Module, Provider, SlotType } from "../ui/strip.ts";
import { h } from "./dom.ts";
import { createProbes } from "./probe.ts";
import type { LiveContext, NodeCommand } from "../platform/live.ts";
import { gesture } from "./gesture.ts";
import { theme } from "./widgets/theme.ts";
import { knobWidget } from "./widgets/knob.ts";
import { knobButtonWidget, onArcShift } from "./widgets/knobbutton.ts";
import { DOUBLE_TAP_MS } from "./widgets/base.ts";
import { choiceWidget } from "./widgets/choice.ts";
import { fieldWidget } from "./widgets/field.ts";
import { ICONS as BUTTON_ICONS, buttonWidget } from "./widgets/button.ts";
import { keyWidget } from "./widgets/key.ts";
import { valueFieldWidget } from "./widgets/valuefield.ts";
import { copyModules, pasteModules, removeModules } from "../ui/clipboard.ts";
import type { ModuleClip } from "../ui/clipboard.ts";
import { withSaves } from "../ui/saves.ts";
import { getClipboard, setClipboard } from "./clipboard.ts";
import { addPublishRow } from "../modules/publish/ops.ts";
import { addVoice } from "../modules/mix/ops.ts";
import { keepsLoops } from "../modules/turing/core.ts";
import { STRIP_HUES } from "../ui/project.ts";
import { WHOLE_NOTE_UNITS, fractionText, parseFraction, timeText } from "../ui/notevalue.ts";
import { KNOB_FACES, MODULE_VIEWS } from "./moduleviews.ts";
import { widgetKey } from "../ui/scenes.ts";
import type { FaderLive, MenuItem, ModuleDisplay, PopupItem, RowHost } from "./moduleviews.ts";

/** what a tooltip says of an input: `: <source>` when connected, nothing when not (the slot shows that it is not: user) */
const via = (chain: Chain, p: Provider | null): string => (p ? `: ${describe(chain, p)}` : "");

export type { FaderLive };
import { slotIcon, slotWidget } from "./widgets/slot.ts";
import type { KnobCell } from "./widgets/knob.ts";
import { noteName, parseNote, parsePc } from "../ui/edit.ts";
import { PC_NAMES } from "../modules/harmony/core.ts";
import { isRowName } from "../modules/midi-in/ops.ts";
import { hotkeyShown } from "../ui/hotkeys.ts";
import { midiInAddItems, midiInRemoveItem } from "../modules/midi-in/view.ts";
import { helpUrl } from "../ui/help.ts";
import type { HelpAbout } from "../ui/help.ts";

type Target = { slot: string } | { knob: string } | { choice: string };

/** Everything the keyboard can select in a module: input slots, knobs and choices. */
type Item = Target | { choice: string };

interface Connecting {
  m: number;
  target: Target;
  list: Provider[];
  at: number;
  /** the + button of a module with rows: picking an output adds a row instead of connecting an input */
  adding?: boolean;
}


interface Popup {
  m: number;
  /** CSS selector (inside the module card) of what the popup belongs to; by default the knob or socket of `target` */
  anchor?: string;
  /** CSS selector in the page, for a popup that belongs to something outside a card (the + frame) */
  anchorPage?: string;
  target: Target;
  items: PopupItem[];
  at: number;
  title: string;
  /** the menu this one is a submenu of: the left arrow goes back to it */
  parent?: Popup;
  /** where the right mouse button (or a long press) opened it, in the window: it opens there (a submenu and an entry field that a menu item opens take it over) */
  point?: { x: number; y: number };
  /** the menu of a module (a menu it opens does not offer the module menu again) */
  moduleMenu?: boolean;
  /** what its Help opens; none: what the menu's target says */
  help?: HelpAbout;
  /** instead of items: an entry field (Enter commits; `commit` returns what is wrong with the text, or null when it was taken and the popup may close) */
  entry?: {
    value: string;
    hint: string;
    numeric: boolean;
    commit(text: string): string | null;
    /** a learn button under the field: press it and the next key (or controller) of `source` answers; nothing listens until it is pressed */
    learn?: { kind: "cc" | "pitch"; source: "own" | "control"; done(n: number): void };
  };
}

/** Ask for a text; tests replace this. Empty or cancelled gives null. */
let askFn: (label: string, initial: string) => string | null = (label, initial) => window.prompt(label, initial)?.trim() || null;
export function setStripAsk(fn: typeof askFn): void {
  askFn = fn;
}

/** What a strip tells the page around it. */
export interface StripOptions {
  chain: Chain;
  /** the strip changed (its chain, or only where the cursor is): the page updates its status line and saves */
  changed(quiet?: boolean): void;
  /** a message about what the user just did (the page shows it as a toast) */
  message?(text: string): void;
  /** Apply a palette choice as a separate Undo entry. */
  colourEdit?(run: () => void): void;
  /** the chain changed without a redraw (a knob that is being dragged): what reads its values may send them now */
  moved?(): void;
  /** modules were pasted: the page drops the selection of every Track (the copied modules and the pasted ones are not selected afterwards) */
  pasted?(): void;
  /** what every Track publishes, with the source each name reads (a paste connects to them) */
  publishedSources?(): import("../ui/clipboard.ts").PublishedSource[];
  /** what these modules keep (lanes and memory, banks, Fader levels, an S&H's value), by module id: a copy takes it along on the clip's modules */
  moduleState?(ids: readonly string[]): Record<string, unknown> | Promise<Record<string, unknown>>;
  /** hand pasted modules what they kept (by their ids in this strip) */
  restoreState?(saves: Record<string, unknown>): void;
  /** the button of a Fader module was pressed */
  press?(moduleId: string): void;
  /** a playback command (goto, queue) to the runtime of a module */
  nodeCommand?(moduleId: string, cmd: NodeCommand): void;
  deviceSysEx?(module: string, messages: number[][], reply?: SysExReply): Promise<SysExResult>;
  /** the gate button of a Fader module is held (true) or let go (false) */
  hold?(moduleId: string, on: boolean): void;
  /** send the value of the CC row of this controller again, even if it did not change */
  resend?(cc: number): void;
  /** the controllers of the Control track that moved lately, newest first (a new connection to control.cc starts on the first) */
  /**
   * learn: call back with the next controller number / note pitch of `source` (the Track's own MIDI in, or the
   * Control track); `null` ends it. Messages of other inputs and channels never answer it (a running sequencer
   * sends notes all the time).
   */
  learn?(kind: "cc" | "pitch" | null, done?: (n: number) => void, source?: "own" | "control", module?: string): void;
  /** the scenes: what the menu of a knob or a choice offers under `scenes` (store the current value in a scene, remove from one, a new scene); the page does the work */
  scenes?: { items(moduleId: string, kind: "knob" | "choice" | "push", id: string, current: number): { label: string; enabled?: boolean; value?: string; run(): void; key: string; series?: boolean }[]; list(): { name: string; hue?: number; empty?: boolean }[]; /** the editor of the Scenes module */ editor?(): import("./scenepanel.ts").SceneEditorHost };
  /** the presets of a module (its menu): save its state to a file, load a file into it, start it over (the page does the files and what the live path keeps of the module) */
  presets?: {
    save(moduleId: string): void; load(moduleId: string): void; initialize(moduleId: string): void;
    /** module templates: keep the module as the template of its kind on this screen; remove it; whether a kind has one */
    saveTemplate?(moduleId: string): void; removeTemplate?(moduleId: string): void; hasTemplate?(type: string): boolean;
    /** a module was added (the + frame, add before / after): `next` holds it; the page applies it, as the template of its kind when there is one */
    add?(next: Chain, moduleId: string, title: string): void;
  };
  /** the id of the Track: what the scenes know it by; a rename does not change it */
  trackId(): string;
  /** the menu of the Track: one menu of the page for the name column and the empty strip, opened at a place; the strip gives it its items (`trackItems`) */
  trackMenu?(x: number, y: number): void;
  /** the menu of the Project (the second step up from a module menu), opened at a place */
  projectMenu?(x: number, y: number): void;
  /** the item of a device menu that makes a remote device and selects it for this module (with the engine in the server; none: no item) */
  remoteDeviceItem?(moduleId: string): PopupItem | null;
  /** export these modules (in the order of the strip) as a Track file: what an export of the Track would be with the other modules taken out (the page does the file) */
  exportModules?(ids: string[]): void;
  /** import the modules of a Track file into this strip at place `at` (before the module there; the page picks the file) */
  importModules?(at: number): void;
}

/** One strip of the rack: its element, its chain and what the keyboard can do with it. */
export interface StripView {
  el: HTMLElement;
  /** copy, cut and paste of modules (the selected ones, or the one with the cursor); the clipboard is one for the whole page */
  copySelection(): boolean;
  cutSelection(): boolean;
  pasteClipboard(): boolean;
  selectAll(): void;
  clearSelection(): void;
  hasSelection(): boolean;
  chain(): Chain;
  setChain(c: Chain, message?: string): void;
  /** the chain changes without a redraw (the page writes values while a drag in a module of this strip is going on: a redraw would end the drag); `setChain` after it is over redraws */
  setChainQuiet(c: Chain): void;
  /** the chain changed only in the values of these knobs (a morph): taken without a redraw, the knobs drawn in place; false: the Track must be drawn (see `showKnobs`) */
  showKnobs(c: Chain, knobs: { moduleId: string; knobId: string }[]): boolean;
  /** what the strip gives the menu of the Track: paste at the end, add a module, select all, unselect all */
  trackItems(): PopupItem[];
  /** what the live route of this strip does, as text */
  routeText(): string;
  /** measure the modules again (after the strip was put into the page, or the zoom changed) */
  refit(): void;
  /** light the activity light of MIDI in ("in") or MIDI out ("out") for a moment; the text is its tooltip */
  ping(kind: "in" | "out", state: "on" | "bad", text: string): void;
  /** where a Fader module is (see LivePath.faderState): the bar of its display and its button move without a redraw */
  setLive(moduleId: string, state: FaderLive): void;
  /** what a module is working on now (see ModuleView.activity): the notes the Quantizer holds */
  setActivity(moduleId: string, state: unknown): void;
  /** what a connected knob is given now, normalised to 0..1 (null: nothing): it moves the arc of the effective value */
  setKnobInput(moduleId: string, knobId: string, norm: number | null, sample?: number | null): void;
  /** a toggle button with a cable: whether the toggle is on now (the module's output: an event flips it, the button blinks with it) */
  setKnobOn(moduleId: string, knobId: string, on: boolean): void;
  /** a button pressed (`down`) or let go by its key, as by the hand */
  pressButton(moduleId: string, knobId: string, down: boolean): void;
  /** the option the cable of a button makes now */
  setChoiceLive(moduleId: string, choiceId: string, option: number): void;
  /** the numbers of the windows that show what an input gets (hover, "watch values"), from the live state */
  updateProbes(ctx: () => LiveContext): void;
  /** what a knob that is drawn as a number field shows instead of its value (null: its value) */
  setKnobText(moduleId: string, knobId: string, text: string | null, drawn?: boolean): void;
  /** the names the strips above publish (the Control track's names are always there) */
  setPublished(names: string[], types: Record<string, SlotType>, later?: Chain["laterPublished"], hues?: ReadonlyMap<string, number>, lateNames?: string[]): void;
  dispose(): void;
  previewConnect(): void;
  /** is the strip in connect mode? */
  isConnecting(): boolean;
  /** end connect mode (Escape, a click in another Track); nothing happens when the strip is not in it */
  endConnect(): void;
  previewRows(): void;
  previewMix(): void;
  previewSelect(title: string): void;
}

/**
 * What takes a drag for itself: a drag that starts on one of these never scrolls, pans or moves anything
 * (sockets, knobs, entry fields, buttons, module headers, popups). Panning and the moving of a Track use this one list.
 */
/**
 * How long a tap on an input slot waits before it starts connect mode: as long as a second tap may come to make a double tap (auto). Connect mode opens the collapsed modules on the left,
 * which moved the slot away from under the pointer, and the second tap of a double tap pinned the slot to an output of the module on its left. (The self test sets it to 0: connect mode at once.)
 */
export const slotTapDelay = { ms: DOUBLE_TAP_MS };
/** The tap on a slot that waits to start connect mode (one for the page: a tap on another slot ends the wait). */
let pendingTap: ReturnType<typeof setTimeout> | null = null;
const cancelPendingTap = (): void => {
  if (pendingTap !== null) clearTimeout(pendingTap);
  pendingTap = null;
};

export const INTERACTIVE = ".sock, .knob-dial, .knobbtn, .field, .button, .mhead, button, .popup, input, textarea, select, .dr-sliders, .tu-loop, .mresize, .kb-keys";

/**
 * While Shift or Ctrl is held the page says so (`selecting` on the body): the collapse triangles then let a click through to their header, so a collapsed module (whose header is
 * mostly its triangle) can be selected like any other. Installed once for all strips.
 */
let selectKeysWatched = false;
function watchSelectKeys(): void {
  if (selectKeysWatched || typeof document === "undefined") return;
  selectKeysWatched = true;
  const set = (on: boolean): void => { document.body.classList.toggle("selecting", on); };
  const fromEvent = (ev: KeyboardEvent | PointerEvent): void => set(ev.shiftKey || ev.ctrlKey || ev.metaKey);
  document.addEventListener("keydown", fromEvent, true);
  document.addEventListener("keyup", fromEvent, true);
  // a key that went down or up while the page did not have the focus: the next movement of the pointer knows
  document.addEventListener("pointermove", fromEvent, true);
  window.addEventListener("blur", () => set(false));
}

/** The chain of a new strip: empty, with the names of the Control track. */
export const newStripChain = (): Chain => emptyChain();

/** The right column of a menu item: a switch (on / off) is a check mark when it is on and nothing when it is off; anything else is its text. */
export const menuValueEl = (value: string): HTMLElement =>
  value === "on" || value === "off"
    ? h("span", { class: `pvalue pcheck${value === "on" ? " on" : ""}`, text: value === "on" ? "✓" : "", attrs: { "aria-checked": String(value === "on"), role: "checkbox" } })
    : h("span", { class: "pvalue", text: value });

/** The item that stands for a line in a strip menu. */
const LINE: PopupItem = { label: "", key: "---", enabled: false, sep: true, run: () => undefined };

/** A menu in the order of the list (src/ui/menuorder.ts), with its lines (none at its top or bottom, never two in a row, one above the way up the chain). */
export const orderMenu = <T extends MenuEntry>(items: readonly T[], line: T): T[] => buildMenu(items, line, menuOrder, warnOnce);

/** The width of the labels of the fields of a menu: as wide as the longest, so that the fields begin in one line and are as long as each other (set when the menu is made). */
export const fieldLabelWidth = (labels: string[]): string => `${Math.max(0, ...labels.map((l) => l.length)) + 1}ch`;

export function createStripView(opts: StripOptions): StripView {
watchSelectKeys();
let chain: Chain = opts.chain;
let publishedHues: ReadonlyMap<string, number> = new Map();
/** The colour of what a cable brings: the module's; a published name the colour of the Publish module that publishes it (as the Connect bar shows it), else the bus colour. */
const provHue = (p: Parameters<typeof providerHue>[1]): number | null => {
  if (p && p.module === null) {
    const hue = publishedHues.get((p.bus ?? p.out).replace(/^\0late:/, ""));
    if (hue !== undefined) return hue;
  }
  return providerHue(chain, p);
};
let rerender: () => void = () => {};
const root = h("div", { class: "stripwrap" });
const st = {
  m: 1,
  i: 0,
  connecting: null as Connecting | null,
  popup: null as Popup | null,
  message: "",
  /** the modules that are selected (their ids): the next copy or cut takes them */
  sel: new Set<string>(),
  /** the module a Shift+click selects from (the last one clicked without Shift): its id */
  anchor: null as string | null,
  /** the horizontal scroll of the chain survives the redraws */
  scroll: 0,
};

/** The selectable things of a module in keyboard order: input slots, knobs, then choices. */
function items(m: Module | undefined): Item[] {
  if (!m) return [];
  return [...m.inputs.filter((s) => (!m.hideIns || s.button || (isSysExDevice(m) && s.type === "sysex")) && slotShown(m, s)).map((s) => ({ slot: s.name })), ...m.knobs.filter((k) => !layoutOf(m) || layoutOf(m)!.some((l) => l.knob === k.id || l.value === k.id)).map((k) => ({ knob: k.id })), ...(m.choices ?? []).map((c) => ({ choice: c.id }))];
}

const sameTarget = (a: Item, b: Item): boolean =>
  "slot" in a ? "slot" in b && a.slot === b.slot : "knob" in a ? "knob" in b && a.knob === b.knob : "choice" in b && a.choice === b.choice;
const nameOf = (t: Target): string => ("slot" in t ? t.slot : "choice" in t ? t.choice : t.knob);

/** For screenshots: open the strip in connect mode on the Quantizer's pitch input (#strip-connect). */
function previewConnect(): void {
  startConnect(1, { slot: "pitch" });
}

/** For screenshots: a Publish module with two rows (#strip-rows). */
function previewRows(): void {
  chain = addPublishRow(addPublishRow(chain, "pub", { module: "trans", out: "pitch" }), "pub", { module: "in", out: "gate" });
}

/** For screenshots: a Mix with three channels (#strip-mix). */
function previewMix(): void {
  chain = addModule(chain, "mix", chain.modules.length);
  const id = chain.modules[chain.modules.length - 1].id;
  chain = addVoice(addVoice(chain, id), id);
  rerender();
}

/** For screenshots: select a module by its title (#strip-select-Clip). */
function previewSelect(title: string): void {
  const i = chain.modules.findIndex((m) => m.title === title);
  if (i >= 0) {
    st.m = i;
    st.i = 0;
  }
}

// --- changes ----------------------------------------------------------------------------------

function apply(next: Chain, message = ""): void {
  chain = next;
  // what was selected and is gone is not selected any more
  for (const id of [...st.sel]) if (!next.modules.some((m) => m.id === id)) st.sel.delete(id);
  st.message = message;
  rerender();
  if (message) opts.message?.(message);
}

/**
 * The width of a module comes from its widgets (and from its title and triangle), never from the role
 * written in the header: the role is shown only where it fits beside the title. A module is as wide as a
 * whole number of grid units, so what is left over below a unit is added.
 */
function fit(only?: HTMLElement[]): void {
  if (!root.isConnected) return;
  const px = parseFloat(getComputedStyle(root).getPropertyValue("--u")) || 8;
  // in batches, all modules at once: every write between two reads would make the browser lay out the whole page again (with many modules that held up the MIDI: it runs on the same thread)
  // (a module drawn again alone is fitted alone)
  const mods = only ? only.filter((mod) => !mod.classList.contains("collapsed")) : Array.from(root.querySelectorAll<HTMLElement>(".mod:not(.collapsed)"));
  for (const mod of mods) {
    mod.style.minWidth = "";
    mod.style.removeProperty("--fit");
    mod.classList.remove("center-controls");
  }
  // the overlay of the outputs in connect mode leaves the column of the rows of a MIDI in free; the border (1 px) is not part of the grid: 16 u of widgets and a border are a module of 4 units
  const sizes = mods.map((mod) => {
    const mid = mod.querySelector<HTMLElement>(":scope > .mbody > .cols > .mid");
    const wide = mid?.getBoundingClientRect().width ?? 0;
    const other = mod.querySelector(":scope > .mbody > .cols > :is(.ins:not(.outscol), .mside)");
    return {
      rows: mod.querySelector<HTMLElement>(".rowscol")?.offsetWidth ?? 0,
      width: mod.getBoundingClientRect().width,
      center: !other && wide > 0 && wide <= Math.max(theme.knob.cols, theme.choice.cols) * px + 0.5,
    };
  });
  mods.forEach((mod, i) => {
    mod.classList.toggle("center-controls", sizes[i].center);
    mod.style.setProperty("--rows-w", `${sizes[i].rows}px`);
    // (a module is as wide as what it holds: no rounding to whole units,  — there is no rack of fixed widths, and a leftover put somewhere made the paddings differ)
  });
  const roles = mods.map((mod) => {
    const box = mod.querySelector<HTMLElement>(":scope > .mhead > .mrolebox");
    const role = box?.firstElementChild as HTMLElement | null;
    return box && role ? { role, fits: role.scrollWidth + px <= box.clientWidth } : null;
  });
  for (const r of roles) if (r) r.role.style.visibility = r.fits ? "visible" : "hidden";
}

/** the learn button of the entry popup was pressed: the strip listens; it stops when the popup is gone (answered, closed, replaced by another menu) */
let learning = false;

const probes = createProbes(() => chain, root);
/** The slot or knob that started connect mode and where it was on the screen: kept in place when connect mode ends as when it began. */
let connectAnchor: { find: () => HTMLElement | null; x: number } | null = null;
/** the draw that comes is no change of the user's undo history (see `RowHost.applyView`) */
let quietDraw = false;

/** What was typed into the fields of the open menu and not taken yet, by the title of the menu and the label of the field; gone when the menu is. */
const drafts = new Map<string, { text: string; commit(text: string): string | null }>();
function commitDrafts(pending = [...drafts.values()]): void {
  drafts.clear();
  for (const draft of pending) draft.commit(draft.text);
}

// Blur runs before the click that moved focus. Keep the menu and its controls
// mounted until that click (or a later redraw), while applying the field to the model now.
let preservingMenuOnBlur = false;
let redrawRequestedOnBlur = false;
function commitOnBlur(popup: Popup, commit: () => string | null): string | null {
  preservingMenuOnBlur = true;
  redrawRequestedOnBlur = false;
  try {
    const wrong = commit();
    st.popup = popup;
    if (redrawRequestedOnBlur) opts.changed(quietDraw);
    return wrong;
  } finally {
    st.popup = popup;
    preservingMenuOnBlur = false;
  }
}

// A lane redraws with its current settings even if the engine has no new tape to send.
const laneActivity = new Map<string, unknown>();

/**
 * What is on the screen: the chain as it was last drawn and the view state the whole Track draws from. A draw compares it with what is now and draws the least that leaves nothing
 * stale: knob values in place, one module alone, else the Track (when in doubt the larger redraw; a change of a knob should redraw the knob, not the Track).
 */
let drawn: { chain: Chain; sel: string; connecting: Connecting | null; popup: Popup | null } | null = null;
const selKey = (): string => [...st.sel].sort().join("\u0000");

/** What other modules show of a module (the cables to it, its names, colour, outputs) and what decides its place in the Track: while it stays the same, the module can be drawn again alone. */
function faceOf(m: Module): string {
  return JSON.stringify([m.id, m.type, m.title, m.hue, m.role, m.label ?? null, !!m.collapsed, !!m.showOuts, !!m.hideIns, m.inputs, m.outputs, m.outTypes ?? null, m.names ?? null,
    m.outputs.map((o) => outName(m, o)), m.outputsFromKnob ?? null, m.knobs.map((k) => k.conn ?? null), (m.choices ?? []).map((x) => x.conn ?? null)]);
}

/** The knobs of `b` whose value alone differs from `a` (everything else the same objects); null: more than values changed. */
function valuesOnly(a: Module, b: Module): string[] | null {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Module>) if (key !== "knobs" && a[key] !== b[key]) return null;
  if (a.knobs.length !== b.knobs.length) return null;
  const changed: string[] = [];
  for (let i = 0; i < a.knobs.length; i++) {
    const x = a.knobs[i];
    const y = b.knobs[i];
    if (x === y) continue;
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)]) as Set<keyof Knob>) if (key !== "value" && x[key] !== y[key]) return null;
    changed.push(y.id);
  }
  return changed;
}

/** The chain changed since it was drawn, nothing else that the Track draws from: the knob values that changed are drawn in place, or the one module that changed is drawn again alone. */
function drawSmall(): boolean {
  const was = drawn;
  if (!was || !root.isConnected || was.connecting !== st.connecting) return false;
  if (was.chain === chain && was.sel === selKey()) {
    // only the menu: opened or another one; a menu closed by what it did is drawn with the Track (what it did may be anywhere), one dismissed is taken away alone (`dismissPopup`)
    if (was.popup === st.popup || !st.popup) return false;
    showPopup();
    drawn = { ...was, popup: st.popup };
    return true;
  }
  // (an open menu shows the chain too: it is drawn with the Track)
  if (st.popup || was.popup) return false;
  if (was.chain === chain) {
    // only the selection: a class on the modules
    for (const e of root.querySelectorAll<HTMLElement>(".chain > .mod")) e.classList.toggle("selected", st.sel.has(e.dataset.id ?? ""));
    drawn = { ...was, sel: selKey() };
    return true;
  }
  if (was.sel !== selKey()) return false;
  const a = was.chain;
  for (const key of new Set([...Object.keys(a), ...Object.keys(chain)]) as Set<keyof Chain>) if (key !== "modules" && a[key] !== chain[key]) return false;
  if (a.modules.length !== chain.modules.length) return false;
  const changed: number[] = [];
  for (let i = 0; i < a.modules.length; i++) {
    if (a.modules[i].id !== chain.modules[i].id) return false;
    if (a.modules[i] !== chain.modules[i]) changed.push(i);
  }
  if (changed.length === 0) return false;
  // (in place only where nothing but the knobs shows the values, or the view of the module looks at them itself: a display that draws from a knob value has a `preview`)
  const values = changed.map((i) => {
    const view = MODULE_VIEWS[chain.modules[i].type];
    return view?.display && !view.preview ? null : valuesOnly(a.modules[i], chain.modules[i]);
  });
  if (values.every((v) => v !== null) && drawValues(changed.flatMap((i, n) => values[n]!.map((knobId) => ({ moduleId: chain.modules[i].id, knobId }))))) {
    drawn = { ...was, chain };
    return true;
  }
  if (changed.length !== 1 || faceOf(a.modules[changed[0]]) !== faceOf(chain.modules[changed[0]]) || !redrawModule(changed[0])) return false;
  drawn = { ...was, chain };
  return true;
}

/** The menu drawn again alone (it places itself at what it belongs to). */
function showPopup(): void {
  for (const el of root.querySelectorAll(".popup")) el.remove();
  const el = popupEl();
  if (el) root.querySelector(".strip")?.append(el);
}

/** The menu is dismissed (a press outside it, Escape): taken away alone when nothing else changed, else the Track is drawn. */
function dismissPopup(): void {
  st.popup = null;
  if (!drawn || drawn.chain !== chain || drawn.sel !== selKey() || drawn.connecting !== st.connecting) {
    rerender();
    return;
  }
  drafts.clear();
  if (learning) {
    learning = false;
    opts.learn?.(null);
  }
  for (const el of root.querySelectorAll(".popup")) el.remove();
  drawn = { ...drawn, popup: null };
}

/** Draw what changed since the last drawing, nothing when nothing the Track draws from changed (a tap on a knob, a knob let go: the knob shows itself). */
function settle(): void {
  if (drawn && drawn.chain === chain && drawn.sel === selKey() && drawn.connecting === st.connecting && drawn.popup === st.popup) return;
  draw();
}

/** One module drawn again in its place, with its live widgets and its width; the rest of the Track stays as it is. False: it is not on the screen (the Track is drawn). */
function redrawModule(mi: number): boolean {
  const m = chain.modules[mi];
  const old = Array.from(root.querySelectorAll<HTMLElement>(".chain > .mod")).find((e) => e.dataset.id === m.id);
  if (!old) return false;
  for (const map of [liveKnobs, knobTexts, liveDisplays, liveFields, valueWidgets] as Map<string, unknown>[]) map.delete(m.id);
  for (const key of [...liveChoiceEls.keys()]) if (key.startsWith(`${m.id}.`)) liveChoiceEls.delete(key);
  const el = moduleEl(mi, m);
  old.replaceWith(el);
  fit([el]);
  const state = laneActivity.get(m.id);
  if (state !== undefined) {
    if (keepsLoops(m)) MODULE_VIEWS[m.type]?.activity?.(state, liveDisplays.get(m.id) ?? [], rowHost, m.id);
    else laneActivity.delete(m.id);
  }
  return true;
}
const draw = (): void => {
  if (preservingMenuOnBlur) {
    redrawRequestedOnBlur = true;
    return;
  }
  pruneOscHistories(rowHost);
  if (!st.popup) drafts.clear();
  // the sockets are drawn again: a window that follows the pointer would never be told it left
  probes.unhover();
  if (learning && !(st.popup && st.popup.entry)) {
    learning = false;
    opts.learn?.(null);
  }
  if (drawSmall()) {
    opts.changed(quietDraw);
    return;
  }
  root.replaceChildren(renderStrip());
  drawn = { chain, sel: selKey(), connecting: st.connecting, popup: st.popup };
  // the Track keeps where it was scrolled to, at once (not only a moment later: what measures the page right after a redraw sees it in place)
  const row = root.querySelector<HTMLElement>(".chain");
  if (row) row.scrollLeft = st.scroll;
  // connect mode is over: the slot that started it stays where it was on the screen (the collapsed modules narrowed again)
  if (!st.connecting && connectAnchor) {
    const a = connectAnchor;
    connectAnchor = null;
    keepInPlace(a.find, a.x);
  }
  fit();
  // connect mode: room under the Tracks for the bar of the published names; when it starts, a Track the bar covers moves up above it
  if (makeBusRoom(root, root.querySelector<HTMLElement>(".buses")) && busRoom) {
    const { scroller } = busRoom;
    const bar = root.querySelector<HTMLElement>(".buses")!.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const by = Math.min(box.bottom - bar.top, box.top - scroller.getBoundingClientRect().top);
    if (by > 0) scroller.scrollTop += by;
  }
  for (const [id, state] of laneActivity) {
    const m = chain.modules.find((x) => x.id === id);
    if (m && keepsLoops(m)) MODULE_VIEWS[m.type]?.activity?.(state, liveDisplays.get(id) ?? [], rowHost, id);
    else laneActivity.delete(id);
  }
  opts.changed(quietDraw);
};
rerender = draw;

function connectTo(m: number, t: Target, conn: Conn, what: string): void {
  st.connecting = null;
  st.popup = null;
  if ("knob" in t) lastKnobSamples.delete(`${chain.modules[m].id}.${t.knob}`);
  apply(setConn(chain, chain.modules[m].id, t, conn), what);
}

/** Who provides the item that is being connected right now. */
function currentProvider(c: Connecting): Provider | null {
  return resolve(chain, c.m, nameOf(c.target), connOf(chain.modules[c.m], c.target) ?? "none");
}

const isCurrent = (c: Connecting, p: Provider): boolean => {
  const cur = currentProvider(c);
  return !!cur && cur.module === p.module && cur.out === p.out;
};

/** What the strip view offers the row code of the modules (modules/<name>/view.ts). */
/** The hue of what input `slot` of the module at `mi` is connected to: its output's own (a Turing lane), else its module's (null: not connected). */
function inputSourceHue(mi: number, slot: string): number | null {
  const s = chain.modules[mi]?.inputs.find((x) => x.name === slot);
  if (!s) return null;
  const prov = resolve(chain, mi, s.name, s.conn);
  if (!prov) return null;
  // the colour of the output as a reader sees it (an Infix shows the lane that comes into it); the module's colour is the one really connected
  const named = nameSource(chain, prov);
  const pm = named && named.module !== null ? chain.modules.find((x) => x.id === named.module) : undefined;
  const lane = pm && named ? MODULE_VIEWS[pm.type]?.outputHue?.(pm, named.out) : null;
  const hue = lane ?? provHue(prov);
  return hue === null || hue === undefined ? null : hue;
}

const rowHost: RowHost = {
  trackId: () => opts.trackId(),
  chain: () => chain,
  press: (id) => opts.press?.(id),
  nodeCommand: (id, cmd) => opts.nodeCommand?.(id, cmd),
  deviceSysEx: (module, messages, reply) =>
    opts.deviceSysEx?.(module, messages, reply) ?? Promise.resolve({ error: "MIDI SysEx is unavailable" }),
  compactKnob: (mi, m, k, active) => {
    if (active) return k.button ? knobButtonEl(mi, m, k) : knobEl(mi, m, k, false, false, true);
    const source = resolve(chain, mi, k.id, k.conn);
    return h("button", { class: "knob-inactive", text: k.label, title: source ? `${k.label}${via(chain, source)}; unavailable now` : "Unavailable now. Right-click to connect.",
      on: { contextmenu: (e) => { e.preventDefault(); e.stopPropagation(); openPopup(mi, { knob: k.id }); } } });
  },
  learn: (kind, done, module) => opts.learn?.(kind, done, "own", module),
  apply: (next, message) => apply(next, message),
  applyView: (next) => {
    chain = next;
    quietDraw = true;
    try {
      rerender();
    } finally {
      quietDraw = false;
    }
  },
  setSilently: (next) => {
    chain = next;
    opts.moved?.();
  },
  menu: (mi, title, anchor, items, scope, point, about) => {
    st.connecting = null;
    // (a left click's menu at its pointer: the right button's point is taken over in popupEl)
    if (point) contextPoint = point;
    if (scope === null) {
      st.popup = { m: mi, target: { slot: "" }, anchor: ".mhead", anchorPage: anchor, at: 0, title, items: wrapItems(items) };
      rerender();
      return;
    }
    // the menu of a display (a lane, a step) ends with the menu of its module: the module's own things without looking for a free place on it; not in a menu the module menu opened
    const fromModule = !!st.popup?.moduleMenu;
    const mod = chain.modules[mi];
    const parentItems: PopupItem[] = !fromModule && mod ? moduleParentItems(mi) : [];
    // a menu that the module menu opened (a submenu of it): a way back to it, from where the chain goes on up
    const from = st.popup;
    const backItems: PopupItem[] = fromModule && from ? [{ label: "◂ back", key: "◂ back", enabled: true, run: () => { st.popup = from; rerender(); } }] : [];
    // the scopes between it and the module (a Turing step: its lane), before the module
    const scopeItems: PopupItem[] = !fromModule && scope ? scopeChain(mi, scope) : [];
    st.popup = { m: mi, target: { slot: "" }, anchor: ".mhead", anchorPage: anchor, at: 0, title, items: [...backItems, ...wrapItems(items), ...scopeItems, ...parentItems], ...(mod ? { help: about === "step" ? { step: true as const } : about === "lane" ? { lane: true as const } : { module: mod.type } } : {}), ...(fromModule ? { moduleMenu: true, ...(from ? { parent: from } : {}) } : {}) };
    rerender();
  },
  outputColour: (mi, slot) => {
    const hue = inputSourceHue(mi, slot);
    return hue === null ? null : colourOf(hue);
  },
  outputHue: (mi, slot) => inputSourceHue(mi, slot),
  pickColour: (mi, title, current, anchor, pick) => {
    st.connecting = null;
    st.popup = {
      m: mi, target: { slot: "" }, anchor: ".mhead", anchorPage: anchor, at: 0, title,
      items: [
        { label: "colour", key: "colour", enabled: false, run: () => {}, swatches: { current, pick: (hue) => { st.popup = null; pick(hue); } } },
        { label: "the colour of the module", key: "the colour of the module", enabled: current >= 0, run: () => { st.popup = null; pick(-1); } },
      ],
    };
    rerender();
  },
  closePopup: () => {
    st.popup = null;
  },
  knobMenu: (mi, knob, scope) => {
    st.m = mi;
    openPopup(mi, { knob }, scope);
  },
  knobColour: (mi, knob) => {
    const k = chain.modules[mi]?.knobs.find((x) => x.id === knob);
    const hue = k && k.conn !== "none" ? hueOfProvider(mi, k) : null;
    return hue === null ? null : colourOf(hue);
  },
  knobSample: (mi, knob) => {
    const m = chain.modules[mi];
    const k = m?.knobs.find((entry) => entry.id === knob);
    return k ? currentSample(m.id, k) : undefined;
  },
  scenes: () => opts.scenes?.list() ?? [],
  sceneEditor: () => opts.scenes?.editor?.() ?? null,
  trackMenu: (x, y) => opts.trackMenu?.(x, y),
  projectMenu: (x, y) => opts.projectMenu?.(x, y),
  moduleMenu: (mi, x, y) => openModuleMenu(mi, undefined, { x, y }),
  stopConnecting: () => {
    st.connecting = null;
  },
  select: (mi) => {
    st.m = mi;
  },
  cursorToLast: (mi, next) => {
    st.i = Math.max(0, items(next.modules[mi]).length - 1);
  },
  cursorToSlot: (mi, next, slot) => {
    st.i = Math.max(0, items(next.modules[mi]).findIndex((t) => "slot" in t && t.slot === slot));
  },
  cursorAfterRemove: (mi) => {
    st.i = Math.max(0, Math.min(st.i, items(chain.modules[mi]).length - 2));
  },
  ask: (question, initial) => askFn(question, initial),
  slot: (mi, m, s, selected) => slotEl(mi, m, s, selected),
  openMenu: (mi, slot) => {
    st.m = mi;
    openPopup(mi, { slot });
  },
  entry: (mi, slot, title, value, hint, numeric, commit) => openEntry(mi, { slot }, title, value, hint, numeric, commit),
  startPick: (mi, list) => {
    st.m = mi;
    st.popup = null;
    st.connecting = { m: mi, target: { slot: "+" }, list, at: 0, adding: true };
    rerender();
  },
  canResend: () => !!opts.resend,
  resend: (cc) => opts.resend?.(cc),
};

/** An output was picked in connect mode: add a row to a module, disconnect the current provider, or connect. */
function pick(c: Connecting, p: Provider): void {
  if (c.adding) {
    // the module adds the row (a Publish row, a Sequencer row)
    st.connecting = null;
    MODULE_VIEWS[chain.modules[c.m].type]?.rows?.picked?.(rowHost, c.m, p);
  } else if (isCurrent(c, p)) disconnectKeep(c);
  else connectTo(c.m, c.target, providerConn(p), `connected to ${describe(chain, p)}`);
}

/** Clicking the provider that is already connected disconnects it; connect mode stays on. */
function disconnectKeep(c: Connecting): void {
  apply(setConn(chain, chain.modules[c.m].id, c.target, "none"), "disconnected");
}

function providerConn(p: Provider): Conn {
  return p.module === null ? { bus: p.bus ?? p.out, ...(p.late ? { late: true } : {}) } : { module: p.module, out: p.out };
}

function listFor(m: number, t: Target): Provider[] {
  // any output on the left fits any input; the name only decides what *auto* picks, so outputs of
  // the same name are offered first
  const all = candidates(chain, m);
  const want = "slot" in t ? slotName(chain.modules[m].inputs.find((s) => s.name === t.slot) ?? { name: t.slot }, chain.modules[m]) : null;
  const same = want !== null ? all.filter((p) => { const pm = chain.modules.find((x) => x.id === p.module); return pm ? outName(pm, p.out) === want : p.out === want; }) : [];
  return [...same, ...all.filter((p) => !same.includes(p)), ...busCandidates(chain, m)];
}

/** What the live route does, as a line of text (the page shows it as the tooltip of the name column). */
const routeText = (): string => {
  const r = liveRouteOf(chain);
  if (!r) {
    const why = liveRouteProblem(chain);
    return why ? `no live route: ${why}, so nothing moves in this Track (not the Faders, not the controller rows)` : "";
  }
  return "live: every module reads the cables of its inputs in the order of the strip; MIDI out plays the gate, pitch and velocity it is given";
};

/** Add a row using the module’s own action, from the + slot or the module menu. */
function startAdd(mi: number): void {
  const m = chain.modules[mi];
  if (!m) return;
  const rows = MODULE_VIEWS[m.type]?.rows;
  if (!rows) {
    st.message = "only a module with rows (Publish, MIDI out) has rows to add";
    rerender();
    return;
  }
  if (!canAddRow(m)) {
    rerender();
    return;
  }
  rows.add(rowHost, mi, m);
}

function startConnect(m: number, t: Target): void {
  const list = listFor(m, t);
  const cur = resolve(chain, m, nameOf(t), connOf(chain.modules[m], t) ?? "none");
  const at = Math.max(0, list.findIndex((p) => cur && p.module === cur.module && p.out === cur.out));
  // the slot or knob that starts connect mode stays where it is on the screen: the collapsed modules on its left are widened by their outputs, so the Track is scrolled by
  // as much as it moved
  const id = chain.modules[m]?.id;
  const anchor = (): HTMLElement | null => (id === undefined ? null : root.querySelector<HTMLElement>("slot" in t ? `.mod[data-id="${id}"] .sock[data-slot="${t.slot}"]` : "choice" in t ? `.mod[data-id="${id}"] [data-slot="${t.choice}"], .mod[data-id="${id}"] [data-choice="${t.choice}"]` : `.mod[data-id="${id}"] [data-knob="${t.knob}"]`));
  const x0 = anchor()?.getBoundingClientRect().left;
  st.connecting = { m, target: t, list, at };
  st.popup = null;
  rerender();
  keepInPlace(anchor, x0);
  // (when connect mode is over the collapsed modules narrow again: the slot is kept in place then too, `draw`)
  connectAnchor = x0 === undefined ? null : { find: anchor, x: x0 };
}

/** Scroll the Track so that an element is at `x` on the screen again (where it was before the Track changed width). */
function keepInPlace(find: () => HTMLElement | null, x: number | undefined): void {
  const row = root.querySelector<HTMLElement>(".chain");
  const now = find()?.getBoundingClientRect().left;
  if (!row || x === undefined || now === undefined) return;
  row.scrollLeft += now - x;
  st.scroll = row.scrollLeft;
}

function tap(): void {
  const m = chain.modules[st.m];
  if (!m) return;
  const t = items(m)[st.i];
  if (!t) return;
  if ("choice" in t) {
    cycleChoice(st.m, t.choice, 1);
    return;
  }
  if (st.connecting && sameTarget(st.connecting.target, t) && st.connecting.m === st.m) st.connecting = null;
  else startConnect(st.m, t);
  rerender();
}

/**
 * The items of a menu a module view asks for, as the page's: an item closes the menu first and the page is drawn again after the action, also when the action changed nothing that the strip
 * knows (a selection of steps is a view state of the module); an item with children opens them beside it when the mouse is over it, and in place of the menu on a click or a tap (with a way
 * back).
 */
function wrapItems(list: MenuItem[]): PopupItem[] {
  return list.map((it): PopupItem => it.rows
    ? { label: it.label, key: it.key, enabled: true, run: () => undefined, rows: () => wrapItems(it.rows!()) }
    : it.children
    ? {
      label: `${it.label} ▸`, key: it.key, ...(it.series ? { series: true } : {}), enabled: it.enabled !== false, sub: true, children: wrapItems(it.children),
      run: () => pushMenu(it.label.trim(), [{ label: "◂ back", key: "◂ back", enabled: true, run: () => { st.popup = st.popup?.parent ?? null; rerender(); } }, ...wrapItems(it.children!)]),
    }
    : it.sep ? { label: "", key: it.key, ...(it.series ? { series: true } : {}), enabled: false, sep: true, run: () => undefined }
    : { label: it.label, key: it.key, ...(it.series ? { series: true } : {}), enabled: it.enabled !== false, ...(it.colour ? { colour: it.colour } : {}), ...(it.swatches ? { swatches: it.swatches } : {}), ...(it.value !== undefined ? { value: it.value } : {}), ...(it.title ? { title: it.title } : {}), ...(it.input ? { input: { ...it.input, commit: (text: string) => { const wrong = it.input!.commit(text); if (wrong === null && !it.keepOpen) { st.popup = null; rerender(); } return wrong; } } } : {}), run: () => { if (!it.keepOpen) st.popup = null; it.run?.(); rerender(); } });
}

/**
 * The items of the scopes between a widget and its module (a Turing step: `Lane ▸`): each opens its menu in place of this one, with a way back, and that menu ends with the scopes
 * around it (the module, the Track, the Project). Not beside it: its fields could not be used in a menu that opens on hover.
 */
function scopeChain(mi: number, scope: MenuItem[]): PopupItem[] {
  return scope.map((x): PopupItem => ({
    label: x.label, key: x.key, enabled: x.enabled !== false, sub: true, chain: true,
    run: () => pushMenu(x.label.trim(), [{ label: "◂ back", key: "◂ back", enabled: true, run: () => { st.popup = st.popup?.parent ?? null; rerender(); } }, ...wrapItems(x.children ?? []), ...moduleParentItems(mi)]),
  }));
}

function openPopup(m: number, t: Target, scope?: MenuItem[]): void {
  st.connecting = null;
  const mod = chain.modules[m];
  const id = mod.id;
  // the menu is made of groups, a line between two: the names; what the module adds; the value of a knob and its modes; connect, connect to, auto, disconnect; watch values;
  // at the end the module
  const list: PopupItem[] = [];
  const names: PopupItem[] = [];
  const own: PopupItem[] = [];
  const modes: PopupItem[] = [];
  const scenesItems: PopupItem[] = [];
  const conns: PopupItem[] = [];
  const watch: PopupItem[] = [];
  const conn = connOf(mod, t) ?? "none";
  if ("slot" in t) {
    if (!MODULE_VIEWS[mod.type]?.rows?.providerRows) conns.push({ label: "auto", key: "auto", enabled: conn !== "auto", run: () => connectTo(m, t, "auto", "auto") });
    conns.push({ label: "disconnect", key: "disconnect", enabled: conn !== "none", run: () => connectTo(m, t, "none", "disconnected") });
    // a window that stays open and shows what the input gets
    watch.push({ label: "watch values", key: "watch values", enabled: true, run: () => {
      st.popup = null;
      probes.pin(id, t.slot, root.querySelector(`.mod[data-id="${id}"] .sock[data-slot="${t.slot}"]`));
      rerender();
    } });
    // what the module adds for its own rows (rename, remove, the controller a CC row sends ...)
    const rowItems = MODULE_VIEWS[mod.type]?.rows?.menu?.(rowHost, m, mod, t.slot);
    if (rowItems) own.push(...rowItems);
    // a gate button is a push in the scenes: pushed or not in each scene
    const pushSlot = mod.inputs.find((x) => x.name === t.slot && x.button && x.type === "gate");
    if (pushSlot) scenesItems.push(...sceneEntry(mod, "push", pushSlot.name, 1));
    // every input slot can be named (no longer only the modules of pairs), and with a partner output a bus: the input and the output one name. (The rows of a Publish
    // and the CC rows of a MIDI out have names of their own.)
    {
      const s = mod.inputs.find((x) => x.name === t.slot);
      if (s && inputCanScale(mod, s)) {
        const { scale, offset } = s.scaling ?? { scale: 127, offset: 0 };
        modes.push(fieldItem({ key: "input scale", label: "input scale" }, `${scale} ${offset}`, "Enter scale and optional offset (0–127 each). 127 0 passes the signal through.", (text) => {
            const fields = text.trim().split(/\s+/);
            if (fields.length > 2 || fields.some((v) => !/^\d+$/.test(v) || Number(v) > 127)) return "Enter one or two integers from 0 to 127";
            const [gain, bias = 0] = fields.map(Number);
            closeThen(setSlotScaling(chain, id, s.name, gain, bias), `input scale ${gain} ${bias}`);
            return null;
          }));
      }
      const pair = s && !s.keepName ? partnerOutput(mod, s.name) : undefined;
      if (s && !MODULE_VIEWS[mod.type]?.rows?.row && s.cc === undefined && s.publishAs === undefined) {
        const named = (next: Chain, text: string): string | null => {
          if (next === chain && text.trim() !== "" && text.trim() !== slotName(s, mod)) return "that name is taken by another slot of the module";
          st.popup = null;
          apply(next, text.trim() === "" ? "name removed" : `named ${text.trim()}`);
          return null;
        };
        // (typed in the menu itself) The name of the input, and with an output at the same place a switch `bus`: on, the name is the name of both (the module
        // takes it from the left and is it for the right); off, the output has a name of its own: the field `out` under the name, as long as it and in line with it
        const bus = pair !== undefined && busOf(mod, s, pair);
        names.push({ label: "name", key: "name", enabled: true, run: () => undefined, input: { value: slotName(s, mod), max: SLOT_NAME_MAX, hint: bus ? `the name of the input ${s.name} and of the output ${pair} (a bus): the input takes it from the left, the output is it for the right (up to ${SLOT_NAME_MAX} characters); empty: ${slotName({ name: s.name }, mod)}; Enter takes it` : `the name of the input ${s.name}: what auto looks for on the left (up to ${SLOT_NAME_MAX} characters); empty: ${slotName({ name: s.name }, mod)}; Enter takes it`, commit: (text) => named(bus && pair !== undefined ? renameOutput(renameInput(chain, id, s.name, text), id, pair, text) : renameInput(chain, id, s.name, text), text) } });
        if (pair !== undefined) {
          names.push({ label: "bus", key: "bus", value: bus ? "on" : "off", enabled: true, run: () => {
            const from = st.popup?.point;
            apply(setSlotBus(chain, id, s.name, pair, !bus), !bus ? `bus: ${slotName(s, mod)} in and out` : "bus off: the output has a name of its own");
            // the menu stays open, with the field of the output or without it
            openPopup(m, t);
            if (st.popup && from) st.popup.point = from;
            rerender();
          } });
          if (!bus) names.push({ label: "out", key: "out", enabled: true, run: () => undefined, input: { value: outName(mod, pair), max: SLOT_NAME_MAX, hint: `the name of the output ${pair}: what auto inputs on the right find (up to ${SLOT_NAME_MAX} characters); empty: ${pair}; Enter takes it`, commit: (text) => {
            const next = renameOutput(chain, id, pair, text);
            if (next === chain && text.trim() !== "" && text.trim() !== outName(mod, pair)) return "that name is taken by another output of the module";
            st.popup = null;
            apply(next, text.trim() === "" ? "output name removed" : `output named ${text.trim()}`);
            return null;
          } } });
        }
      }
    }
  } else if ("knob" in t) {
    const k = mod.knobs.find((x) => x.id === t.knob)!;
    const math = mod.type === "math" ? mathOperand(chain, m, k) : null;
    const value = valueEntry(m, k);
    if (value) list.push(fieldItem({ key: "value", label: "value" }, value.value, value.hint, value.commit));
    const defaultValue = Math.max(k.min, Math.min(k.max, k.userDefaults?.[0] ?? currentSample(id, k) ?? nextDefault(k, true)));
    const display = (math && mathFieldDisplay(mod, k.id)) ?? knobDisplay(k, hardRange(mod, k.id) ?? [k.min, k.max]);
    list.push({ label: `reset to default (${display?.format(defaultValue) ?? `${defaultValue}${k.unit ? ` ${k.unit}` : ""}`})`, key: "reset to default", enabled: !math?.fixed && k.value !== defaultValue, run: () => closeThen(resetControl(id, k, true), "reset") });
    const saveDefaults = (userDefaults: number[]) => closeThen(setKnobSettings(chain, id, k.id, {
      userDefault: undefined, userDefaults: userDefaults.length ? userDefaults : undefined,
    }), "defaults set");
    const defaults = k.userDefaults ?? (k.userDefault === undefined ? [] : [k.userDefault]);
    const knob = shownKnob(m, k);
    const timeUnit = knob.format === "fraction" ? WHOLE_NOTE_UNITS[knob.unit ?? ""] : undefined;
    const showDefault = (value: number): string => display ? display.edit(value)
      : knob.format === "note" ? noteName(value) : knob.format === "pc" ? PC_NAMES[Math.round(value)] ?? String(value)
      : timeUnit && value > 0 ? fractionText(value, timeUnit) : String(value);
    const readDefault = (token: string): number | null => {
      if (display) return display.parse(token);
      const number = Number(token.replace(",", "."));
      if (knob.format === "note") return parseNote(token) ?? number;
      if (knob.format === "pc") return parsePc(token) ?? number;
      return timeUnit ? parseFraction(token, timeUnit) : number;
    };
    list.push({ label: "set default", key: "set default", enabled: true, run: () => saveDefaults([k.value]) });
    list.push({ label: "defaults", key: "defaults", enabled: true, run: () => undefined, input: {
      value: defaults.map(showDefault).join(" "),
      hint: "Enter default values in order, separated by spaces. Empty clears user defaults.",
      commit: (text) => {
        const values = parseDefaults(text, readDefault);
        if (!values || values.some((v) => v < k.min || v > k.max)) return "Enter values within the control's range, separated by spaces.";
        saveDefaults(values);
        return null;
      },
    } });
    if (mod.type !== "knobs") list.push(...rangeItems(m, mod, k));
    list.push(...presentationItems(m, mod, k));
    if (conn !== "none") modes.push({
      label: `${k.holdOnChange ? "✓ " : ""}cable: S&H on change`, key: "cable: S&H on change", enabled: true,
      run: () => closeThen(setKnobSettings(chain, id, k.id, { holdOnChange: !k.holdOnChange }), "cable mode changed"),
    });
    if (conn !== "none") {
      const pct = Math.round(inputScaleOf(k, true) * 100);
      list.push(fieldItem({ key: "input scale", label: "input scale" }, String(pct), "-100 … 100 %: 0 = off, right of 0 the cable times this, left of 0 a swing around the middle of the cable", (text) => {
        const v = Number(text.trim().replace("%", "").replace(",", "."));
        if (text.trim() === "" || !Number.isFinite(v)) return "a number from -100 to 100";
        st.popup = null;
        apply(setScale(chain, id, k.id, Math.max(-1, Math.min(1, v / 100))), `input scale ${Math.round(Math.max(-100, Math.min(100, v)))}%`);
        return null;
      }));
    }
    // a knob with a list input that is connected: how the knob is used for the voices of the list
    if (listState(m, k) !== null) {
      const cur = listModeOf(k);
      LIST_MODES.forEach((name, i) => modes.push({ label: `${i === cur && (k.list || !k.holdOnChange) ? "✓ " : "   "}${k.list ? "list" : "cable"}: ${name}`, key: "list mode", series: true, enabled: i !== cur || (!k.list && k.holdOnChange === true), run: () => closeThen(setListMode(k.list ? chain : setKnobSettings(chain, id, k.id, { holdOnChange: false }), id, k.id, i), `${k.label}: list ${name}`) }));
    }
    // (a knob that cannot be connected has no cable to take away)
    if (k.connectable !== false) conns.push({ label: "disconnect", key: "disconnect", enabled: conn !== "none", run: () => connectTo(m, t, "none", "disconnected") });
    // what the module adds for its own knobs (the unit of the step of a Turing module); where each stands is the menu order's
    const extra = MODULE_VIEWS[mod.type]?.knobMenu?.(rowHost, m, mod, k.id);
    if (extra) own.push(...extra);
  }
  if ("knob" in t) scenesItems.push(...sceneEntry(mod, "knob", t.knob, mod.knobs.find((x) => x.id === t.knob)?.value ?? 0));
  // a knob that cannot be connected (the module says so) does not offer a cable: it would be refused without a word
  const cannotConnect = "knob" in t && mod.knobs.find((x) => x.id === t.knob)?.connectable === false;
  if (!cannotConnect) {
    conns.unshift({ label: "connect", key: "connect", enabled: true, run: () => startConnect(m, t) }, { label: "connect to ▸", key: "connect to", enabled: true, run: () => openConnectMenu(m, t) });
  }
  st.connecting = null;
  // lock by hand: a knob, and a slot drawn as a button
  const guard: PopupItem[] = "knob" in t ? [frozenItem(m, "knob", t.knob)] : "choice" in t ? [frozenItem(m, "choice", t.choice)] : mod.inputs.some((x) => x.name === t.slot && x.button) ? [frozenItem(m, "slot", t.slot)] : [];
  // one list: its order and its lines are the menu order's (src/ui/menuorder.ts)
  const items = [...names, ...list, ...modes, ...guard, ...own, ...scenesItems, ...conns, ...watch];
  // the scopes between the widget and the module (a Sequence's master: its lane), before the module
  const scopeItems: PopupItem[] = scope ? scopeChain(m, scope) : [];
  st.popup = { m, target: t, items: [...items, ...scopeItems, ...moduleParentItems(m)], at: 0, title: nameOf(t) };
  rerender();
}

/** Open `items` as a submenu of the popup that is open now (it stays the parent: the left arrow comes back). */
function pushMenu(title: string, items: PopupItem[]): void {
  const p = st.popup;
  if (!p) return;
  st.popup = { m: p.m, target: p.target, anchor: p.anchor, anchorPage: p.anchorPage, items, at: 0, title, parent: p, ...(p.moduleMenu ? { moduleMenu: true } : {}) };
  rerender();
}

/**
 * "Connect to": the modules that have something to offer, each opening a submenu of its outputs,
 * then a separator and "Published" with the slots other Tracks publish. (A big chain may need more
 * levels or grouping later.)
 */
function openConnectMenu(m: number, t: Target): void {
  const cur = resolve(chain, m, nameOf(t), connOf(chain.modules[m], t) ?? "none");
  const same = (p: Provider) => !!cur && p.module === cur.module && p.out === cur.out && p.bus === cur.bus;
  const pick = (p: Provider, label: string): PopupItem => ({ label: `${same(p) ? "✓ " : "   "}${label}${p.late ? " (late!)" : ""}`, key: "provider", series: true, late: p.late, enabled: true, run: () => connectTo(m, t, providerConn(p), `connected to ${describe(chain, p)}`) });
  const list = listFor(m, t);
  const items: PopupItem[] = [];
  const order: string[] = [];
  for (const p of list) if (p.module !== null && !order.includes(p.module)) order.push(p.module);
  for (const id of order) {
    const title = chain.modules.find((x) => x.id === id)?.title ?? id;
    const outs = list.filter((p) => p.module === id);
    items.push({ label: `${title} ▸`, key: "provider module", series: true, enabled: true, sub: true, run: () => pushMenu(`connect ${nameOf(t)} › ${title}`, outs.map((p) => pick(p, p.out))) });
  }
  const buses = list.filter((p) => p.module === null);
  const controls = buses.filter((p) => p.out.startsWith("control."));
  const published = buses.filter((p) => !p.out.startsWith("control."));
  // the slot of a Sequencer row takes sequences only: no buses at all
  if (controls.length) {
    items.push({ label: "Control track ▸", key: "Control track", enabled: true, sub: true, run: () => pushMenu(`connect ${nameOf(t)} › Control track`, controls.map((p) => pick(p, p.out.replace("control.", "")))) });
  }
  if (published.length) {
    items.push({ label: "Published ▸", key: "Published", enabled: true, sub: true, run: () => pushMenu(`connect ${nameOf(t)} › Published`, published.map((p) => pick(p, p.out))) });
  }
  if (items.length === 0) items.push({ label: "(nothing to connect to)", key: "nothing to connect to", enabled: false, run: () => {} });
  const parent = st.popup ?? undefined;
  st.popup = { m, target: t, anchor: parent?.anchor, items, at: 0, title: `connect ${nameOf(t)}`, parent };
  rerender();
}

function closeThen(next: Chain, message: string): void {
  st.popup = null;
  apply(next, message);
}

/** Type the property of a connection: a controller number, or a pitch (a note name or a number; empty = any pitch). */
/** A small popup with an entry field at a slot or a knob (no browser dialog: it works on a touch screen, and the keyboard comes up). */
/**
 * The limits the module gives a knob: its range as the module makes it, or as a choice of the module says (the time in 1/16 or 1/32 notes). Null: the knob is not one the module
 * makes by its kind (the knobs of a Knobs module have ranges of their own).
 */
function hardRange(m: Module, knobId: string): [number, number] | null {
  if (m.type === "knobs") return [0, m.knobs.find((k) => k.id === knobId)?.bits14 ? 16383 : 127];
  const kind = MODULE_KINDS.find((x) => x.type === m.type);
  const t = kind?.make(m.id, m.hue).knobs.find((x) => x.id === knobId);
  if (!t) return m.type === "mix" && /^(level|pan) \d+$/.test(knobId) ? [0, 127] : null;
  const k = withChoiceRanges([{ ...t, userRange: undefined }], m.choices)[0];
  return [k.min, k.max];
}

/** Edit the knob’s underlying output limits, independently of its display format. */
function rangeItems(mi: number, m: Module, k: Knob): PopupItem[] {
  const hard = hardRange(m, k.id);
  if (!hard) return [];
  const parse = (t: string): number => k.format === "note" ? parseNote(t) ?? Number(t) : Number(t.replace(",", "."));
  const items: PopupItem[] = [fieldItem({ key: "range", label: "range" }, `${k.min} ${k.max}`, `the lowest and highest raw output values, inside ${hard[0]} to ${hard[1]} (what is outside is cut off), e.g. ${hard[0]} ${Math.round(hard[0] + (hard[1] - hard[0]) / 4)}`, (text) => {
      if (!text.trim()) {
        st.popup = null;
        apply(setUserRange(chain, m.id, k.id, null, hard), `${k.label}: full range`);
        return null;
      }
      const parts = text.trim().split(/\s+to\s+|\s+|;/).filter((x) => x !== "");
      const nums = parts.map(parse);
      if (nums.length !== 2 || nums.some((n) => !Number.isFinite(n)) || nums[0] === nums[1]) return "two different numbers: the lowest and the highest";
      const next = setUserRange(chain, m.id, k.id, [nums[0], nums[1]], hard);
      const nk = next.modules.find((x) => x.id === m.id)?.knobs.find((x) => x.id === k.id);
      st.popup = null;
      apply(next, nk ? `${k.label}: ${nk.min} to ${nk.max}` : "");
      return null;
    })];
  if (k.userRange) items.push({ label: `full range (${hard[0]} to ${hard[1]})`, key: "full range", enabled: true, run: () => closeThen(setUserRange(chain, m.id, k.id, null, hard), `${k.label}: full range`) });
  return items;
}

function presentationItems(mi: number, m: Module, k: Knob): PopupItem[] {
  const target = { knob: k.id };
  const save = (settings: Parameters<typeof setKnobSettings>[3]): null => {
    st.popup = null;
    apply(setKnobSettings(chain, m.id, k.id, settings));
    return null;
  };
  return [
    fieldItem({ key: "display range", label: "display range" }, k.displayRange?.join(" ") ?? "", "Two displayed endpoints. Empty restores the normal display.", (text) => {
      if (!text.trim()) return save({ displayRange: undefined, displayUnit: undefined });
      const values = text.trim().split(/\s+/).map(Number);
      if (values.length !== 2 || values.some((v) => !Number.isFinite(v)) || values[0] === values[1]) return "Enter two different numbers";
      return save({ displayRange: [values[0], values[1]] });
    }),
    ...(k.snap || canSnap(k, typeof k.conn !== "string") ? [{ label: "snap", key: "snap", value: k.snap ? "on" : "off", title: "the knob stands on and delivers only the numbers it shows", enabled: true, run: () => { save({ snap: k.snap ? undefined : true }); } }] : []),
    fieldItem({ key: "display unit", label: "display unit" }, k.displayUnit ?? "", "For example %, dB or ms", (text) => save({ displayUnit: text.trim() || undefined })),
    { label: "render as ▸", key: "render as", value: k.style, enabled: !k.button, run: () => {
      st.popup = { m: mi, target, at: 0, title: "Render as", items: [
        { label: "module default", key: "module default", enabled: k.style !== undefined, run: () => save({ style: undefined }) },
        ...KNOB_STYLES.map((style) => ({ label: style, key: "option", series: true, enabled: k.style !== style, run: () => save({ style }) })),
      ] };
      rerender();
    } },
  ];
}

function openEntry(mi: number, target: Target, title: string, value: string, hint: string, numeric: boolean, commit: (text: string) => string | null, learn?: NonNullable<Popup["entry"]>["learn"]): void {
  st.connecting = null;
  st.m = mi;
  st.popup = { m: mi, target, items: [], at: 0, title, entry: { value, hint, numeric, commit, learn } };
  rerender();
}

/** What the value of a knob is typed as (the field at the top of its menu, the entry window of a key press): its text, a hint, and what Enter does. None for a fixed operand. */
function valueEntry(m: number, k0: Knob): { value: string; hint: string; numeric: boolean; commit: (text: string) => string | null } | null {
  const k = shownKnob(m, k0);
  const module = chain.modules[m];
  const math = module.type === "math" ? mathOperand(chain, m, k) : null;
  if (math?.fixed) return null;
  const display = (math && mathFieldDisplay(module, k.id)) ?? knobDisplay(k, hardRange(module, k.id) ?? [k.min, k.max]);
  if (display) {
    return { value: display.edit(k.value), hint: `${display.format(k.min)} … ${display.format(k.max)}`, numeric: false, commit: (text) => {
      const value = display.parse(text);
      if (value === null) return "Enter a number";
      st.popup = null;
      apply(setKnob(chain, chain.modules[m].id, k.id, value));
      return null;
    } };
  }
  const note = k.format === "note";
  // a pitch class (the root of Progress): typed as its name (E, f, Bb) or a number 0 .. 11
  const pc = k.format === "pc";
  // a time in 128ths of a whole note is shown and typed as a fraction (1/4); a plain number is a number of 128ths
  const per = k.format === "fraction" ? WHOLE_NOTE_UNITS[k.unit ?? ""] : undefined;
  const frac = per !== undefined;
  const text0 = note ? noteName(k.value) : pc ? PC_NAMES[((Math.round(k.value) % 12) + 12) % 12] : frac ? timeText(k.value, k.unit ?? "") : String(k.value);
  const hint = note ? "a note name (C3) or a number from 0 to 127" : pc ? "a note name (C, F#, Eb) or a number from 0 to 11" : frac ? `a fraction of a whole note (1/4) or a number of 1/${per} notes, ${k.min} … ${k.max}` : `${k.min} … ${k.max}${k.unit ? ` ${k.unit}` : ""}`;
  return { value: text0, hint, numeric: !note && !frac && !pc, commit: (text) => {
    const raw = text.trim().replace(/\s*%$/, "");
    if (pc) {
      const v = parsePc(raw) ?? (/^\d+$/.test(raw) && Number(raw) <= 11 ? Number(raw) : null);
      if (v === null) return "a note name (C, F#, Eb) or a number from 0 to 11";
      st.popup = null;
      apply(setKnob(chain, chain.modules[m].id, k.id, v), `${k.label} ${PC_NAMES[v]}`);
      return null;
    }
    const v = note ? parseNote(raw) ?? Number(raw) : frac ? parseFraction(raw, per) ?? Number.NaN : Number(raw.replace(",", "."));
    if (raw === "" || !Number.isFinite(v)) return note ? "a note name like C3, or a number" : `a number from ${k.min} to ${k.max}`;
    st.popup = null;
    apply(setKnob(chain, chain.modules[m].id, k.id, v));
    return null;
  } };
}

/** The entry window of a knob's value (a key press on the knob; its menu has the field). */
function enterValue(m: number, k: Knob): void {
  const e = valueEntry(m, k);
  if (e) openEntry(m, { knob: k.id }, shownKnob(m, k).label, e.value, e.hint, e.numeric, e.commit);
}

/** Step to the next or previous option of a choice (wrapping). */
function cycleChoice(mi: number, id: string, d: number): void {
  const m = chain.modules[mi];
  const ch = m.choices?.find((x) => x.id === id);
  if (!ch) return;
  const n = ch.options.length;
  // a choice may say where a click goes (the time of the function generator: synced and ms, the slow setting stays)
  const v = ch.cycle && d > 0 ? (ch.cycle[ch.value] ?? 0) : (ch.value + d + n) % n;
  apply(setChoice(chain, m.id, id, v), `${ch.label}: ${ch.options[v]}`);
}

/** The options of a choice as a popup list. */
/** The entry `scenes ▸` of the menu of a knob or a choice: the page's items (store, remove, new) in a submenu. */
function sceneEntry(m: Module, kind: "knob" | "choice" | "push", id: string, current: number): PopupItem[] {
  const items = opts.scenes?.items(m.id, kind, id, current);
  if (!items) return [];
  return [{
    label: "scenes ▸", key: "scenes", enabled: true,
    run: () => pushMenu("scenes", [
      { label: "◂ back", key: "◂ back", enabled: true, run: () => { st.popup = st.popup?.parent ?? null; rerender(); } },
      ...items.map((it): PopupItem => ({ label: it.label, key: it.key, ...(it.series ? { series: true } : {}), enabled: it.enabled !== false, ...(it.value !== undefined ? { value: it.value } : {}), run: () => { st.popup = null; it.run(); rerender(); } })),
    ]),
  }];
}

/** A button that takes a cable: connect, connect to, disconnect (a group of their own), and while it is connected its modes, locked and offset. */
function choiceCableItems(mi: number, ch: Choice): PopupItem[] {
  if (!ch.connectable) return [];
  const t = { choice: ch.id };
  const id = chain.modules[mi].id;
  const on = !!ch.conn && typeof ch.conn !== "string" && resolve(chain, mi, ch.id, ch.conn) !== null;
  const mode = ch.listMode ?? 1;
  const modes: PopupItem[] = on ? [0, 1].map((md) => ({ label: `${md === mode ? "✓ " : "   "}cable: ${LIST_MODES[md]}`, key: "list mode", series: true, enabled: md !== mode, run: () => { st.popup = null; apply(setChoiceMode(chain, id, ch.id, md), `${ch.label}: cable ${LIST_MODES[md]}`); } })) : [];
  return [
    ...modes,
    { label: "connect", key: "connect", enabled: true, run: () => startConnect(mi, t) },
    { label: "connect to ▸", key: "connect to", enabled: true, run: () => openConnectMenu(mi, t) },
    { label: "disconnect", key: "disconnect", enabled: on, run: () => connectTo(mi, t, "none", "disconnected") },
  ];
}

/** the device menu's item that makes a remote device */
function remoteItem(moduleId: string, choice: string): PopupItem[] {
  const it = choice === "device" ? opts.remoteDeviceItem?.(moduleId) : null;
  return it ? [it] : [];
}

function openChoicePopup(mi: number, id: string): void {
  const m = chain.modules[mi];
  const ch = m.choices?.find((x) => x.id === id);
  if (!ch) return;
  st.connecting = null;
  st.popup = {
    m: mi,
    target: { slot: "" },
    anchor: `.w-cell.choice[data-choice="${id}"]`,
    title: ch.label,
    // the options are one group (a line only between the groups of a menu), then the scenes, then the way up
    at: Math.max(0, ch.value),
    items: [...ch.options.map((o, i) => ({ label: `${i === ch.value ? "✓ " : "   "}${ch.optionSlots?.[i] ? optionText(mi, ch, i) : o}`, key: "option", series: true, enabled: i === ch.value || optionLive(mi, ch, i), run: () => { st.popup = null; apply(setChoice(chain, m.id, id, i), `${ch.label}: ${o}`); } })), ...remoteItem(m.id, id), { label: "", key: "---", enabled: false, sep: true, run: () => {} }, frozenItem(mi, "choice", id), { label: "", key: "---", enabled: false, sep: true, run: () => {} }, ...choiceCableItems(mi, ch), ...sceneEntry(m, "choice", id, ch.value), ...moduleParentItems(mi)],
  };
  rerender();
}


/** Move the selected module by one place (Ctrl+Left and Ctrl+Right; with a mouse, drag the header). */
/** The picker: every kind of module, in the order of the alphabet (to find one fast), each adds one at position `at`. */
function kindItems(at: number): PopupItem[] {
  return MODULE_KINDS.filter((k) => (!k.single || !chain.modules.some((m) => m.type === k.type))).sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" })).map((k) => ({
    label: `${k.title}   · ${k.note}`, key: "module kind", series: true,
    enabled: true,
    run: () => {
      const before = new Set(chain.modules.map((m) => m.id));
      const next = addModule(chain, k.type, at);
      const index = next.modules.findIndex((m) => !before.has(m.id));
      st.popup = null;
      st.connecting = null;
      if (index >= 0) {
        st.m = index;
        st.i = 0;
      }
      const added = index >= 0 ? next.modules[index] : undefined;
      // (module templates: the page adds it, as the template of its kind when there is one)
      if (added && opts.presets?.add) {
        rerender();
        opts.presets.add(next, added.id, k.title);
      } else apply(next, `added ${k.title}`);
    },
  }));
}

/** The + frame (and the module menu's add before / after): pick a module to add at `at`. */
function openAddMenu(at: number, page = false): void {
  st.connecting = null;
  st.popup = { m: Math.max(0, Math.min(st.m, chain.modules.length - 1)), target: { slot: "" }, anchor: ".mhead", anchorPage: page ? ".addmod" : undefined, items: kindItems(at), at: 0, title: "add a module" };
  rerender();
}

/**
 * The menu of the strip itself (right mouse button on an empty place of the Track, also when it has no modules at all): paste the modules that
 * were copied, add a module, select. It is the place for what belongs to the whole Track.
 */
/** Is an input and the output at its place one bus? What the switch says, else whether they have the same name. */
function busOf(m: Module, s: InSlot, pair: string): boolean {
  return s.bus ?? slotName(s, m) === outName(m, pair);
}

/** Switch the bus of an input and its output: on, the output takes the name of the input (when no other output has it); the switch is kept with the input. */
function setSlotBus(c: Chain, id: string, slot: string, pair: string, on: boolean): Chain {
  let next = mapModule(c, id, (x) => ({ ...x, inputs: x.inputs.map((y) => (y.name === slot ? { ...y, bus: on } : y)) }));
  if (on) {
    const s = next.modules.find((x) => x.id === id)?.inputs.find((y) => y.name === slot);
    if (s) next = renameOutput(next, id, pair, slotName(s, next.modules.find((x) => x.id === id)));
  }
  return next;
}

/**
 * The last lines of a menu: the menus of the wider scopes, here or in the page. A widget or a display: `Module: <name> ▸` (the module menu in place of this one, with a way back);
 * the module menu: `Track: <name> ▸` (the menu of the Track, the page's, at the same place).
 */
function moduleParentItems(mi: number): PopupItem[] {
  const mod = chain.modules[mi];
  if (!mod) return [];
  // every scope around it, up to the Project (was the next two): the module, its Track, the Project
  return [{ label: `Module: ${shownName(mod)}`, key: "module", enabled: true, sub: true, chain: true, run: () => openModuleMenu(mi, st.popup ?? undefined) }, ...trackItem(), ...projectItem()];
}
/** The way up from the module menu: its Track and the Project (the next two scopes). */
function trackParentItems(): PopupItem[] {
  return [...trackItem(), ...projectItem()];
}
/** A wider menu of the page, opened where this one is (it closes). */
const openOutside = (open: ((x: number, y: number) => void) | undefined) => (): void => {
  const p = st.popup;
  const r = root.getBoundingClientRect();
  const at = p?.point ?? { x: r.left + 20, y: r.top + 20 };
  st.popup = null;
  rerender();
  open?.(at.x, at.y);
};
function trackItem(): PopupItem[] {
  return opts.trackMenu ? [{ label: `Track: ${chain.track}`, key: "track", enabled: true, sub: true, chain: true, run: openOutside(opts.trackMenu) }] : [];
}
function projectItem(): PopupItem[] {
  return opts.projectMenu ? [{ label: "Project", key: "project", enabled: true, sub: true, chain: true, run: openOutside(opts.projectMenu) }] : [];
}

/** What the strip gives the menu of the Track: paste at the end, add a module (a submenu of the kinds), select all, unselect all. */
function stripItems(): PopupItem[] {
  const clip = getClipboard();
  const end = chain.modules.length;
  return [
    { label: "paste at the end", key: "paste at the end", value: clip ? countText(clip.modules.length) : "nothing copied", enabled: !!clip, run: () => void pasteClipboard(end) },
    { label: "add a module", key: "add a module", enabled: true, sub: true, children: kindItems(end), run: () => undefined },
    { label: "select all modules", key: "select all modules", enabled: chain.modules.some((x) => !st.sel.has(x.id)), run: () => { st.sel = new Set(chain.modules.map((x) => x.id)); rerender(); } },
    { label: "unselect all", key: "unselect all", enabled: st.sel.size > 0, run: () => { st.sel.clear(); rerender(); } },
  ];
}

/** The menu of the Track at a place: the page's (one menu for the name column and the empty strip), else the strip's own. */
function openStripMenu(x?: number, y?: number): void {
  st.connecting = null;
  if (opts.trackMenu) {
    const r = root.getBoundingClientRect();
    st.popup = null;
    rerender();
    opts.trackMenu(x ?? r.left + 20, y ?? r.top + 20);
    return;
  }
  const clip = getClipboard();
  const end = chain.modules.length;
  const go = (run: () => void) => () => {
    st.popup = null;
    run();
  };
  const list: PopupItem[] = [
    { label: "paste at the end", key: "paste at the end", value: clip ? countText(clip.modules.length) : "nothing copied", enabled: !!clip, run: go(() => void pasteClipboard(end)) },
    { label: "add a module ▸", key: "add a module", enabled: true, sub: true, run: () => pushMenu("add a module", kindItems(end)) },
    { label: "select all modules", key: "select all modules", enabled: chain.modules.some((x) => !st.sel.has(x.id)), run: go(() => { st.sel = new Set(chain.modules.map((x) => x.id)); rerender(); }) },
    { label: "unselect all", key: "unselect all", enabled: st.sel.size > 0, run: go(() => { st.sel.clear(); rerender(); }) },
  ];
  st.popup = { m: Math.max(0, Math.min(st.m, end - 1)), target: { slot: "" }, anchor: ".mhead", anchorPage: ".addmod", items: list, at: 0, title: "Track" };
  rerender();
}

/** Select a module or take it out of the selection. */
function toggleSelected(id: string | undefined): void {
  if (!id) return;
  if (st.sel.has(id)) st.sel.delete(id);
  else st.sel.add(id);
  rerender();
}

/** What a copy or a cut takes: the selected modules, or the module with the cursor when nothing is selected. */
function targets(): string[] {
  const ids = chain.modules.filter((m) => st.sel.has(m.id)).map((m) => m.id);
  return ids.length > 0 ? ids : chain.modules[st.m] ? [chain.modules[st.m].id] : [];
}

const countText = (n: number): string => (n === 1 ? "1 module" : `${n} modules`);

/**
 * Put a clip on the clipboard, and what the engine keeps of its modules on the clip once the engine says (the lanes of a Sequencer, Turing or Sequence, a Mix's bank,
 * a Fader's level, an S&H's value). The engine answers in the order of the messages, so a cut that takes the modules out right after still gets what they kept.
 */
function toClipboard(clip: ModuleClip): void {
  setClipboard(clip);
  const asked = opts.moduleState?.(clip.modules.map((m) => m.id));
  if (!asked) return;
  // (at once from the engine in the page; from one elsewhere when it answers, and a newer copy wins)
  const put = (saves: Record<string, unknown>): void => {
    if (Object.keys(saves).length > 0 && getClipboard() === clip) setClipboard({ ...clip, modules: withSaves(clip.modules, saves) });
  };
  if (asked instanceof Promise) void asked.then(put, () => undefined);
  else put(asked);
}

/** Copy the selected modules (with the connections between them) to the clipboard of the page. */
function copySelection(ids = targets()): boolean {
  const clip = copyModules(chain, ids);
  if (!clip) {
    apply(chain, "nothing to copy");
    return false;
  }
  toClipboard(clip);
  apply(chain, `${countText(clip.modules.length)} copied`);
  return true;
}

/** Cut: copy, then take the modules out of the strip (what was connected to them is disconnected). */
function cutSelection(ids = targets()): boolean {
  const clip = copyModules(chain, ids, true);
  if (!clip) return copySelection(ids);
  toClipboard(clip);
  st.sel.clear();
  apply(removeModules(chain, clip.modules.map((m) => m.id)), `${countText(clip.modules.length)} cut`);
  return true;
}

/** Paste the clipboard after the module with the cursor (or at the place given); the pasted modules are the selection afterwards. */
function pasteClipboard(at = st.m + 1): boolean {
  const clip = getClipboard();
  if (!clip) {
    apply(chain, "the clipboard is empty");
    return false;
  }
  const r = pasteModules(chain, clip, at, opts.publishedSources?.() ?? []);
  if (r.ids.length === 0) {
    apply(chain, "nothing could be pasted here");
    return false;
  }
  // the cursor goes to the first pasted module; nothing stays selected (the pasted modules are not, and the copied ones are let go of by the page)
  st.sel.clear();
  st.m = r.chain.modules.findIndex((m) => m.id === r.ids[0]);
  apply(r.chain, `${countText(r.ids.length)} pasted`);
  if (Object.keys(r.saves).length > 0) opts.restoreState?.(r.saves);
  opts.pasted?.();
  return true;
}

/** The menu of a module (right mouse button on its header or an empty place, or the Menu key): add before or after, move, remove. */
function openModuleMenu(mi: number, from?: Popup, point?: { x: number; y: number }): void {
  const m = chain.modules[mi];
  if (!m) return;
  st.m = mi;
  st.connecting = null;
  const [lo, hi] = moveLimits(chain, mi);
  const go = (run: () => void) => () => {
    st.popup = null;
    run();
  };
  // the menu of a module always has the same order: the module's own settings; its name and look; presets; selection and clipboard; its place; remove. (A module's own items end with a line of
  // their own.) Whatever a widget's menu offers of the module is here too
  const rowLabel = MODULE_VIEWS[m.type]?.rows?.addMenuLabel;
  const currentModule = (): Module | undefined => chain.modules.find((mod) => mod.id === m.id && mod.type === m.type);
  const rowItem: PopupItem[] = rowLabel && canAddRow(m) ? [{
    key: "add row",
    get label() { return typeof rowLabel === "function" ? rowLabel(currentModule() ?? m) : rowLabel; },
    get enabled() { const current = currentModule(); return !!current && canAddRow(current); },
    run: go(() => {
      const current = currentModule();
      if (current) startAdd(chain.modules.indexOf(current));
      else rerender();
    }),
  }] : [];
  const list: PopupItem[] = [
    ...(MODULE_VIEWS[m.type]?.moduleMenu?.(rowHost, mi, m) ?? []),
    ...rowItem,
    // the module's own settings are a group of their own (a module that did not end them with a line got none; two lines in a row are one)
    // its name and look: a label of its own, the names of its outputs, its colour, its id
    // a label of its own for any module: the header shows `label [title]`
    // (typed in the menu itself)
    { label: "name", key: "name", enabled: true, run: () => undefined, input: { value: m.label ?? "", max: LABEL_MAX, hint: `shown as name [${m.title}] in the header and when collapsed; up to ${LABEL_MAX} characters, empty: just ${m.title}; Enter takes it`, commit: (text) => {
      st.popup = null;
      apply(setLabel(chain, m.id, text), text.trim() === "" ? "name removed" : "name");
      return null;
    } } },
    ...(m.inputs.some((s) => !s.button) || hasRows(m) ? [{
      label: "hide input slots", key: "hide input slots", value: m.hideIns ? "on" : "off", enabled: true,
      run: go(() => apply(setHideIns(chain, m.id, !m.hideIns), m.hideIns ? "input slots shown" : "input slots hidden")),
    }] : []),
    // its output slots as a column of their own at the right, each with its menu
    ...(m.outputs.some((o) => !isRowName(o)) ? [{ label: "show output slots", key: "show output slots", value: m.showOuts ? "on" : "off", enabled: true, run: go(() => apply(setShowOuts(chain, m.id, !m.showOuts), m.showOuts ? "output slots hidden" : "output slots shown")) }] : []),
    // a module whose slots can be named: the names of its outputs (they only show while connecting)
    ...(MODULE_KINDS.find((k) => k.type === m.type)?.renameSlots ? m.outputs.map((o) => ({ label: `output ${o}`, key: "output n", series: true, enabled: true, run: () => undefined, input: { value: outName(m, o) === o ? "" : outName(m, o), max: SLOT_NAME_MAX, hint: `the name of the output ${o}: what auto inputs on the right find (up to ${SLOT_NAME_MAX} characters); empty: ${o}; Enter takes it`, commit: (text: string) => {
      const next = renameOutput(chain, m.id, o, text);
      if (next === chain && text.trim() !== "" && text.trim() !== outName(m, o)) return "that name is taken by another output of the module";
      st.popup = null;
      apply(next, text.trim() === "" ? "output name removed" : `output named ${text.trim()}`);
      return null;
    } } })) : []),
    { label: "colour", key: "colour", enabled: false, run: () => {}, swatches: { current: m.hue, pick: (hue) => go(() => apply(setModuleHue(chain, m.id, hue), "colour"))() } },
    ...((): PopupItem[] => {
      const idKnob = m.knobs.find((k) => k.id === "id");
      const e = idKnob ? valueEntry(mi, idKnob) : null;
      return e ? [fieldItem({ key: "salt", label: "salt" }, e.value, e.hint, e.commit)] : [];
    })(),
    // what its inputs and knobs are connected to, each with what can be done (disconnect)
    connectionsItem(mi),
    ...(opts.presets
      ? [
          { label: "save preset…", key: "save preset…", enabled: true, run: () => { st.popup = null; rerender(); opts.presets!.save(m.id); } },
          { label: "load preset…", key: "load preset…", enabled: true, run: () => { st.popup = null; rerender(); opts.presets!.load(m.id); } },
          { label: "initialize", key: "initialize", enabled: true, run: () => { st.popup = null; rerender(); opts.presets!.initialize(m.id); } },
          ...(opts.presets.saveTemplate ? [{ label: "save as template", key: "save as template", enabled: true, run: () => { st.popup = null; rerender(); opts.presets!.saveTemplate!(m.id); } }] : []),
          ...(opts.presets.removeTemplate && opts.presets.hasTemplate?.(m.type) ? [{ label: "remove template", key: "remove template", enabled: true, run: () => { st.popup = null; rerender(); opts.presets!.removeTemplate!(m.id); } }] : []),
        ]
      : []),
    // selecting, copying and moving modules (also with Ctrl+C, Ctrl+X, Ctrl+V; Ctrl or Shift and a click on a header select)
    { label: st.sel.has(m.id) ? "unselect this module" : "select this module", key: "select this module", enabled: true, run: go(() => toggleSelected(m.id)) },
    { label: "select all modules", key: "select all modules", enabled: chain.modules.some((x) => !st.sel.has(x.id)), run: go(() => { st.sel = new Set(chain.modules.map((x) => x.id)); rerender(); }) },
    { label: "unselect all", key: "unselect all", enabled: st.sel.size > 0, run: go(() => { st.sel.clear(); rerender(); }) },
    ...(() => {
      // what a copy takes: the selection if this module is in it, else this module alone
      const ids = st.sel.has(m.id) ? chain.modules.filter((x) => st.sel.has(x.id)).map((x) => x.id) : [m.id];
      const clip = getClipboard();
      return [
        { label: "copy", key: "copy", value: countText(ids.length), enabled: true, run: go(() => void copySelection(ids)) },
        { label: "cut", key: "cut", value: countText(ids.length), enabled: true, run: go(() => void cutSelection(ids)) },
        { label: "paste after this module", key: "paste after this module", value: clip ? countText(clip.modules.length) : "nothing copied", enabled: !!clip, run: go(() => void pasteClipboard(mi + 1)) },
        // a Track file of the selection: it is imported like any Track file (into this Track, or as a new Track)
        ...(opts.exportModules ? [{ label: "export selection…", key: "export selection…", value: countText(ids.length), enabled: true, run: go(() => { rerender(); opts.exportModules!(ids); }) }] : []),
        // the modules of a Track file (an exported Track or selection) go in here, beside this module
        ...(opts.importModules ? [
          { label: "import before this module…", key: "import before this module…", enabled: true, run: go(() => { rerender(); opts.importModules!(mi); }) },
          { label: "import after this module…", key: "import after this module…", enabled: true, run: go(() => { rerender(); opts.importModules!(mi + 1); }) },
        ] : []),
      ];
    })(),
    { label: "add a module before ▸", key: "add a module before", enabled: true, sub: true, run: () => pushMenu("add a module before", kindItems(mi)) },
    { label: "add a module after ▸", key: "add a module after", enabled: true, sub: true, run: () => pushMenu("add a module after", kindItems(mi + 1)) },
    { label: "move left", key: "move left", enabled: mi > lo, run: go(() => shiftModule(-1)) },
    { label: "move right", key: "move right", enabled: mi < hi, run: go(() => shiftModule(1)) },
    { label: m.collapsed ? "expand this module" : "collapse this module", key: "collapse this module", enabled: true, run: go(() => apply(setCollapsed(chain, m.id, !m.collapsed))) },
    { label: chain.modules.every((x) => x.collapsed) ? "expand all modules" : "collapse all modules", key: "collapse all modules", enabled: true, run: go(() => apply(setAllCollapsed(chain, !chain.modules.every((x) => x.collapsed)))) },
    { label: "remove this module", key: "remove this module", enabled: true, run: go(() => removeCurrent()) },
  ];
  // opened from the menu of a widget (its last line): a way back to it; at the end the menu of the Track
  const back: PopupItem[] = from ? [{ label: "◂ back", key: "◂ back", enabled: true, run: () => { st.popup = from; rerender(); } }] : [];
  st.popup = { m: mi, target: { slot: "" }, anchor: ".mhead", items: [...back, ...list, ...trackParentItems()], at: 0, title: shownName(m), moduleMenu: true, ...(from ? { parent: from, ...(from.point ? { point: from.point } : {}) } : {}), ...(point ? { point } : {}) };
  rerender();
}


function removeCurrent(): void {
  const m = chain.modules[st.m];
  if (!m) return;
  st.connecting = null;
  st.popup = null;
  const next = removeModule(chain, m.id);
  st.m = Math.max(0, Math.min(st.m, next.modules.length - 1));
  st.i = 0;
  apply(next, `removed ${m.title}`);
}

function shiftModule(d: number): void {
  const to = st.m + d;
  st.connecting = null;
  const next = moveModule(chain, st.m, to);
  if (next === chain) {
    rerender();
    return;
  }
  const [lo, hi] = moveLimits(chain, st.m);
  const title = chain.modules[st.m]?.title ?? "";
  st.m = Math.max(lo, Math.min(hi, to));
  apply(next, `moved ${title}`);
}

// a press anywhere outside the menu closes it (and all its submenus); the press itself goes on to whatever it hit
const closePopup = (ev: PointerEvent): void => {
  const t = ev.target as Element | null;
  if (st.popup && !t?.closest(".popup")) {
    // what was typed into a field of the menu and not taken with Enter is taken now; each takes what it is, a name that is refused is dropped
    commitDrafts();
    st.popup = null;
    // a press on a module header starts a click or a drag of that header (a move, a selection): the strip is not drawn again under it, the menu is only taken away (the header redraws when it is done)
    if (t?.closest(".mhead") && root.contains(t)) {
      for (const el of root.querySelectorAll(".popup")) el.remove();
      return;
    }
    dismissPopup();
  }
};
document.addEventListener("pointerdown", closePopup, true);

// --- drawing ----------------------------------------------------------------------------------------

/** A knob or a choice carries its key in the scenes (Track, module, kind, id): the page draws a frame round it while it is in a scene (`refreshSceneFrames` in app.ts). Every widget that has a key can be in a scene. */
function sceneKey<T extends HTMLElement>(el: T, mi: number, kind: "knob" | "choice", id: string): T {
  const m = chain.modules[mi];
  if (m) el.dataset.skey = widgetKey(opts.trackId(), m.id, kind, id);
  return m ? frozenEl(el, m, kind, id) : el;
}

/** A widget locked by hand: the class that makes the Track take its presses (see `chainEl`), and the tooltip says so. Hovers stay what they are. */
function frozenEl<T extends HTMLElement>(el: T, m: Module, kind: "knob" | "choice" | "slot", id: string): T {
  if (!isFrozen(m, kind, id)) return el;
  el.classList.add("frozen");
  el.title = `${el.title ? `${el.title}\n` : ""}locked: a drag scrolls the Track; the right mouse button unlocks it`;
  return el;
}

/** The item of a menu that locks a widget by hand or unlocks it. */
function frozenItem(mi: number, kind: "knob" | "choice" | "slot", id: string): PopupItem {
  const m = chain.modules[mi];
  const on = isFrozen(m, kind, id);
  return {
    label: on ? "unlock" : "lock", key: "lock",
    title: on ? "it takes clicks and drags again" : "it takes no click and no drag any more, only this menu: a drag on it scrolls the Track (against changing it by accident)",
    enabled: true,
    run: () => closeThen(setFrozen(chain, m.id, kind, id, !on), on ? "unlocked" : "locked: a drag scrolls the Track"),
  };
}

/** The knob as it is shown now: with the unit (and format) that the input it follows says. */
function shownKnob(mi: number, k: Knob): Knob {
  const u = k.unitByInput;
  if (!u) return k;
  const slot = chain.modules[mi]?.inputs.find((s) => s.name === u.slot);
  if (!slot || resolve(chain, mi, slot.name, slot.conn) === null) return k;
  const b = u.byChoice;
  const at = b ? Math.max(0, chain.modules[mi]?.choices?.find((x) => x.id === b.choice)?.value ?? 0) : 0;
  const unit = b ? (b.units[Math.min(b.units.length - 1, at)] ?? u.unit) : u.unit;
  const format = b?.formats ? b.formats[Math.min(b.formats.length - 1, at)] : u.format;
  if (!format) {
    if (!b) return { ...k, unit };
    const { format: _f, ...rest } = k;
    void _f;
    return { ...rest, unit };
  }
  return { ...k, unit, format };
}

/**
 * What a knob and a number field share: one draggable, connectable value, drawn two ways. Its cable and colour, whether it applies (a mode of ignore: its cable alone is the value,
 * it is dimmed), its tooltip, the scale of its input and what its value comes to (`knobOut`, the one rule), and what a drag, a change of the scale, a double tap and the menu do.
 */
function valueControl(mi: number, m: Module, k: Knob) {
  const prov = resolve(chain, mi, k.id, k.conn);
  const hue = provHue(prov);
  const mode = listState(mi, k);
  // a value whose list sets the values does nothing (dimmed); a value locked to its cable shows what the cable makes (not dimmed: it is what goes on), and cannot be dragged
  const active = knobActive(m, k) && !(k.list && mode === 0);
  const fixed = mode === 0 && !k.list;
  const kind = k.list ? "list" : "cable";
  const listSlot = k.list ? m.inputs.find((s) => s.name === k.list?.slot) : undefined;
  const source = prov ?? (listSlot ? resolve(chain, mi, listSlot.name, listSlot.conn) : null);
  const name = `${k.name ?? k.label}${via(chain, source)}`;
  const select = (): void => {
    st.m = mi;
    st.i = items(m).findIndex((t) => "knob" in t && t.knob === k.id);
  };
  return {
    prov,
    source,
    colour: hue === null ? null : colourOf(hue),
    active,
    fixed,
    // the scale as the live path uses it (a value a module makes, and a number, drive the knob in full until set otherwise)
    scale: inputScaleOf(k, prov !== null),
    out: (v: number, norm: number, sc: number): number => k.holdOnChange ? v : knobOut(k, v, norm, sc),
    // a connected knob shows in its number what the cable makes of it, as its arc does (it was only for a knob that reads the cable as a number)
    showResult: true,
    title: !active
      ? mode === 0 ? `${name}; locked, the list on ${k.list?.slot} sets the values (the menu of the knob changes that)` : `${name}: not used with the current setting`
      : k.holdOnChange && prov ? `${name}; S&H on change`
      : fixed
        ? `${name}; locked: the cable alone is the value (the menu of the knob changes that)`
        : `${name}${mode !== null ? ` (${kind} ${LIST_MODES[mode]})` : ""}`,
    select,
    // while a value is dragged it changes without a redraw (it would disturb the drag); the page is told at once, so what listens (a CC row) sends continuously
    change: (v: number): void => {
      chain = setKnob(chain, m.id, k.id, v);
      opts.moved?.();
      previewModule(m.id);
    },
    changeScale: (v: number): void => {
      chain = setScale(chain, m.id, k.id, v);
      opts.moved?.();
    },
    resetScale: (): void => {
      select();
      apply(setScale(chain, m.id, k.id, 0), "input scale 0%");
    },
    open: (): void => {
      select();
      openPopup(mi, { knob: k.id });
    },
  };
}

function knobEl(mi: number, m: Module, k0: Knob, selected: boolean, compact = false, tight = false): HTMLElement {
  const k = shownKnob(mi, k0);
  const vc = valueControl(mi, m, k);
  // a knob locked where the module's cursor is: it shows the locked value, and a turn changes the lock
  const lock = MODULE_VIEWS[m.type]?.knobLock?.(rowHost, mi, m, k.id) ?? null;
  const widget = knobWidget(
    {
      ...k,
      compact, tight,
      def: k.userDefaults?.[0] ?? k.userDefault ?? k.def,
      display: knobDisplay(k, hardRange(m, k.id) ?? [k.min, k.max])?.format,
      value: snapKnob(k, k.value),
      ...(k.snap ? { snapValue: (v: number): number => snapKnob(k, v) } : {}),
      sample: k.holdOnChange ? (norm, scale) => heldKnobInput(k, norm, scale) : undefined,
      ...(lock ? { value: lock.value } : {}),
      face: k.face ? KNOB_FACES[k.face] : undefined,
      colour: vc.colour,
      scale: vc.scale,
      out: vc.out,
      showResult: vc.showResult,
      lockedNow: (lock !== null && !lock.fresh) || k.locks > 0, // (a knob with locks of the old kind counts as locked too; a lock not made yet does not: autolock)
      selected,
      active: vc.active,
      fixed: vc.fixed,
      title: vc.title,
      data: { m: mi },
    },
    {
      change: lock ? (v: number) => lock.set(v) : vc.change,
      changeScale: vc.changeScale,
      // a tap only puts the cursor on the knob; connecting is in the menu
      release: () => {
        vc.select();
        settle();
      },
      resetScale: vc.resetScale,
      // a double click on the number: type the value
      enter: () => enterValue(mi, k),
      reset: () => {
        vc.select();
        apply(resetControl(m.id, k), "reset");
      },
      open: vc.open,
    },
  );
  if (vc.colour !== null) remember(liveKnobs, m.id, { widget, knobId: k.id });
  if (lock && !lock.fresh) widget.el.classList.add("steplocked");
  const hoverHook = MODULE_VIEWS[m.type]?.knobHover;
  if (hoverHook) {
    widget.el.addEventListener("pointerenter", () => hoverHook(m.id, k.id));
    widget.el.addEventListener("pointerleave", () => hoverHook(m.id, null));
  }
  remember(knobTexts, m.id, { widget, knobId: k.id });
  remember(valueWidgets, m.id, { knobId: k.id, setValue: widget.setValue });
  return sceneKey(widget.el, mi, "knob", k.id);
}

/** The shortest time a push or click button stays on (ms): a tap quicker than the timer of the engine would never be seen by it. */
const BUTTON_MIN_MS = 40;

/** The push and click buttons held now, by the hand or by their key, by `module.knob`: when they went down, and the timer that lets one go after `BUTTON_MIN_MS`. */
const buttonsHeld = new Map<string, { downAt: number; timer: ReturnType<typeof setTimeout> | null }>();

/** A button shown lit or not wherever it is drawn. */
function showButton(moduleId: string, knobId: string, v: number): void {
  for (const w of valueWidgets.get(moduleId) ?? []) if (w.knobId === knobId) w.setValue(v);
}

/**
 * A button pressed (`down`) or let go, by the hand or by its key. A push or click button is on while it is held, at least `BUTTON_MIN_MS`; a toggle switches at the press (its
 * release does nothing).
 */
function pressButton(moduleId: string, knobId: string, down: boolean): void {
  const mi = chain.modules.findIndex((x) => x.id === moduleId);
  const m = chain.modules[mi];
  const k0 = m?.knobs.find((x) => x.id === knobId);
  if (!m || !k0?.button) return;
  const k = shownKnob(mi, k0);
  if (k0.button.mode === "toggle") {
    const lit = k.value >= (k.min + k.max) / 2;
    if (down) apply(setKnobPlain(chain, m.id, k.id, lit ? k.min : k.max), `${k.label} ${lit ? "off" : "on"}`);
    return;
  }
  const vc = valueControl(mi, m, k);
  const key = `${moduleId}.${knobId}`;
  const held = buttonsHeld.get(key);
  if (down) {
    if (held?.timer) clearTimeout(held.timer);
    buttonsHeld.set(key, { downAt: performance.now(), timer: null });
    showButton(moduleId, knobId, k.max);
    vc.change(k.max);
    return;
  }
  if (!held || held.timer) return;
  const off = (): void => {
    buttonsHeld.delete(key);
    showButton(moduleId, knobId, k.min);
    vc.change(k.min);
  };
  const wait = BUTTON_MIN_MS - (performance.now() - held.downAt);
  if (wait > 0) held.timer = setTimeout(off, wait);
  else off();
}

/**
 * A knob of a Knobs module drawn as a button. It sets the value of the knob, so scenes, a Crossfader and a cable work on it as on any knob: on is the top of the range, off the bottom. A push
 * button is on while it is held (at least `BUTTON_MIN_MS`), so is a click button (the module sends one pulse when it goes on: see `knobsNode`); neither is a step of the undo history (it comes back to
 * off). A toggle switches at the press, a step of the history. Its key plays it the same way (`pressButton`).
 */
function knobButtonEl(mi: number, m: Module, k0: Knob): HTMLElement {
  const k = shownKnob(mi, k0);
  const vc = valueControl(mi, m, k);
  const mode = k.button?.mode ?? "push";
  const lit = k.value >= (k.min + k.max) / 2;
  const key = k.button?.key;
  const widget = knobButtonWidget(
    { id: k.id, label: k.label, lit, full: true, colour: vc.colour, title: vc.source ? vc.title : `${k.label}: ${mode} button (on: ${k.max}, off: ${k.min})${key ? `, key ${hotkeyShown(key)}` : ""}; the right mouse button: its menu`, ...(key ? { hotkey: hotkeyShown(key) } : {}), data: { m: mi } },
    mode === "toggle"
      ? { press: () => pressButton(m.id, k.id, true), open: vc.open }
      : { down: () => pressButton(m.id, k.id, true), up: () => pressButton(m.id, k.id, false), open: vc.open },
  );
  remember(valueWidgets, m.id, { knobId: k.id, setValue: (v: number) => widget.setLit(v >= (k.min + k.max) / 2) });
  // a connected button shows what its cable makes of it, as a connected knob does: lit while that is in the upper half (on), unless the hand (or its key) holds it
  if (vc.colour !== null) remember(liveKnobs, m.id, { knobId: k.id, widget: { el: widget.el, setOn: (on: boolean) => widget.setLit(on), setInput: (norm: number | null) => {
    // (a toggle shows its state: setKnobOn)
    if (buttonsHeld.has(`${m.id}.${k.id}`) || mode === "toggle") return;
    const v = norm === null ? k.value : vc.out(k.value, norm, vc.scale);
    widget.setLit(v >= (k.min + k.max) / 2);
  } } });
  return sceneKey(widget.el, mi, "knob", k.id);
}

// The connected knobs and fields show what they are given (the page tells the strip view every step of the timer: setKnobInput). They are kept by module: a strip has about a
// hundred knobs and the page looks at every one of them thirty times a second, so a scan over all the knobs for every knob would be a square of that.
const liveKnobs = new Map<string, { widget: { el: HTMLElement; setInput(norm: number | null): void; setOn?(on: boolean): void }; knobId: string }[]>();
/** all the knobs that are drawn: the page may show a text in place of the value (a Harmony that follows its control) */
const knobTexts = new Map<string, { widget: KnobCell; knobId: string }[]>();

/** Add a live widget of a module to the list of its module (the lists are made again with the strip: see `renderStrip`). */
function remember<T>(list: Map<string, T[]>, moduleId: string, entry: T): void {
  const at = list.get(moduleId);
  if (at) at.push(entry);
  else list.set(moduleId, [entry]);
}

const lastKnobSamples = new Map<string, number>();

function currentSample(id: string, knob: Knob): number | undefined {
  return knob.holdOnChange && knob.conn !== "none" ? lastKnobSamples.get(`${id}.${knob.id}`) : undefined;
}

function resetControl(id: string, knob: Knob, fresh?: boolean): Chain {
  return resetKnob(chain, id, knob.id, fresh, undefined, undefined, undefined, currentSample(id, knob));
}

function setKnobInput(moduleId: string, knobId: string, norm: number | null, sample?: number | null): void {
  const key = `${moduleId}.${knobId}`;
  if (sample === null) lastKnobSamples.delete(key);
  else if (sample !== undefined) lastKnobSamples.set(key, sample);
  for (const k of liveKnobs.get(moduleId) ?? []) if (k.knobId === knobId && k.widget.el.isConnected) k.widget.setInput(norm);
}

function setKnobOn(moduleId: string, knobId: string, on: boolean): void {
  for (const k of liveKnobs.get(moduleId) ?? []) if (k.knobId === knobId && k.widget.el.isConnected) k.widget.setOn?.(on);
}

/** An input slot of a module; the rows of a Publish or a Sequencer module are slots too (with an entry field beside them). */
function slotEl(mi: number, m: Module, s: InSlot, selected: boolean): HTMLElement {
  const prov = resolve(chain, mi, s.name, s.conn);
  const hue = provHue(prov);
  const rowsView = MODULE_VIEWS[m.type]?.rows;
  const row = !!rowsView?.providerRows;
  // a connection to a row of a MIDI in shows what the row is (the pitch of a key, `cc 74`) in place of the name, except on a CC row of MIDI out (its name is its controller)
  const prop = s.cc === undefined ? rowLabel(chain, s.conn) : "";
  const shown = rowSource(mi, m, s);
  const active = st.connecting && st.connecting.m === mi && "slot" in st.connecting.target && st.connecting.target.slot === s.name;
  const select = () => {
    st.m = mi;
    st.i = items(m).findIndex((t) => "slot" in t && t.slot === s.name);
  };
  const how = row ? (rowsView?.how ?? "") : s.conn === "auto" ? " (auto)" : s.conn === "none" ? "" : " (pinned)";
  const widget = slotWidget(
    {
      // a connection with a property shows it in place of the name (the name is in the tooltip)
      name: prop || shown,
      id: s.name,
      kind: slotType(chain, mi, s),
      colour: hue === null ? null : colourOf(hue),
      // the output may carry a colour of its own (a lane of a Turing module): the name wears it, so the lane that was connected can be read
      labelColour: ((): string | null => {
        // (as a reader sees it,: through an Infix to the lane that comes into it)
        const named = nameSource(chain, prov);
        const pm = named && named.module !== null ? chain.modules.find((x) => x.id === named.module) : undefined;
        const oh = pm && named ? MODULE_VIEWS[pm.type]?.outputHue?.(pm, named.out) : null;
        return oh === null || oh === undefined ? null : colourOf(oh);
      })(),
      selected,
      active: !!active,
      // a connected input has the probe window on hover, which says the same: no tooltip of the browser beside it
      title: prov ? undefined : `${shown}${prop ? ` ${prop}` : ""}${how}`,
      data: { m: mi },
    },
    {
      // a tap starts connect mode once no second tap has come
      tap: () => {
        cancelPendingTap();
        if (slotTapDelay.ms <= 0) {
          select();
          tap();
          return;
        }
        pendingTap = setTimeout(() => {
          pendingTap = null;
          select();
          tap();
        }, slotTapDelay.ms);
      },
      // a double tap goes back to auto; the rows have no auto, they are disconnected (connect mode was never begun)
      reset: () => {
        cancelPendingTap();
        select();
        if (row) connectTo(mi, { slot: s.name }, "none", "disconnected");
        else connectTo(mi, { slot: s.name }, "auto", "auto");
      },
      open: () => {
        select();
        openPopup(mi, { slot: s.name });
      },
    },
  );
  // the pointer on a connected input: a window with its source and its values
  if (prov) {
    // (not while a menu is open: it would sit on the menu; a right click closes the window before the menu opens)
    widget.el.addEventListener("pointerenter", () => {
      if (!st.popup) probes.hover(widget.el, m.id, s.name);
    });
    widget.el.addEventListener("pointerleave", () => probes.unhover());
    widget.el.addEventListener("contextmenu", () => probes.unhover());
  }
  return widget.el;
}

/** The name a row shows: what it is connected to now (its stored label is only the name it was created with). */
function rowSource(mi: number, m: Module, s: InSlot): string {
  if (!MODULE_VIEWS[m.type]?.rows?.providerRows) return slotName(s, m);
  // the output by its name, as a reader sees it (an Infix gives the name of what comes into it)
  const named = nameSource(chain, resolve(chain, mi, s.name, s.conn));
  const pm = named && named.module !== null ? chain.modules.find((x) => x.id === named.module) : undefined;
  return (pm && named ? outName(pm, named.out) : named?.out) ?? s.label ?? s.name;
}

/** An output slot uses its wiring colour in either mode. */
function outEl(mi: number, m: Module, out: string, preview = false, onOpen?: () => void): HTMLElement {
  const c = st.connecting;
  let cand = false;
  let pickIt = false;
  let cur = false;
  if (c) {
    const idx = c.list.findIndex((p) => p.module === m.id && p.out === out);
    if (idx >= 0) {
      cand = true;
      pickIt = idx === c.at;
      const now = resolve(chain, c.m, nameOf(c.target), connOf(chain.modules[c.m], c.target) ?? "none");
      cur = !!now && now.module === m.id && now.out === out;
    }
  }
  // the panel of a module that is dragged in front of the connecting module is shown ahead of the drop
  if (preview) cand = true;
  const choose = () => {
    const cc = st.connecting;
    const idx = cc ? cc.list.findIndex((p) => p.module === m.id && p.out === out) : -1;
    if (cc && idx >= 0) pick(cc, cc.list[idx]);
  };
  // a module can give its outputs short names under the dots (the full name is in the tooltip and stays what cables use)
  const short = MODULE_VIEWS[m.type]?.outputName?.(m, out) ?? MODULE_KINDS.find((x) => x.type === m.type)?.outLabels?.[out];
  const hue = MODULE_VIEWS[m.type]?.outputHue?.(m, out);
  const name = outName(m, out);
  return slotWidget(
    {
      name: m.outAlias?.[out] || name !== out ? name : short ?? out,
      ...(short !== undefined ? { id: out } : {}),
      kind: outputType(chain, m, out),
      colour: isRowName(out) || readersOf(chain, m.id, out).length > 0 ? colourOf(m.hue) : null,
      labelColour: hue == null ? undefined : colourOf(hue),
      out: true,
      extra: `${cand ? "cand" : ""}${pickIt ? " pick" : ""}${cur ? " cur" : ""}`,
      // no cursor frame on the output that the keyboard would pick: operation is by mouse and touch
      selected: false,
      active: cur,
      title: `${m.title} › ${name}`,
      data: { m: mi, out },
    },
    { tap: choose, reset: choose, open: onOpen ?? (() => {}) },
  ).el;
}

/** The output slots of a module as a column of their own at its right (the switch `show output slots` of the module menu): each opens its menu with the right mouse button or a long press;
 * in connect mode they are outputs to pick like those of the panel. */
function outsColEl(mi: number, m: Module): HTMLElement {
  return h("div", { class: "ins outscol" }, ...m.outputs.filter((o) => !isRowName(o)).map((o) => outEl(mi, m, o, false, () => openOutMenu(mi, o))));
}

/**
 * The menu of an output slot (the mirror of the menu of an input): its name and, with an input at the same place, the switch `bus` (on: the name is the input's too; off: the field
 * `in`, the name of the input); then what it feeds, each module and input a submenu with `disconnect`; at the end the module.
 */
/**
 * The output that is the partner of an input: the one at the same place in a module whose slots come as pairs (Repeat, Fence, Bass …: `renameSlots`), else the output of
 * the same lane (`laneSlots`: `in n` and `cv n` of a Turing, `tape n` and `value n` of a Head, `in n` and `out n` of an Index); undefined: none.
 */
function partnerOutput(mod: Module, input: string): string | undefined {
  if (MODULE_KINDS.find((k) => k.type === mod.type)?.renameSlots) return mod.outputs[mod.inputs.findIndex((x) => x.name === input)];
  const ls = mod.laneSlots;
  const j = ls?.output ? new RegExp(`^${ls.input} (\\d+)$`).exec(input) : null;
  const out = j && ls ? `${ls.output} ${j[1]}` : undefined;
  return out && mod.outputs.includes(out) ? out : undefined;
}

/** The input that is the partner of an output: the other way round. */
function partnerInput(mod: Module, out: string): InSlot | undefined {
  return mod.inputs.find((s) => partnerOutput(mod, s.name) === out);
}

function openOutMenu(mi: number, out: string): void {
  const mod = chain.modules[mi];
  if (!mod) return;
  const id = mod.id;
  st.connecting = null;
  const names: PopupItem[] = [];
  // every output can be named: what auto inputs on the right find; a pinned cable keeps the output itself. An output with a partner input has the bus with it
  const s = partnerInput(mod, out);
  const pairs = s !== undefined;
  const bus = pairs && s !== undefined && !s.keepName && busOf(mod, s, out);
  const done = (next: Chain, text: string, what: string, current: string): string | null => {
    if (next === chain && text.trim() !== "" && text.trim() !== current) return `that name is taken by another ${what} of the module`;
    st.popup = null;
    apply(next, text.trim() === "" ? `${what} name removed` : `${what} named ${text.trim()}`);
    return null;
  };
  names.push({ label: "name", key: "name", enabled: true, run: () => undefined, input: { value: outName(mod, out), max: SLOT_NAME_MAX, hint: bus ? `the name of the output ${out} and of the input ${s!.name} (a bus) (up to ${SLOT_NAME_MAX} characters); empty: ${out}; Enter takes it` : `the name of the output ${out}: what auto inputs on the right find (up to ${SLOT_NAME_MAX} characters); empty: ${out}; Enter takes it`, commit: (text) => done(bus ? renameOutput(renameInput(chain, id, s!.name, text), id, out, text) : renameOutput(chain, id, out, text), text, "output", outName(mod, out)) } });
  // a module whose inputs and outputs are pairs: the bus and the name of the input
  if (pairs) {
    if (s !== undefined && !s.keepName) {
      names.push({ label: "bus", key: "bus", value: bus ? "on" : "off", enabled: true, run: () => {
        const from = st.popup?.point;
        apply(setSlotBus(chain, id, s.name, out, !bus), !bus ? `bus: ${slotName(s, mod)} in and out` : "bus off: the input has a name of its own");
        openOutMenu(mi, out);
        if (st.popup && from) st.popup.point = from;
        rerender();
      } });
      if (!bus) names.push({ label: "in", key: "in", enabled: true, run: () => undefined, input: { value: slotName(s, mod), max: SLOT_NAME_MAX, hint: `the name of the input ${s.name}: what auto looks for on the left (up to ${SLOT_NAME_MAX} characters); empty: ${slotName({ name: s.name }, mod)}; Enter takes it`, commit: (text) => done(renameInput(chain, id, s.name, text), text, "input", slotName(s, mod)) } });
    }
  }
  // what it feeds: each a submenu with what can be done (disconnect)
  const feeds: PopupItem[] = feedsItems(mi, out);
  if (feeds.length === 0) feeds.push({ label: "(not connected)", key: "not connected", enabled: false, run: () => undefined });
  const items = [...names, ...feeds];
  st.popup = { m: mi, target: { slot: "" }, anchor: `.outscol .sock[data-out=${JSON.stringify(out)}]`, items: [...items, ...moduleParentItems(mi)], at: 0, title: outName(mod, out), help: { module: mod.type, name: out, part: "out" } };
  rerender();
}

/**
 * What a module feeds (the menu of the module; the inputs are seen on the module already, a hover over one says its source): `connections ▸`, a submenu with each
 * output that feeds something (`a>b ▸`), opening what reads it (`MIDI out › gate ▸`), each with `disconnect`: the same list as in the menu of the output slot. Without any: dimmed.
 */
function connectionsItem(mi: number): PopupItem {
  const m = chain.modules[mi];
  const outs: PopupItem[] = m.outputs.filter((o) => readersOf(chain, m.id, o).length > 0).map((o) => {
    const name = outName(m, o);
    return { label: `${name} ▸`, key: "output", series: true, enabled: true, sub: true, run: () => pushMenu(`${name} feeds`, feedsItems(mi, o)) };
  });
  return { label: outs.length > 0 ? "connections ▸" : "connections (none)", key: "connections", enabled: outs.length > 0, sub: outs.length > 0, run: () => pushMenu(`${shownName(m)}: connections`, outs) };
}

/** What an output of a module feeds: each module and input or knob, opening a small menu with `disconnect` (the menu of an output slot and of the module). */
function feedsItems(mi: number, out: string): PopupItem[] {
  const id = chain.modules[mi].id;
  return readersOf(chain, id, out).map((r) => {
    const rm = chain.modules[r.m];
    const what = "slot" in r.target ? slotName(rm.inputs.find((x) => x.name === (r.target as { slot: string }).slot)!, rm) : rm.knobs.find((k) => k.id === (r.target as { knob: string }).knob)?.label ?? (r.target as { knob: string }).knob;
    const title = `${shownName(rm)} › ${what}`;
    return { label: `${title} ▸`, key: "reader", series: true, enabled: true, sub: true, run: () => pushMenu(title, [{ label: "disconnect", key: "disconnect", enabled: true, run: () => {
      st.popup = null;
      apply(setConn(chain, r.module, r.target, "none"), `${title} disconnected`);
    } }]) };
  });
}

/** The rows of a MIDI in: a column of its own at the right end of the module, always there: its controllers and keys as output slots, and a + that adds one.
 * In connect mode they are outputs to pick like the others; the right mouse button on a row removes it. */
function rowsColEl(mi: number, m: Module): HTMLElement {
  const popup = (title: string, items: PopupItem[]): void => {
    st.connecting = null;
    st.popup = { m: mi, target: { slot: "" }, anchor: ".mhead", items, at: 0, title };
    rerender();
  };
  const rows = m.outputs.filter(isRowName);
  const plus = slotWidget(
    { name: "+", kind: "value", colour: null, add: true, selected: false, active: false, title: "add a controller row or a key row", data: { m: mi } },
    { tap: () => popup("add a row", midiInAddItems(rowHost, mi, m)), reset: () => popup("add a row", midiInAddItems(rowHost, mi, m)), open: () => {} },
  ).el;
  const asOutputs = !!st.connecting && mi < st.connecting.m;
  // the menu of a row is the menu of an output slot: removing it, what it feeds, the way up
  const rowMenu = (o: string): void => {
    const feeds = feedsItems(mi, o);
    popup(o, [midiInRemoveItem(rowHost, m, o), ...(feeds.length > 0 ? feeds : [{ label: "(not connected)", key: "not connected", enabled: false, run: () => undefined }]), ...moduleParentItems(mi)]);
  };
  return h("div", { class: `ins rowscol${asOutputs ? " asouts" : ""}` }, ...rows.map((o) => outEl(mi, m, o, false, () => rowMenu(o))), plus);
}

/** A choice of a module: the widget with its label and the current option; a tap steps to the next option. */
function choiceSource(mi: number, ch: Choice): Provider | null {
  return ch.connectable && ch.conn && typeof ch.conn !== "string" ? resolve(chain, mi, ch.id, ch.conn) : null;
}

function choiceEl(mi: number, m: Module, ch: Choice, selected: boolean): HTMLElement {
  const source = choiceSource(mi, ch);
  const byInput = inputWhen(mi, m, ch);
  const active = knobActive(m, ch) && byInput;
  const select = () => {
    st.m = mi;
    st.i = items(m).findIndex((t) => "choice" in t && t.choice === ch.id);
  };
  return sceneKey(choiceWidget(
    {
      id: ch.id,
      label: ch.label,
      options: ch.options,
      value: ch.value,
      selected,
      active,
      title: source ? `${ch.label}${via(chain, source)}` : active ? `${ch.label}: ${ch.options[ch.value]}` : byInput ? `${ch.label}: only for the bounce direction` : `${ch.label}: ${ch.options[ch.value]} (it has a meaning only while the input ${ch.whenInput?.slot ?? ''} ${ch.whenInput?.connected ? 'is connected' : 'is not connected'})`,
      data: { m: mi },
    },
    {
      next: () => {
        select();
        cycleChoice(mi, ch.id, 1);
      },
      open: () => {
        select();
        openChoicePopup(mi, ch.id);
      },
    },
  ).el, mi, "choice", ch.id);
}

/**
 * The widgets of a module in the order they flow (knobs, then choices): a widget that is to stay with
 * the one before it is put into a group with it, and a break starts a new column.
 */
function flowEls(list: { el: HTMLElement; breakBefore?: boolean; keep?: boolean }[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  let group: HTMLElement | null = null;
  let last: HTMLElement | null = null;
  for (const w of list) {
    if (w.keep && last) {
      if (!group) {
        group = h("div", { class: "kgroup" }, last);
        out[out.length - 1] = group;
      }
      group.append(w.el);
    } else {
      if (w.breakBefore) out.push(h("div", { class: "kbreak" }));
      out.push(w.el);
      group = null;
    }
    last = w.el;
  }
  return out;
}

/** Publish, Sequencer and MIDI in modules have rows and the + slot to add one. */
const hasRows = (m: Module): boolean => !!MODULE_VIEWS[m.type]?.rows;

/**
 * The slot side of a module (`.ins`). A kind whose slots come in lanes side by side (`slotPairs`) gets a grid with a column for each input of a lane: every slot stands in
 * the row of its lane and the column of its kind (`count n` | `cycles n` | `progress n`), so a slot that is hidden leaves its place and moves nothing; the + slot under the last lane.
 */
function slotsEl(mi: number, m: Module, slots: { s: InSlot; el: HTMLElement }[], add: HTMLElement | null): HTMLElement {
  const kind = MODULE_KINDS.find((k) => k.type === m.type);
  const lanes = kind?.slotPairs ? m.laneSlots : undefined;
  if (!lanes) return h("div", { class: "ins" }, ...slots.map((x) => x.el), add);
  const prefixes = [lanes.input, ...(lanes.extraInputs ?? [])];
  const ids = numberedSlotIds(m, lanes.input);
  for (const { s, el } of slots) {
    const j = /^(.*) (\d+)$/.exec(s.name);
    const col = j ? prefixes.indexOf(j[1]) : -1;
    if (!j || col < 0) continue;
    const row = ids.indexOf(Number(j[2])) + 1;
    if (row === 0) continue;
    el.style.gridRow = String(row);
    el.style.gridColumn = String(col + 1);
  }
  if (add) {
    add.style.gridRow = String(ids.length + 1);
    add.style.gridColumn = "1";
  }
  void mi;
  return h("div", { class: "ins pairs", style: `grid-template-columns:repeat(${prefixes.length}, auto)` }, ...slots.map((x) => x.el), add);
}

/** A module with lanes that has all it can have: its + slot is not offered. */
const lanesFull = (m: Module): boolean => {
  const ls = m.laneSlots;
  return !!ls && m.inputs.filter((s) => new RegExp(`^${ls.input} \\d+$`).test(s.name)).length >= ls.max;
};

/** Both ways of adding a row use the same capacity check. */
function canAddRow(m: Module): boolean {
  const rows = MODULE_VIEWS[m.type]?.rows;
  return !!rows && !lanesFull(m) && (rows.canAdd?.(m) ?? true);
}

function addSlotEl(mi: number, m: Module): HTMLElement {
  const adding = st.connecting && st.connecting.m === mi && "slot" in st.connecting.target && st.connecting.target.slot === "+";
  return slotWidget(
    {
      name: "+",
      kind: "value",
      colour: null,
      add: true,
      selected: false,
      active: !!adding,
      title: MODULE_VIEWS[m.type]?.rows?.addTitle ?? "",
      data: { m: mi },
    },
    { tap: () => startAdd(mi), reset: () => startAdd(mi), open: () => {} },
  ).el;
}

/** A line of settings of a module (device, channel, ...), a cell in the flow that does nothing. */
function infoEl(mi: number, text: string, label = "settings", title = text): HTMLElement {
  return choiceWidget({ id: "info", label, options: [text], value: 0, selected: false, active: true, title, data: { m: mi } }, { next: () => {}, open: () => {} }).el;
}

/** The list of values of a field: a popup under it, the current value ticked. */
function openFieldList(mi: number, anchor: string, title: string, options: string[], current: number, pick: (i: number) => void, extra: PopupItem[] = []): void {
  st.connecting = null;
  st.m = mi;
  st.popup = {
    m: mi,
    target: { slot: "" },
    anchor,
    items: [...options.map((label, i) => ({ label: `${i === current ? "✓ " : "   "}${label}`, key: "option", series: true, enabled: true, run: () => { st.popup = null; pick(i); } })), ...extra, ...moduleParentItems(mi)],
    at: Math.max(0, current),
    title,
    // (its Help: the row of the field in the module's reference)
    ...(chain.modules[mi] ? { help: { module: chain.modules[mi].type, name: title } } : {}),
  };
  rerender();
}

/** A knob that is drawn as a field (the channel): type a number, or pick from the list. */
function fieldKnobEl(mi: number, m: Module, k: Knob): HTMLElement {
  if (k.style) return knobEl(mi, m, k, false, true);
  const where = `.w-cell.field[data-field="${k.id}"]`;
  const display = knobDisplay(k, hardRange(m, k.id) ?? [k.min, k.max]);
  const format = (value: number) => display?.format(value) ?? String(value);
  const set = (n: number) => apply(setKnob(chain, m.id, k.id, n), `${k.label} ${format(n)}`);
  const vc = valueControl(mi, m, k);
  return fieldWidget(
    { id: k.id, label: k.label, value: format(k.value), editable: true, numeric: true, units: k.fieldUnits, active: true, title: vc.source ? vc.title : `${k.label}: type a number from ${format(k.min)} to ${format(k.max)}, or pick from the list`, data: { m: mi } },
    {
      commit: (text) => {
        const n = display ? display.parse(text) : Number(text.trim());
        if (text.trim() === "" || n === null || !Number.isInteger(n) || n < k.min || n > k.max) apply(chain, `${k.label}: a number from ${format(k.min)} to ${format(k.max)}`);
        else set(n);
      },
      open: () => openFieldList(mi, where, k.label, Array.from({ length: k.max - k.min + 1 }, (_, i) => format(k.min + i)), k.value - k.min, (i) => set(k.min + i)),
      menu: () => openPopup(mi, { knob: k.id }),
      reset: () => apply(resetControl(m.id, k), "reset"),
    },
  ).el;
}

/** A choice that is drawn as a field (the device): it only offers its list. */
function fieldChoiceEl(mi: number, m: Module, ch: Choice): HTMLElement {
  const where = `.w-cell.field[data-field="${ch.id}"]`;
  const source = choiceSource(mi, ch);
  return fieldWidget(
    { id: ch.id, label: ch.label, value: ch.options[ch.value] ?? "", editable: false, units: ch.fieldUnits, active: true, title: source ? `${ch.label}${via(chain, source)}` : ch.id === "device" && m.device && ch.value === 0 ? `${m.device} is not connected; it is used again when it appears` : `${ch.label}: ${ch.options[ch.value] ?? ""}`, data: { m: mi } },
    {
      commit: () => {},
      open: () => openFieldList(mi, where, ch.label, ch.options, ch.value, (i) => apply(setChoice(chain, m.id, ch.id, i), `${ch.label}: ${ch.options[i]}`), remoteItem(m.id, ch.id)),
    },
  ).el;
}

const live = new Map<string, FaderLive>();
/** the displays of the strip as drawn now, by module, to move their bars without a redraw */
const liveDisplays = new Map<string, ModuleDisplay[]>();

/** A knob of the module is being dragged: its displays follow at once (the knob values are in the chain, nothing is redrawn). */
/** A widget that is only there while its condition holds (a button of a layout, a knob that hides itself): drawn, and hidden while it does not apply. */
function hideWhen(el: HTMLElement, applies: boolean): void {
  el.dataset.hide = "when";
  el.classList.toggle("w-hidden", !applies);
}

/**
 * The widgets of a module whose condition is a knob or a choice (`when`) follow it while a knob is dragged (there is no redraw under a drag): a widget that hides itself is shown or
 * hidden, any other is dimmed or not (the wrapped notes of an Arp come at once when its steps leave auto).
 */
function refreshWhen(m: Module): void {
  const mod = root.querySelector<HTMLElement>(`.mod[data-id="${m.id}"]`);
  if (!mod) return;
  const follow = (sel: string, applies: boolean): void => {
    for (const el of mod.querySelectorAll<HTMLElement>(sel)) {
      if (el.dataset.hide === "when") el.classList.toggle("w-hidden", !applies);
      else el.classList.toggle("off", !applies);
    }
  };
  for (const k of m.knobs) if (k.when) follow(`[data-knob="${k.id}"], [data-field="${k.id}"]`, knobActive(m, k));
  for (const ch of m.choices ?? []) if (ch.when) follow(`.w-cell[data-slot="${ch.id}"]`, knobActive(m, ch));
}

function previewModule(moduleId: string): void {
  const m = chain.modules.find((x) => x.id === moduleId);
  if (!m) return;
  refreshWhen(m);
  MODULE_VIEWS[m.type]?.preview?.(m, liveDisplays.get(moduleId) ?? [], live.get(moduleId));
  // a module whose width follows a knob may have changed its width: the modules are fitted to whole units again
  if (MODULE_VIEWS[m.type]?.growWidth) fit();
}

function setActivity(moduleId: string, state: unknown): void {
  const lanesOf = chain.modules.find((m) => m.id === moduleId);
  if (lanesOf && keepsLoops(lanesOf)) laneActivity.set(moduleId, state);
  const cells = liveDisplays.get(moduleId) ?? [];
  MODULE_VIEWS[lanesOf?.type ?? ""]?.activity?.(state, cells, rowHost, moduleId);
  // (the buttons of the module that a module draws by its own look follow its state)
  for (const c of cells) c.buttonLive?.(state);
}

function setLive(moduleId: string, state: FaderLive): void {
  live.set(moduleId, state);
  const type = chain.modules.find((m) => m.id === moduleId)?.type ?? "";
  MODULE_VIEWS[type]?.show?.(root, moduleId, state, liveDisplays.get(moduleId) ?? []);
}

/** An input slot that is drawn as a button: pressed by hand, and an input is assigned to it (menu of the right mouse button or a long press). */
function buttonEl(mi: number, m: Module, s: InSlot): HTMLElement {
  const prov = resolve(chain, mi, s.name, s.conn);
  const hue = provHue(prov);
  const prop = rowLabel(chain, s.conn);
  const isGate = s.type === "gate";
  const active = !!(st.connecting && st.connecting.m === mi && "slot" in st.connecting.target && st.connecting.target.slot === s.name);
  // a module can say how its button looks (the text in it, no name above it, dim and without effect, lit by what the live path says)
  const look = MODULE_VIEWS[m.type]?.buttonLook?.(rowHost, mi, m, s.name) ?? null;
  const w = buttonWidget(
    { id: s.name, cols: look?.cols, rows: look?.rows, label: look?.label ?? s.name, text: look?.text ?? prop, lit: isGate ? !!live.get(m.id)?.gate : (live.get(m.id)?.target ?? 0) >= 1, colour: hue === null ? null : colourOf(hue), active, ...(look?.off ? { off: true } : {}), ...(look?.fill ? { fill: look.fill } : {}), ...(look?.stroke ? { stroke: look.stroke } : {}), ...(look?.litFill ? { litFill: look.litFill } : {}), ...(look?.litStroke ? { litStroke: look.litStroke } : {}), title: prov ? `${s.name}${via(chain, prov)}${prop ? ` · ${prop}` : ""}` : `${s.name}: ${isGate ? "hold it" : "press it"}; right click or long press to assign an input`, data: { m: mi } },
    isGate
      ? { press: () => {}, down: () => opts.hold?.(m.id, true), up: () => opts.hold?.(m.id, false), open: () => openPopup(mi, { slot: s.name }) }
      : { press: () => { if (!look?.off) (look?.press ? look.press() : opts.press?.(m.id)); }, pressOnDown: true, open: () => openPopup(mi, { slot: s.name }) },
  );
  if (look?.live) {
    const liveFn = look.live;
    remember(liveDisplays, m.id, { el: w.el, set: () => undefined, buttonLive: (state: unknown) => liveFn(state, w.el) });
  } else if (isGate) {
    // a gate button is lit while the module says its gate is on: held by hand or high on its cable (the Repeat's button on a published Repeat); a module whose state has
    // no `gate` leaves the button as the hand makes it
    remember(liveDisplays, m.id, { el: w.el, set: () => undefined, buttonLive: (state: unknown) => {
      const g = (state as { gate?: unknown } | null | undefined)?.gate;
      if (typeof g === "boolean") w.setLit(g);
    } });
  }
  return frozenEl(w.el, m, "slot", s.name);
}

/** A two-state choice drawn as a piano key: a tap switches it. */
function keyEl(mi: number, ch: Choice, black: boolean, extend?: ("up" | "down")[]): HTMLElement {
  const source = choiceSource(mi, ch);
  return sceneKey(keyWidget(
    { id: ch.id, on: ch.value === 1, black, extend, title: source ? `${ch.label}${via(chain, source)}` : `${ch.label}: ${ch.options[ch.value]} (tap to switch)`, data: { m: mi } },
    { press: () => cycleChoice(mi, ch.id, 1), open: ch.toggleOnly ? () => undefined : () => openChoicePopup(mi, ch.id) },
  ).el, mi, "choice", ch.id);
}

/** A knob drawn as a small number field: drag it like a knob, tap and type the number, double click for the default. */
/** The hue of the module a knob is connected to (null: nothing, or a bus). */
function hueOfProvider(mi: number, k: Knob): number | null {
  return provHue(resolve(chain, mi, k.id, k.conn));
}

function valueEl(mi: number, m: Module, k: Knob, labelled = false, labelLeft = false): HTMLElement {
  // a knob shown as a percent of its range: the value stays what it is (a weight 0..127), only the text is a percent
  const math = m.type === "math" ? mathOperand(chain, mi, k) : null;
  const display = (math && mathFieldDisplay(m, k.id)) ?? knobDisplay(k, hardRange(m, k.id) ?? [k.min, k.max]);
  // a field shown as the name of a pitch class (C to B; the value is 0..11)
  const pc = k.format === "pc";
  // a field shown as a note name (C4; the value is the note number)
  const isNote = k.format === "note";
  const pcName = (v: number): string => PC_NAMES[((Math.round(v) % 12) + 12) % 12];
  const range = display ? `${display.format(k.min)} to ${display.format(k.max)}` : pc ? "C to B" : isNote ? "a note (G4) or a number" : `${k.min} to ${k.max}${k.unit ? ` ${k.unit}` : ""}`;
  if (k.style) return knobEl(mi, m, k, false, true);
  const vc = valueControl(mi, m, k);
  const field = valueFieldWidget(
    {
      id: k.id, value: k.value, min: k.min, max: k.max,
      ...(labelled ? { label: k.label, ...(labelLeft ? { labelLeft: true } : {}) } : {}), ...(k.step !== undefined ? { step: k.step } : {}), ...(k.fine !== undefined ? { fine: k.fine } : {}),
      // a field with a cable: the same value as a knob (its scale, what it comes to, dimmed where it does not apply)
      ...(vc.colour !== null ? { colour: vc.colour, scale: vc.scale, out: vc.out, showResult: vc.showResult, sample: k.holdOnChange ? (norm, scale) => heldKnobInput(k, norm, scale) : undefined } : {}),
      active: vc.active,
      fixed: vc.fixed,
      readOnly: math?.fixed,
      ...(k.zeroText !== undefined ? { toText: (v: number) => (v === 0 ? (k.zeroText as string) : String(v)) } : {}),
      ...(isNote ? { toText: (v: number) => noteName(Math.round(v)), toEdit: (v: number) => noteName(Math.round(v)) } : pc ? { toText: pcName, toEdit: pcName } : k.suffix ? { toText: (v: number) => `${v}${k.suffix}` } : k.unit ? { toText: (v: number) => `${v} ${k.unit}` } : {}),
      ...(display ? { toText: display.format, toEdit: display.edit } : {}),
      title: math?.source ? `${k.label}${via(chain, math.source)} · ${mathBits(m, k.id)}-bit`
        : math?.before ? `${k.label}: follows ${math.before} while unconnected`
        : vc.source ? vc.title : `${k.label}: drag up and down, tap and type a number from ${range}, double click for ${display ? display.format(k.def) : `${k.def}${k.unit ? ` ${k.unit}` : ""}`}`,
      data: { m: mi, knob: k.id },
      ...(k.snap ? { value: snapKnob(k, k.value), snapValue: (v: number): number => snapKnob(k, v) } : {}),
    },
    {
      change: vc.change,
      changeScale: vc.changeScale,
      resetScale: vc.resetScale,
      release: () => settle(),
      reset: () => apply(resetControl(m.id, k), `${k.label} ${display ? display.format(k.def) : k.def}`),
      commit: (text) => {
        if (display) {
          const value = display.parse(text);
          if (value === null) apply(chain, `${k.label}: enter a number from ${range}`);
          else apply(setKnob(chain, m.id, k.id, value));
          return;
        }
        if (isNote) {
          const typed = text.trim() === "" ? NaN : Number(text.trim());
          const v = parseNote(text.trim()) ?? (Number.isInteger(typed) && typed >= k.min && typed <= k.max ? typed : null);
          if (v === null) apply(chain, `${k.label}: a note name like G4, or a number from ${k.min} to ${k.max}`);
          else apply(setKnob(chain, m.id, k.id, v), `${k.label} ${noteName(v)}`);
          return;
        }
        if (pc) {
          const named = parsePc(text);
          const typed = text.trim() === "" ? NaN : Number(text.trim());
          const v = named ?? (Number.isInteger(typed) && typed >= 0 && typed <= 11 ? typed : null);
          if (v === null) apply(chain, `${k.label}: a note name (C, D#, Eb) or a number from 0 to 11`);
          else apply(setKnob(chain, m.id, k.id, v), `${k.label} ${PC_NAMES[v]}`);
          return;
        }
        const n = Number(text.trim().replace(/\s*%$/, ""));
        if (text.trim() === "" || !Number.isFinite(n) || (!Number.isInteger(n) || n < k.min || n > k.max)) apply(chain, `${k.label}: a number from ${range}`);
        else apply(setKnob(chain, m.id, k.id, n), `${k.label} ${n}`);
      },
      open: vc.open,
    },
  );
  if (math?.fixed) {
    field.input.setAttribute("aria-disabled", "true");
    remember(liveDisplays, m.id, {
      el: field.el, set: () => undefined,
      math: (state) => {
        const value = state.operands[k.id];
        field.setLive(value === undefined ? "—" : mathText(mathBits(m, k.id), value));
      },
    });
  }
  remember(liveFields, m.id, { knobId: k.id, setLive: field.setLive });
  remember(valueWidgets, m.id, { knobId: k.id, setValue: field.setValue });
  if (vc.colour !== null) remember(liveKnobs, m.id, { widget: field, knobId: k.id });
  return sceneKey(field.el, mi, "knob", k.id);
}

/** Every knob and number field that is drawn, by module: a value that changes elsewhere (a Crossfader morphs it) is drawn in place, without a redraw of the Track (`showKnobs`). */
const valueWidgets = new Map<string, { knobId: string; setValue(v: number): void }[]>();

/**
 * The chain changed only in the values of these knobs (a Crossfader morphs them): it is taken without a redraw, the knobs are drawn in place and what depends on a knob value is looked at
 * (the widgets that show only with a value, the displays). A redraw of a Track takes tens of ms with its measuring: a morph that drew every Track it touches 25 times a second made the drag of a
 * Crossfader lag. False: a knob that changes more than its value (the outputs of a Seeds module follow a knob): the caller draws the Track.
 */
function showKnobs(c: Chain, knobs: { moduleId: string; knobId: string }[]): boolean {
  for (const { moduleId, knobId } of knobs) if (c.modules.find((m) => m.id === moduleId)?.outputsFromKnob?.knob === knobId) return false;
  chain = c;
  drawValues(knobs);
  opts.moved?.();
  return true;
}

/** The values of these knobs of `chain` drawn in place, and what depends on them looked at. False: a knob that changes more than its value (the outputs of a Seeds module follow it). */
function drawValues(knobs: { moduleId: string; knobId: string }[]): boolean {
  for (const { moduleId, knobId } of knobs) if (chain.modules.find((m) => m.id === moduleId)?.outputsFromKnob?.knob === knobId) return false;
  const c = chain;
  const modules = new Set<string>();
  for (const { moduleId, knobId } of knobs) {
    const v = c.modules.find((m) => m.id === moduleId)?.knobs.find((k) => k.id === knobId)?.value;
    if (v === undefined) continue;
    for (const w of valueWidgets.get(moduleId) ?? []) if (w.knobId === knobId) w.setValue(v);
    modules.add(moduleId);
  }
  for (const id of modules) previewModule(id);
  return true;
}

// The number fields of knobs (a seed) that show what is connected to them (setKnobText), like the arcs of the knobs show their input.
const liveFields = new Map<string, { knobId: string; setLive(text: string | null, drawn?: boolean): void }[]>();

function setKnobText(moduleId: string, knobId: string, text: string | null, drawn = false): void {
  for (const f of liveFields.get(moduleId) ?? []) if (f.knobId === knobId) f.setLive(text, drawn);
  for (const k of knobTexts.get(moduleId) ?? []) if (k.knobId === knobId && k.widget.el.isConnected) k.widget.setText(text);
}

/** The text of option `k` of a choice: an option that stands for an input slot (`optionSlots`, a Sequencer's `cue at`) shows the slot's name: the one the user gave it, else the name
 * of what is patched into it (as a reader sees it), else its own. */
function optionText(mi: number, ch: Choice, k: number): string {
  const name = ch.optionSlots?.[k];
  const s = name ? chain.modules[mi]?.inputs.find((x) => x.name === name) : undefined;
  if (!s) return ch.short?.[k] ?? ch.options[k] ?? "";
  if (s.alias) return s.alias;
  const named = nameSource(chain, resolve(chain, mi, s.name, s.conn));
  const pm = named && named.module !== null ? chain.modules.find((x) => x.id === named.module) : undefined;
  return (pm && named ? outName(pm, named.out) : named?.out) ?? s.name;
}
/** Whether option `k` can be taken: an option that stands for an input slot only while the slot is connected. */
const optionLive = (mi: number, ch: Choice, k: number): boolean => {
  const name = ch.optionSlots?.[k];
  const s = name ? chain.modules[mi]?.inputs.find((x) => x.name === name) : undefined;
  return !name || (!!s && resolve(chain, mi, s.name, s.conn) !== null);
};

/** A two-state choice drawn as a button that stays on or off (loop on a Fader): a tap flips it. */
function choiceButtonEl(mi: number, ch: Choice, cols?: number, off = false, noLabel = false, dimmed = false): HTMLElement {
  // a button that takes a cable: the colour of its source; locked, the cable alone picks: it is dimmed and a click does nothing; it shows the option its cable makes (the page
  // tells it every step of the timer: setChoiceLive)
  const prov = choiceSource(mi, ch);
  const hue = prov ? provHue(prov) : null;
  const locked = prov !== null && (ch.listMode ?? 1) === 0;
  const id = chain.modules[mi]?.id ?? "";
  const live = prov ? liveChoiceValues.get(`${id}.${ch.id}`) : undefined;
  // a choice that needs an input shows its first option while the input is not connected, and does nothing
  const shown = off ? (ch.offShows?.[ch.value] ?? 0) : live ?? ch.value;
  const connectedTitle = (option: number): string => `${ch.label}${via(chain, prov)} · ${ch.options[option]}; cable ${LIST_MODES[ch.listMode ?? 1]}${locked ? ": the cable alone picks" : ""}`;
  const el = sceneKey(buttonWidget(
    { id: ch.id, ...(cols !== undefined ? { cols } : {}), label: noLabel ? "" : ch.label, text: optionText(mi, ch, shown), ...(ch.icons?.[shown] ? { icon: ch.icons[shown] } : {}), ...(ch.fit ? { fit: true } : {}), lit: !ch.plain && shown === 1, colour: hue === null || hue === undefined ? null : colourOf(hue), active: false, off, dimmed: dimmed || locked,
      title: prov ? connectedTitle(shown) : off ? `${ch.label}: ${ch.options[0]} (needs a cable on ${ch.needs})` : `${ch.label}: ${ch.options[ch.value]} (tap to change)`, data: { m: mi } },
    { press: () => { if (!off && !locked) cycleChoice(mi, ch.id, 1); }, open: () => { if (!off) openChoicePopup(mi, ch.id); } },
  ).el, mi, "choice", ch.id);
  if (prov) liveChoiceEls.set(`${id}.${ch.id}`, { el, ch, title: connectedTitle });
  return el;
}

/** The buttons with a cable, by `module.choice`, and the option each was last told. */
const liveChoiceEls = new Map<string, { el: HTMLElement; ch: Choice; title(option: number): string }>();
const liveChoiceValues = new Map<string, number>();
/** The option the cable of a button makes now (the page tells it every step of the timer): its text and its light follow without a redraw. */
function setChoiceLive(moduleId: string, choiceId: string, option: number): void {
  const key = `${moduleId}.${choiceId}`;
  if (liveChoiceValues.get(key) === option) return;
  liveChoiceValues.set(key, option);
  const entry = liveChoiceEls.get(key);
  if (!entry || !entry.el.isConnected) return;
  const label = entry.el.querySelector<HTMLElement>(".b-label");
  // its text, or the line of its icon; its light; its tooltip
  const icon = entry.ch.icons?.[option];
  if (icon) entry.el.querySelector("polyline")?.setAttribute("points", BUTTON_ICONS[icon] ?? "");
  else if (label) label.textContent = entry.ch.short?.[option] ?? entry.ch.options[option] ?? "";
  if (!entry.ch.plain) entry.el.classList.toggle("lit", option === 1);
  entry.el.title = entry.title(option);
}

/** `setChoice`, through the module's kind when a choice changes what its knobs are (the Fence's link button). */
function setChoice(c: Chain, id: string, choice: string, value: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  const own = m ? MODULE_KINDS.find((x) => x.type === m.type)?.choiceSet : undefined;
  return own ? own(c, id, choice, value) : setChoicePlain(c, id, choice, value);
}

/** `setKnob`, and the knobs the module couples to it (the linked `from` and `to` of a Head). */
function setKnob(c: Chain, id: string, knob: string, value: number): Chain {
  const next = setKnobPlain(c, id, knob, value);
  const m = next.modules.find((x) => x.id === id);
  const coupled = m ? MODULE_KINDS.find((x) => x.type === m.type)?.coupled : undefined;
  return coupled ? coupled(c, next, id, knob) : next;
}

/** A small square toggle for a two-state choice (a link): lit while it is on; `seam` centres it on the left edge of its place, between two knobs. */
function toggleEl(mi: number, ch: Choice, seam: boolean): HTMLElement {
  const source = choiceSource(mi, ch);
  return sceneKey(h("button", {
    class: `w-cell button sqtoggle${ch.value === 1 ? " lit" : ""}${seam ? " seam" : ""}`,
    text: "L",
    title: source ? `${ch.label}${via(chain, source)}` : `${ch.label}: ${ch.options[ch.value]}; ${ch.id === "link" ? "linked, from and to move together (the loop keeps its length)" : "a click switches it"}`,
    data: { choice: ch.id, m: mi },
    on: { click: () => cycleChoice(mi, ch.id, 1) },
  }), mi, "choice", ch.id);
}

/** The mode (an index of LIST_MODES) of a knob with a list input while that input is connected, else null. */
function listState(mi: number, k: Knob): number | null {
  // a knob without a list: the modes of its cable while it is connected
  if (!k.list) return resolve(chain, mi, k.id, k.conn) !== null ? listModeOf(k) : null;
  const m = chain.modules[mi];
  const slot = m?.inputs.find((s) => s.name === k.list!.slot);
  return slot && resolve(chain, mi, slot.name, slot.conn) !== null ? listModeOf(k) : null;
}

/** A knob that only applies while an input slot is connected (or is not): true when it applies now. */
function inputWhen(mi: number, m: Module, k: { whenInput?: { slot: string; connected: boolean } | { slot: string; connected: boolean }[] }): boolean {
  const ws = k.whenInput === undefined ? [] : Array.isArray(k.whenInput) ? k.whenInput : [k.whenInput];
  return ws.every((w) => {
    const slot = m.inputs.find((s) => s.name === w.slot);
    const connected = !!slot && resolve(chain, mi, w.slot, slot.conn) !== null;
    return connected === w.connected;
  });
}

/** The layout of a module now: the module's own, or the one its view says (a module with pages). */
const layoutOf = (m: Module) => MODULE_VIEWS[m.type]?.layout?.(m) ?? m.layout;

/** The widgets of a module placed on the grid of its parameter area (4 x 5 u per unit): each in its place, in the size of its kind. */
function gridEls(mi: number, m: Module): HTMLElement {
  const items: { el: HTMLElement; at: [number, number]; span: [number, number]; shift?: [number, number] }[] = [];
  for (const it of layoutOf(m) ?? []) {
    let el: HTMLElement | null = null;
    let span: [number, number] = it.span ?? [2, 2];
    if (it.knob !== undefined) {
      const k = m.knobs.find((x) => x.id === it.knob);
      if (k && inputWhen(mi, m, k)) {
        el = knobEl(mi, m, k, false);
        if (k.hideWhenOff) hideWhen(el, knobActive(m, k));
      }
    } else if (it.choice !== undefined) {
      const ch = (m.choices ?? []).find((x) => x.id === it.choice);
      if (ch) el = choiceEl(mi, m, ch, false);
      span = it.span ?? [3, 1];
    } else if (it.button !== undefined) {
      const sl = m.inputs.find((x) => x.name === it.button);
      const ch = (m.choices ?? []).find((x) => x.id === it.button);
      span = it.span ?? [2, 1];
      if (sl) el = buttonEl(mi, m, sl);
      // a wider button (a span of more than 2) is wider on the screen as well
      // a button that does not apply (the run button of a clock that has a device, the wrapped notes of an Arp of the length auto) is drawn but not seen: it comes when it applies
      else if (ch) el = choiceButtonEl(mi, ch, span[0] > 2 ? span[0] * theme.grid.unit.w : undefined, !!ch.needs && resolve(chain, mi, ch.needs, m.inputs.find((s) => s.name === ch.needs)?.conn ?? "none") === null, !!it.noLabel, !inputWhen(mi, m, ch));
      if (ch && el) hideWhen(el, knobActive(m, ch));
    } else if (it.toggle !== undefined) {
      const ch = (m.choices ?? []).find((x) => x.id === it.toggle);
      span = it.span ?? [1, 1];
      if (ch) el = toggleEl(mi, ch, !!it.seam);
    } else if (it.title !== undefined) {
      // a framed group, in the style of the groups of the Turing module (the frame is behind the widgets that follow in the layout)
      span = it.span ?? [2, 1];
      // the heading is inside the frame at the top, as in the groups of the Turing module (it lies over the free top of the cells and takes no height of its own)
      el = h("div", { class: "tu-group lgroup" }, h("div", { class: "tu-grouptitle", text: it.title }));
      const [mt, mr, mb, ml] = it.inset ?? [0.15, 0.15, 0.15, 0.15];
      el.style.margin = `calc(var(--u) * ${mt}) calc(var(--u) * ${mr}) calc(var(--u) * ${mb}) calc(var(--u) * ${ml})`;
    } else if (it.display !== undefined) {
      const cell = MODULE_VIEWS[m.type]?.display?.(mi, m, it.display, live.get(m.id), rowHost);
      if (cell) {
        remember(liveDisplays, m.id, cell);
        el = cell.el;
      }
    } else if (it.key !== undefined) {
      const own = MODULE_VIEWS[m.type]?.keyEl?.(mi, m, it, rowHost);
      const ch = (m.choices ?? []).find((x) => x.id === it.key);
      if (own) el = own;
      else if (ch) el = keyEl(mi, ch, !!it.black, it.extend);
      span = it.span ?? [2, 1];
    } else if (it.knobButton !== undefined) {
      const k = m.knobs.find((x) => x.id === it.knobButton);
      if (k) el = knobButtonEl(mi, m, k);
    } else if (it.value !== undefined) {
      const k = m.knobs.find((x) => x.id === it.value);
      // a field that does not apply (the seed of a direction that is not random) is not there, as a knob
      if (k && !(k.hideWhenOff && !knobActive(m, k))) el = valueEl(mi, m, k, !!it.label, !!it.labelLeft);
      span = it.span ?? [2, 1];
    }
    if (!el) continue;
    // a knob or a choice carries its key in the scenes (Track, module, kind, id): the page draws a frame round it while it is in a scene (see `refreshSceneFrames` in app.ts)
    const sceneWidget: ["knob" | "choice" | "push", string] | null = it.knob !== undefined ? ["knob", it.knob]
      : it.value !== undefined ? ["knob", it.value]
      : it.knobButton !== undefined ? ["knob", it.knobButton]
      : it.choice !== undefined ? ["choice", it.choice]
      : it.toggle !== undefined ? ["choice", it.toggle]
      : it.key !== undefined ? ["choice", it.key]
      : it.button !== undefined && !m.inputs.some((x) => x.name === it.button) && (m.choices ?? []).some((x) => x.id === it.button) ? ["choice", it.button]
      // a gate button (the `repeat` of a Repeat, the gate of a Fader) is a push in a scene
      : it.button !== undefined && m.inputs.some((x) => x.name === it.button && x.button && x.type === "gate") ? ["push", it.button]
      : null;
    if (sceneWidget && !it.display && !el.dataset.skey) el.dataset.skey = widgetKey(opts.trackId(), m.id, sceneWidget[0], sceneWidget[1]);
    // the item that grows has the width of the module (the handle at its right edge changes it)
    const own = it.grow ? (MODULE_VIEWS[m.type]?.growWidth?.(m) ?? null) : null;
    if (own !== null) span = [own, span[1]];
    else if (it.grow && m.width !== undefined) span = [m.width, span[1]];
    // a button on the height of the circle of a knob: its box, not the box with its name, is at the middle of the circle
    const shift: [number, number] | undefined = it.onArc ? [it.shift?.[0] ?? 0, (it.shift?.[1] ?? 0) + onArcShift()] : it.shift;
    if (it.onArc) el.classList.add("onarc");
    if (shift) el.style.translate = `calc(var(--u) * ${shift[0]}) calc(var(--u) * ${shift[1]})`;
    el.style.gridColumn = `${it.at[0] + 1} / span ${span[0]}`;
    el.style.gridRow = `${it.at[1] + 1} / span ${span[1]}`;
    items.push({ el, at: it.at, span, shift });
  }
  // the widgets in a framed group are centred in its frame, not in the cells of the grid: a frame that is closer to the neighbour on one side than on the other (it lines up with the display on one side)
  // moves them by half of the difference of its two margins, so the space to the frame is the same left and right
  const groups = (layoutOf(m) ?? []).filter((g) => g.title !== undefined);
  for (const item of items) {
    const inside = groups.find((g) => item.at[0] >= g.at[0] && item.at[0] + item.span[0] <= g.at[0] + (g.span?.[0] ?? 2) && item.at[1] >= g.at[1] && item.at[1] + item.span[1] <= g.at[1] + (g.span?.[1] ?? 1) && !(item.at[0] === g.at[0] && item.at[1] === g.at[1] && item.span[0] === (g.span?.[0] ?? 2) && item.span[1] === (g.span?.[1] ?? 1) && item.el.classList.contains("lgroup")));
    if (!inside || item.el.classList.contains("lgroup")) continue;
    const [, mr, , ml] = inside.inset ?? [0.15, 0.15, 0.15, 0.15];
    // (an item with a shift of its own keeps it, and gets the centring added)
    if (ml !== mr) item.el.style.translate = `calc(var(--u) * ${(ml - mr) / 2 + (item.shift?.[0] ?? 0)}) calc(var(--u) * ${item.shift?.[1] ?? 0})`;
  }
  const cols = Math.max(1, ...items.map((i) => i.at[0] + i.span[0]));
  const rows = Math.max(1, ...items.map((i) => i.at[1] + i.span[1]));
  // a field half a cell high that shares its cell with another item (one over the other, in the same columns), the cell in the first or the last row: the field keeps the room the framed
  // widgets keep at that edge (it went to the very edge of the grid)
  // (a field: a button with its name above it has no room to spare in half a cell; it would be squeezed)
  const half = items.filter((i) => i.span[1] === 1 && i.el.classList.contains("vfield"));
  const partner = (i: (typeof items)[number], dy: number): boolean => items.some((o) => o !== i && o.span[1] === 1 && o.at[0] === i.at[0] && o.span[0] === i.span[0] && o.at[1] === i.at[1] + dy);
  for (const i of half) {
    if (i.at[1] === 0 && partner(i, 1)) i.el.classList.add("edge-top");
    if (i.at[1] + 1 === rows && partner(i, -1)) i.el.classList.add("edge-bottom");
  }
  return h("div", { class: "knobs grid", style: `grid-template-columns:repeat(${cols}, calc(var(--u) * ${theme.grid.unit.w}));grid-template-rows:repeat(${rows}, ${m.fill ? `calc((var(--w-body) + var(--u) * 2) / ${rows})` : `calc(var(--u) * ${theme.grid.unit.h})`});height:${m.fill ? "calc(var(--w-body) + var(--u) * 2)" : `calc(var(--u) * ${theme.grid.unit.h * rows})`}` }, ...items.map((i) => i.el));
}

/** The activity lights of MIDI in (a message came in) and MIDI out (a message went out, or could not be sent), kept here because the strip is drawn again all the time. */
const leds = {
  in: { until: 0, bad: false, text: "nothing came in yet" },
  out: { until: 0, bad: false, text: "nothing sent yet" },
};
const ledLit = (kind: "in" | "out"): boolean => performance.now() < leds[kind].until;
function paintLed(kind: "in" | "out"): void {
  const el = root.querySelector<HTMLElement>(`.led.${kind}`);
  if (!el) return;
  el.title = leds[kind].text;
  el.classList.toggle("on", ledLit(kind) && !leds[kind].bad);
  el.classList.toggle("bad", ledLit(kind) && leds[kind].bad);
}
function ping(kind: "in" | "out", state: "on" | "bad", text: string): void {
  leds[kind] = { until: performance.now() + 140, bad: state === "bad", text };
  paintLed(kind);
  window.setTimeout(() => paintLed(kind), 150);
}
function ledEl(m: Module): HTMLElement | null {
  const kind = MODULE_VIEWS[m.type]?.led ?? null;
  if (!kind) return null;
  const l = leds[kind];
  return h("span", { class: `led ${kind}${ledLit(kind) ? (l.bad ? " bad" : " on") : ""}`, title: l.text });
}

/** The triangle at the end of a module header: collapse, or (collapsed) expand. */
function collapseButton(mi: number, m: Module, collapsed: boolean): HTMLElement {
  const b = h("button", { class: "mcollapse", text: collapsed ? "▸" : "◂", title: collapsed ? "expand" : "collapse: show only the name", on: { click: () => apply(setCollapsed(chain, m.id, !collapsed)) } });
  // the look is the theme's; "var(--c)" is the highlight colour of the module the button is in
  const t = theme.module.collapse;
  b.style.color = t.colour;
  b.style.setProperty("--mc-opacity", String(t.opacity));
  b.style.setProperty("--mc-hover", String(t.hoverOpacity));
  // the click must not start a drag of the header
  b.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  return b;
}

function moduleEl(mi: number, m: Module): HTMLElement {
  // no cursor: a touch screen has no use for a marker that says where the keyboard is
  const selected = (_t: Item): boolean => false;
  // the fields (device, channel) are a band of full-width rows at the top of the body; slots and knobs share what is left
  // a collapsed module is a narrow column; in connect mode one on the left of the connecting module is widened for the moment by its output ports beside the vertical header (no grid:
  // ), so its outputs can be reached without opening it
  const collapsed = !!m.collapsed;
  // the output slots exist only while a connection is being made, and only for modules on the left of it: an overlay over the slots area (the rows of a MIDI in are not in it: they have
  // their column, which the overlay leaves free); a collapsed module has them beside its header instead (see the CSS: `.mod.collapsed > .outs`); a module that shows its output slots has
  // them in their column already
  const outs = st.connecting && mi !== st.connecting.m && m.outputs.some((o) => !isRowName(o)) && !(m.showOuts && !collapsed)
    ? h("div", { class: "outs", attrs: mi < st.connecting.m ? {} : { hidden: "" } }, h("div", { class: "outcols" }, ...m.outputs.filter((o) => !isRowName(o)).map((o) => outEl(mi, m, o, mi > (st.connecting?.m ?? 0)))))
    : null;
  const bandCell = MODULE_VIEWS[m.type]?.band?.(mi, m, "status") ?? null;
  if (bandCell) remember(liveDisplays, m.id, bandCell);
  const inputs = m.inputs.filter((s) => !s.button && (!m.hideIns || (isSysExDevice(m) && s.type === "sysex")) && slotShown(m, s));
  const addInput = !m.hideIns && canAddRow(m);
  const fields = [...(m.choices ?? []).filter((x) => x.field).map((x) => fieldChoiceEl(mi, m, x)), ...(m.knobs.some((k) => k.field) ? [h("div", { class: "band-row" }, ...m.knobs.filter((k) => k.field).map((k) => fieldKnobEl(mi, m, k)))] : []), ...(bandCell ? [bandCell.el] : [])];
  // (a module whose slots are hidden: `noins`, the room left of its grid as right of it)
  return h("div", { class: `mod role-${m.role}${m.hideIns && inputs.length === 0 && !addInput ? " noins" : ""}${collapsed ? " collapsed" : ""}${m.fill && !collapsed ? " fill" : ""}${st.connecting && st.connecting.m === mi ? " from" : ""}${st.sel.has(m.id) ? " selected" : ""}`, style: `--h:${m.hue};--c:${colourOf(m.hue)};--band:calc(var(--u) * ${fields.length * theme.field.rows})`, data: { id: m.id, type: m.type },
    // a widget has handled the right mouse button itself (and said so); the rest of the card opens the menu of the module
    on: { contextmenu: (ev) => {
      if (ev.defaultPrevented) return;
      ev.preventDefault();
      openModuleMenu(mi);
    } } },
    h("div", { class: "mhead", title: collapsed || m.label !== undefined ? `${shownName(m)}: drag to reorder` : "drag to reorder", on: { pointerdown: (ev) => headDrag(ev, mi) } },
      // collapsed: the expand triangle on top and the name turned sideways below it; expanded: the collapse triangle at the right end
      ...(collapsed
        ? [collapseButton(mi, m, true), m.label !== undefined ? namedTitle(m) : h("span", { class: "mtitle", text: m.title }), ledEl(m)]
        // the role is in a box that adds nothing to the width of the module: it is only shown when it fits (see fit)
        : [ledEl(m), ...headName(m), collapseButton(mi, m, false)])),
    collapsed ? null : h("div", { class: "mbody" },
      h("div", { class: "cols" },
      // the slots area: no slots, no area; the rows of a Publish or Sequencer module end with a + slot
      // (the slots of a lane stand side by side, each in its own place: its row the lane, its column its kind, so a hidden slot moves nothing)
      inputs.length === 0 && !addInput ? null : slotsEl(mi, m, inputs.map((s) => ({ s, el: MODULE_VIEWS[m.type]?.rows?.row ? MODULE_VIEWS[m.type]!.rows!.row!(rowHost, mi, m, s, selected({ slot: s.name })) : slotEl(mi, m, s, selected({ slot: s.name })) })), addInput ? addSlotEl(mi, m) : null),
      h("div", { class: "mid" },
        // the fields (device, channel) are the first rows of the parameter area, right of the slots; the knobs share what is left of the height
        fields.length > 0 ? h("div", { class: "band" }, ...fields) : null,
        layoutOf(m) ? gridEls(mi, m) : h("div", { class: "knobs" }, ...flowEls((() => {
          const knobs = m.knobs.filter((k) => !k.field).map((k) => ({ el: knobEl(mi, m, k, selected({ knob: k.id })), breakBefore: k.breakBefore, keep: k.keepWithPrevious }));
          const choices = (m.choices ?? []).filter((x) => !x.field).map((ch) => ({ el: choiceEl(mi, m, ch, selected({ choice: ch.id })), breakBefore: ch.breakBefore, keep: ch.keepWithPrevious }));
          return [...knobs, ...choices, ...(m.info ? [{ el: infoEl(mi, m.info, m.infoLabel, m.info) }] : [])];
        })())),
      ),
      MODULE_VIEWS[m.type]?.side ? h("div", { class: "mside" }, MODULE_VIEWS[m.type]!.side!(mi, m, rowHost)) : null,
      m.type === "midi-in" ? rowsColEl(mi, m) : null,
      m.showOuts && m.outputs.some((o) => !isRowName(o)) ? outsColEl(mi, m) : null,
      ),
      outs,
    ),
    collapsed ? outs : null,
    resizeHandle(m),
  );
}

/**
 * The name in the header of a module that is not collapsed. Without a name of its own: the title of its kind and the role, as always. With one: `label [title]` in a box that
 * is as wide as the title alone (a hidden copy of the title gives the width), so the module does not get wider; what does not fit is cut with …, the `[title]` first, then the label.
 */
function headName(m: Module): HTMLElement[] {
  if (m.label === undefined) return [h("span", { class: "mtitle", text: m.title }), h("span", { class: "mrolebox" }, h("span", { class: "mrole", text: m.role }))];
  return [h("span", { class: "mname" }, h("span", { class: "mtitle msizer", text: m.title }), namedTitle(m))];
}

/** `label [title]`: the label and the title of the kind as two parts; the title gives way first when they do not fit. */
function namedTitle(m: Module): HTMLElement {
  return h("span", { class: "mtitle mnamed" }, h("span", { class: "mgiven", text: m.label ?? "" }), h("span", { class: "mkind", text: `[${m.title}]` }));
}

/**
 * The handle at the right edge of a module that can be resized (`resize` of its kind): a drag changes the width in whole grid columns inside the limits of the kind, a double click is the width
 * of the layout again. The listeners are on the document: the strip is drawn again at every step of the drag, and the handle with it.
 */
function resizeHandle(m: Module): HTMLElement | null {
  const range = MODULE_KINDS.find((k) => k.type === m.type)?.resize;
  if (!range || m.collapsed) return null;
  const grow = layoutOf(m)?.find((i) => i.grow);
  const el = h("div", { class: "mresize", title: "drag to change the width of the module; double click for the standard width" });
  el.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const column = (parseFloat(getComputedStyle(el).getPropertyValue("--u")) || 8) * theme.grid.unit.w;
    const x0 = ev.clientX;
    const w0 = m.width ?? grow?.span?.[0] ?? range.min;
    const move = (e: PointerEvent): void => {
      const w = Math.max(range.min, Math.min(range.max, Math.round(w0 + (e.clientX - x0) / column)));
      const now = chain.modules.find((x) => x.id === m.id);
      if (now && (now.width ?? w0) !== w) apply(setModuleWidth(chain, m.id, w), "");
    };
    const up = (): void => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
  el.addEventListener("dblclick", () => apply(setModuleWidth(chain, m.id, undefined), ""));
  return el;
}

function busBar(): HTMLElement {
  const c = st.connecting;
  const available = c ? busCandidates(chain, c.m) : busCandidates(chain);
  const cur = c ? resolve(chain, c.m, nameOf(c.target), connOf(chain.modules[c.m], c.target) ?? "none") : null;
  return h("div", { class: "buses", attrs: { role: "region", "aria-label": "Published buses" } },
    ...available.map((p) => {
      const idx = c ? c.list.findIndex((entry) => entry.module === null && entry.bus === p.bus) : -1;
      const hue = publishedHues.get(p.out);
      const colour = hue === undefined ? undefined : colourOf(hue);
      return h("button", {
        ...(colour ? { style: `--bus-colour:${colour}` } : {}),
        class: `bus${p.late ? " late" : ""}${idx >= 0 ? " cand" : ""}${idx >= 0 && c && idx === c.at ? " pick" : ""}${cur && cur.bus === p.bus ? " cur" : ""}`,
        on: { click: () => { if (c && idx >= 0) pick(c, c.list[idx]); } },
      }, slotIcon(providerType(chain, p), 14, colour), `${p.out}${p.late ? " (late!)" : ""}`);
    }),
  );
}

/**
 * Where the right mouse button (or a long press) was last pressed, until something else is pressed: the menu it opens opens there, not at the widget or the module it belongs to (a wide module would put
 * it far from the pointer). Watched once for all strips.
 */
let contextPoint: { x: number; y: number } | null = null;

/**
 * Room for the bar of the published names (in the last Track it covered the output slots). The bar is fixed at the bottom of the window; while a Track is in connect mode
 * the element that scrolls the Tracks gets room under them as high as the bar, so every Track can be scrolled above it. The strip that made the room takes it away.
 */
let busRoom: { owner: HTMLElement; scroller: HTMLElement; watch: ResizeObserver } | null = null;
const scrollerOf = (el: HTMLElement): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") return p;
  }
  return null;
};
function makeBusRoom(owner: HTMLElement, bar: HTMLElement | null): boolean {
  if (!bar) {
    if (busRoom?.owner === owner) {
      busRoom.watch.disconnect();
      busRoom.scroller.style.paddingBottom = "";
      busRoom = null;
    }
    return false;
  }
  const scroller = scrollerOf(owner);
  if (!scroller) return false;
  const fresh = busRoom?.owner !== owner;
  if (busRoom && fresh) busRoom.scroller.style.paddingBottom = "";
  busRoom?.watch.disconnect();
  const size = (): void => { scroller.style.paddingBottom = `${Math.ceil(bar.getBoundingClientRect().height)}px`; };
  const watch = new ResizeObserver(size);
  watch.observe(bar);
  busRoom = { owner, scroller, watch };
  size();
  return fresh;
}
let contextWatched = false;
function watchContextPoint(): void {
  if (contextWatched || typeof window === "undefined") return;
  contextWatched = true;
  window.addEventListener("contextmenu", (ev) => {
    // (the Menu key gives no place: the menu keeps its anchor)
    contextPoint = ev.clientX === 0 && ev.clientY === 0 ? null : { x: ev.clientX, y: ev.clientY };
  }, true);
  window.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 2) contextPoint = null;
  }, true);
}
watchContextPoint();

/**
 * The two columns of a menu item: the label, and at the right what it stands at now: its `value`, or what its label says in brackets after an ellipsis (`range… (20 to 400)`)
 * or after `reset to default` and `sync to Cross`; a ✓ in front of the label is the value of an item that is on; an item that opens a submenu has ▸. An action has nothing there.
 */
function columnsOf(it: PopupItem): { label: string; value: string } {
  let label = it.label;
  let value = it.value ?? "";
  if (label.endsWith(" ▸")) {
    label = label.slice(0, -2);
    if (!value) value = "▸";
  } else if (it.sub && !value) value = "▸";
  if (label.startsWith("✓ ")) {
    label = label.slice(2);
    if (!value) value = "✓";
  }
  label = label.replace(/^\s+/, "");
  const m = /^(.*?(?:…|reset to default|sync to Cross)) \((.*)\)$/.exec(label);
  if (m && !it.value) {
    label = m[1];
    value = m[2];
  }
  return { label, value };
}

/** A submenu whose items are options, one ticked (a ✓ in front): the names, which one is on, and what picking one does. Null: it is a submenu of other things (it stays one). */
function optionsOf(it: PopupItem): { labels: string[]; current: number; enabled: boolean[]; pick(k: number): void } | null {
  const kids = (it.children ?? []).filter((c) => !c.sep);
  if (kids.length < 2 || kids.some((c) => c.children || c.input || c.swatches)) return null;
  const marked = kids.map((c) => /^(✓ | {4})/.test(c.label));
  if (!marked.every((x) => x) || !kids.some((c) => c.label.startsWith("✓ "))) return null;
  return {
    labels: kids.map((c) => c.label.replace(/^(✓ | {4})/, "")),
    current: kids.findIndex((c) => c.label.startsWith("✓ ")),
    enabled: kids.map((c) => c.enabled),
    pick: (k) => kids[k]?.run(),
  };
}

/** the Help of a menu: the page of what it is about, at its place, in a new tab. A control is found by the name its definition gives it, not a name the user gave */
function helpItem(p: Popup): PopupItem {
  const mod = chain.modules[p.m];
  const about = (): HelpAbout => {
    if (p.help) return p.help;
    if (!mod || p.anchorPage) return { track: true };
    const kind = MODULE_KINDS.find((k) => k.type === mod.type);
    const fresh = kind?.make("help", 0);
    const t = p.target;
    if ("knob" in t) return { module: mod.type, name: fresh?.knobs.find((k) => k.id === t.knob)?.label ?? mod.knobs.find((k) => k.id === t.knob)?.label ?? t.knob };
    if ("choice" in t) return { module: mod.type, name: fresh?.choices?.find((c) => c.id === t.choice)?.label ?? mod.choices?.find((c) => c.id === t.choice)?.label ?? t.choice };
    if (t.slot) return { module: mod.type, name: t.slot, part: "in" };
    return { module: mod.type };
  };
  return { label: "Help", key: "Help", enabled: true, run: () => { const url = helpUrl(about()); st.popup = null; rerender(); window.open(url, "_blank", "noopener"); } };
}

function popupEl(): HTMLElement | null {
  const p = st.popup;
  if (!p) return null;
  // a menu opens where it was asked for: a submenu where its menu was, a menu of the right mouse button at the pointer
  if (!p.point) {
    if (p.parent?.point) p.point = p.parent.point;
    else if (contextPoint && !p.parent) {
      p.point = contextPoint;
      contextPoint = null;
    }
  }
  const entry = p.entry;
  let entryInput: HTMLInputElement | null = null;
  const entryNodes = (): HTMLElement[] => {
    if (!entry) return [];
    const hint = h("div", { class: "pophint", text: entry.hint });
    const key = `entry\u0001${p.m}\u0001${p.title}`;
    const input = h("input", { class: "popinput", attrs: { type: "text", value: drafts.get(key)?.text ?? entry.value, spellcheck: "false", autocomplete: "off", enterkeyhint: "done", ...(entry.numeric ? { inputmode: "numeric" } : {}) } });
    entryInput = input;
    let savedValue = entry.value;
    input.addEventListener("input", () => {
      if (input.value === savedValue) drafts.delete(key);
      else drafts.set(key, { text: input.value, commit: entry.commit });
    });
    input.addEventListener("blur", () => {
      if (st.popup !== p || input.value === savedValue) return;
      drafts.delete(key);
      const wrong = commitOnBlur(p, () => entry.commit(input.value));
      if (wrong) input.value = savedValue;
      else savedValue = input.value;
      hint.textContent = entry.hint;
      hint.classList.remove("bad");
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        drafts.delete(key);
        const pending = [...drafts.values()];
        const wrong = entry.commit(input.value);
        if (!wrong && pending.length) commitDrafts(pending);
        if (wrong) {
          hint.textContent = wrong;
          hint.classList.add("bad");
          input.select();
        }
      } else if (ev.key === "Escape") {
        dismissPopup();
      }
      ev.stopPropagation();
    });
    const lb = entry.learn
      ? h("button", { class: `learnbtn${learning ? " on" : ""}`, text: learning ? "listening… tap to stop" : "learn", title: "listen for the next key or controller of this Track's input" })
      : null;
    if (lb && entry.learn) {
      const want = entry.learn;
      lb.addEventListener("click", () => {
        learning = !learning;
        opts.learn?.(learning ? want.kind : null, learning ? want.done : undefined, want.source);
        // no redraw: the field keeps what was typed
        lb.textContent = learning ? "listening… tap to stop" : "learn";
        lb.classList.toggle("on", learning);
      });
    }
    return [input, ...(lb ? [lb] : []), hint];
  };
  /** a row of colours in the popup: what a module can be coloured with (the colours of the Tracks) */
  const swatchRow = (sw: NonNullable<PopupItem["swatches"]>, title: string): HTMLElement =>
    h("div", { class: "pswatches", title }, ...STRIP_HUES.map((hue) =>
      h("button", { class: `pswatch${sw.current === hue ? " on" : ""}`, style: `--sw:${hue}`, title: `colour ${hue}`, on: { click: () => {
        const pick = () => sw.pick(hue);
        if (opts.colourEdit) opts.colourEdit(pick);
        else pick();
      } } })));
  // an item with children has a flyout menu that opens beside it while the mouse is over it (fixed in the window, so the scrolling of the menu does not cut it off)
  // (no item is lit when a menu opens, the menus are worked with the mouse, and a lit first item hid the line under it; the hover shows where the mouse is)
  const flyoutItem = (it: PopupItem, on: boolean): HTMLElement => {
    const cols = columnsOf(it);
    // a submenu of options (one of them ticked): a field in the right column to pick from, no submenu
    const choice = optionsOf(it);
    if (choice) {
      const sel = h("select", { class: "pselect", title: it.label }) as HTMLSelectElement;
      choice.labels.forEach((name, k) => sel.append(h("option", { text: name, attrs: { value: String(k), ...(k === choice.current ? { selected: "" } : {}), ...(choice.enabled[k] ? {} : { disabled: "" }) } })));
      if (choice.current < 0) sel.selectedIndex = -1;
      // a setting that does not apply now shows what it stands at, dimmed
      if (!it.enabled) sel.disabled = true;
      sel.addEventListener("change", () => {
        const k = Number(sel.value);
        const from = st.popup?.point;
        choice.pick(k);
        if (from && st.popup && !st.popup.point) st.popup.point = from;
      });
      sel.addEventListener("keydown", (ev) => ev.stopPropagation());
      return h("label", { class: "pitem prow pchoice" }, h("span", { class: "plabel", text: cols.label }), sel);
    }
    // what an item opens (an entry field, another menu) opens where this menu is
    const button = h("button", { class: `pitem prow${on ? " on" : ""}${it.late ? " late" : ""}`, attrs: { ...(it.enabled ? {} : { disabled: "" }), ...(it.title ? { title: it.title } : {}) }, on: { click: () => {
      if (!it.enabled) return;
      const from = st.popup?.point;
      it.run();
      if (from && st.popup && !st.popup.point) st.popup.point = from;
    } } }, h("span", { class: "plabel", text: cols.label }), menuValueEl(cols.value));
    if (it.colour) {
      button.classList.add("coloured");
      button.style.setProperty("--pc", it.colour);
    }
    if (!it.children || !it.enabled) return button;
    const fly = h("div", { class: "popup flyout", attrs: { role: "menu" } }, ...orderMenu(it.children, LINE).map((c) => (c.sep ? h("div", { class: "psep" }) : flyoutItem(c, false))));
    const wrap = h("div", { class: "psubwrap" }, button, fly);
    let closing: number | undefined;
    wrap.addEventListener("mouseenter", () => {
      window.clearTimeout(closing);
      wrap.parentElement?.querySelectorAll(":scope > .psubwrap.open").forEach((o) => o !== wrap && o.classList.remove("open"));
      wrap.classList.add("open");
      const b = button.getBoundingClientRect();
      const f = fly.getBoundingClientRect();
      // to the right of the item (a little over it, so the mouse does not leave on the way), to its left when there is no room, always inside the window
      let x = b.right - 4;
      if (x + f.width > window.innerWidth - 4) x = Math.max(4, b.left - f.width + 4);
      const y = Math.max(4, Math.min(b.top - 4, window.innerHeight - f.height - 4));
      fly.style.left = `${x}px`;
      fly.style.top = `${y}px`;
    });
    wrap.addEventListener("mouseleave", () => {
      closing = window.setTimeout(() => wrap.classList.remove("open"), 160);
    });
    return wrap;
  };
  /** an item that is a text field in the menu (a name, a label): its label in front, Enter commits, what is wrong is said under it; what is typed and not taken yet is kept while the menu is
   * drawn again (another item of it was used) and taken when the menu is closed by a press elsewhere */
  const inputItem = (it: PopupItem): HTMLElement => {
    const inp = it.input!;
    const key = `${p.title}\u0001${it.label}`;
    const draft = drafts.get(key);
    const field = h("input", { class: "pinput", attrs: { type: "text", value: draft?.text ?? inp.value, spellcheck: "false", autocomplete: "off", enterkeyhint: "done", ...(inp.max ? { maxlength: String(inp.max) } : {}) }, title: inp.hint }) as HTMLInputElement;
    const why = h("div", { class: "pinput-why" });
    let savedValue = inp.value;
    const commit = (text: string): string | null => inp.validate?.(text) ?? inp.commit(text);
    const showProblem = (problem: string | null): void => {
      const warning = problem ? null : inp.warn?.(field.value);
      why.textContent = problem ?? warning ?? "";
      why.classList.toggle("warn", !!warning);
      field.classList.toggle("warn", !!warning);
      field.classList.toggle("bad", !!problem);
      field.setAttribute("aria-invalid", String(!!problem));
    };
    if (inp.validate || inp.warn) showProblem(inp.validate?.(field.value) ?? null);
    field.addEventListener("input", () => {
      if (inp.validate || inp.warn) showProblem(inp.validate?.(field.value) ?? null);
      if (field.value === savedValue) drafts.delete(key);
      else drafts.set(key, { text: field.value, commit });
    });
    field.addEventListener("blur", () => {
      if (st.popup !== p || field.value === savedValue) return;
      drafts.delete(key);
      const wrong = commitOnBlur(p, () => commit(field.value));
      if (wrong) field.value = savedValue;
      else savedValue = field.value;
      showProblem(null);
    });
    field.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        drafts.delete(key);
        const pending = [...drafts.values()];
        const wrong = commit(field.value);
        if (!wrong && st.popup === p) savedValue = field.value;
        if (!wrong && !st.popup && pending.length) commitDrafts(pending);
        if (wrong) {
          showProblem(wrong);
          field.select();
        }
      } else if (ev.key === "Escape") {
        // (Escape: what was typed is dropped)
        drafts.clear();
        dismissPopup();
      }
    });
    // (a field that does not apply now shows what it stands at, dimmed, as a choice does)
    if (!it.enabled) field.disabled = true;
    return h("div", { class: `pinput-row${it.enabled ? "" : " off"}` }, h("label", { class: "pinput-label" }, h("span", { text: it.label, style: `min-width:${labelW}` }), field), why);
  };
  // (the fields of one menu begin in one line)
  const inlineRows = (items: readonly PopupItem[]): PopupItem[] =>
    items.flatMap((item) => item.rows ? inlineRows(item.rows()) : [item]);
  // (Help in a right-click menu: one that ends with its path; not in a submenu, a list to pick from or a question)
  const items = inlineRows([...p.items, ...(!p.entry && !p.parent && p.items.some((x) => x.chain) ? [helpItem(p)] : [])]);
  const labelW = fieldLabelWidth(items.filter((x) => x.input).map((x) => x.label));
  const pop = h("div", { class: `popup${entry ? " entry" : ""}`, attrs: { role: "menu" } },
    // every menu stays open until an item is picked or it is closed: a close button in its corner (the entry field closes with Enter and Escape)
    entry
      ? h("div", { class: "ptitle", text: p.title })
      : h("div", { class: "ptitle closable" }, h("span", { text: p.title }), h("button", { class: "pclose", text: "✕", title: "close the menu", on: { click: () => { commitDrafts(); st.popup = null; rerender(); } } })),
    ...(entry ? entryNodes() : orderMenu(items, LINE).map((it, i) =>
      it.swatches ? swatchRow(it.swatches, it.title ?? "the colour of this module") : it.sep ? h("div", { class: "psep" }) : it.input ? inputItem(it) : flyoutItem(it, false),
    )),
  );
  // the entry field takes the keyboard at once, its text selected
  if (entry) queueMicrotask(() => {
    const input: HTMLInputElement | null = entryInput;
    input?.focus();
    input?.select();
  });
  // the popup opens at the thing it belongs to: below it, or above when there is no room, inside the window
  queueMicrotask(() => {
    const strip = pop.offsetParent as HTMLElement | null;
    // look inside this strip only: every Track has a module called midi-in
    const card = chain.modules[p.m] ? (root.querySelector(`.mod[data-id="${chain.modules[p.m].id}"]`) as HTMLElement | null) : null;
    const t = p.target;
    const owner = p.anchor ?? ("knob" in t ? `.knob[data-knob="${t.knob}"], [data-knob="${t.knob}"]` : "choice" in t ? `.w-cell.button[data-slot="${t.choice}"], [data-choice="${t.choice}"]` : t.slot ? `.sock[data-slot="${t.slot}"], .w-cell.button[data-slot="${t.slot}"]` : "");
    const anchor = (p.anchorPage ? root.querySelector(p.anchorPage) : null) ?? (owner && card?.querySelector(owner)) ?? card;
    if (!strip || (!anchor && !p.point)) return;
    const sr = strip.getBoundingClientRect();
    const ar = (anchor || strip).getBoundingClientRect();
    // (never under the bar at the top of the page: a tall menu begins below it)
    const topMin = Math.max(4, (document.querySelector("header.rackhead")?.getBoundingClientRect().bottom ?? 0) + 4);
    pop.style.maxHeight = `${window.innerHeight - topMin - 8}px`;
    const pr = pop.getBoundingClientRect();
    let x = ar.left - sr.left;
    let y = ar.bottom - sr.top + 4;
    if (ar.bottom + 4 + pr.height > window.innerHeight && ar.top - 4 - pr.height > 0) y = ar.top - sr.top - pr.height - 4;
    // the + frame is at the end of the strip: the picker opens to its left, level with it
    if (p.anchorPage) {
      x = ar.left - sr.left - pr.width - 6;
      y = ar.top - sr.top;
    }
    // a menu of the right mouse button: at the pointer, to its left and above it when there is no room to the right or below
    if (p.point) {
      x = (p.point.x + pr.width + 4 > window.innerWidth ? p.point.x - pr.width : p.point.x) - sr.left;
      y = (p.point.y + pr.height + 4 > window.innerHeight ? p.point.y - pr.height : p.point.y) - sr.top;
    }
    x = Math.max(-sr.left + 4, Math.min(x, window.innerWidth - sr.left - pr.width - 4));
    // and always inside the window
    y = Math.max(topMin, Math.min(sr.top + y, window.innerHeight - pr.height - 4)) - sr.top;
    pop.style.left = `${x}px`;
    pop.style.top = `${y}px`;
  });
  return pop;
}

/** A drag must not end connect mode: the click that follows a drag is not an "empty click". */
let justDragged = false;

function endDrag(): void {
  justDragged = true;
  setTimeout(() => {
    justDragged = false;
  }, 0);
}

/** Pointer capture fails for pointers that are not active (synthetic events in tests); the drag still works without it. */
function capture(el: Element, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    // not an active pointer
  }
}

/** After modules moved, connect mode follows its module to the new place and offers the new candidates. */
function remapConnecting(c: Connecting, id: string): void {
  const m = chain.modules.findIndex((x) => x.id === id);
  if (m < 0) {
    st.connecting = null;
    return;
  }
  c.m = m;
  c.list = c.adding ? MODULE_VIEWS[chain.modules[m].type]?.rows?.candidates?.(rowHost, m) ?? [] : listFor(m, c.target);
  c.at = Math.min(c.at, Math.max(0, c.list.length - 1));
}

/** Drag a module header to move the module; the processing order and the connections follow (moveModule). */
function headDrag(ev: PointerEvent, mi: number): void {
  const head = ev.currentTarget as HTMLElement;
  if ((ev.target as HTMLElement).closest("button")) return;
  // the right mouse button opens the menu of the module (it works on the selection: it must stay as it is)
  if (ev.pointerType === "mouse" && ev.button !== 0) return;
  // the selection, as in a file manager: Ctrl+click adds or takes out one module; Shift+click selects from the anchor to this one (Ctrl+Shift: adds that), Shift+drag the neighbours the pointer passes
  if (ev.shiftKey) {
    rangeSelect(ev, head, mi, ev.ctrlKey || ev.metaKey);
    return;
  }
  if (ev.ctrlKey || ev.metaKey) {
    ev.preventDefault();
    st.anchor = chain.modules[mi]?.id ?? null;
    toggleSelected(chain.modules[mi]?.id);
    return;
  }
  // a module of a selection of neighbours (more than one): they move together
  const block = st.connecting ? null : selectedBlock(mi);
  if (block) {
    groupDrag(ev, head, block[0], block[1], mi);
    return;
  }
  const modEl = head.closest(".mod") as HTMLElement;
  const row = modEl.parentElement as HTMLElement;
  ev.preventDefault();
  capture(head, ev.pointerId);
  const mods = Array.from(row.children) as HTMLElement[];
  const x0 = ev.clientX;
  const scroll0 = row.scrollLeft;
  // positions in the content of the row, so scrolling while dragging does not disturb them
  const rects = mods.map((e) => e.getBoundingClientRect());
  const centres = rects.map((r) => r.left + r.width / 2 + scroll0);
  // while connecting, no consumer may be moved in front of its producer
  const [lo, hi] = st.connecting ? dependencyLimits(chain, mi) : moveLimits(chain, mi);
  // the dragged module stays between the first and the last place it may take, and the chain does not
  // scroll past its original end (a transform would otherwise grow the scrollable area)
  const minDx = rects[lo].left - rects[mi].left;
  const maxDx = rects[hi].right - rects[mi].width - rects[mi].left;
  const maxScroll = row.scrollWidth - row.clientWidth;
  // the modules in between make room while dragging, so the landing place is visible
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const width = modEl.getBoundingClientRect().width + gap;
  let moved = false;
  let target = mi;
  let pointerX = x0;
  let frame = 0;

  // in connect mode the output panels of the modules that would stand in front of the connecting module show up
  const revealOutputs = () => {
    const c = st.connecting;
    if (!c) return;
    const final = (i: number) => (i === mi ? target : mi < target && i > mi && i <= target ? i - 1 : target < mi && i >= target && i < mi ? i + 1 : i);
    const cf = final(c.m);
    mods.forEach((e, i) => {
      const panel = e.querySelector<HTMLElement>(":scope > .outs");
      if (panel) panel.hidden = !(final(i) < cf);
    });
  };

  const place = () => {
    modEl.classList.add("dragging");
    const dx = Math.max(minDx, Math.min(maxDx, pointerX - x0 + row.scrollLeft - scroll0));
    modEl.style.transform = `translateX(${dx}px)`;
    const px = pointerX + row.scrollLeft;
    let t = 0;
    centres.forEach((c, i) => {
      if (i !== mi && c < px) t += 1;
    });
    target = Math.max(lo, Math.min(hi, t));
    revealOutputs();
    mods.forEach((e, i) => {
      if (i === mi) return;
      const dx = target > mi && i > mi && i <= target ? -width : target < mi && i >= target && i < mi ? width : 0;
      e.style.transform = dx === 0 ? "" : `translateX(${dx}px)`;
    });
  };

  // near the left or right edge of the strip the chain scrolls by itself, faster the closer to the edge
  const tick = () => {
    const r = row.getBoundingClientRect();
    const zone = 70;
    let v = 0;
    if (pointerX < r.left + zone) v = -Math.min(1, (r.left + zone - pointerX) / zone) * 20;
    else if (pointerX > r.right - zone) v = Math.min(1, (pointerX - (r.right - zone)) / zone) * 20;
    if (v !== 0) {
      row.scrollLeft = Math.max(0, Math.min(maxScroll, row.scrollLeft + v));
      place();
    }
    frame = requestAnimationFrame(tick);
  };

  const move = (e: PointerEvent) => {
    if (gesture.pinching) return;
    pointerX = e.clientX;
    if (!moved && Math.abs(e.clientX - x0) < 4) return;
    if (!moved) {
      moved = true;
      frame = requestAnimationFrame(tick);
    }
    place();
  };
  const up = () => {
    head.removeEventListener("pointermove", move);
    head.removeEventListener("pointerup", up);
    cancelAnimationFrame(frame);
    modEl.classList.remove("dragging");
    for (const e of mods) e.style.transform = "";
    if (moved) endDrag();
    if (moved && target !== mi) {
      const title = chain.modules[mi].title;
      const c = st.connecting;
      const cid = c ? chain.modules[c.m].id : "";
      const next = moveModule(chain, mi, target);
      chain = next;
      if (c) remapConnecting(c, cid);
      st.m = target;
      st.i = 0;
      apply(next, `moved ${title}`);
    } else if (moved) {
      rerender();
    } else {
      st.connecting = null;
      st.m = mi;
      st.i = Math.min(st.i, Math.max(0, items(chain.modules[mi]).length - 1));
      clickedHeader(mi);
      rerender();
    }
  };
  head.addEventListener("pointermove", move);
  head.addEventListener("pointerup", up);
}

/** A click on a header without a key and without a drag: the selection stays as it is (only Shift and Ctrl select); this module is the anchor of a Shift+click. */
function clickedHeader(mi: number): void {
  st.anchor = chain.modules[mi]?.id ?? st.anchor;
}

/** The ids of the modules from place `a` to place `b` (either order). */
function rangeIds(a: number, b: number): string[] {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return chain.modules.slice(Math.max(0, lo), hi + 1).map((m) => m.id);
}

/**
 * Shift on a header. A click selects the modules from the anchor (the last module clicked without Shift; none: this one) to this one; a drag selects the neighbours from this module to
 * the one under the pointer, as it moves (and this module is the anchor afterwards). With Ctrl the range is added to what was selected before, else it replaces it.
 */
function rangeSelect(ev: PointerEvent, head: HTMLElement, mi: number, add: boolean): void {
  ev.preventDefault();
  capture(head, ev.pointerId);
  const row = (head.closest(".mod") as HTMLElement).parentElement as HTMLElement;
  const mods = (Array.from(row.children) as HTMLElement[]).slice(0, chain.modules.length);
  const before = add ? new Set(st.sel) : new Set<string>();
  const anchorAt = chain.modules.findIndex((m) => m.id === st.anchor);
  const x0 = ev.clientX;
  let dragging = false;
  let last = -1;
  const show = (from: number, to: number): void => {
    st.sel = new Set([...before, ...rangeIds(from, to)]);
    // only the frames of the modules change: no redraw of the strip under the pointer
    for (const [i, e] of mods.entries()) e.classList.toggle("selected", st.sel.has(chain.modules[i].id));
  };
  show(anchorAt >= 0 ? anchorAt : mi, mi);
  const under = (x: number): number => {
    for (const [i, e] of mods.entries()) if (x < e.getBoundingClientRect().right) return i;
    return mods.length - 1;
  };
  const move = (e: PointerEvent): void => {
    if (!dragging && Math.abs(e.clientX - x0) < 4) return;
    dragging = true;
    const i = under(e.clientX);
    if (i === last) return;
    last = i;
    show(mi, i);
  };
  const up = (e: PointerEvent): void => {
    head.removeEventListener("pointermove", move);
    head.removeEventListener("pointerup", up);
    // where the pointer was let go counts too (the last move may have been before it)
    move(e);
    if (dragging || anchorAt < 0) st.anchor = chain.modules[mi]?.id ?? null;
    st.m = mi;
    rerender();
  };
  head.addEventListener("pointermove", move);
  head.addEventListener("pointerup", up);
}

/** The first and the last place of the selection when module `mi` is in it, it has more than one module and they are neighbours; null otherwise. */
function selectedBlock(mi: number): [number, number] | null {
  if (!st.sel.has(chain.modules[mi]?.id) || st.sel.size < 2) return null;
  const at = chain.modules.flatMap((m, i) => (st.sel.has(m.id) ? [i] : []));
  if (at.length !== st.sel.size || at[at.length - 1] - at[0] + 1 !== at.length) return null;
  return [at[0], at[at.length - 1]];
}

/**
 * Drag the header of a module of a block of selected neighbours (`b0` .. `b1`): the block moves as a whole. It follows the pointer inside the places it may take (`blockLimits`), the
 * other modules make room, and it lands where its middle is among the others.
 */
function groupDrag(ev: PointerEvent, head: HTMLElement, b0: number, b1: number, mi: number): void {
  const row = (head.closest(".mod") as HTMLElement).parentElement as HTMLElement;
  ev.preventDefault();
  capture(head, ev.pointerId);
  const n = chain.modules.length;
  const mods = (Array.from(row.children) as HTMLElement[]).slice(0, n);
  const count = b1 - b0 + 1;
  const x0 = ev.clientX;
  const scroll0 = row.scrollLeft;
  const rects = mods.map((e) => e.getBoundingClientRect());
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const restIdx = mods.map((_e, i) => i).filter((i) => i < b0 || i > b1);
  const start = rects[0].left;
  const blockW = rects[b1].right - rects[b0].left + gap;
  // the left edge of the k-th of the other modules when the block is not there (and of the block when it is put at place k)
  const leftAt = (k: number): number => start + restIdx.slice(0, k).reduce((s, i) => s + rects[i].width + gap, 0);
  const [lo, hi] = blockLimits(chain, b0, count);
  const minDx = leftAt(lo) - rects[b0].left;
  const maxDx = leftAt(hi) - rects[b0].left;
  const maxScroll = row.scrollWidth - row.clientWidth;
  let moved = false;
  let target = b0;
  let pointerX = x0;
  let frame = 0;

  const place = (): void => {
    const dx = Math.max(minDx, Math.min(maxDx, pointerX - x0 + row.scrollLeft - scroll0));
    const mid = (rects[b0].left + rects[b1].right) / 2 + dx;
    let t = 0;
    for (const i of restIdx) if (rects[i].left + rects[i].width / 2 < mid) t += 1;
    target = Math.max(lo, Math.min(hi, t));
    for (let i = b0; i <= b1; i++) {
      mods[i].classList.add("dragging");
      mods[i].style.transform = `translateX(${dx}px)`;
    }
    restIdx.forEach((i, r) => {
      const want = leftAt(r) + (r >= target ? blockW : 0);
      const d = want - rects[i].left;
      mods[i].style.transform = Math.abs(d) < 0.5 ? "" : `translateX(${d}px)`;
    });
  };

  // near the left or right edge of the strip the chain scrolls by itself, faster the closer to the edge
  const tick = (): void => {
    const r = row.getBoundingClientRect();
    const zone = 70;
    let v = 0;
    if (pointerX < r.left + zone) v = -Math.min(1, (r.left + zone - pointerX) / zone) * 20;
    else if (pointerX > r.right - zone) v = Math.min(1, (pointerX - (r.right - zone)) / zone) * 20;
    if (v !== 0) {
      row.scrollLeft = Math.max(0, Math.min(maxScroll, row.scrollLeft + v));
      place();
    }
    frame = requestAnimationFrame(tick);
  };

  const move = (e: PointerEvent): void => {
    if (gesture.pinching) return;
    pointerX = e.clientX;
    if (!moved && Math.abs(e.clientX - x0) < 4) return;
    if (!moved) {
      moved = true;
      frame = requestAnimationFrame(tick);
    }
    place();
  };
  const up = (): void => {
    head.removeEventListener("pointermove", move);
    head.removeEventListener("pointerup", up);
    cancelAnimationFrame(frame);
    for (const e of mods) {
      e.classList.remove("dragging");
      e.style.transform = "";
    }
    if (moved) endDrag();
    if (moved && target !== b0) {
      const next = moveBlock(chain, b0, count, target);
      st.m = mi - b0 + target;
      st.i = 0;
      apply(next, `moved ${countText(count)}`);
    } else if (moved) {
      rerender();
    } else {
      // a click without a drag: as on any header
      st.connecting = null;
      st.m = mi;
      st.i = Math.min(st.i, Math.max(0, items(chain.modules[mi]).length - 1));
      clickedHeader(mi);
      rerender();
    }
  };
  head.addEventListener("pointermove", move);
  head.addEventListener("pointerup", up);
}

/** The chain row: dragging an empty area scrolls it sideways, and the scroll position is kept. */
function chainEl(): HTMLElement {
  const row = h("div", { class: "chain" }, ...chain.modules.map((m, i) => moduleEl(i, m)),
    // (an empty Track shows only the + frame, the hint is gone)
    h("button", { class: "addmod", title: "add a module at the end (the module menu adds one before or after a module)", on: { click: () => openAddMenu(chain.modules.length, true) } }, "+"));
  // the right mouse button on an empty place of the Track: the menu of the strip (a module has its own menu)
  row.addEventListener("contextmenu", (ev) => {
    if (ev.defaultPrevented || (ev.target as HTMLElement).closest(".mod")) return;
    ev.preventDefault();
    openStripMenu(ev.clientX, ev.clientY);
  });
  row.addEventListener("scroll", () => {
    st.scroll = row.scrollLeft;
  });
  row.addEventListener("wheel", (ev) => {
    const d = ev.shiftKey ? ev.deltaY || ev.deltaX : Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : 0;
    if (d === 0) return;
    row.scrollLeft += d;
    ev.preventDefault();
  }, { passive: false });
  // the middle button drags the Track from anywhere in it (the modules are so full that a free place to drag is hard to find): the Track takes it before any widget
  // (in the capture phase), and the browser does nothing of its own with it here (no autoscroll, no paste)
  row.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 1) return;
    ev.preventDefault();
    ev.stopPropagation();
    pan(ev);
  }, true);
  for (const type of ["mousedown", "mouseup", "auxclick"]) {
    row.addEventListener(type, (ev) => {
      if ((ev as MouseEvent).button !== 1) return;
      ev.preventDefault();
      ev.stopPropagation();
    }, true);
  }
  // a widget locked by hand takes no press of the left button, no click and no double click: the Track has them before it (in the capture phase), so a drag on it scrolls as
  // anywhere else in a module; its menu (the right mouse button) is its own as before
  row.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !(ev.target as HTMLElement).closest(".frozen")) return;
    ev.stopPropagation();
    pan(ev);
  }, true);
  for (const type of ["mousedown", "click", "dblclick"]) {
    row.addEventListener(type, (ev) => {
      if ((ev as MouseEvent).button !== 0 || !(ev.target as HTMLElement).closest(".frozen")) return;
      ev.stopPropagation();
      ev.preventDefault();
    }, true);
  }
  row.addEventListener("pointerdown", (ev) => {
    const t = ev.target as HTMLElement;
    // only the left button (or a finger) pans: a press of the right button that took the pointer would send the menu event that follows to the strip, which opened the menu of
    // the Track for a right-click anywhere in a module
    if (ev.button !== 0) return;
    // entry fields keep their own mouse behaviour (selecting text by dragging)
    if (t.closest(INTERACTIVE)) return;
    pan(ev);
  });
  function pan(ev: PointerEvent): void {
    const t = ev.target as HTMLElement;
    capture(row, ev.pointerId);
    row.classList.add("panning");
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const s0 = row.scrollLeft;
    const rack = row.closest<HTMLElement>(".rack");
    const v0 = rack ? rack.scrollTop : 0;
    const mod = t.closest(".mod");
    let moved = false;
    // the first movement decides: sideways scrolls this strip, up and down scrolls the list of strips
    let axis: "x" | "y" | null = null;
    const move = (e: PointerEvent) => {
      if (gesture.pinching) return;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (axis === null && Math.max(Math.abs(dx), Math.abs(dy)) > 3) axis = Math.abs(dy) > Math.abs(dx) && rack ? "y" : "x";
      if (axis !== null) moved = true;
      if (axis === "x") row.scrollLeft = s0 - dx;
      else if (axis === "y" && rack) rack.scrollTop = v0 - dy;
    };
    const up = () => {
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", up);
      row.classList.remove("panning");
      if (moved) {
        endDrag();
        return;
      }
      // a click of the middle button is no click on the Track (it only drags)
      if (ev.button === 1) return;
      st.connecting = null; // a click on an empty area ends connect mode
      if (mod) {
        st.m = Array.from(row.children).indexOf(mod);
        st.i = Math.min(st.i, Math.max(0, items(chain.modules[st.m]).length - 1));
      } else if (ev.button === 0) {
        // a click beside the modules (past the + frame) is a click outside them: nothing is selected any more
        st.sel.clear();
        st.anchor = null;
      }
      // (the cursor is not drawn: a click that changed nothing else draws nothing)
      settle();
    };
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", up);
  }
  // the element is put into the page right after this call; restore the scroll then
  queueMicrotask(() => {
    row.scrollLeft = st.scroll;
  });
  return row;
}

function renderStrip(): HTMLElement {
  liveKnobs.clear();
  knobTexts.clear();
  liveDisplays.clear();
  liveFields.clear();
  valueWidgets.clear();
  return h("div", {
    class: `strip${st.connecting ? " connecting" : ""}`,
    // anywhere that is not a socket, knob, button or popup is an empty area: it ends connect mode
    on: {
      click: (ev) => {
        if (justDragged) return;
        if (st.connecting && !(ev.target as HTMLElement).closest(".sock, .knob, .field, .button, button, .popup, .buses, input")) {
          st.connecting = null;
          rerender();
        }
      },
    },
  },
    st.connecting ? busBar() : null,
    chainEl(),
    popupEl(),
  );
}

// the first drawing does not tell the page: it is still putting the strip together
root.replaceChildren(renderStrip());
drawn = { chain, sel: selKey(), connecting: st.connecting, popup: st.popup };

return {
  el: root,
  chain: () => {
    return chain;
  },
  setChain: (c, message = "") => apply(c, message),
  setChainQuiet: (c) => {
    chain = c;
    opts.moved?.();
  },
  showKnobs,
  trackItems: () => stripItems(),
  routeText,
  ping,
  setLive,
  setActivity,
  setKnobInput,
  setKnobOn,
  pressButton,
  setChoiceLive,
  updateProbes: (ctx) => probes.update(ctx),
  setKnobText,
  copySelection: () => copySelection(),
  cutSelection: () => cutSelection(),
  pasteClipboard: () => pasteClipboard(),
  selectAll: () => {
    st.sel = new Set(chain.modules.map((m) => m.id));
    rerender();
  },
  clearSelection: () => {
    // (nothing selected: nothing to draw — a redraw would take the canvas away from under a finger playing on it)
    if (st.sel.size === 0) return;
    st.sel.clear();
    rerender();
  },
  hasSelection: () => st.sel.size > 0,
  refit: () => fit(),
  setPublished: (published, publishedTypes, later, hues = new Map(), lateNames = []) => {
    const laterPublished = later && Object.keys(later).length ? later : undefined;
    const publishedLate = lateNames.length ? lateNames : undefined;
    if (published.join("\u0000") === chain.published.join("\u0000") && (publishedLate ?? []).join("\u0000") === (chain.publishedLate ?? []).join("\u0000") &&
        JSON.stringify(publishedTypes) === JSON.stringify(chain.publishedTypes) &&
        JSON.stringify(laterPublished) === JSON.stringify(chain.laterPublished) &&
        hues.size === publishedHues.size && [...hues].every(([name, hue]) => publishedHues.get(name) === hue)) return;
    publishedHues = hues;
    chain = { ...chain, published, publishedTypes, laterPublished, publishedLate };
    draw();
  },
  dispose: () => {
    document.removeEventListener("pointerdown", closePopup, true);
    probes.clear();
  },
  previewConnect,
  isConnecting: () => st.connecting !== null,
  endConnect: () => {
    if (!st.connecting) return;
    st.connecting = null;
    rerender();
  },
  previewRows,
  previewMix,
  previewSelect,
};
}
