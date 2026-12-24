// The look of the widgets, in one place. Edit the values, rebuild (`npm run build`), reload; the
// page `#widgets` shows every widget in all its states side by side.
//
// Units: every number is in **u**, the strip's unit (see `unit`), so the whole strip scales with it.
// Exceptions are the keys that end in `Deg` (degrees) and `Opacity` (0..1), which are plain numbers.
// Colours and styles are CSS strings and may use the page's variables (`var(--focus)` and so on).
//
// The cell the grid gives a widget is laid out from the outside in:
//
//   cell ─ outerPadding ─ frame (cursor, `frame.width`) ─ innerPadding ─ drawing area
//
// A widget draws only into its drawing area: the cell minus the three. The frame is always there
// (so nothing moves when focus changes) but is only visible while the widget has the cursor.

/**
 * The grid. Its unit is half of the base cell, and the knob's cell is the base cell: 2 × 2 units. Every
 * widget takes a whole number of units in both directions (a slot 2 × 1, a choice 3 × 1, a field n × 1)
 * and draws itself centred in the cell it is given, so modules are built from the same bricks.
 */
const UNIT = { w: 4, h: 5 };
/** the height of a knob cell: a slot cell is half of it, so two slots fit beside one knob */
const knobRows = 2 * UNIT.h;

export const theme = {
  /** pixels per u at the default scale; the strip sets `--u` itself when it scales to its height */
  unit: 8,

  grid: {
    /** space between neighbouring widget cells */
    cellGap: 0,
    /** the size of one grid unit, in u */
    unit: UNIT,
  },

  /**
   * The body of a module card has a fixed height. The slots area on the left and the knobs fill it
   * from the top down and start another column when it is full, so a module gets wider, never taller.
   * Three knob rows (or six slot rows or choices) are 30. All widgets of a module are laid out in this
   * height; the module is as wide as they need.
   */
  module: {
    bodyHeight: 3 * knobRows,
    /**
     * The triangle at the right end of a module header that collapses it (and, collapsed, expands it).
     * `colour` is a CSS colour, and may use the module's own highlight colour: "var(--c)" (the default:
     * the triangle wears the colour of the bar on top of the module) or the text colour: "var(--text)".
     * It is shown with `opacity` and with `hoverOpacity` while the pointer is over it.
     */
    collapse: {
      colour: "var(--c)",
      opacity: 0.85,
      hoverOpacity: 1,
    },
  },

  /** the cursor frame, the same for every widget */
  frame: {
    outerPadding: 0.25,
    innerPadding: 0.25,
    width: 0.25,
    /** solid | dashed | dotted | double */
    style: "solid",
    colour: "var(--focus)",
    radius: 0.75,
    /** fill inside the frame while the widget has the cursor, and while it does not (any CSS colour) */
    background: "transparent", // "color-mix(in srgb, var(--focus) 14%, transparent)",
    idleBackground: "transparent",
  },

  /**
   * An input slot: a dot that shows its type with an icon (a pulse for gate, a note for pitch, a sine
   * wave for any other value, steps for sequence data). Grey and hollow while nothing is connected, filled
   * with the colour of the provider when connected. The slots area on the left of a module card is a
   * column of these.
   */
  slot: {
    /** size of the cell a slot gets: a little narrower than 2 grid units, so the columns of slots (inputs, outputs) stand closer together */
    cols: 7,
    rows: UNIT.h,
    /** diameter of the dot, padding above and below it, width of its ring */
    dot: 2.3,
    dotPadding: 0.05,
    ringWidth: 0.25,
    ringColour: "var(--grey)",
    /** the icon inside the dot, as a fraction of the dot; its stroke width in u; colours while hollow and while filled */
    iconSize: 0.62,
    iconStroke: 0.2,
    iconColour: "var(--grey)",
    iconOnFill: "var(--bg)",
    /** the name of the slot: show it or leave it to the tooltip, and where (below | above | right of the dot) */
    label: {
      show: true,
      position: "below",
      padding: 0.05,
      font: "inherit",
      size: 1.0,
      weight: "normal",
      colour: "var(--dim)",
      /** longer names are shortened with an ellipsis to this many characters (0 = no limit) */
      maxChars: 10,
    },
  },

  /**
   * A choice (direction, play mode, ...): the label above and the current option in a box; a tap
   * steps to the next option, the right mouse button lists them.
   */
  choice: {
    /** 3 × 1 units */
    cols: 3 * UNIT.w,
    /** half a knob, like a slot */
    rows: UNIT.h,
    label: { padding: 0.05, font: "inherit", size: 1.0, weight: "normal", colour: "var(--dim)" },
    box: {
      padding: 0.05,
      height: 2.3,
      radius: 0.5,
      fill: "var(--panel2)",
      stroke: "var(--line)",
      strokeWidth: 0.15,
      font: "inherit",
      size: 1.2,
      weight: "normal",
      colour: "var(--text)",
      /** longer options are shortened with an ellipsis to this many characters (0 = no limit); the tooltip has the whole text */
      maxChars: 13,
    },
    dimmedOpacity: 0.4,
  },

  /**
   * A field (the device and the channel of MIDI in and MIDI out): a box that looks like an entry field,
   * with a label above it (aligned left, centre or right) or on its left. Some fields can be typed in
   * (the channel), some only offer their list of values (the device); on a touch screen a tap on either
   * opens the list. The field is one unit high; its width is a number of units, or the whole width of the
   * module. Like every widget it has the outer padding, the frame and the inner padding of the cell, so the
   * box never touches the border of the module.
   */
  field: {
    rows: UNIT.h,
    box: {
      height: 2.3,
      radius: 0.5,
      /** the background of the box: black */
      fill: "#000",
      stroke: "var(--line)",
      strokeWidth: 0.15,
      /** the border while the field is being typed in */
      focusStroke: "var(--accent)",
      /** space between the border and the text, left and right */
      paddingX: 0.7,
      font: "inherit",
      size: 1.4,
      weight: "normal",
      colour: "var(--text)",
    },
    label: {
      /** above | left of the box */
      position: "above",
      /** left | center | right (above the box) */
      align: "left",
      size: 1.0,
      weight: "normal",
      colour: "var(--dim)",
      gap: 0.1,
      /** the width of the label when it is on the left of the box */
      leftWidth: 5,
    },
    /** the arrow at the right end of the box that opens the list of values */
    arrow: { show: true, width: 2, colour: "var(--dim)" },
    dimmedOpacity: 0.4,
  },

  /**
   * A button (the trigger of a Fader): a cell of 2 × 1 units the user can press. It is lit while its state
   * is on and wears the colour of what is assigned to it (a dot and the border). The right mouse button, or
   * a long press, opens its menu, where an input is assigned. `litFill` and `litStroke` may use the
   * module's own colour: `var(--c)`.
   */
  button: {
    cols: 2 * UNIT.w,
    rows: UNIT.h,
    box: { height: 2.2, radius: 0.5, fill: "var(--panel2)", stroke: "var(--dim)", strokeWidth: 0.2, litFill: "color-mix(in srgb, var(--c) 55%, #000)", litStroke: "var(--c)" },
    /** what is in the box: the property of the connection (a key) or the state */
    label: { size: 1.2, weight: "normal", colour: "var(--text)" },
    /** the name of the button, above the box and centred */
    name: { size: 1.0, weight: "normal", colour: "var(--dim)", gap: 0.1 },
    /** the diameter of the dot in the colour of the provider */
    dot: 0.9,
    dimmedOpacity: 0.4,
  },

  /**
   * A display: a black box that shows a level as a bar growing from the bottom, with horizontal lines for
   * levels (the minimum in red and the maximum in green on a Fader). A knob cell big by default (2 × 2
   * units); a module may give it another size. The bar wears the colour of the module: `var(--c)`.
   */
  /**
   * The preview of the Arp: the notes are lines, a bar on its line for every step. `height`: the height of a bar as a share of the space between two lines;
   * `radius`: the corner radius as a share of the height of a bar (0.5: round ends); `idle`: the colour of the bars of the preview of 4 notes while nothing is held; `line`: the
   * faint lines that are drawn with the order random without a seed (the bars come step by step as they are played)
   */
  arpPreview: {
    height: 0.45, radius: 0.5, idle: "rgba(150, 150, 160, .55)", line: "rgba(150, 150, 160, .22)",
    /** the column of the names of the lines at the left (the note of the chord: 1 is the lowest, `3+1` the third an octave up), as a share of the width of the display */
    names: 0.12,
    /** the names: their colour, their largest size (a share of the height of the display) and the smallest they are drawn at (device pixels; below that they are left out) */
    nameColour: "rgba(170, 170, 180, .75)", nameSize: 0.3, nameMin: 7,
    /** the faint grid: a vertical line between the columns, a horizontal one through the middle of every line (across the steps) */
    grid: "rgba(150, 150, 160, .3)",
    /** the editor of the user's order: the step that sounds (the steps the cycle plays are in the bright colour of the module, the others in its dark one) */
    sounding: "#fff",
    /** the outline of the bar that is dragged with the pointer locked (the cursor is hidden) */
    dragMark: "#fff",
  },
  display: {
    cols: 2 * UNIT.w,
    rows: knobRows,
    /** a horizontal display (the bar grows from the left) is one unit high */
    rowsHorizontal: UNIT.h,
    box: { fill: "#000", stroke: "var(--line)", strokeWidth: 0.15, radius: 0.5, padding: 0.5 },
    bar: { colour: "var(--c)", opacity: 0.85 },
    line: { width: 0.15, minColour: "#ff4d4d", maxColour: "#4dff6e" },
    /**
     * A line curve (the Quantizer's bell curve): the colour and the width of the curve, and of the one fine line across the whole height
     * in the middle; `margin` is the room kept free round the drawing (half the stroke width: the curve touches the frame and its stroke is whole). The curve wears the
     * dimmed colour of the module's header background (the module colour at 22 % over the strip), not the bright bar on top of it.
     */
    curve: {
      colour: "color-mix(in srgb, var(--c) 22%, hsl(var(--sh) 45% 9%))",
      width: 0.125,
      margin: 0.0625,
      centre: { colour: "var(--line)", width: 0.1, opacity: 0.5 },
      /**
       * A display of a module that is the thing itself (the Curve): as bright and as thick as the curve of the velocity display of the Drums module
       * (2 pixels there), in the bright colour of the module — the bar on top of it, as a scope of a Random — not the dimmed one that a curve over the
       * busy strip of a module wears (the Quantizer's bell curve). `gap` is a hair of room between the drawing and the frame on top of the margin: this
       * line does not touch the frame.
       */
      bright: { colour: "var(--c)", width: 0.25, gap: 0.25 },
      /**
       * The notes that are held: a dot for each one (the latest `max` of them, stacked from the bottom). A note that came out as it went in is
       * a green dot on the line in the middle; a note that was moved is a red dot instead, at the distance (in semitones) from the middle
       * where it landed.
       */
      note: { colour: "#4dff6e", moved: "#ff4d4d", size: 0.9, max: 4 },
      /** a scope (the Random's values): the line in the bright colour of the module, what the last sweep drew still to be overwritten fainter, and the cursor */
      scope: { colour: "var(--c)", old: 0.35, dividers: { colour: "var(--line)", width: 0.1, opacity: 0.5 }, cursor: { colour: "var(--line)", width: 0.15 } },
    },
  },

  /**
   * The knob is a stack of three rows across its drawing area: the value on top (a finger on the
   * dial on a touch screen does not hide it), the dial in the middle, the label at the bottom.
   * Every row has its own padding (above and below the content), font, size and colour.
   */
  knob: {
    /** size of the cell the grid gives a knob: 2 × 2 units */
    cols: 2 * UNIT.w,
    rows: knobRows,

    value: {
      padding: 0.15,
      font: "inherit",
      // a little smaller than before (1.5) to leave more space round the knob
      size: 1.35,
      weight: "normal",
      colour: "var(--text)",
    },

    dial: {
      padding: 0.15,
      /** diameter */
      size: 4.8,
      /** the dial is an arc of this many degrees, open at the bottom */
      sweepDeg: 270,
      /** the ends of the arcs: round | butt | square */
      lineCap: "round",
      trackWidth: 0.55,
      trackColour: "var(--line)",
      /** the knob's own value (in the lock colour while the current step has a lock) */
      valueWidth: 0.55,
      valueColour: "var(--grey)",
      /**
       * A connected knob shows the effective value (the value plus what the input adds) as an arc on
       * the same ring, in the colour of the module that provides the input, drawn translucent over
       * the value arc, from the knob's value to the effective value (up only for a unipolar input, either way for a bipolar one).
       */
      liveWidth: 0.55,
      liveOpacity: 0.6,
      /** empty: the colour of the module that provides the input */
      liveColour: "",
      /** the pointer from the centre of the dial to the arc (0 = none) */
      pointerLength: 0.0,
      pointerWidth: 0.3,
      pointerColour: "var(--text)",
      /** a short tick across the track at the default value (0 = none; off because it reads as a leftover of the value arc) */
      defaultMark: 0,
      defaultMarkWidth: 0.3,
      defaultMarkColour: "var(--dim)",
    },

    label: {
      padding: 0.15,
      font: "inherit",
      size: 1.25,
      weight: "normal",
      colour: "var(--dim)",
      /**
       * The label moves up into the free space under the dial (the sweep is open at the bottom: the ends of the arc are higher than its lowest point) by this much; the value, the dial and the label
       * are then drawn centred in the cell (half of what was won, down), so there is more space above and below the knob (a heading of a group fits over it).
       */
      lift: 0.6,
      /** longer labels are shortened with an ellipsis to this many characters (0 = no limit); 10: as wide as 9 and the ellipsis (`substitute` whole) */
      maxChars: 10,
    },

    /**
     * The scale of the input, a small dial in the middle of a connected knob (set with the scale key
     * held while dragging): the centre of the sweep is off, right is unipolar, left is bipolar.
     */
    scale: {
      /** diameter */
      size: 2.4,
      /** the dial is an arc of this many degrees, open at the bottom; the centre of it is off */
      sweepDeg: 270,
      lineCap: "round",
      trackWidth: 0.4,
      trackColour: "var(--line)",
      /** the arc from the centre to the scale */
      valueWidth: 0.4,
      /** empty: the colour of the module that provides the input */
      valueColour: "",
      valueOpacity: 1,
      /** the dot at the centre while the input is off: its radius and colour (empty: the provider's colour) */
      dotSize: 0.28,
      dotColour: "",
      /** a drag within this fraction of the centre snaps to off */
      snap: 0.03,
    },

    /** parameter locks: this colour for the value arc and number while the current step has a lock, and for the label of a knob with locks */
    lock: {
      colour: "var(--focus)",
    },

    /** a knob that does not apply at the moment (the stride while the direction is random) */
    dimmedOpacity: 0.35,

    /** vertical mode (the app setting): pixels of drag for the whole range, normal and with Shift held (fine) */
    dragPx: 150,
    dragPxFine: 600,
    /** with Ctrl and Shift held the drag is this many times finer than with Shift alone */
    finestDivisor: 4,

    /** hold this key while dragging to change the scale of the input instead of the value (a physical key, KeyboardEvent.code) */
    scaleKey: "KeyS",

    /** rotary mode: drag out and around the dial; a sweep of the dial is the whole range (Shift does not apply here) */
    rotary: {
      /** 1 follows the pointer exactly; less is slower */
      sensitivity: 1,
      /** the pointer must be further than this from the centre of the dial to turn it */
      deadRadius: 1,
    },
  },
};

export type Theme = typeof theme;
