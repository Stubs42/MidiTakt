// text: the editor of the text and the menu of the module (web code). One display fills the module: a plain text field without a background of its own (the tint of the module shows
// through), in the font and the size the menu chose. Typing changes the module silently (no redraw: the strip would take the focus away); leaving the field (Esc, a click elsewhere) makes it one step of
// the undo history. The strip may still be drawn again while the field has the focus (a change elsewhere): the new field takes over the focus, the cursor and the scroll position.

import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import { setChoice } from "../../ui/chain.ts";
import type { Module } from "../types.ts";
import { TEXT_COLS, TEXT_FONTS, TEXT_SIZES, TEXT_SIZE_U } from "./definition.ts";
import { setText } from "./ops.ts";

/** The field that had the focus when the strip was drawn again: the module, where the cursor was and how far it was scrolled. */
let kept: { id: string; start: number; end: number; scroll: number } | null = null;

const choiceOf = (m: Module, id: string, def: number): number => m.choices?.find((x) => x.id === id)?.value ?? def;

export function textDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell((m.width ?? TEXT_COLS) * unit.w, 6 * unit.h, "display text-ed", { display: id, m: mi });
  const fixed = choiceOf(m, "font", 0) === 1;
  const size = TEXT_SIZE_U[choiceOf(m, "size", 2)] ?? TEXT_SIZE_U[2];
  const ta = h("textarea", { class: `tx-edit${fixed ? " fixed" : ""}`, title: "type your notes here; Esc or a click elsewhere ends the edit (the right mouse button: font, size, the label of the module)" }) as HTMLTextAreaElement;
  ta.spellcheck = false;
  ta.value = m.text ?? "";
  ta.style.fontSize = `calc(var(--u) * ${size})`;
  const keep = (): void => {
    kept = { id: m.id, start: ta.selectionStart, end: ta.selectionEnd, scroll: ta.scrollTop };
  };
  ta.addEventListener("input", () => {
    keep();
    host.setSilently(setText(host.chain(), m.id, ta.value));
  });
  ta.addEventListener("focus", keep);
  ta.addEventListener("keyup", keep);
  ta.addEventListener("pointerup", keep);
  ta.addEventListener("scroll", () => { if (kept?.id === m.id) kept.scroll = ta.scrollTop; });
  ta.addEventListener("blur", () => {
    // a field that is taken out of the page (the strip is drawn again) keeps its place for the new one
    if (!ta.isConnected) return;
    kept = null;
    // the text typed since the focus came is one step of the undo history
    host.apply(host.chain(), "");
  });
  // the strip is drawn again while the field has the focus: the new field takes it over once it is in the page
  if (kept?.id === m.id) {
    const k = kept;
    requestAnimationFrame(() => {
      if (!ta.isConnected || kept !== k) return;
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(Math.min(k.start, ta.value.length), Math.min(k.end, ta.value.length));
      ta.scrollTop = k.scroll;
    });
  }
  c.area.append(ta);
  return { el: c.el, set: () => undefined };
}

/** The menu of the module: the font and the size of the text (its label is in the menu of every module). */
export const textMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const font = choiceOf(m, "font", 0);
  const size = choiceOf(m, "size", 2);
  const pick = (choice: string, names: string[], now: number, what: string): PopupItem[] => names.map((name, k) => ({
    label: `${now === k ? "✓ " : "    "}${name}`, key: "option", series: true,
    enabled: true,
    run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, choice, k), `${what} ${name}`);
    },
  }));
  const fonts = pick("font", TEXT_FONTS.map((f) => (f === "fixed" ? "fixed width" : "variable width")), font, "font");
  const sizes = pick("size", TEXT_SIZES, size, "size");
  return [
    { label: "font", key: "font", enabled: true, sub: true, children: fonts, run: () => host.menu(mi, "font of the text", `.mod[data-id="${m.id}"]`, fonts.map((f) => ({ label: f.label, key: "option", series: true, run: f.run }))) },
    { label: "size", key: "size", enabled: true, sub: true, children: sizes, run: () => host.menu(mi, "size of the text", `.mod[data-id="${m.id}"]`, sizes.map((f) => ({ label: f.label, key: "option", series: true, run: f.run }))) },
  ];
};
