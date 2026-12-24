// The widget test page (`#widgets`): every widget in all its states, so a change in theme.ts can
// be judged without opening the strip. The first slider scales everything the way the strip does,
// the second is the input of the connected knobs (it moves their effective-value arc).

import { h } from "../dom.ts";
import { onSettings, setSetting, settings } from "../settings.ts";
import { applyTheme } from "./base.ts";
import { fieldWidget } from "./field.ts";
import type { FieldView } from "./field.ts";
import { knobWidget } from "./knob.ts";
import { slotWidget } from "./slot.ts";
import type { SlotView } from "./slot.ts";
import type { KnobCell, KnobView } from "./knob.ts";
import { theme } from "./theme.ts";

const base: KnobView = { id: "k", label: "cutoff", min: 0, max: 100, def: 50, value: 40, unit: "%", colour: null, scale: 0, locks: 0, lockedNow: false, selected: false, active: true };
const amber = "#e0a64a";
const blue = "#5aa9ff";

export function mountGallery(root: HTMLElement): void {
  applyTheme();
  const states: [string, Partial<KnobView>][] = [
    ["normal", {}],
    ["cursor", { selected: true }],
    ["dimmed", { active: false }],
    ["min", { value: 0 }],
    ["at default", { value: 50 }],
    ["max", { value: 100 }],
    ["negative range", { min: -64, max: 63, def: 0, value: -20, unit: "", label: "offset" }],
    ["long label", { label: "loop from beginning" }],
    ["locks in the clip", { locks: 3 }],
    ["step is locked", { locks: 3, lockedNow: true, value: 65 }],
    ["connected, input off", { colour: amber }],
    ["unipolar +50%", { colour: amber, scale: 0.5 }],
    ["unipolar +100%", { colour: blue, scale: 1, value: 0 }],
    ["bipolar 60%", { colour: blue, scale: -0.3 }],
    ["bipolar 200%", { colour: amber, scale: -1, value: 50 }],
    ["connected + cursor", { colour: blue, scale: 0.5, selected: true }],
    ["connected + locked", { colour: blue, scale: -0.3, locks: 2, lockedNow: true, value: 65 }],
  ];
  const cells: KnobCell[] = [];
  const row = h("div", { class: "w-row", style: "gap:16px 12px" });
  for (const [name, over] of states) {
    const v: KnobView = { ...base, ...over };
    const cell = knobWidget(v, { change: (x) => (v.value = x), changeScale: (x) => (v.scale = x), release: () => {}, reset: () => {}, resetScale: () => {}, open: () => {} });
    cells.push(cell);
    row.append(h("div", { class: "g-item" }, cell.el, h("div", { class: "hintline", text: name })));
  }

  const slotBase: SlotView = { name: "pitch", kind: "pitch", colour: null, selected: false, active: false };
  const slotStates: [string, Partial<SlotView>][] = [
    ["pitch", {}],
    ["gate", { name: "gate", kind: "gate" }],
    ["value", { name: "cutoff", kind: "value" }],
    ["pitch connected", { colour: amber }],
    ["gate connected", { name: "gate", kind: "gate", colour: blue }],
    ["value connected", { name: "cutoff", kind: "value", colour: amber }],
    ["output", { name: "pitch", kind: "pitch", colour: blue, out: true }],
    ["cursor", { colour: blue, selected: true }],
    ["connecting", { colour: amber, active: true }],
    ["long name", { name: "loop from beginning", kind: "value" }],
  ];
  const slotRow = h("div", { class: "w-row", style: "gap:16px 12px" });
  for (const [name, over] of slotStates) {
    const v: SlotView = { ...slotBase, ...over };
    slotRow.append(h("div", { class: "g-item" }, slotWidget(v, { tap: () => {}, reset: () => {}, open: () => {} }).el, h("div", { class: "hintline", text: name })));
  }

  const range = (min: number, max: number, step: number, value: number, on: (v: number) => void) => {
    const el = h("input", { attrs: { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) } });
    el.addEventListener("input", () => on(Number(el.value)));
    return el;
  };
  const unitLabel = h("span", { text: `u = ${theme.unit}px` });
  const unit = range(4, 20, 0.5, theme.unit, (v) => {
    document.documentElement.style.setProperty("--u", `${v}px`);
    unitLabel.textContent = `u = ${v}px`;
  });
  const inputLabel = h("span", { text: "input 50%" });
  const input = range(0, 100, 1, 50, (v) => {
    inputLabel.textContent = `input ${v}%`;
    for (const c of cells) c.setInput(v / 100);
  });
  for (const c of cells) c.setInput(0.5);
  const mode = h("button", { text: `knobs: ${settings().knobMode}`, title: "the app setting (Alt+O in the app)", on: { click: () => setSetting("knobMode", settings().knobMode === "rotary" ? "vertical" : "rotary") } });
  onSettings(() => (mode.textContent = `knobs: ${settings().knobMode}`));
  // the field: typed in or list only, the label above (left, centre, right aligned) or beside the box, wide or a number of units
  const fieldStates: [string, Partial<FieldView>][] = [
    ["list only (device)", { value: "Synth A USB-C 1", editable: false, label: "device" }],
    ["typed in (channel)", { value: "10", editable: true, numeric: true, label: "channel", units: 3 }],
    ["label centred", { value: "10", editable: true, numeric: true, label: "channel", units: 3, labelAlign: "center" }],
    ["label right", { value: "10", editable: true, numeric: true, label: "channel", units: 3, labelAlign: "right" }],
    ["label on the left", { value: "Synth A USB-C 1", editable: false, label: "device", labelPosition: "left", units: 7 }],
    ["dimmed", { value: "—", editable: false, label: "device", units: 3, active: false }],
  ];
  const fieldRow = h("div", { class: "w-row", style: "gap:16px 12px" });
  for (const [name, over] of fieldStates) {
    const view: FieldView = { id: "f", label: "label", value: "", editable: false, active: true, units: 6, ...over };
    fieldRow.append(h("div", { class: "w-demo", style: "display:flex;flex-direction:column;align-items:center;gap:4px" }, fieldWidget(view, { commit: () => {}, open: () => {} }).el, h("span", { class: "hintline", text: name })));
  }
  root.append(
    h("div", { class: "gallery" },
      h("div", { class: "scale" }, mode, h("span", { text: "scale" }), unit, unitLabel, h("span", { text: "·" }), input, inputLabel),
      h("div", { class: "hintline", text: `drag a knob (Shift: fine, Ctrl+Shift: finer); hold ${theme.knob.scaleKey.replace("Key", "")} while dragging a connected knob to change the scale of its input` }),
      h("div", {}, h("h3", { text: "Input slot" }), slotRow),
      h("div", {}, h("h3", { text: "Field" }), fieldRow),
      h("div", {}, h("h3", { text: "Knob" }), row),
    ),
  );
}
