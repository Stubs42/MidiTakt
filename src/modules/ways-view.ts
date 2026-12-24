// The view of the ways of Select and Route (web code): the grid of buttons 0 .. 11 (two columns of six, in the rows 2 and 3 under the knob) with a + button after the last one, and the item of the menu of
// the module that takes the last slot away.

import { cell } from "../web/widgets/base.ts";
import { theme } from "../web/widgets/theme.ts";
import { h } from "../web/dom.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../web/moduleviews.ts";
import { setKnob } from "../ui/strip.ts";
import type { Chain, Module } from "./types.ts";
import { WAYS_MAX, WAYS_MIN, selectedWay, waysOf } from "./ways.ts";
import type { Ways, WaysViewState } from "./ways.ts";

/**
 * The display: a button for every slot that is there (radio buttons that look like the toggle buttons of the other modules: exactly one is on, a click on the one that is on changes nothing) and, while there is room, a
 * + button that adds a slot at the end (the selection stays).
 */
export function waysDisplay(w: Ways, add: (c: Chain, id: string) => Chain) {
  return (mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay => {
    const unit = theme.grid.unit;
    const c = cell(2 * unit.w, 4 * unit.h, "display select-pick", { display: id, m: mi });
    const n = waysOf(m, w).length;
    const buttons = Array.from({ length: n }, (_x, i) => h("button", {
      class: "sel-btn",
      text: String(i),
      title: `select ${w.prefix} ${i}`,
      on: {
        click: () => {
          const now = host.chain().modules.find((x) => x.id === m.id)?.knobs.find((k) => k.id === "select")?.value;
          if (Math.round(now ?? -1) !== i) host.apply(setKnob(host.chain(), m.id, "select", i), "");
        },
      },
    }));
    const plus = n < WAYS_MAX ? [h("button", { class: "sel-btn sel-plus", text: "+", title: `add ${w.side === "in" ? "an input" : "an output"} (up to ${WAYS_MAX})`, on: { click: () => host.apply(add(host.chain(), m.id), "") } })] : [];
    const grid = h("div", { class: "sel-grid" }, ...buttons, ...plus);
    grid.style.setProperty("--b-fill", theme.button.box.fill);
    grid.style.setProperty("--b-stroke", theme.button.box.stroke);
    grid.style.setProperty("--b-lit", theme.button.box.litFill);
    grid.style.setProperty("--b-lit-stroke", theme.button.box.litStroke);
    c.area.append(grid);
    const light = (selected: number): void => buttons.forEach((b, i) => b.classList.toggle("on", i === selected));
    const first = m.knobs.find((k) => k.id === "select")?.value ?? 0;
    light(selectedWay(m, w, first) === null ? -1 : Math.max(0, Math.min(n - 1, Math.round(first))));
    return { el: c.el, set: () => undefined, waysPick: (st: WaysViewState) => light(Math.max(0, Math.min(n - 1, st.selected))) };
  };
}

export function waysActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as WaysViewState | undefined;
  if (!st) return;
  for (const d of displays) d.waysPick?.(st);
}

/** The menu of the module: take the last slot away (greyed out at two). */
export function waysMenu(w: Ways, removeLast: (c: Chain, id: string) => Chain) {
  return (host: RowHost, _mi: number, m: Module): PopupItem[] => {
    const names = waysOf(m, w);
    return [
      { label: `remove the last ${w.side === "in" ? "input" : "output"} (${names[names.length - 1] ?? ""})`, key: "remove the last", enabled: names.length > WAYS_MIN, run: () => {
        host.closePopup();
        host.apply(removeLast(host.chain(), m.id), `${w.side === "in" ? "input" : "output"} removed`);
      } },
    ];
  };
}
