// The types of the module strip (the model of a Track's chain) and the interface every module file fills in.
// A module's description is in `modules/<name>/definition.ts`; its code (live behaviour, operations, drawing) next to it.

import type { LiveNode, LiveListener } from "../platform/live.ts";

/** How an input slot or a knob is connected: to the nearest provider on the left, to nothing, to an output of a module, or to a name another Track publishes. A cable has no properties. */
export type Conn = "auto" | "none" | { module: string; out: string } | { bus: string; late?: true };

/** How a knob works for the voices of a list input: the list only (the knob is ignored), the knob added, the knob as a factor, the knob as a bipolar offset around each voice, or the knob as the value with the voices as a bipolar offset around it. */
/** The modes of a cable or a list on a value (0 was called ignore until 2.270: the knob is locked, the cable alone is the value, and the knob cannot be dragged). */
export const LIST_MODES = ["locked", "offset", "attenuate", "relative", "center"] as const;

export const KNOB_STYLES = ["dial", "dial centered", "fader vertical", "fader horizontal", "bar left", "bar bottom", "bar centered", "line left", "line bottom", "line centered"] as const;

export interface Knob {
  /** Optional settings of this particular control. */
  style?: typeof KNOB_STYLES[number];
  displayRange?: [number, number];
  /** the knob stands on and delivers only the numbers it shows; the stored value is left until it is changed */
  snap?: boolean;
  displayUnit?: string;
  userDefault?: number;
  /** User values in double-click order, before the factory defaults. */
  userDefaults?: number[];
  holdOnChange?: boolean;
  /** The narrower starting range declared by the module definition. */
  defaultUserRange?: [number, number];
  id: string;
  /**
   * the range the user gave the knob, in its numbers: `min` and `max` are this range clipped to the limits the module gives the knob (its definition, or the range a choice says), so the
   * drag, a cable that sweeps the knob, a scene and a morph all stay inside it. Without it the knob has the module's range. Saved with the project; the Knobs module has ranges of its own
   */
  userRange?: [number, number];
  /** the limits the module gives the knob while a range of its own (`userRange`) makes `min` and `max` narrower: the hand stays inside `min` .. `max`, what a cable makes of
   * the knob only inside these */
  limits?: [number, number];
  /**
   * the default of the kind in a crossfade: `fade` (without it) moves the knob along the line between the values of the two scenes, `switch` holds a scene's value on its half of the way — for a
   * number with a meaning of its own (a seed, a channel, a scale or a chord number), where the values in between are wrong. Each scene can say otherwise for itself (`Scene.modes`: the knob's menu › scenes,
   * and a switch in front of each value in the table of the Scenes module)
   */
  morph?: "fade" | "switch";
  label: string;
  /** the whole name where the label is shortened to fit (`turn` for turnaround): the tooltip says it */
  name?: string;
  min: number;
  max: number;
  def: number;
  /** other values a double click cycles through, beginning with `def` (default: just `def`) */
  defaults?: number[];
  value: number;
  /** what the number of the knob is followed by, exactly as typed (a Knobs knob, `/16` or ` ms`); in place of `unit` */
  suffix?: string;
  unit?: string;
  /** fixed by the module definition (SPEC: all knobs connectable for now) */
  connectable: boolean;
  /** the knob only applies when the choice of its module has one of these options (stride: not for random), or when another knob of the module is above a value (the curve of the pan: only with a pan) */
  when?: { choice: string; values: number[] } | { knob: string; above: number };
  /** the knob is drawn as a square frame with a curve inside (what the value does along the repetitions) instead of a dial: the id of the shape (see the knob faces of the module views) */
  face?: string;
  conn: Conn;
  /** while an input slot is connected the knob has another unit (and format): the length of a Gate is in ms, and in 1/2048 of a whole note (shown as a fraction) with a tempo; the value is the same number */
  unitByInput?: { slot: string; unit: string; format?: "note" | "percent" | "pc" | "fraction"; /** the unit (and format) while the input is connected follows a choice too (the time and the rate of a Slew) */ byChoice?: { choice: string; units: string[]; formats?: ("note" | "percent" | "pc" | "fraction" | "")[] } };
  /** the knob only applies while an input slot of its module is connected (`connected: true`) or is not (`false`): the time of the Echo is in 1/16 notes with a clock cable and in ms without one.
   * A list: all of them must hold (the time of the Repeat: in 1/16 notes while `bpm` is connected and `trigger` is not) */
  whenInput?: { slot: string; connected: boolean } | { slot: string; connected: boolean }[];
  /** in a layout the knob is not drawn at all while its `when` does not hold (instead of dimmed) */
  hideWhenOff?: boolean;
  /** the knob has a list input: `slot` is the input, `mode` the default of how the knob is used for its voices (an index of LIST_MODES) */
  list?: { slot: string; mode: number };
  /**
   * how the cable on the knob is read and combined with it, when not the usual way (a fraction of the range, added: offset). `read`: "number" reads it as a number in the unit
   * of the knob (steps, a seed, the result of a Math module; a connect puts the knob where its mode adds nothing, so cable 32 is 32); `mode` the default of LIST_MODES (ignore: the cable
   * alone is the value, the knob is dimmed: a seed). The scale and the modes are in the menu of every connected knob
   */
  input?: { read: "fraction" | "number" | "seven"; mode: number };
  /** the mode the user chose (an index of LIST_MODES; saved): of the list when the knob has one, else of its cable; without it the default of `list` or `input` (offset) */
  listMode?: number;
  /** layout: start a new column of the module's widgets here, whatever space is left in the one before */
  breakBefore?: boolean;
  /** layout: no column break between this widget and the one before it (they move together) */
  keepWithPrevious?: boolean;
  /** how strongly a connected source drives the knob, -1 .. 1 (see DEFAULT_SCALE) */
  scale?: number;
  /** number of parameter-lock steps in the clip's automation lane for this knob (display only) */
  locks: number;
  /** drawn as a field (a box you can type in) in the band at the top of the module instead of as a knob; `fieldUnits` is its width in grid units (omitted: the whole module) */
  field?: boolean;
  fieldUnits?: number;
  /** "note": the value is a MIDI note, shown (and typed) as a note name */
  /** how the value is shown: as a note name, as a percent of its range, or as the name of a pitch class (0 is C; the value itself stays what it is) */
  format?: "note" | "percent" | "pc" | "fraction";
  /** (`fraction`: while its unit is /128 the value is shown as a fraction of a whole note in its lowest terms, 64 as 1/2, and typed as one) */
  /** the range of the knob follows a choice of its module: one [min, max] for each option (the offset of an Attenuator: plus and minus the largest value of its output depth) */
  rangeByChoice?: { choice: string; ranges: [number, number][]; /** the default follows the choice too (the length of the function generator: a bar when synced, a second in ms: what a double click goes to) */ defs?: number[];
    /** what one step of the value is in each option, in one common unit (ms): when the choice changes the value is converted so that it stays the same time (a bar of 128 steps is 2000 ms at 120 bpm: 15.625 ms a step) */ convert?: number[] };
  /** the unit text of the knob follows a choice of its module: one text for each option (the step of the Turing module: /16 or /32) */
  unitByChoice?: { choice: string; units: string[] };
  /** the name and the format of the knob follow a choice too (the low of a Fence is its spread in the link center, a note while it quantizes, a number while it does not); "" is no format */
  labelByChoice?: { choice: string; labels: string[] };
  formatByChoice?: { choice: string; formats: ("note" | "percent" | "pc" | "fraction" | "")[] };
  /** `log`: the turn of the knob is logarithmic (equal turns are equal ratios; the minimum must be above 0), so a long range keeps its fine part at the low end (the length of a gate in ms) */
  curve?: "log";
  /** how many values one pixel of dragging gives for a knob drawn as a number field (a seed) in a normal drag; Shift uses `fine`, Ctrl+Shift a quarter of that */
  step?: number;
  /** how many values one pixel of dragging gives while Shift is held (Ctrl+Shift: a quarter of it); without it a Shift drag takes the whole range in 600 pixels. For knobs with a big range (a seed, a length) */
  fine?: number;
  /** a knob of a Knobs module in 14 bit: its output is its value (0..16383); without it 7 bit: the value (0..127) times 128 */
  bits14?: boolean;
  /** a knob of a Knobs module drawn as a button: on is the top of its range, off the bottom. `push`: on while held; `toggle`: a press switches it; `click`: a press sends one pulse
   * (the output is on for one evaluation). It is a square in place of the circle of the knob (the half high button of 2.129 is gone, a knob of the Knobs module always has its full cell) */
  button?: { mode: "click" | "push" | "toggle"; /** the key of the computer keyboard that plays it (src/ui/hotkeys.ts) */ key?: string };
  /** shown instead of the number when the value is 0 (the seed of the Quantizer and the Random: "random") */
  zeroText?: string;
  /** shown instead of the number when the value is the largest (the decay of the function generator: none) */
  maxText?: string;
}

/**
 * The type a slot is meant to carry: how its module reads an input, or what an output is meant to be.
 * It only decides the icon; it never refuses a connection (a pitch input can be fed by any output).
 */
/** `midi`: raw MIDI messages, a status byte starting each (the controllers without a pair of their own) */
export type SlotType = "gate" | "pitch" | "event" | "value" | "sysex" | "midi";

/** The type a name stands for: the note lanes `gate` and `pitch` and the pulse `event`; every other name is a value. */
/** A module that talks SysEx with a device of its own (Integra): it has a SysEx input (the device's replies) and a SysEx output (what it sends). MIDI in only reads, MIDI out only sends. */
export const isSysExDevice = (m: Module): boolean =>
  Object.values(m.outTypes ?? {}).includes("sysex") && m.inputs.some((s) => s.type === "sysex");
export const typeOfName = (name: string): SlotType => (name === "gate" ? "gate" : name === "pitch" ? "pitch" : name === "event" ? "event" : "value");

export interface InSlot {
  name: string;
  /** Whether the module allows an input transform on this port. Numeric ports allow it by default. */
  scalable?: boolean;
  /** User settings in 7-bit units. Omitted for the identity transform. */
  scaling?: { scale: number; offset: number };
  /** the id of a choice of the module: the slot is only there (drawn, connectable) while that choice is on (1); the connection is kept and is read again when it is switched on (the multitap slots of the Echo) */
  optional?: string;
  /** what the module reads this input as; the rows of a Publish module have none and show the type of what they are connected to */
  type?: SlotType;
  conn: Conn;
  /** Publish rows: the name of the source slot that was picked (shown as the row's input name) */
  label?: string;
  /**
   * the name the user gave the slot: it is what the slot shows and what `auto` looks for (the nearest output of that name on the left); the module goes on reading the slot by
   * `name`. An input and an output of the same name with auto make the module part of a bus: it takes `velocity` from the left and is the `velocity` for what is on its right
   */
  alias?: string;
  /** this input and the output at its place are one bus: the name of the input is the name of both; without it: whether they have the same name */
  bus?: boolean;
  /** Publish rows: the name other Tracks use; any text, unique in the project */
  publishAs?: string;
  /** Offer this Publish row to earlier modules and tracks. */
  publishLate?: boolean;
  /** shown as a button in the parameter area (it can be pressed by hand, and an input can be assigned to it) instead of a slot in the slots area */
  button?: boolean;
  /** a module whose slots can be named (`renameSlots`): this slot keeps its name, it is what the module looks for (the `trigger`, `bpm` and `repeat` of a Repeat) */
  keepName?: boolean;
  /** the slot starts unconnected in a new module (every other input starts on auto, the nearest output of its name on the left): what it would find by name is seldom
   * what it should read (the definition says why) */
  manual?: boolean;
  /** a module saved before it had this input gets it unconnected (a new module has it on auto): an old project does not start doing something new */
  addedConn?: "none";
  /** MIDI out CC rows: the controller number this row sends (0..127, one row per number); a controller with a row no longer passes through */
  cc?: number;
  /** MIDI out CC rows: the least time between two messages of this row, in ms (0: none; unset: the `ccSpacing` of its MIDI out) */
  spacing?: number;
  /** MIDI out CC rows: false: an event on the MIDI out's `sync` does not send a value its spacing holds back (unset: it does) */
  sync?: boolean;
}

/** what the module is for (shown in its header); `comment`: it does nothing to the signal, it is a note for the user (the Text module) */
export type Role = "source" | "processor" | "modulator" | "output" | "comment";

/**
 * One widget of a module placed on the grid of its parameter area. The grid has the unit of the theme
 * (4 × 5 u, half a knob cell); `at` is [column, row] in units and the widget takes the size of its kind
 * (a knob 2 × 2, a button 2 × 1, a display 2 × 2) unless `span` says otherwise.
 */
export interface LayoutItem {
  at: [number, number];
  span?: [number, number];
  knob?: string;
  choice?: string;
  /** the name of an input slot, or the id of a two-state choice, that is drawn as a button */
  button?: string;
  /** a display of the module; its id says what it shows (`level` on a Fader) */
  display?: string;
  /** the margins of a framed group in u, top right bottom left (the display of a module is .75 inside its cell: a group below it that is to line up with it goes up a little; the gap between two frames is .3) */
  inset?: [number, number, number, number];
  /** move the widget by this much in u (right, down) from its cell: a fine adjustment inside a group */
  shift?: [number, number];
  /** a framed group of widgets (the memory, edit and record groups of the Turing module): the frame spans the cells of `span` behind the widgets placed in it, the text is its small heading at the top */
  title?: string;
  /** this item takes the width of the module (`Module.width`, else its own span): the one item of a module that can be made wider or narrower */
  grow?: boolean;
  /** the id of a two-state choice that is drawn as a small square toggle (the link of the loop range of a Head); `seam` centres it on the left edge of its place, between two knobs */
  toggle?: string;
  seam?: boolean;
  /** the id of a two-state choice that is drawn as a piano key (the Scale module); `black` for the short dark keys */
  key?: string;
  black?: boolean;
  /** a white key: its body continues behind the black key above (`up`) or below (`down`), as on a real keyboard */
  extend?: ("up" | "down")[];
  /** a button (half a knob cell high) whose box stands at the height of the middle of the circle of a knob in the same row of cells, its name above it (the shift is worked out from the
   * sizes of the knob and the button) */
  onArc?: boolean;
  /** the id of a knob that is drawn as a button (a knob of a Knobs module, how it acts is on the knob, `Knob.button`) */
  knobButton?: string;
  /** the id of a knob that is drawn as a small number field: drag it like a knob, or type the number */
  value?: string;
  /** the number field has the name of the knob above it */
  label?: boolean;
  /** a number field (`value`) with `label`: the name is on the left of the field, not above it (the item is one row high) */
  labelLeft?: boolean;
  /** a button of a choice (`button`) without its name above it: the text of the button says it (the operations of the Math module) */
  noLabel?: boolean;
}

/** What a memory slot holds: the values of the knobs and choices of the editing area, and the tables (the steps, their locks). Plain JSON. */
export interface MemorySlot {
  knobs: Record<string, number>;
  choices: Record<string, number>;
  tables: Record<string, number[]>;
}

export type GridSetting = [interval: number, accent: number, anchor?: number];

/** One view of the lanes of a Turing or Sequence module. Lanes are named by the number of their slot (`in n`), groups by their number. */
export interface LaneView {
  name: string;
  /** its colour (-1: the colour of the module) */
  hue: number;
  /** the groups that are not shown */
  off: number[];
  /** sorted by voice (else by hand) */
  sort: boolean;
  /** sorted: one order of the groups for all voices */
  common: boolean;
  /** the lanes by hand */
  order: number[];
  /** the groups within a voice: the common order, and the one of each voice */
  groupOrder: number[];
  voiceOrder: Record<string, number[]>;
  hidden: number[];
  showHidden: boolean;
  /** how many lanes are in view (0: all) */
  inView: number;
  /** the first of them (where it is scrolled to) */
  start: number;
}

export interface Module {
  /** the name and colour of the groups of a Turing or Sequence, by group number (-1: the colour of the module) */
  groupLooks?: { name: string; hue: number }[];
  /** the views of the lanes: the one that is shown and what each says; none: all as the default */
  views?: { at: number; list: LaneView[] };
  id: string;
  type: string;
  title: string;
  hue: number;
  role: Role;
  inputs: InSlot[];
  outputs: string[];
  knobs: Knob[];
  /** the label the user gave the module: its header and its collapsed column show `label [title]`; `title` stays the name of its kind (presets, the picker). Saved in module presets when set */
  label?: string;
  /** the text of a Text module, as typed, saved with the project */
  text?: string;
  /** a short line of settings shown as text (device, channel) */
  info?: string;
  /** its label (default: settings) */
  infoLabel?: string;
  /** a short list of options (direction, play mode, the order of an Attenuator), next to the knobs */
  choices?: Choice[];
  /** the widgets of the parameter area placed on its grid; without it they flow in columns, knobs first */
  layout?: LayoutItem[];
  /** the layout grid fills the whole body of the module, without padding above or below: its rows share the full height (the Scale module's keyboard) */
  fill?: boolean;
  /** shown collapsed: a narrow column with the name turned sideways (a view setting, saved with the project) */
  collapsed?: boolean;
  /** its output slots are shown as a column at the right of the module, each with its own menu (a view setting, saved with the project) */
  showOuts?: boolean;
  /** Hide the input socket column. Wiring and on-panel controls stay active. */
  hideIns?: boolean;
  /** its widgets that are locked by hand: `knob:<id>`, `choice:<id>`, `slot:<name>` (a button); a locked widget takes no click and no drag (a drag scrolls the Track), only its menu */
  frozen?: string[];
  /** the width in grid columns of the layout item that grows (`grow`), when the user changed it with the handle at the right edge of the module (a view setting, saved with the project) */
  width?: number;
  /** MIDI in / MIDI out: the port (by name) it listens to / sends to; empty = no input / no output (also while the port is away: the name is kept) */
  device?: string;
  /** MIDI out: the least time between two messages of one CC row, in ms, for the rows without a spacing of their own (unset: 40) */
  ccSpacing?: number;
  /** the short names of the channels (the Drums module: up to 5 characters each, empty = the note name of the pitch), saved with the project */
  names?: string[];
  /** tables of numbers by name, one value for each channel (the Drums module: input pitch, output pitch, gate length, velocity curve, heat); saved with the project */
  tables?: Record<string, number[]>;
  /** Module grid defaults for Sequence and Turing. An x interval of -1 is the legacy beat/bar grid. */
  laneGrids?: { x: GridSetting; y: GridSetting };
  /** User defaults for numeric widgets that are backed by tables or tapes. */
  widgetDefaults?: Record<string, number[]>;
  /** the memory of a sequencer (Progress): slots that each hold what its editing area holds (the values of its knobs and choices, its tables); null: an empty slot. Saved with the project */
  memory?: (MemorySlot | null)[];
  /** A manual memory selection for modules whose editor stores its selection in the chain. */
  memorySelection?: { slot: number; revision: number };
  /** Named Integra recalls with an incoming MIDI address and a destination tone. */
  integraPresets?: import("./integra/model.ts").IntegraPreset[];
  /** Device addressing for Integra's editor, separate from the MIDI Out channel. */
  integraDevice?: { part: number; device: number };
  /** Part and EQ parameter bindings created by Integra after reading the device. */
  integraPins?: import("./integra/pins.ts").IntegraPin[];
  /** the type of outputs that are not what their name says (default: by name) */
  outTypes?: Record<string, SlotType>;
  /** the names the user gave outputs: output → name. `auto` inputs find the output by it; a pinned cable keeps the output itself (its address does not change) */
  outAlias?: Record<string, string>;
  /** outputs that pass an input on as it comes: output → input. A cable to such an output is a cable to what the input is connected to, so a chain of modules passes `step` and
   * `reset` (a Repeat its `trigger` and `bpm`) on like a bus; the live path follows them (`follow`), the page shows the module that was connected */
  thru?: Record<string, string>;
  /** outputs that carry the name (and the colour) of what comes into an input, the name only: output → input. A cable to such an output still goes to this module (it changes
   * what it passes on: an Infix writes its voice), but a reader shows the name of the output on that input (`nameSource`) */
  nameFrom?: Record<string, string>;
  /** the number of outputs follows a knob: the outputs are named `prefix 1` .. `prefix n` (the Seeds module) */
  outputsFromKnob?: { knob: string; prefix: string; fixed?: string[] };
  /** outputs that are only there while a choice is on (1): output name → the id of the choice (the weights of the Scale module). They stay last in `outputs`, in this order */
  optionalOutputs?: Record<string, string>;
  /** the module has lanes: a row of input slots (`in 1` .. `in n`, added with the + slot and removed in the menu of a row) and an output for each (`cv 1` .. `cv n`), after the fixed outputs */
  laneSlots?: { input: string; /** more inputs of each lane, after its `input` (the `cycles n` beside a Count's `count n`) */ extraInputs?: string[]; /** the prefix of the output of each lane (empty: the lanes have no outputs of their own: the Logic module) */ output: string; max: number; fixedOutputs: string[]; /** more outputs for each lane, after all the `output` ones (`tape 1` .. `tape n`) */ extraOutputs?: string[];
    /** outputs `prefix 1` .. `prefix n` the module was saved with that stay after all the others (the groups of a Turing module, added and removed in its menu) */
    keptOutputs?: string;
    /** each `keptOutputs` output, and `… 0` among the fixed ones, has a twin right after it: `twin n` beside `group n` (a Sequencer's `next n`) */
    twinOutputs?: string;
    /** the outputs of a lane take the lane's name (`Kick`, `Kick tape`), as `auto` finds them: a Turing, a Sequence */
    namedOutputs?: boolean;
    /** its lanes can be condition lanes (the lane format `condition`): the Sequencer, which counts passes per slot */
    conditions?: boolean;
    /** the live path keeps the lanes as loops with a memory of 16 slots, saved with the project (a Turing, a Sequence) */
    loops?: boolean;
    /** the lanes are edited by hand and never step by chance (a Sequence): no lock button, no recall, no gated, step locks and masters */
    stepless?: boolean;
    /** each lane has a lead before its loop and a tail after it, kept in the module's tables (a Sequencer) */
    edges?: boolean;
    /** the module plays its stepless lanes with a head of its own, so a lane takes `gated` (a Sequencer; a Turing always does) */
    gated?: boolean };
}

/** A choice of a module: the options, and the index of the selected one. */
export interface Choice {
  id: string;
  /** drawn as a button, a click shows the next option in its text; there is no on or off state to light (the mode of an Attenuator) */
  plain?: boolean;
  /** not kept in a project file: a project is loaded with the first of its options in it back (the run button of a clock) */
  startsFirst?: boolean;
  /** a click switches it and the right mouse button does nothing (no menu of the options) */
  toggleOnly?: boolean;
  /** not on the module's face: the module menu offers it as a list of its options (a Sequencer's `on slot change` and `edits`) */
  menu?: boolean;
  label: string;
  options: string[];
  /** a shorter text for each option, for a button that is too narrow for the names (the menu and the tooltip keep the names) */
  short?: string[];
  /** for each option, an input slot whose name it shows (the name passed from what is patched into it, else the slot's own); an option whose slot is not connected is dimmed in the
   * list (a Sequencer's `cue at`: the sync inputs) */
  optionSlots?: (string | null)[];
  /** a text of 9 or 10 characters is drawn smaller in its button */
  fit?: boolean;
  /** a choice that is a button can show a line drawing for each option instead of its text: the name of the drawing (`ramp-down`, `ramp-up`, `triangle`) */
  icons?: string[];
  value: number;
  /** the choice only applies when another choice of the module has one of these options (bounce ends: only for bounce), or when a knob is above a value */
  when?: { choice: string; values: number[] } | { knob: string; above: number };
  /** a click does not step to the next option but to the one this list says (the time of the function generator: synced and ms switch, the slow variants stay slow) */
  cycle?: number[];
  /** the option a choice with `needs` shows while that input is not connected (default: the first) */
  offShows?: number[];
  /** the choice only means something while an input slot is connected (or is not): it is drawn dimmed otherwise, and still takes the mouse */
  whenInput?: { slot: string; connected: boolean };
  /** layout, as for knobs: a new column starts here / this one stays in the column of the one before it */
  breakBefore?: boolean;
  keepWithPrevious?: boolean;
  /** drawn as a field in the band at the top of the module (it only offers its list), `fieldUnits` wide (omitted: the whole module) */
  field?: boolean;
  fieldUnits?: number;
  /** the name of an input slot that has to be connected for the choice to apply: without a cable the button shows its first option, is dimmed and does nothing (the restart of the function generator needs a gate) */
  needs?: string;
  /** a button of the live processing that takes a cable (set by the definition): a toggle is on above 0, a multivalue button reads the 7 bit value as the index of its option */
  connectable?: boolean;
  /** what its cable is connected to ("none" or missing: no cable; a choice is never found by its name) */
  conn?: Conn;
  /** the mode of its cable: 0 locked (the cable alone picks), 1 offset (the own option plus the cable; the default) */
  listMode?: number;
}

export interface Chain {
  /** the Track this chain belongs to; published names are `track.slot` */
  track: string;
  modules: Module[];
  /** names published by Tracks above (the bus names) */
  published: string[];
  /** the type of what a published name carries (the Track that publishes it knows its source); unknown: by name */
  publishedTypes?: Record<string, SlotType>;
  /** the names of `published` whose row is late (a name may be published once on time and once late) */
  publishedLate?: string[];
  /** Publishers below the track, including hidden entries so existing cables can still resolve. `visible`: a late row has the name; `onTime`: an on-time row has it too (a name
   * may be published once each way; left out: on time when not visible) */
  laterPublished?: Record<string, { type: SlotType; visible: boolean; order?: number; onTime?: boolean }>;
}

export interface Provider {
  /** module id, or null for a bus */
  module: string | null;
  out: string;
  bus?: string;
  late?: true;
}

/** A kind of module the user can add to a Track's strip. */
export interface ModuleKind {
  type: string;
  title: string;
  role: Role;
  /** one line for the picker */
  note: string;
  /** at most one per Track */
  single?: boolean;
  /** the module can be made wider and narrower (a handle at its right edge): the least and the most grid columns of its `grow` item */
  resize?: { min: number; max: number };
  make(id: string, hue: number): Module;
  /** a module that works on signals: in every evaluation it reads the cables of its inputs and writes the lists of its outputs (Range, Quantizer, Transposer, Drums, Scale) */
  node?(c: Chain, mi: number): LiveNode;
  /** a module that takes MIDI from a port (MIDI in): what it listens to */
  listener?(c: Chain, mi: number): LiveListener;
  /** knobs that move together: after a knob was set, the chain with the knobs the module couples to it (the linked `from` and `to` of a Head); `old` is the chain before, `next` after the change */
  coupled?(old: Chain, next: Chain, id: string, knob: string): Chain;
  /** a choice that changes what the knobs are (the Fence's mode, values and link): the chain with the choice set and the knobs converted; without it a choice is only set */
  choiceSet?(c: Chain, id: string, choice: string, value: number): Chain;
  /** the module only makes values: it is no part of the note path of a live route */
  valuesOnly?: boolean;
  /** its input and output slots can be given names of their own (the Attenuator) */
  renameSlots?: boolean;
  /** its input slots come in pairs and stand side by side, two in a row (a Count's `count n` | `cycles n`) */
  slotPairs?: boolean;
  /** input slots that were renamed (old name → new): a module saved before keeps its cable on the new one (the trigger of a Fence is its step now) */
  slotRenames?: Record<string, string>;
  /** the short text an output slot shows under its dot (the name stays what cables and files use; the tooltip has the full name): output name → label */
  outLabels?: Record<string, string>;
}
