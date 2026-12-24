// The drawing that belongs to one module, by module type (the code is in `modules/<name>/view.ts`). The strip view
// asks here for what it does not draw itself.

import type { SysExReply, SysExResult } from "./device-sysex.ts";
import { oscActivity, oscDisplay, oscMenu, oscRows } from "../modules/osc/view.ts";
import type { DisplayCell } from "./widgets/display.ts";
import type { DrumHit, NodeCommand } from "../platform/live.ts";
import { clockActivity, clockDisplay } from "../modules/clock/view.ts";
import { midiInMenu } from "../modules/midi-in/view.ts";
import { arpActivity, arpDisplay } from "../modules/arp/view.ts";
import { falloffShape } from "../modules/echo/core.ts";
import { echoActivity, echoDisplay, echoMenu } from "../modules/echo/view.ts";
import { transposerMenu } from "../modules/transposer/view.ts";
import { mathActivity, mathDisplay, mathModuleMenu, mathPrecisionMenu } from "../modules/math/view.ts";
import { crossfaderActivity, crossfaderDisplay, crossfaderMenu } from "../modules/crossfader/view.ts";
import { scenesActivity, scenesDisplay, scenesMenu } from "../modules/scenes/view.ts";
import { voiceActivity, voiceDisplay } from "../modules/voice/view.ts";
import { progressActivity, progressDisplay, progressKnobHover, progressGrowWidth, progressPreview, progressSide, progressKnobLock, progressKnobMenu, progressMenu } from "../modules/progress/view.ts";
import { selectActivity, selectDisplay, selectMenu } from "../modules/select/view.ts";
import { routeActivity, routeDisplay, routeMenu } from "../modules/route/view.ts";
import { cerberusButtonLook, cerberusMenu } from "../modules/cerberus/view.ts";
import { scaleKeyEl, scaleMenu, scaleViewLayout, scaleActivity } from "../modules/scale/view.ts";
import { funcgenLayout } from "../modules/funcgen/definition.ts";
import { logicRows } from "../modules/logic/view.ts";
import { concatRows } from "../modules/concat/view.ts";
import { integraActivity, integraDisplay, integraMenu } from "../modules/integra/view.ts";
import { removeControl } from "../modules/integra/ops.ts";
import { integraWidth } from "../modules/integra/model.ts";
import { knobsKnobMenu, knobsMenu } from "../modules/knobs/view.ts";
import { funcgenActivity, funcgenDisplay, funcgenMenu, funcgenPreview } from "../modules/funcgen/view.ts";
import { keysActivity, keysDisplay, keysPreview } from "../modules/keys/view.ts";
import { headActivity, headDisplay, headMenu, headPlaysAt, headRows } from "../modules/head/view.ts";
import { arpLayout } from "../modules/arp/definition.ts";
import { harmonyActivity, harmonyDisplay, harmonyMenu, harmonyPreview } from "../modules/harmony/view.ts";
import { turingActivity, turingDisplay, turingMenu, turingOutputHue, turingRows } from "../modules/turing/view.ts";
import { drumsActivity, drumsDisplay } from "../modules/drums/view.ts";
import { randomActivity, randomDisplay } from "../modules/random/view.ts";
import { quantizerActivity, quantizerDisplay, quantizerMenu, quantizerPreview } from "../modules/quantizer/view.ts";
import { faderDisplay, faderPreview, faderShow } from "../modules/fader/view.ts";
import type { FaderLive } from "../modules/fader/view.ts";
import type { Chain, InSlot, Knob, LayoutItem, Module, Provider } from "../modules/types.ts";
import { midiOutMenu, midiOutRows } from "../modules/midi-out/view.ts";
import { publishRows } from "../modules/publish/view.ts";
import { textDisplay, textMenu } from "../modules/text/view.ts";
import { curveActivity, curveDisplay, curvePreview } from "../modules/curve/view.ts";
import { repeatRows } from "../modules/repeat/view.ts";
import { indexRows } from "../modules/index/view.ts";
import { countActivity, countDisplay, countRows } from "../modules/count/view.ts";
import { mixActivity, mixButtonLook, mixDisplay, mixLayout, mixMenu, mixSide } from "../modules/mix/view.ts";
import { fenceMenu } from "../modules/fence/view.ts";

/** An entry of a popup menu. */
/** An item of a menu a module view asks for: with `children` it opens a submenu beside it (the mouse over it) or in place of the menu (a tap or click). */
export interface MenuItem {
  label: string;
  /** the item's place in the order of every menu (src/ui/menuorder.ts): its label without the part that changes; a string literal */
  key: string;
  /** one of several items of the same key that keep their order (a run: the voices, a choice's options, lists made from data) */
  series?: boolean;
  enabled?: boolean;
  run?(): void;
  children?: MenuItem[];
  /** Inline rows rebuilt from current settings whenever the popup is drawn. */
  rows?(): MenuItem[];
  /** the menu stays open after the item ran (for an action that is done again and again) */
  keepOpen?: boolean;
  /** a colour bar at the left of the item (a CSS colour): the colour of a scene in a list of scenes */
  colour?: string;
  /** a row of colour swatches in place of the item (the colour of a Mix channel: the page's own picker, as in the menu of a module) */
  swatches?: { current: number; pick(hue: number): void };
  /** what the item stands at now, shown in the right column: `on` / `off` for a switch */
  value?: string;
  /** the tooltip of the item */
  title?: string;
  /** a line between two groups of the menu (no label, no action) */
  sep?: boolean;
  /** a field typed in the menu itself (as `PopupItem.input`: Enter gives the text to `commit`, which returns what is wrong or null; the hits of the Euclidean pattern) */
  input?: { value: string; hint: string; max?: number; validate?(text: string): string | null; warn?(text: string): string | null; commit(text: string): string | null };
}

/** How a module wants one of its input slots that is drawn as a button to look: the name above it (an empty one: none), the text in it, whether it is dim and without effect, and a function that the live state of the module is told to (the lit state). */
export interface ButtonLook {
  label?: string;
  text?: string;
  /** the width of the cell in units, when it is not the width of a button (the Mix's `solo` and `mute`: half a column each) */
  cols?: number;
  /** the height of the cell in units, when it is not the height of a button (the Mix's `solo` and `mute`: as tall as their box, so a column can pack them) */
  rows?: number;
  off?: boolean;
  /** a fill, a fill while lit and a stroke of its own (the Mix's shades of a channel's colour) */
  fill?: string;
  litFill?: string;
  stroke?: string;
  litStroke?: string;
  live?(state: unknown, el: HTMLElement): void;
  /** the press of this button (a module with more than one button slot: the Mix's `mute n` and `solo n`); without it, the module's press is the one of `opts.press` */
  press?(): void;
}

export interface PopupItem {
  label: string;
  /** the item's place in the order of every menu (src/ui/menuorder.ts): its label without the part that changes; a string literal */
  key: string;
  /** one of several items of the same key that keep their order (a run: the voices, a choice's options, lists made from data) */
  series?: boolean;
  rows?(): PopupItem[];
  late?: boolean;
  /** a colour bar at the left of the item (a CSS colour) */
  colour?: string;
  enabled: boolean;
  run(): void;
  /** the item opens a submenu (shown with ▸; the right arrow enters it) */
  sub?: boolean;
  /** the items of a submenu that opens beside this item when the mouse is over it (and replaces the menu on a tap or a click: `run` does that) */
  children?: PopupItem[];
  /** a separator line, not selectable (the other fields are ignored) */
  sep?: boolean;
  /** a row of colour swatches instead of a button (the colour of a module): the hue now, and what a tap on a swatch does */
  swatches?: { current: number; pick(hue: number): void };
  /**
   * a name typed in the menu itself: the item is a text field with its label in front, not an item that opens another popup. Enter gives the text to `commit` (it returns what is
   * wrong with it, shown under the field, or null: taken, the menu closes); Escape closes the menu
   */
  input?: { value: string; hint: string; max?: number; validate?(text: string): string | null; warn?(text: string): string | null; commit(text: string): string | null };
  /** what the item stands at now, shown in the right column of the menu; without it the value is read from the label where it says one (`range… (20 to 400)`) */
  value?: string;
  /** the way up to the menu of the next wider scope: always with a line above it */
  chain?: boolean;
  /** what the item does, as the tooltip of the item (a switch is a check mark, its explanation is here) */
  title?: string;
}

/** What the strip view offers the row code of a module (the modules with rows: Publish, Sequencer, MIDI out). */
export interface RowHost {
  chain(): Chain;
  /** the id of the Track: what the page, the engine and the scenes know it by (`chain.track` is its name) */
  trackId(): string;
  press(id: string): void;
  /** a playback command (goto, queue) to the runtime of a module; never a step of the history */
  nodeCommand(id: string, cmd: NodeCommand): void;
  deviceSysEx(module: string, messages: number[][], reply?: SysExReply): Promise<SysExResult>;
  /** a knob drawn small in a list of controls; `active` false: dimmed, it does nothing now (Integra: the selected tone has no such control) but can still be connected */
  compactKnob(mi: number, m: Module, k: Knob, active: boolean): HTMLElement;
  /** learn: call back with the next controller number or note pitch of the Track's own MIDI in (null ends it) */
  learn?(kind: "cc" | "pitch" | null, done?: (n: number) => void, module?: string): void;
  apply(next: Chain, message: string): void;
  /** the strip changes without a redraw (a slider that is being dragged: a redraw would disturb the drag); `apply` after it is over redraws */
  setSilently(next: Chain): void;
  /** the strip changes and is drawn again, but it is no step of the undo history (which view is shown) */
  applyView(next: Chain): void;
  /** a popup with a row of colours (the hues of the Tracks) and the colour of the module; `pick` gets the hue, or -1 for the colour of the module. `anchor` is a selector in the page that says where it opens */
  /** a small menu at a place in the page (`anchor` is a selector); an item closes it and runs */
  /** a menu of the module's own (a lane, a step); `scope`: the menus of the scopes between it and the module (a Turing step: its lane), put before `Module ▸`; `null` only for a picker opened by a left click (a list to choose from, Integra's Add control and Category): it is no context menu, so it gets no scopes */
  /** `point`: where a menu a left click opens shows (the pointer then; a right click's menu is at the pointer anyway) */
  /** `about`: a lane's or a step's menu, whose Help opens Lanes and steps; without it Help opens the module's page */
  menu(mi: number, title: string, anchor: string, items: MenuItem[], scope?: MenuItem[] | null, point?: { x: number; y: number }, about?: "lane" | "step"): void;
  pickColour(mi: number, title: string, current: number, anchor: string, pick: (hue: number) => void): void;
  closePopup(): void;
  /** the menu of a knob that has no place of its own in the layout (connect it, enter a value) */
  knobMenu(mi: number, knob: string, scope?: MenuItem[]): void;
  /** open the menu of the module at a place (the last line of a menu the module draws with the page's menus, `Module: <name> ▸`) */
  moduleMenu(mi: number, x: number, y: number): void;
  /** open the menu of the Track at a place (the second step up from a menu the module draws itself) */
  trackMenu(x: number, y: number): void;
  /** open the menu of the Project at a place (every menu ends with all the scopes around it) */
  projectMenu(x: number, y: number): void;
  /** the colour of the module that a connected knob takes its value from (a CSS colour), or null when it is not connected */
  knobColour(mi: number, knob: string): string | null;
  knobSample?(mi: number, knob: string): number | undefined;
  /** the scenes of the project: the name and the colour (a hue) of each, in order */
  /** the scenes: their names, colours, and whether they hold no widget yet (an empty scene is drawn without its colour as a background) */
  scenes(): { name: string; hue?: number; empty?: boolean }[];
  /** the editor of the scenes (the Scenes module): the scenes, the widgets in them, and what changes them; null while the page has none */
  sceneEditor(): import("./scenepanel.ts").SceneEditorHost | null;
  stopConnecting(): void;
  /** the colour of the output an input slot is connected to (the colour of a Turing lane, else the colour of its module), or null when it is not connected */
  outputColour(mi: number, slot: string): string | null;
  /** the hue of what input `slot` is connected to: its output's own (a Turing lane), else its module's (null: not connected) */
  outputHue(mi: number, slot: string): number | null;
  /** put the cursor on the module (st.m) */
  select(mi: number): void;
  /** the cursor goes to the last row of `next`, to the row of that slot, or stays inside the module after a row was removed */
  cursorToLast(mi: number, next: Chain): void;
  cursorToSlot(mi: number, next: Chain, slot: string): void;
  cursorAfterRemove(mi: number): void;
  ask(question: string, initial: string): string | null;
  /** the slot widget of a row (its dot, in the colour of its provider) */
  slot(mi: number, m: Module, s: InSlot, selected: boolean): HTMLElement;
  /** the menu of the row's slot */
  openMenu(mi: number, slot: string): void;
  /** a small popup at the slot that asks for a number or a text; `commit` returns an error text, or null when it is done */
  entry(mi: number, slot: string, title: string, value: string, hint: string, numeric: boolean, commit: (text: string) => string | null): void;
  /** connect mode, to pick what a new row takes: the list says what may be picked */
  startPick(mi: number, list: Provider[]): void;
  canResend(): boolean;
  /** send the value of a CC row again */
  resend(cc: number): void;
}

/** The rows of a module: how they look, their menu, and what the + slot does. */
export interface RowView {
  /** the rows take an output of another module (disconnected to begin with): the name they show is what they take */
  providerRows?: boolean;
  /** appended to the tooltip of the slot of a row */
  how?: string;
  /** the module menu label for the same action as the + slot */
  addMenuLabel?: string | ((m: Module) => string);
  /** further capacity checks beyond the module’s lane slots */
  canAdd?(m: Module): boolean;
  /** the tooltip of the + slot */
  addTitle: string;
  /** the element of one row; without it a row is the plain slot */
  row?(host: RowHost, mi: number, m: Module, s: InSlot, selected: boolean): HTMLElement;
  /** the entries the menu of a row's slot gets, after the general ones */
  menu?(host: RowHost, mi: number, m: Module, slot: string): PopupItem[];
  /** a tap on the + slot */
  add(host: RowHost, mi: number, m: Module): void;
  /** the outputs a new row may take while one is picked (connect mode) */
  candidates?(host: RowHost, mi: number): Provider[];
  /** an output was picked for a new row */
  picked?(host: RowHost, mi: number, p: Provider): void;
}

export type { FaderLive };

/** What a module's display gives the strip view: its element and a way to redraw it from numbers (`at` is what the module puts in it). */
export interface ModuleDisplay {
  el: HTMLElement;
  oscPaint?(): void;
  set(value: number, at?: number[]): void;
  /** the notes that are held, oldest first: a dot for each (green in the middle, or red `offset` semitones to the side where a note was moved) */
  mark?(notes: { offset?: number }[]): void;
  /** the Drums module: what became of the last note of each channel (played, or why not): the channels flash */
  hits?(state: { hits: DrumHit[]; now: number; flashMs: number }): void;
  /** a scope: what the live path knows of the module now (a Random's value, cycle and place in the cycle) */
  scope?(state: unknown): void;
  /** the Turing module: the loops with their heads and the memory slots */
  turing?(state: import("../modules/turing/view.ts").TuringViewState): void;
  /** the Arp: the step of the cycle that was played last */
  arp?(state: import("../modules/arp/live.ts").ArpViewState): void;
  /** the Head: the tape and where the head is */
  head?(state: import("../modules/head/live.ts").HeadViewState): void;
  /** the Echo: the settings now, the pan of each echo and which repetitions sound */
  echo?(state: import("../modules/echo/live.ts").EchoViewState): void;
  /** the function generator: the level that runs and its place along the curve */
  funcgen?(state: import("../modules/funcgen/live.ts").FuncgenViewState): void;
  /** the function generator: a knob is being dragged (the module has its new values): the curve follows it */
  funcgenKnobs?(m: Module): void;
  /** a Select or a Route: the way that is selected now (lit on its buttons) */
  waysPick?(state: import("../modules/ways.ts").WaysViewState): void;
  /** the result of a Math module and whether it was held at an end of its range */
  math?(state: import("../modules/math/live.ts").MathViewState): void;
  /** a Count: the count and the cycles of each row */
  count?(state: import("../modules/count/live.ts").CountViewState): void;
  /** the Curve: the curve in use now (0..100 %), also when a cable turns the knob */
  curve?(percent: number): void;
  /** the live state of the module, for a button of it that follows it (see `ButtonLook`) */
  buttonLive?(state: unknown): void;
  /** where a Crossfader module is now (0..16383), with a cable too */
  crossfader?(state: import("../modules/crossfader/live.ts").CrossfaderViewState): void;
  /** the Scenes module: the scene that a cable selects (and the number of rises of its apply input) */
  scenesState?(state: import("../modules/scenes/live.ts").ScenesViewState): void;
  /** the Voice: the slot that is selected and the pitch of each row now */
  voice?(state: import("../modules/voice/live.ts").VoiceViewState): void;
  /** the Keys: a knob is being dragged (the module has its new values): the keyboard follows it */
  keysKnobs?(m: Module): void;
  /** a Keys module: the notes that come in on its inputs */
  notesIn?(state: import("../modules/notesin.ts").NotesInView): void;
  /** the Harmony: the root, the scale and the chord that are in use now */
  harmony?(state: import("../modules/harmony/live.ts").HarmonyViewState): void;
  /** the Harmony: a knob is being dragged (the module has its new values): what is shown follows it */
  harmonyKnobs?(m: Module): void;
  /** the Mix: the bank, what is armed, the memory and the ghost of the selected slot */
  mix?(state: import("../modules/mix/live.ts").MixViewState): void;
}

export interface ModuleView {
  /** a display of the module (a layout item `display`): `state` is what the live path knows now, if anything */
  /** a read-only display in the band of the fields at the top of the module, across its whole width (null: none now) */
  band?(mi: number, m: Module, id: string): ModuleDisplay | null;
  display?(mi: number, m: Module, id: string, state: FaderLive | undefined, host: RowHost): ModuleDisplay | null;
  /** the live state changed: move what shows it, without a redraw (`displays` are this module's displays as drawn now) */
  show?(root: HTMLElement, moduleId: string, state: FaderLive, displays: ModuleDisplay[]): void;
  /** a knob of the module is being dragged: move what shows its knobs (the module has the new values), without a redraw */
  preview?(m: Module, displays: ModuleDisplay[], state: FaderLive | undefined): void;
  /** what the module is working on now (the notes the Quantizer holds), from the live path: its displays show it */
  activity?(state: unknown, displays: ModuleDisplay[], host: RowHost, id: string): void;
  /** where the module plays on the list that an input slot reads (a Head on its tapes), from its state; null: it does not play that slot */
  playsAt?(state: unknown, slot: string): number | null;
  /** the module shows where the modules that play its outputs are (a Sequence: the Heads, also on the Tracks that read a published tape): its state gets `readers` */
  showsReaders?: boolean;
  /** the hue (0..359) of an output that has a colour of its own (a lane of a Turing module), or null: the name of an input connected to it wears that colour */
  outputHue?(m: Module, out: string): number | null;
  /** the label under an output that has a name of its own (a named group of a Turing), or null */
  outputName?(m: Module, out: string): string | null;
  /** what the menu of the module (the right mouse button on its header) offers besides the usual entries */
  moduleMenu?(host: RowHost, mi: number, m: Module): PopupItem[];
  /** what the menu of a knob of the module offers besides the usual entries (the unit of the step of the Turing module) */
  knobMenu?(host: RowHost, mi: number, m: Module, knob: string): PopupItem[];
  /** a knob that is locked where the module's cursor is (Progress): the value it shows there (on a brighter ground) and what a turn of it changes; null: the knob as it is */
  knobLock?(host: RowHost, mi: number, m: Module, knob: string): { value: number; set(value: number): void; fresh?: boolean } | null;
  /** the mouse is over a knob of the module (null: it left): the module may show where the knob is locked */
  knobHover?(moduleId: string, knob: string | null): void;
  /** the width in grid columns of the layout item that grows (`grow`), when the module sets it by itself (the chord row of Progress: as long as the progression); null: as the layout says */
  growWidth?(m: Module): number | null;
  /** a column of its own right of the parameter area, on the full height of the body (the memory and edit side of Progress) */
  side?(mi: number, m: Module, host: RowHost): HTMLElement;
  /** how an input slot of the module that is drawn as a button looks (the pool button of the Cerberus), or null for the usual look */
  buttonLook?(host: RowHost, mi: number, m: Module, slot: string): ButtonLook | null;
  /** a module that draws its own piano keys (the Scale): the key that a layout item names, or null to have the usual key of a choice */
  keyEl?(mi: number, m: Module, it: LayoutItem, host: RowHost): HTMLElement | null;
  /** the layout of the module now, when it changes while it is used (the pages of the Arp); without it the layout of the module is what it has */
  layout?(m: Module): LayoutItem[];
  /** the module has rows and a + slot to add one */
  rows?: RowView;
  /** the module shows a light for MIDI that comes in or goes out */
  led?: "in" | "out";
}

/** The drawings of the knobs that are a frame with a curve inside (`Knob.face`): the value (-1..1 of its range) and the place along (0..1) to how high the curve is there (0..1). */
export const KNOB_FACES: Record<string, (value: number, x: number) => number> = {
  falloff: falloffShape,
  // the curve of the pan is the same as the velocity curve: how much of the pan is left along the repetitions
  pan: falloffShape,
};

export const MODULE_VIEWS: Record<string, ModuleView> = {
  osc: { display: oscDisplay, activity: oscActivity, rows: oscRows, moduleMenu: oscMenu },
  drums: { display: drumsDisplay, activity: drumsActivity },
  arp: { display: arpDisplay, activity: arpActivity, layout: arpLayout },
  echo: { display: echoDisplay, activity: echoActivity, moduleMenu: echoMenu },
  keys: { display: keysDisplay, activity: keysActivity, preview: (m, displays) => keysPreview(m, displays) },
  funcgen: { display: funcgenDisplay, activity: funcgenActivity, preview: (m, displays) => funcgenPreview(m, displays), layout: funcgenLayout, moduleMenu: funcgenMenu },
  logic: { rows: logicRows },
  concat: { rows: concatRows },
  integra: {
    display: integraDisplay,
    activity: integraActivity,
    moduleMenu: integraMenu,
    knobMenu: (host, _mi, m, id) => [{
      label: "Remove control", key: "Remove control", enabled: true,
      run: () => host.apply(removeControl(host.chain(), m.id, id), "control removed"),
    }],
    layout: (m) => [{ display: "integra", at: [0, 0], span: [integraWidth(m.knobs), 6] }],
    outputName: (m, id) => m.knobs.find((k) => k.id === id)?.label ?? null,
  },
  knobs: { knobMenu: knobsKnobMenu, moduleMenu: knobsMenu },
  head: { display: headDisplay, activity: headActivity, playsAt: headPlaysAt, rows: headRows, moduleMenu: headMenu },
  harmony: { display: harmonyDisplay, activity: harmonyActivity, preview: (m, displays) => harmonyPreview(m, displays), moduleMenu: harmonyMenu },
  // a Sequence is drawn as a Turing (the same lanes, memory and edit actions)
  sequence: { display: turingDisplay, activity: turingActivity, showsReaders: true, rows: turingRows, moduleMenu: turingMenu, outputHue: turingOutputHue },
  // a Sequencer's lanes are drawn as a Sequence's
  sequencer: { display: turingDisplay, activity: turingActivity, rows: turingRows, moduleMenu: turingMenu, outputHue: turingOutputHue },
  turing: { display: turingDisplay, activity: turingActivity, rows: turingRows, moduleMenu: turingMenu, outputHue: turingOutputHue },
  clock: { band: clockDisplay, activity: clockActivity },
  fader: { display: faderDisplay, show: faderShow, preview: faderPreview },
  random: { display: randomDisplay, activity: randomActivity },
  quantizer: { display: quantizerDisplay, preview: (m, displays) => quantizerPreview(m, displays), activity: quantizerActivity, moduleMenu: quantizerMenu },
  publish: { rows: publishRows },
  "midi-out": { rows: midiOutRows, led: "out", moduleMenu: midiOutMenu },
  "midi-in": { led: "in", moduleMenu: midiInMenu },
  transposer: { moduleMenu: transposerMenu },
  scale: { keyEl: scaleKeyEl, activity: scaleActivity, layout: scaleViewLayout, moduleMenu: (host, _mi, m) => scaleMenu(host, m), knobMenu: (host, _mi, m) => scaleMenu(host, m) },
  math: { display: mathDisplay, activity: mathActivity, moduleMenu: mathModuleMenu, knobMenu: mathPrecisionMenu },
  repeat: { rows: repeatRows },
  index: { rows: indexRows },
  count: { display: countDisplay, activity: countActivity, rows: countRows },
  delay: { rows: indexRows },
  fence: { moduleMenu: fenceMenu },
  curve: { display: curveDisplay, preview: (m, displays) => curvePreview(m, displays), activity: curveActivity },
  crossfader: { display: crossfaderDisplay, activity: crossfaderActivity, moduleMenu: crossfaderMenu },
  scenes: { display: scenesDisplay, activity: scenesActivity, moduleMenu: scenesMenu },
  voice: { display: voiceDisplay, activity: voiceActivity },
  progress: { display: progressDisplay, activity: progressActivity, moduleMenu: progressMenu, knobMenu: progressKnobMenu, knobLock: progressKnobLock, knobHover: progressKnobHover, growWidth: progressGrowWidth, preview: progressPreview, side: progressSide },
  select: { display: selectDisplay, activity: selectActivity, moduleMenu: selectMenu },
  route: { display: routeDisplay, activity: routeActivity, moduleMenu: routeMenu },
  cerberus: { buttonLook: cerberusButtonLook, moduleMenu: cerberusMenu },
  mix: { display: mixDisplay, activity: mixActivity, side: mixSide, buttonLook: mixButtonLook, moduleMenu: mixMenu, layout: mixLayout },
  text: { display: textDisplay, moduleMenu: textMenu },
};
