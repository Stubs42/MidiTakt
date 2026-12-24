// math: the result fields on the page (web code): numbers that can only be read, live, built like the operand fields beside them; a result a cable cannot carry is shown as it is and marked as held.
// Also the precision menu of a field and the module's float switch.

import { h } from "../../web/dom.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import type { MathViewState } from "./live.ts";
import { mathBits, mathFloat, mathText, setMathBits, setMathFloat } from "./model.ts";

export function mathPrecisionMenu(host: RowHost, _mi: number, m: Module, field: string): PopupItem[] {
  return ([7, 14] as const).map((bits) => ({
    label: `${bits}-bit`, key: "option", series: true, value: mathBits(m, field) === bits ? "✓" : "",
    enabled: mathBits(m, field) !== bits,
    run: () => {
      host.closePopup();
      host.apply(setMathBits(host.chain(), m.id, field, bits), `${bits}-bit Math field`);
    },
  }));
}

export function mathModuleMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  const enabled = mathFloat(m);
  return [{
    label: "float", key: "float", value: enabled ? "on" : "off", enabled: true, title: "Calculate the steps between operands with fractions, rounded only at the result",
    run: () => {
      host.closePopup();
      host.apply(setMathFloat(host.chain(), m.id, !enabled), "Math intermediate precision changed");
    },
  }];
}

export function mathDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const bits = mathBits(m, id);
  const name = h("span", { class: "vf-name", text: id });
  const input = h("input", { class: "vf-input", attrs: { type: "text", readonly: "", tabindex: "-1", spellcheck: "false" } });
  const el = h("div", { class: "w-cell vfield labelled left result", data: { m: mi, field: id },
    on: { contextmenu: (event) => {
      event.preventDefault();
      event.stopPropagation();
      // (a menu of the right mouse button: it ends with the Module, the Track and the Project)
      host.menu(mi, `${id} precision`, `.mod[data-id="${m.id}"] [data-field="${id}"]`,
        mathPrecisionMenu(host, mi, m, id));
    } },
  }, name, input);
  return {
    el,
    set: () => undefined,
    math: (st: MathViewState) => {
      const k = id === "r3" ? 2 : id === "r2" ? 1 : 0;
      const count = st.voices[k];
      const range = bits === 7 ? "0–127" : "0–16383";
      input.value = count ? mathText(bits, st.r[k]) : "—";
      el.classList.toggle("held", st.held[k]);
      el.title = !count ? `${id}: no result` : `${id}: ${bits}-bit output (${range}) · ${count} ${count === 1 ? "voice" : "voices"}${st.held[k] ? " · first voice clamped at output" : ""}`;
    },
  };
}

export function mathActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as MathViewState | undefined;
  if (st) for (const display of displays) display.math?.(st);
}
