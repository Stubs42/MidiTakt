import { knobDisplay } from "../../ui/knob-display.ts";
// mix: the columns of the module and its memory (web code). At the left the `sync` knob with `hold` as a plain button under it, the six shortcuts below (square, as the
// Select's buttons) and `Sync` in the last row; then one grid column for each channel — its voice index above its name in a frame of the width of its rail, `solo` and `mute` side by
// side under it, the two strips that show what the selected memory slot holds under them (a row of its own), the rail of its pan lying down and the rail of its fader standing in the
// rest of the column, all of them 0.4 u apart (a drag of either rail moves that one value, a drag of the head moves the whole column) — and at the right the side: the memory (its
// `volume` toggle between `load` and `store`) and its edit group. The buttons blink to their new state in red while they are armed (all of them in step), the strips carry the ghost
// of the selected memory slot, and the rails carry its value as a brighter line beside their own mark (unity at 100, the centre at 64; only while `volume` is on). A rail is a knob
// of the chain: a double click gives it its default back (the memory's value first while `volume` is on), and a drag says its value in a tip (0 .. 127, or `100:0` .. `0:100`).
// A channel may wear a colour of its own, and then its head, its two buttons and its grips do.

import { cell } from "../../web/widgets/base.ts";
import { faderWidget } from "../../web/widgets/fader.ts";
import { groupBtn, groupEl, memoryGroup, rowEl } from "../../web/widgets/memgroup.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { inputScaleOf, resetKnob, setChoice, setKnob, setScale } from "../../ui/strip.ts";
import type { ButtonLook, MenuItem, ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Chain, LayoutItem, MemorySlot, Module } from "../types.ts";
import type { MixViewState } from "./live.ts";
import { gateOf, hueColour, MIX_LEVEL_DEF, MIX_LEVEL_MAX, MIX_PAN_DEF, MIX_PAN_MAX, MIX_SLOTS, MIX_SYNCS, panText } from "./core.ts";
import { MIX_CHANNEL_X, MIX_LAYOUT } from "./definition.ts";
import { addVoice, setMixVoice, MIX_VOICES_MAX, clearSlot, copyMixSlot, pasteMixSlot, hueOf, levelOf, levelsOf, moveVoice, nameOfVoice, orderOf, panOf, pansOf, removeVoice, renameVoice, setVoiceHue, slotFilled, slotOf, storeSlot, volumeOn, MIX_NAME_MAX } from "./ops.ts";
import { mixBridge } from "../../web/mixbridge.ts";
import { fieldItem } from "../../web/menufield.ts";

/**
 * What the page keeps of a Mix module: the last state the engine reported, the slot its memory side shows and how to repaint that side. It lives in the view of the Track, not in a
 * table by module id: module ids are the same in every Track (`mix`), so a table by id would let one Track's selection and bank stand in for another's (a store then lands in the
 * wrong slot, and the slots of the other Track cannot be selected at all).
 */
interface MixPage {
  /** the last state the page saw (the store button keeps what sounds, the ghost follows the selected slot) */
  last?: MixViewState;
  /** the memory slot the side shows (the engine's `selected`) */
  slot: number;
  /** repaint the memory side of the module (its selection and which slots hold something) */
  paint?: () => void;
}

/** The page state of each Mix module of a Track view, by module id. */
const pages = new WeakMap<RowHost, Map<string, MixPage>>();

/** The memory slot `copy slot` took (null: a slot holding the initialized bank), kept by the page until the next copy; undefined: nothing copied yet. */
let copiedSlot: MemorySlot | null | undefined;

const pageOf = (host: RowHost, id: string): MixPage => {
  let byId = pages.get(host);
  if (!byId) {
    byId = new Map();
    pages.set(host, byId);
  }
  let page = byId.get(id);
  if (!page) {
    page = { slot: 0 };
    byId.set(id, page);
  }
  return page;
};

/** The command of a button of the module goes to its bank in the engine (the app's bridge, which finds the Track by its name and the module by its id). */
const send = (host: RowHost, id: string, cmd: Parameters<NonNullable<typeof mixBridge.current>["command"]>[2]): void => mixBridge.current?.command(host.trackId(), id, cmd);

/**
 * The column of a channel, in u: the name, the two buttons, the row of the ghost strips, the pan and the fader, the five of them 0.4 u apart — the gap the two buttons have between
 * them. The ghost strips are elements of their own, so they have room above and below their bars (in the gap they had before there was no room to see them). The cells of the column
 * give up the room they keep above and below themselves (the CSS of the module takes it away, so a cell is what it draws), but the grid still places them in rows of 5 u: the shift of
 * an item says how far it stands from the top of its row. The fader takes the height that is left over, so it is taller and its bottom does not move.
 */
const COLUMN = { head: 3.5, buttons: 2.6, ghost: 1.4, pan: 3.5, gap: 0.4, top: 0.75, bottom: 0.75 } as const;
/** The fader of a channel: what the module's body leaves under the other four. */
const COLUMN_LEVEL = theme.module.bodyHeight - COLUMN.bottom - (COLUMN.top + COLUMN.head + COLUMN.buttons + COLUMN.ghost + COLUMN.pan + 4 * COLUMN.gap);
/** How far a cell has to be moved from the top of its row (`centred`: the CSS centres a button in its row). */
const columnShift = (top: number, row: number, height: number, centred = false): [number, number] =>
  [0, top - (row * theme.grid.unit.h + (centred ? (theme.grid.unit.h - height) / 2 : 0))];

/** The layout of the module now: the fixed widgets at the left, then one column for each channel in the order of the display. */
export function mixLayout(m: Module): LayoutItem[] {
  const items: LayoutItem[] = MIX_LAYOUT.map((it) => ({ ...it }));
  const headTop = COLUMN.top;
  const buttonTop = headTop + COLUMN.head + COLUMN.gap;
  const ghostTop = buttonTop + COLUMN.buttons + COLUMN.gap;
  const panTop = ghostTop + COLUMN.ghost + COLUMN.gap;
  const levelTop = panTop + COLUMN.pan + COLUMN.gap;
  orderOf(m).forEach((voice, place) => {
    const x = MIX_CHANNEL_X + place * 2;
    // the head, the two buttons, the ghost strips and the two rails of a channel all have the width of the rail's frame, so a column reads as one: nothing frames it as a whole
    items.push({ at: [x, 0], span: [2, 1], display: `head ${voice}`, shift: columnShift(headTop, 0, COLUMN.head) });
    items.push({ at: [x, 1], span: [1, 1], button: `solo ${voice + 1}`, shift: columnShift(buttonTop, 1, COLUMN.buttons, true) });
    items.push({ at: [x + 1, 1], span: [1, 1], button: `mute ${voice + 1}`, shift: columnShift(buttonTop, 1, COLUMN.buttons, true) });
    // the ghost strips under the buttons are a widget of their own (a row with room above and below its two bars)
    items.push({ at: [x, 2], span: [2, 1], display: `ghost ${voice}`, shift: columnShift(ghostTop, 2, COLUMN.ghost) });
    // the pan lies down under the ghost strips; the fader stands in the rest of the column
    items.push({ at: [x, 3], span: [2, 1], display: `pan ${voice}`, shift: columnShift(panTop, 3, COLUMN.pan) });
    items.push({ at: [x, 4], span: [2, 2], display: `level ${voice}`, shift: columnShift(levelTop, 4, COLUMN_LEVEL) });
  });
  return items;
}

/** A display of the module: the shortcuts of `sync`, the head of a column, the strips of its ghost or one of its two rails. */
export function mixDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay | null {
  if (id === "syncs") return syncsDisplay(mi, m, host);
  const head = /^head (\d+)$/.exec(id);
  if (head) return headDisplay(mi, m, Number(head[1]), host);
  const ghost = /^ghost (\d+)$/.exec(id);
  if (ghost) return ghostDisplay(mi, m, Number(ghost[1]), host);
  const level = /^level (\d+)$/.exec(id);
  if (level) return railDisplay(mi, m, Number(level[1]), host, "level");
  const pan = /^pan (\d+)$/.exec(id);
  if (pan) return railDisplay(mi, m, Number(pan[1]), host, "pan");
  return null;
}

/** The six shortcuts of the `sync` knob: two columns of three, square as the Select's buttons (a click picks one; a cable on the knob moves the light too). */
function syncsDisplay(mi: number, m: Module, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(2 * unit.w, 2 * unit.h, "display mix-syncs", { display: "syncs", m: mi });
  const buttons = Array.from({ length: MIX_SYNCS }, (_x, i) => h("button", {
    class: "sel-btn",
    text: String(i + 1),
    title: `sync ${i + 1}: a press lands on its event (a click picks it; the knob can be connected)`,
    on: { click: () => {
      const now = host.chain().modules.find((x) => x.id === m.id)?.knobs.find((k) => k.id === "sync")?.value;
      if (Math.round(now ?? -1) !== i + 1) host.apply(setKnob(host.chain(), m.id, "sync", i + 1), `sync ${i + 1}`);
    } },
  }));
  const grid = h("div", { class: "mix-syncgrid" }, ...buttons);
  grid.style.setProperty("--b-fill", theme.button.box.fill);
  grid.style.setProperty("--b-stroke", theme.button.box.stroke);
  grid.style.setProperty("--b-lit", theme.button.box.litFill);
  grid.style.setProperty("--b-lit-stroke", theme.button.box.litStroke);
  c.area.append(grid);
  const light = (n: number): void => buttons.forEach((b, i) => b.classList.toggle("on", i === Math.round(n) - 1));
  light(m.knobs.find((k) => k.id === "sync")?.value ?? 1);
  const page = pageOf(host, m.id);
  return {
    el: c.el,
    set: () => undefined,
    mix: (st: MixViewState) => {
      page.last = st;
      page.slot = st.slot;
      page.paint?.();
      light(st.sync);
    },
  };
}


/** The shades a channel's colour gives its cells: the text and the grips (bright), the edges of its frames, and the box of its buttons (dark, and darker while off). */
function paintHue(el: HTMLElement, hue: number): void {
  if (hue < 0) {
    el.style.removeProperty("--c");
    el.style.removeProperty("--col-edge");
    return;
  }
  el.style.setProperty("--c", hueColour(hue));
  el.style.setProperty("--col-edge", hueColour(hue, 34));
}

/** The head of a column: the voice index (what an Index takes out of the lists) and, under it, the name in the size of a chord name of a Progress step (nothing under the number while
 * the channel has no name); a double click names it, a drag moves the whole column (no output changes), the menu gives it a colour. */
function headDisplay(mi: number, m: Module, voice: number, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(2 * unit.w, COLUMN.head, "display mix-head", { display: `head ${voice}`, m: mi, voice });
  const name = nameOfVoice(m, voice);
  const hint = `voice ${voice + 1}${name === "" ? "" : ` ${name}`}: double click to name it; drag sideways to move the column; right click for its menu`;
  const num = h("span", { class: "mix-num", text: String(voice + 1), title: `voice ${voice + 1}: the voice of the five lists (an Index takes it out; it stays with the column wherever it is dragged)` });
  const row = h("div", { class: "mix-headrow", title: hint }, num);
  if (name !== "") row.append(h("span", { class: "mix-name", text: name, title: hint }));
  c.area.append(row);
  paintHue(c.el, hueOf(m, voice));
  // --- the drag of a column: it changes the order of the display only (`tables.order`), one undo step
  c.el.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    columnDrag(ev, host, m, voice, c.el);
  });
  c.el.addEventListener("dblclick", () => nameChannel(host, m, voice));
  c.el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    host.menu(mi, `voice ${voice + 1}`, `.mod[data-id="${m.id}"] .mix-head[data-voice="${voice}"]`, headItems(host, mi, m, voice));
  });
  const page = pageOf(host, m.id);
  return {
    el: c.el,
    set: () => undefined,
    mix: (st: MixViewState) => {
      page.last = st;
      page.slot = st.slot;
      page.paint?.();
    },
  };
}

/** The cells of one column of a Mix: its head, its two buttons, the row of its ghost strips and its two rails (all as wide as the rails' frames). */
function columnOf(mod: HTMLElement, voice: number): HTMLElement[] {
  return Array.from(mod.querySelectorAll<HTMLElement>(
    `.mix-head[data-voice="${voice}"], .w-cell.button[data-slot="solo ${voice + 1}"], .w-cell.button[data-slot="mute ${voice + 1}"], `
    + `.w-cell.display.mix-ghostrow[data-voice="${voice}"], .w-cell.display.fader[data-voice="${voice}"]`,
  ));
}

/** Drag a column by its head: the whole column (head, buttons and rail) follows the pointer and the columns around it make room, so the new order is seen while dragging. A drop writes
 * it, one undo step (`moveVoice`: the display only, the voices keep their lists). */
function columnDrag(ev: PointerEvent, host: RowHost, m: Module, voice: number, head: HTMLElement): void {
  const mod = head.closest<HTMLElement>(".mod");
  const order = orderOf(host.chain().modules.find((x) => x.id === m.id) ?? m);
  const place = order.indexOf(voice);
  if (!mod || place < 0 || order.length < 2) return;
  const columns = order.map((v) => columnOf(mod, v));
  // the pitch of the columns: the head of a column is as wide as the column, and the columns stand side by side
  const pitch = Math.max(1, columns[1][0].getBoundingClientRect().left - columns[0][0].getBoundingClientRect().left);
  const count = order.length;
  const x0 = ev.clientX;
  let target = place;
  let moved = false;
  /** The dragged column follows the pointer (kept between the first and the last place), the others go out of its way. */
  const follow = (dx: number): void => {
    const d = Math.max(-place * pitch, Math.min((count - 1 - place) * pitch, dx));
    for (const el of columns[place]) el.style.transform = `translateX(${d}px)`;
    columns.forEach((cells, i) => {
      if (i === place) return;
      const by = target > place && i > place && i <= target ? -pitch : target < place && i >= target && i < place ? pitch : 0;
      for (const el of cells) el.style.transform = by === 0 ? "" : `translateX(${by}px)`;
    });
  };
  const move = (e: PointerEvent): void => {
    const dx = e.clientX - x0;
    if (!moved) {
      // a tap is a tap (a double click names the column): the drag starts a few pixels on
      if (Math.abs(dx) < 4) return;
      moved = true;
      for (const el of columns[place]) el.classList.add("mix-col-drag");
    }
    target = Math.max(0, Math.min(count - 1, place + Math.round(dx / pitch)));
    follow(dx);
  };
  const end = (): void => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", end);
    for (const cells of columns) {
      for (const el of cells) {
        el.style.transform = "";
        el.classList.remove("mix-col-drag");
      }
    }
  };
  const up = (): void => {
    const to = target;
    const did = moved;
    end();
    if (did && to !== place) host.apply(moveVoice(host.chain(), m.id, place, to), "column moved");
  };
  try {
    head.setPointerCapture(ev.pointerId);
  } catch {
    // a pointer that is not active (a synthetic one in a test): the drag goes on without the capture
  }
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", end);
}

/** Ask for the name of a channel (Enter takes it, Escape leaves the old one). */
function nameChannel(host: RowHost, m: Module, voice: number): void {
  const text = host.ask(`name of voice ${voice + 1} (up to ${MIX_NAME_MAX} characters)`, nameOfVoice(m, voice));
  if (text !== null) host.apply(renameVoice(host.chain(), m.id, voice, text), `voice ${voice + 1}: ${text.trim() === "" ? "(no name)" : text.trim()}`);
}

/** The menu of a column's head: its name, its colour, where it stands, and the channels as a whole. */
function headItems(host: RowHost, mi: number, m: Module, voice: number): MenuItem[] {
  const order = orderOf(host.chain().modules.find((x) => x.id === m.id) ?? m);
  const place = order.indexOf(voice);
  const hue = hueOf(host.chain().modules.find((x) => x.id === m.id) ?? m, voice);
  const paint = (next: number): void => {
    // (a swatch closes the menu and paints the channel: as the row of colours of a module's menu does)
    host.closePopup();
    host.apply(setVoiceHue(host.chain(), m.id, voice, next), next < 0 ? `voice ${voice + 1}: the colour of the module` : `voice ${voice + 1}: colour ${next}`);
  };
  return [
    fieldItem({ key: "name", label: "name" }, nameOfVoice(m, voice), `the name of voice ${voice + 1} (up to ${MIX_NAME_MAX} characters)`, (text) => {
      host.closePopup();
      host.apply(renameVoice(host.chain(), m.id, voice, text), `voice ${voice + 1}: ${text.trim() === "" ? "(no name)" : text.trim()}`);
      return null;
    }),
    // the voice index of the channel (as a Sequencer lane's voice): the voice of the five lists it is; one another channel holds is swapped with it
    { label: `    voice ${voice + 1}`, key: "voice n", title: "the voice of the five lists this channel is (an Index takes it out); a voice another channel has: the two swap", children: Array.from({ length: MIX_VOICES_MAX }, (_x, v) => {
      const now = host.chain().modules.find((x) => x.id === m.id) ?? m;
      const holder = orderOf(now).includes(v) ? (nameOfVoice(now, v) || `channel ${v + 1}`) : "";
      return { label: `    ${v + 1}`, key: "n", series: true, value: v === voice ? "✓" : holder === "" ? "" : `swap with ${holder}`, run: () => {
        host.closePopup();
        if (v !== voice) host.apply(setMixVoice(host.chain(), m.id, voice, v), `voice ${voice + 1} is voice ${v + 1} now`);
      } };
    }) },
    // the colour of the channel: it is kept with the channel (`tables.hue`), a drag of a column takes it along, and the memory never holds it. The row of colours is the page's own,
    // in this menu (the same swatches a module's menu and the dot of a Drums channel show, no submenu of their own); the line under it gives the channel the colour of the module.
    { label: "colour", key: "colour", enabled: false, title: "the colour of the channel (its head, its two buttons and its rails)", swatches: { current: hue, pick: (next) => paint(next) }, run: () => undefined },
    { label: "the colour of the module", key: "the colour of the module", enabled: hue >= 0, title: "the channel wears the colour of the module again", run: () => paint(-1) },
    { label: "move left", key: "move left", enabled: place > 0, run: () => { host.closePopup(); host.apply(moveVoice(host.chain(), m.id, place, place - 1), ""); } },
    { label: "move right", key: "move right", enabled: place >= 0 && place < order.length - 1, run: () => { host.closePopup(); host.apply(moveVoice(host.chain(), m.id, place, place + 1), ""); } },
    { label: "Add Voice", key: "Add Voice", enabled: true, run: () => {
      host.closePopup();
      host.apply(addVoice(host.chain(), m.id), "voice added");
    } },
    { label: "Remove Voice", key: "Remove Voice", enabled: order.length > 1, run: () => {
      host.closePopup();
      host.apply(removeVoice(host.chain(), m.id, voice), `voice ${voice + 1} removed (its index stays free)`);
    } },
  ];
}

/** The ghost of the selected memory slot under the two buttons of a channel: a strip for its solo and one for its mute (left and right, where the buttons stand above them), each
 * as wide as the box above it — grey while the slot holds it off, bright while it holds it on, and dark while no slot is selected. It is a reading of the memory, never a press, and
 * it lies in a row of its own, so it has room above and below. */
function ghostDisplay(mi: number, m: Module, voice: number, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(2 * unit.w, COLUMN.ghost, "display mix-ghostrow", { display: `ghost ${voice}`, m: mi, voice });
  const solo = h("span", { class: "mix-ghostbar", title: `memory: the solo of voice ${voice + 1} in the selected slot (bright while it holds it on)` });
  const mute = h("span", { class: "mix-ghostbar", title: `memory: the mute of voice ${voice + 1} in the selected slot (bright while it holds it on)` });
  const row = h("div", { class: "mix-ghostbars" }, solo, mute);
  c.area.append(row);
  const page = pageOf(host, m.id);
  return {
    el: c.el,
    set: () => undefined,
    mix: (st: MixViewState) => {
      page.last = st;
      page.slot = st.slot;
      page.paint?.();
      const g = st.ghost;
      row.classList.toggle("none", !g);
      solo.classList.toggle("on", !!g && !!g.solo[voice]);
      mute.classList.toggle("on", !!g && !!g.mute[voice]);
    },
  };
}

/** The marks of the two rails and their reach: a level stands up (unity at 100, the column tall), a pan lies down under the ghost strips (the centre at 64). `rows` is the size of
 * the cell in grid rows of 5 u (the fader widget's own unit), so the fader of a channel — no whole row tall — is a fraction of one. */
const RAILS = {
  level: { max: MIX_LEVEL_MAX, def: MIX_LEVEL_DEF, axis: "v" as const, rows: COLUMN_LEVEL / theme.grid.unit.h },
  pan: { max: MIX_PAN_MAX, def: MIX_PAN_DEF, axis: "h" as const, rows: COLUMN.pan / theme.grid.unit.h },
} as const;

/** What a double click on a rail gives: the value of the selected memory slot first — while the `volume` toggle is on, since only then does the memory read the faders — and the
 * rail's own default (unity, the centre) second; without a slot that holds faders the rail's own default alone. */
function railDefaults(m: Module, slot: number, voice: number, which: "level" | "pan"): number[] {
  const base = which === "level" ? MIX_LEVEL_DEF : MIX_PAN_DEF;
  const data = volumeOn(m) ? slotOf(m, slot) : null;
  const wanted = data ? (which === "level" ? data.levels[voice] : data.pans[voice]) : undefined;
  return wanted === undefined ? [base] : [wanted, base];
}

/** One of the two rails of a channel: a drag sets its value (one undo step per drag), the right mouse button opens the menu of the knob, and a double click gives it its default
 * back (`railDefaults`). While it is dragged a tip beside the pointer says the value: the number of a fader, or the pan as `100:0` .. `0:100`. The fixed grey line is the mark of the
 * rail (unity at 100, the centre at 64); the brighter line is where the selected memory slot would put it — only while the `volume` toggle is on, since off a load leaves the faders
 * alone. The grip of a fader is filled while the channel is heard. */
function railDisplay(mi: number, m: Module, voice: number, host: RowHost, which: "level" | "pan"): ModuleDisplay {
  const rail = RAILS[which];
  const isPan = which === "pan";
  const knobId = `${which} ${voice + 1}`;
  const knob = m.knobs.find((k) => k.id === knobId);
  const display = knob && knobDisplay(knob, [0, rail.max]);
  const style = knob?.style;
  const sourceColour = host.knobColour(mi, knobId);
  const axis = style ? (style.endsWith("bottom") || style.endsWith("vertical") ? "v" : style.startsWith("dial") ? rail.axis : "h") : rail.axis;
  let dragging = false;
  const cellOf = faderWidget(
    {
      id: `${which} ${voice}`,
      min: knob?.min ?? 0,
      max: knob?.max ?? rail.max,
      value: isPan ? panOf(m, voice) : levelOf(m, voice),
      marks: [{ at: rail.def, colour: "rgba(160, 160, 168, .5)" }],
      marker: null,
      filled: !isPan,
      axis, style,
      sampleColour: knob?.holdOnChange ? sourceColour : null,
      inputScale: knob && sourceColour ? { value: inputScaleOf(knob, true), colour: sourceColour } : undefined,
      rows: rail.rows,
      tip: display?.format ?? (isPan ? panText : (v) => String(Math.round(v))),
      title: isPan
        ? "drag to set the pan (0 at the left, the centre in the middle, 127 at the right; one step of the undo history per drag, a double click for the default); right mouse button for the menu of the knob"
        : "drag to set the level (one step of the undo history per drag, a double click for the default); right mouse button for the menu of the knob",
      data: { m: mi, voice },
    },
    {
      drag: (v, final) => {
        dragging = !final;
        const next = setKnob(host.chain(), m.id, `${which} ${voice + 1}`, v);
        if (final) host.apply(next, "");
        else host.setSilently(next);
      },
      dragScale: (scale, final) => {
        const next = setScale(host.chain(), m.id, knobId, scale);
        if (final) host.apply(next, "");
        else host.setSilently(next);
      },
      menu: () => host.knobMenu(mi, knobId),
      reset: (before) => {
        dragging = false;
        const now = host.chain().modules.find((x) => x.id === m.id) ?? m;
        const defaults = railDefaults(now, pageOf(host, m.id).slot, voice, which);
        const next = resetKnob(host.chain(), m.id, knobId, undefined, undefined, defaults, before, host.knobSample?.(mi, knobId));
        const value = next.modules.find((module) => module.id === m.id)?.knobs.find((item) => item.id === knobId)?.value ?? before;
        host.apply(next, `${knobId}: ${display?.format(value) ?? (isPan ? panText(value) : value)}`);
      },
    },
  );
  paintHue(cellOf.el, hueOf(m, voice));
  const page = pageOf(host, m.id);
  return {
    el: cellOf.el,
    set: () => undefined,
    mix: (st: MixViewState) => {
      page.last = st;
      page.slot = st.slot;
      page.paint?.();
      const ghost = st.ghost;
      const wanted = isPan ? ghost?.pans[voice] : ghost?.levels[voice];
      // (the ghost of a slot is a reading of the faders, and the `volume` toggle says whether the memory reads them at all)
      cellOf.setSample(host.knobSample?.(mi, knobId));
      cellOf.setMarker(volumeOn(m) && wanted !== undefined ? wanted : null);
      if (isPan) {
        // a pan is what its knob says (no list writes it), and it says nothing about being heard
        const pan = st.pans[voice];
        if (!dragging && pan !== undefined) cellOf.set(pan);
        return;
      }
      cellOf.setFilled(gateOf(!!st.mute[voice], !!st.solo[voice], st.solo.some(Boolean)));
      const level = st.levels[voice];
      if (!dragging && level !== undefined) cellOf.set(level);
    },
  };
}

/** The memory of the module and its edit group, right of the channels: 16 slots with `load`, `volume` and `store`, then `Add Voice`, `mute all`, `unmute all` and `clear solo` (the side
 * of a Turing and of a Progress: the same groups, the same sizes). */
export function mixSide(mi: number, m: Module, host: RowHost): HTMLElement {
  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  const page = pageOf(host, m.id);
  // painted when the module (its memory) or the selected slot changed: every display of every channel asks for it with each state of the engine
  let painted: { m: Module; slot: number } | null = null;
  const paint = (): void => {
    const now = mine();
    if (painted && painted.m === now && painted.slot === page.slot) return;
    painted = { m: now, slot: page.slot };
    memory.paint((s) => slotFilled(now, s), page.slot, page.slot);
  };
  const memory = memoryGroup({
    count: MIX_SLOTS,
    slotTitle: (s) => `memory slot ${s + 1}: click to select it (the channels show a ghost of what it holds), and while Load on slot change is on the click arms it. Arm, Store, and Clear act on the selected slot; the right mouse button copies, pastes or clears it`,
    pick: (s) => {
      page.slot = s;
      paint();
      send(host, m.id, { op: "select", slot: s });
    },
    // copy, paste and clear a slot as a whole, also into another Mix
    slotMenu: (s) => host.menu(mi, `memory slot ${s + 1}`, `.mod[data-id="${m.id}"] .tu-slot[data-slot="${s}"]`, [
      { label: "copy slot", key: "copy slot", run: () => { host.closePopup(); copiedSlot = copyMixSlot(mine(), s); } },
      { label: "paste slot", key: "paste slot", enabled: copiedSlot !== undefined, run: () => {
        host.closePopup();
        if (copiedSlot !== undefined) host.apply(pasteMixSlot(host.chain(), m.id, s, copiedSlot), `pasted into slot ${s + 1}`);
      } },
      // (as every module with memory slots)
      { label: "clear slot", key: "clear slot", title: "the slot back to the initialized bank", enabled: slotFilled(mine(), s), run: () => {
        host.closePopup();
        host.apply(clearSlot(host.chain(), m.id, s), `slot ${s + 1} cleared`);
      } },
    ]),
    buttons: [
      groupBtn("arm", "Arm the selected slot for the next sync. Volume includes its levels and pans", () => {
        // (the engine arms the slot: the bank and the hand change when the sync event lands it, as they do for a press)
        send(host, m.id, { op: "load", slot: page.slot });
      }),
      groupBtn("store", "store into the selected slot: the mute and the solo of each channel, and its fader and its pan while volume is on", () => {
        const now = mine();
        const st = page.last;
        const bank = { mute: st?.mute ?? [], solo: st?.solo ?? [] };
        host.apply(storeSlot(host.chain(), now.id, page.slot, bank, levelsOf(now), pansOf(now), volumeOn(now)), `stored in slot ${page.slot + 1}`);
      }),
    ],
    extraRows: [[
      volumeButton(host, mine),
      groupBtn("clear", "Reset the selected memory slot to its defaults", () =>
        host.apply(clearSlot(host.chain(), m.id, page.slot), `slot ${page.slot + 1} cleared`)),
    ]],
  });
  paint();
  page.paint = paint;
  // the edit group: the channels as a whole (the presses are the page's commands: they land on the selected sync event as a press does)
  const edit = groupEl("tu-editgroup", "edit",
    rowEl(
      groupBtn("add voice", "add a channel: it takes a free voice index, or one past the last", () => host.apply(addVoice(host.chain(), m.id), "voice added")),
    ),
    rowEl(
      groupBtn("mute all", "every channel muted: armed like a press, it lands on the selected sync event (or at once on Sync)", () => send(host, m.id, { op: "muteAll" })),
      groupBtn("unmute all", "every channel unmuted: armed like a press, it lands on the selected sync event (or at once on Sync)", () => send(host, m.id, { op: "unmuteAll" })),
    ),
    rowEl(
      groupBtn("clear solo", "every solo off: armed like a press, it lands on the selected sync event (or at once on Sync)", () => send(host, m.id, { op: "clearSolo" })),
    ),
  );
  return h("div", { class: "tu-side mix-side" }, memory.el, edit);
}

/** The `volume` toggle: on, a load and a store include the faders and the pans of the channels; off, neither touches them (and the rails draw no ghost). */
function volumeButton(host: RowHost, mine: () => Module): HTMLElement {
  const now = mine();
  const on = volumeOn(now);
  return groupBtn("volume", on ? "on: arm and store include the faders and the pans" : "off: arm and store leave the faders and the pans alone", () => {
    const m = mine();
    const was = volumeOn(m);
    host.apply(setChoice(host.chain(), m.id, "volume", was ? 0 : 1), was ? "arm and store leave the faders and the pans alone" : "arm and store include the faders and the pans");
  }, `mix-volume${on ? " on" : ""}`);
}

/** How long a button that waits for its sync shows it (ms), before it shows what it stands at again: the two halves of a blink. */
export const MIX_BLINK_MS = 700;
/** True in the half of the blink that shows the state to come. Every button asks this one clock, so all of them blink together (and not each on a cycle of its own). */
const blinkHalf = (): boolean => Math.floor(performance.now() / (MIX_BLINK_MS / 2)) % 2 === 1;

/**
 * How a `solo`, `mute` or `Sync` button looks: `solo` and `mute` share their column, half a cell each (no name above, `S` and `M` in the box), lit by the bank and in the shade of
 * the channel's colour while it has one. A button that is armed does not change its state: it blinks between the shade it has now and the red of the state to come (off to red on,
 * on to red off), and after the sync it shows the new state in its own colour and the blink stops. While `hold` is on it shows the state to come in red steadily, since nothing lands
 * it by itself.
 */
export function mixButtonLook(host: RowHost, _mi: number, m: Module, slot: string): ButtonLook | null {
  const mute = /^mute (\d+)$/.exec(slot);
  const solo = /^solo (\d+)$/.exec(slot);
  if (mute || solo) {
    const voice = Number((mute ?? solo)![1]) - 1;
    const isMute = !!mute;
    const hue = hueOf(m, voice);
    return {
      label: "",
      text: isMute ? "M" : "S",
      // half a column wide and as tall as its box: the two of them sit side by side in the column and it packs them
      cols: theme.grid.unit.w,
      rows: COLUMN.buttons,
      // the shade of the channel: a dark box, and a filled one while it is lit (the theme's own colours while it has no colour)
      ...(hue >= 0 ? { fill: hueColour(hue, 14), stroke: hueColour(hue, 34), litFill: hueColour(hue, 42), litStroke: hueColour(hue, 64) } : {}),
      press: () => send(host, m.id, { op: "press", voice, which: isMute ? "mute" : "solo" }),
      live: (state, el) => {
        const st = state as MixViewState | undefined;
        if (!st) return;
        const on = isMute ? !!st.mute[voice] : !!st.solo[voice];
        const armed = isMute ? st.armedMute[voice] ?? 0 : st.armedSolo[voice] ?? 0;
        el.classList.toggle("lit", on);
        el.classList.toggle("mix-armed", armed !== 0);
        el.classList.toggle("mix-to-on", armed === 1);
        el.classList.toggle("mix-to-off", armed === -1);
        // the state it is going to, in red: the half of the blink that says it, and always while `hold` keeps it from landing
        el.classList.toggle("mix-target", armed !== 0 && (st.hold || blinkHalf()));
      },
    };
  }
  if (slot === "sync") return { label: "", text: "Sync", press: () => send(host, m.id, { op: "sync" }) };
  return null;
}

/** The live state of the module reaches its displays (the lights, the ghost and the memory). */
export function mixActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as MixViewState | undefined;
  if (!st) return;
  for (const d of displays) d.mix?.(st);
}

/** The menu of the module: the channels and what a change of the number on `mem` does (the memory's own actions are at its side). */
export function mixMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  const order = orderOf(m);
  const change = m.choices?.find((x) => x.id === "memchange")?.value ?? 0;
  return [
    { label: "Add Voice", key: "Add Voice", enabled: true, title: "a new channel at the end of the display (it takes a free voice index first)", run: () => {
      host.closePopup();
      host.apply(addVoice(host.chain(), m.id), "voice added");
    } },
    { label: "Remove Voice", key: "Remove Voice", enabled: order.length > 1, children: order.map((voice, place) => ({
      label: `${voice + 1}${nameOfVoice(m, voice) === "" ? "" : `  ${nameOfVoice(m, voice)}`}`, key: "voice n", series: true,
      enabled: order.length > 1,
      run: () => {
        host.closePopup();
        host.apply(removeVoice(host.chain(), m.id, voice), `voice ${voice + 1} removed (its index stays free)`);
        void place;
      },
    })), run: () => undefined },
    { label: "mute all", key: "mute all", enabled: true, title: "every channel muted (armed like a press while hold is on)", run: () => {
      host.closePopup();
      send(host, m.id, { op: "muteAll" });
    } },
    { label: "unmute all", key: "unmute all", enabled: true, title: "every channel unmuted (armed like a press while hold is on)", run: () => {
      host.closePopup();
      send(host, m.id, { op: "unmuteAll" });
    } },
    { label: "clear solo", key: "clear solo", enabled: true, title: "every solo off (armed like a press while hold is on)", run: () => {
      host.closePopup();
      send(host, m.id, { op: "clearSolo" });
    } },
    // (a switch: the menu's right column carries the check mark of a standard switch, as in every module menu)
    { label: "Load on slot change", key: "Load on slot change", value: change === 1 ? "on" : "off", enabled: true, title: "what selecting a memory slot does by itself: nothing, or load it", run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "memchange", change === 1 ? 0 : 1), change === 1 ? "Load on slot change: off" : "Load on slot change: on");
    } },
  ];
}
