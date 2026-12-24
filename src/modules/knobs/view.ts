// knobs: the menus. The menu of a knob: its name, how it is drawn (knob or field), its range, 7 or 14 bit, remove it. The menu of the module: add a knob. (Web code.)

import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import { fieldItem } from "../../web/menufield.ts";
import type { Module } from "../types.ts";
import { hotkeyShown, parseHotkey } from "../../ui/hotkeys.ts";
import { BUTTON_MODES, KNOB_NAME_MAX, KNOB_SUFFIX_MAX, setKnobSuffix, KNOB_WIDGETS, KNOBS_MAX, MAX14, MAX7, addKnob, isFine, knobName, removeKnob, renameKnob, setKnobBits, setKnobButton, setKnobKey, setKnobRange, setKnobWidget, widgetOf } from "./ops.ts";

/** The settings of a knob in its menu. */
export const knobsKnobMenu = (host: RowHost, mi: number, m: Module, knob: string): PopupItem[] => {
  const k = m.knobs.find((x) => x.id === knob);
  if (!k) return [];
  const anchor = `.mod[data-id="${m.id}"] [data-knob="${knob}"]`;
  const fine = isFine(k);
  const top = fine ? MAX14 : MAX7;
  const widget = widgetOf(m, knob);
  const run = (next: () => ReturnType<RowHost["chain"]>, message: string) => () => {
    host.closePopup();
    host.apply(next(), message);
  };
  // how it is drawn: a knob, a field, or a button that clicks, is pushed or toggles, in one list
  const shown = widget === "button" ? `button (${k.button?.mode ?? "push"})` : widget;
  const looks: { name: string; next: () => ReturnType<RowHost["chain"]> }[] = [
    ...KNOB_WIDGETS.filter((w) => w !== "button").map((w) => ({ name: w as string, next: () => setKnobWidget(host.chain(), m.id, knob, w) })),
    ...BUTTON_MODES.map((md) => ({ name: `button (${md})`, next: () => setKnobButton(setKnobWidget(host.chain(), m.id, knob, "button"), m.id, knob, { mode: md }) })),
  ];
  const widgets = looks.map((l) => ({ label: `${l.name === shown ? "✓ " : "    "}${l.name}`, key: "option", series: true, enabled: true, run: run(l.next, `${k.label}: ${l.name}`) }));
  // the groups of the menu of a knob: its name with the names; its range, default and depth with its value; how it is drawn and its removal as the module's own
  return [
    { label: "name", key: "name", enabled: true, run: () => undefined, input: { value: knobName(m, knob), max: KNOB_NAME_MAX, hint: `up to ${KNOB_NAME_MAX} characters, not the name of another knob; it is the name of its output too; Enter takes it`, commit: (text: string) => {
      const next = renameKnob(host.chain(), m.id, knob, text);
      if (next === host.chain() && text.trim().slice(0, KNOB_NAME_MAX) !== k.label) return "that name is used by another knob";
      host.closePopup();
      host.apply(next, "knob renamed");
      return null;
    } } },
    // the unit after the number, exactly as typed: `/16` shows 32/16, ` ms` 100 ms
    { label: "unit", key: "unit", enabled: true, run: () => undefined, input: { value: k.suffix ?? "", max: KNOB_SUFFIX_MAX, hint: `up to ${KNOB_SUFFIX_MAX} characters after the number, as typed (a space too); empty: none; Enter takes it`, commit: (text: string) => {
      host.closePopup();
      host.apply(setKnobSuffix(host.chain(), m.id, knob, text), text === "" ? `${k.label}: no unit` : `${k.label}: unit ${text}`);
      return null;
    } } },
    fieldItem({ key: "range", label: "range" }, `${k.min} ${k.max}`, `the lowest and highest raw output values, two whole numbers from 0 to ${top} (${fine ? "14" : "7"} bit), e.g. 0 ${top}`, (text) => {
        if (!text.trim()) {
          host.closePopup();
          host.apply(setKnobRange(host.chain(), m.id, knob, 0, top), "full range");
          return null;
        }
        // the two whole numbers, whatever is between them ("0 127", "0..127", "0-127", "0,127"); a negative number is refused
        if (/(^|[\s,;])-\s*\d/.test(text)) return `two whole numbers from 0 to ${top}`;
        const nums = (text.match(/\d+/g) ?? []).map(Number);
        if (nums.length !== 2 || !nums.every((x) => Number.isInteger(x) && x >= 0 && x <= top)) return `two whole numbers from 0 to ${top}`;
        if (nums[0] === nums[1]) return "the lowest and the highest value must differ";
        host.closePopup();
        host.apply(setKnobRange(host.chain(), m.id, knob, nums[0], nums[1]), `range ${Math.min(nums[0], nums[1])} to ${Math.max(nums[0], nums[1])}`);
        return null;
      }),
    // a button can be played by a key of the computer keyboard: key down is button down, key up button up
    ...(widget === "button" ? [fieldItem({ key: "key", label: "key" }, k.button?.key ? hotkeyShown(k.button.key) : "", "the key of the computer keyboard that plays the button: a letter, a digit or a sign, space, or F1 to F12 (no Ctrl or Alt); empty: none. It works anywhere on the page except in an entry field; the module under the mouse keeps keys it uses itself", (text) => {
      const parsed = parseHotkey(text);
      if ("problem" in parsed) return parsed.problem;
      host.closePopup();
      host.apply(setKnobKey(host.chain(), m.id, knob, parsed.key), parsed.key === null ? `${k.label}: no key` : `${k.label}: key ${hotkeyShown(parsed.key)}`);
      return null;
    })] : []),
    { label: "14 bit", key: "n bit", value: fine ? "on" : "off", title: "on: 0..16383, sent as it is; off: 7 bit, 0..127, sent times 128", enabled: true, run: run(() => setKnobBits(host.chain(), m.id, knob, fine ? 7 : 14), fine ? `${k.label} 7 bit` : `${k.label} 14 bit`) },
    { label: "display", key: "display", enabled: true, sub: true, children: widgets, run: () => host.menu(mi, `${k.label}: drawn as`, anchor, widgets.map((w) => ({ label: w.label, key: "option", series: true, run: w.run }))) },
    { label: "remove this knob", key: "remove this knob", enabled: m.knobs.length > 1, run: run(() => removeKnob(host.chain(), m.id, knob), `removed ${k.label}`) },
  ];
};

/** What the menu of the module offers: a knob more. */
export function knobsMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  return [
    { label: "add a knob", key: "add a knob", enabled: m.knobs.length < KNOBS_MAX, run: () => {
      host.closePopup();
      host.apply(addKnob(host.chain(), m.id), "knob added");
    } },
  ];
}
