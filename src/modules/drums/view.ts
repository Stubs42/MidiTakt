// drums: its pages. A row of tabs and under it one page of the 16 channels: the pitches (a grid of 4 x 4 cells, each with the pitch that comes in
// and the pitch that goes out), or one value for each channel as 16 sliders (gate length, velocity curve, heat setting). Each drag stays on its starting slider;
// a double click puts a slider back to what a new module has. (Web code.)

import { fieldItem } from "../../web/menufield.ts";
import { cell, doubleTap, forgetTap, u } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { valueFieldWidget } from "../../web/widgets/valuefield.ts";
import { h } from "../../web/dom.ts";
import { noteName, parseNote } from "../../ui/edit.ts";
import { colourOf, setChoice } from "../../ui/chain.ts";
import { cycleWidgetDefault, forgetWidgetDefault, parseDefaults, setWidgetDefaults, widgetDefaults } from "../../ui/widget-defaults.ts";
import type { MenuItem, ModuleDisplay, RowHost } from "../../web/moduleviews.ts";
import type { DrumHit } from "../../platform/live.ts";
import type { Module } from "../types.ts";
import { initMapFromFirst, resetDrumValue, setDrumName, setDrumTable } from "./ops.ts";
import { type DrumTable, CHANNELS, DRUM_TABLES, NAME_LENGTH, defaultNames, defaultTables, gateLength128, velocityShape } from "./tables.ts";

/** The channel whose slider the pointer is over (a click redraws the module, and the pointer stays where it is: the new display shows the curve again). */
let hovered: { id: string; channel: number } | null = null;

const PAGES = ["map", "gate", "vcurve", "heat"] as const;
const PAGE_LABELS = ["map", "gate length", "velocity curve", "heat attenuation"];


/** The text of a slider value: the gate as a note value ("in" when the note-off of the input ends the note; 1/128 to 1/1, a bar), the heat in percent. */
function valueText(table: string, v: number): string {
  if (table === "gate") return v === 0 ? "in" : `1/${Math.max(1, Math.round(128 / gateLength128(v)))}`;
  if (table === "heat" || table === "vcurve") return `${v}%`;
  return String(v);
}

/** What became of the last notes of each channel: the channel flashes green if the note played and red if it was dropped, the tooltip says why. */
export function drumsActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as { hits?: DrumHit[]; now?: number; flashMs?: number } | undefined;
  if (!st?.hits) return;
  for (const d of displays) d.hits?.({ hits: st.hits, now: st.now ?? 0, flashMs: st.flashMs ?? 62 });
}

export function drumsDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(16 * unit.w, 6 * unit.h, "display drums", { display: id, m: mi });
  const tables = { ...defaultTables(), ...(m.tables ?? {}) };
  const chanNames = m.names ?? defaultNames();
  const defaultKey = (table: DrumTable, i: number): string => `${table.id} ${i}`;
  const resetKey = (table: DrumTable, i: number): string => JSON.stringify([host.trackId(), m.id, defaultKey(table, i)]);
  const factoryDefaults = (table: DrumTable, i: number): readonly number[] => table.defaults?.length ? table.defaults : [table.def(i)];
  const resetChannel = (table: DrumTable, i: number): void => {
    const chain = host.chain();
    const current = chain.modules.find((module) => module.id === m.id) ?? m;
    const user = widgetDefaults(current, defaultKey(table, i));
    const next = user.length || table.id === "heat"
      ? setDrumTable(chain, m.id, table.id, i, cycleWidgetDefault(host, resetKey(table, i), [...user, ...factoryDefaults(table, i)], performance.now()))
      : resetDrumValue(chain, m.id, table.id, i);
    host.apply(next, "");
  };
  const defaultItems = (table: DrumTable, i: number, value: number): MenuItem[] => {
    const pitch = table.id === "in" || table.id === "out";
    const user = widgetDefaults(m, defaultKey(table, i));
    const save = (values: number[]): void => {
      forgetWidgetDefault(host, resetKey(table, i));
      host.apply(setWidgetDefaults(host.chain(), m.id, defaultKey(table, i), values), "");
    };
    return [
      { label: "set default", key: "set default", run: () => save([value]) },
      { label: "defaults", key: "defaults", run: () => undefined, input: {
        value: user.map((v) => pitch ? noteName(v) : String(v)).join(" "),
        hint: `Space-separated defaults from ${table.min} to ${table.max}. Empty clears the list.`,
        commit: (text) => {
          const values = parseDefaults(text, (token) => {
            const raw = token.replace(/%$/, "");
            const n = pitch ? parseNote(raw) ?? Number(raw) : raw ? Number(raw) : NaN;
            return Number.isInteger(n) && n >= table.min && n <= table.max ? n : null;
          });
          if (!values) return `Enter values from ${table.min} to ${table.max}, separated by spaces.`;
          save(values);
          return null;
        },
      } },
    ];
  };

  // the dot is a dimmer colour than the bars it colours
  const dotColour = (i: number): string => (tables.hue[i] >= 0 ? colourOf(tables.hue[i], 42) : "color-mix(in srgb, var(--c) 65%, #000)");
  const colourOfChannel = (i: number): string => (tables.hue[i] >= 0 ? colourOf(tables.hue[i]) : "var(--c)");
  const page = Math.max(0, Math.min(PAGES.length - 1, m.choices?.find((x) => x.id === "page")?.value ?? 0));
  const tabs = h("div", { class: "dr-tabs" }, ...PAGES.map((_name, i) =>
    h("button", { class: `dr-tab${i === page ? " on" : ""}`, text: PAGE_LABELS[i], title: `${PAGE_LABELS[i]} of the 16 channels`, on: { click: () => host.apply(setChoice(host.chain(), m.id, "page", i), "") } })));
  const body = h("div", { class: "dr-body" });
  // a channel is lit green for a 32nd note after every hit that plays (not for what is dropped); the tooltip says what became of the last note
  const showHits = (st: { hits: DrumHit[]; now: number; flashMs: number }): void => {
    // a note whose pitch has no channel passes unchanged: a notice in the header of the module for a few seconds (no heat, no curve for it)
    const mod = c.el.closest(".mod");
    const head = mod?.querySelector(".mhead");
    if (mod && head) {
      let badge = head.querySelector<HTMLElement>(".dr-unmapped");
      const last = st.hits.filter((x) => x.channel < 0 && st.now - x.at < 4000).sort((a, b) => b.at - a.at)[0];
      if (last) {
        if (!badge) {
          badge = h("span", { class: "dr-unmapped" });
          head.insertBefore(badge, head.querySelector("button"));
        }
        badge.textContent = `not in the map: ${noteName(Number(/pitch (\d+)/.exec(last.detail)?.[1] ?? 0))}`;
        badge.title = last.detail;
      } else badge?.remove();
    }
    for (const hit of st.hits) {
      if (hit.channel < 0) continue;
      const el = c.el.querySelector<HTMLElement>(`.dr-cell[data-channel="${hit.channel}"], .dr-col[data-channel="${hit.channel}"]`);
      if (!el) continue;
      // lit for a 32nd note after every hit that plays; a hit that is dropped (heat, curve, velocity 0) lights nothing
      el.classList.toggle("hit-played", st.now - hit.at < st.flashMs && hit.why === "played");
      el.classList.remove("hit-dropped");
      const text = `last note: ${hit.detail}`;
      if (el.title !== text) el.title = text;
    }
  };
  c.area.append(h("div", { class: "dr-page" }, tabs, body));

  if (page === 0) {
    // the pitches: a cell for each channel, the pitch in above and the pitch out below
    const grid = h("div", { class: "dr-grid" });
    for (let i = 0; i < CHANNELS; i++) {
      const field = (table: "in" | "out") => {
        const t = DRUM_TABLES.find((x) => x.id === table)!;
        return valueFieldWidget(
          {
            id: `${table}${i}`, value: tables[table][i], min: t.min, max: t.max,
            toText: (v) => noteName(v), step: 0.25, fine: 0.05,
            title: table === "in" ? `channel ${i + 1}: the pitch that comes in (drag, tap and type a note name, double click for the default)` : `channel ${i + 1}: the pitch that goes out`,
          },
          {
            change: (v) => host.setSilently(setDrumTable(host.chain(), m.id, table, i, v)),
            release: () => host.apply(host.chain(), ""),
            reset: () => resetChannel(t, i),
            commit: (text) => {
              const n = parseNote(text.trim()) ?? Number(text.trim());
              if (!Number.isInteger(n) || n < 0 || n > 127) host.apply(host.chain(), "a note name like C2, or a number from 0 to 127");
              else host.apply(setDrumTable(host.chain(), m.id, table, i, n), "");
            },
          },
        ).el;
      };
      // the second row of a cell: the name that stands under the sliders (up to 5 characters) and the colour of the channel on the other pages
      const nameField = h("input", { class: "dr-nameinput", attrs: { type: "text", maxlength: String(NAME_LENGTH), value: chanNames[i] ?? "", placeholder: noteName(tables.in[i]), spellcheck: "false", title: `channel ${i + 1}: its name under the sliders (up to ${NAME_LENGTH} characters; empty: the note name)` } }) as HTMLInputElement;
      nameField.addEventListener("change", () => host.apply(setDrumName(host.chain(), m.id, i, nameField.value), ""));
      nameField.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === "Escape") nameField.blur();
        ev.stopPropagation();
      });
      // the colour of the channel: a click opens a row of colours to pick from (the dot itself is a dimmer colour than the sliders)
      const dot = h("button", { class: "dr-dot", title: `channel ${i + 1}: its colour on the pages (click and pick)`, style: `--dot:${dotColour(i)}`,
        on: { click: () => host.pickColour(mi, `colour of channel ${i + 1}`, tables.hue[i], `.mod[data-id="${m.id}"] .dr-cell[data-channel="${i}"] .dr-dot`, (hue) => host.apply(setDrumTable(host.chain(), m.id, "hue", i, hue), "")) } });
      grid.append(h("div", { class: "dr-cell", data: { channel: i }, style: `--cell:${dotColour(i)};--name:${colourOfChannel(i)}` },
        h("div", { class: "dr-row" }, h("span", { class: "dr-lab", text: "in" }), field("in"), h("span", { class: "dr-arrow", text: "\u25b8" }), h("span", { class: "dr-lab", text: "out" }), field("out")),
        h("div", { class: "dr-row" }, nameField, dot)));
    }
    // the right mouse button on the map: fill it from the first channel (a contiguous range of notes, as many drum sequencers have)
    grid.addEventListener("contextmenu", (ev) => {
      const target = ev.target as HTMLElement;
      if (target.closest(".dr-nameinput")) return;
      ev.preventDefault();
      const current = host.chain().modules.find((module) => module.id === m.id) ?? m;
      const field = target.closest<HTMLElement>(".vfield")?.dataset.field ?? "";
      const match = /^(in|out)(\d+)$/.exec(field);
      const table = DRUM_TABLES.find((entry) => entry.id === match?.[1]);
      const channel = match ? Number(match[2]) : 0;
      const first = { in: current.tables?.in?.[0] ?? tables.in[0], out: current.tables?.out?.[0] ?? tables.out[0] };
      const to = (n: number) => noteName(Math.min(127, n + CHANNELS - 1));
      host.menu(mi, table ? `${table.label} ${channel + 1}` : "the map", `.mod[data-id="${m.id}"] .dr-grid`, [
        ...(table ? defaultItems(table, channel, current.tables?.[table.id]?.[channel] ?? table.def(channel)) : []),
        { label: `init from first: in ${noteName(first.in)} … ${to(first.in)}, out ${noteName(first.out)} … ${to(first.out)}`, key: "init from first", run: () => host.apply(initMapFromFirst(host.chain(), m.id), "the map is filled from the first channel") },
      ]);
    });
    body.append(grid);
    return { el: c.el, set: () => undefined, hits: showHits };
  }

  // the sliders of one table
  const table = PAGES[page];
  const t = DRUM_TABLES.find((x) => x.id === table)!;
  const bars: HTMLElement[] = [];
  const vals: HTMLElement[] = [];
  const sliders = h("div", { class: "dr-sliders", title: `${t.label} of the 16 channels: drag up or down to adjust a channel; a double click goes round its default values` });
  const names = h("div", { class: "dr-names" });
  const span = t.max - t.min;
  const zero = t.min < 0 ? (0 - t.min) / span : 0;
  const draw = (i: number, v: number): void => {
    const f = (v - t.min) / span;
    const lo = Math.min(f, zero);
    bars[i].style.bottom = `${lo * 100}%`;
    bars[i].style.height = `${Math.abs(f - zero) * 100}%`;
    vals[i].textContent = valueText(table, v);
  };
  for (let i = 0; i < CHANNELS; i++) {
    const bar = h("div", { class: "dr-fill" });
    const val = h("div", { class: "dr-val" });
    // the bar is the dimmer colour of the channel (the frame and the name keep the bright one), so many sliders up do not take over the page
    bar.style.background = dotColour(i);
    bars.push(bar);
    vals.push(val);
    sliders.append(h("div", { class: "dr-col", data: { channel: i }, style: `--chan:${colourOfChannel(i)}` }, bar, val));
    names.append(h("div", { class: "dr-name", text: chanNames[i] || noteName(tables.in[i]), style: `color:${colourOfChannel(i)}` }));
    draw(i, tables[table][i]);
  }
  // the zero line of a bipolar table
  if (zero > 0) sliders.append(h("div", { class: "dr-zero", style: `bottom:${zero * 100}%` }));
  // the velocity curve of the channel under the pointer: a small square display at the lower left of the module, while the pointer is over a
  // slider of the velocity curve page (or drags one): what goes in (across) against what comes out (up), the straight line faint behind it
  const NS = "http://www.w3.org/2000/svg";
  let box: HTMLElement | null = null;
  let curvePath: SVGPathElement | null = null;
  let valueLabel: HTMLElement | null = null;
  const showCurve = (i: number): void => {
    if (table !== "vcurve") return;
    hovered = { id: m.id, channel: i };
    if (!box) {
      const mod = c.el.closest(".mod");
      if (!mod) return;
      const t0 = theme.display;
      box = h("div", { class: "dr-curvebox" });
      box.style.background = t0.box.fill;
      box.style.border = `${u(t0.box.strokeWidth)} solid ${t0.box.stroke}`;
      box.style.borderRadius = u(t0.box.radius);
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 127 127");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("class", "dr-curvesvg");
      const diag = document.createElementNS(NS, "path");
      diag.setAttribute("d", "M 0 127 L 127 0");
      diag.setAttribute("class", "dr-curvediag");
      curvePath = document.createElementNS(NS, "path");
      curvePath.setAttribute("class", "dr-curveline");
      svg.append(diag, curvePath);
      valueLabel = h("div", { class: "dr-curvevalue" });
      box.append(svg, valueLabel);
      mod.append(box);
    }
    const bend = host.chain().modules.find((x) => x.id === m.id)?.tables?.vcurve?.[i] ?? 0;
    // the curve for every velocity that can come in, from 0: no step at the left edge (at +100 % every velocity comes out as the full one, so the line lies flat
    // along the top); at -100 % nothing plays: a line along the bottom
    const out = (v: number): number => +(127 - velocityShape(v, bend)).toFixed(2);
    let d = `M 0 ${out(0)}`;
    for (let v = 1; v <= 127; v++) d += ` L ${v} ${out(v)}`;
    curvePath!.setAttribute("d", d);
    curvePath!.style.stroke = colourOfChannel(i);
    valueLabel!.textContent = `${bend > 0 ? "+" : ""}${bend}%`;
    box.hidden = false;
    // a square from the padding at the bottom of the module up to the horizontal centre line of the sliders (their zero line): its upper border is on that line
    const mod = box.parentElement;
    const zero = sliders.querySelector<HTMLElement>(".dr-zero");
    if (mod && zero) {
      const px = parseFloat(getComputedStyle(mod).getPropertyValue("--u")) || 8;
      const z = zero.getBoundingClientRect();
      const size = mod.getBoundingClientRect().bottom - 2 * px - (z.top + z.height / 2);
      if (size > 4 * px) box.style.width = box.style.height = `${size}px`;
    }
  };
  let dragging = false;
  const hideCurve = (): void => {
    if (!dragging) hovered = null;
    if (box && !dragging) box.hidden = true;
  };
  const channelAt = (x: number, r: DOMRect): number => Math.max(0, Math.min(CHANNELS - 1, Math.floor(((x - r.left) / r.width) * CHANNELS)));
  sliders.addEventListener("pointermove", (e) => {
    if (!dragging) showCurve(channelAt(e.clientX, sliders.getBoundingClientRect()));
  });
  // the right mouse button on a slider: a menu with "enter value…" (a small field to type the number) and the default values of the table to pick
  sliders.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    const i = channelAt(ev.clientX, sliders.getBoundingClientRect());
    const anchor = `.mod[data-id="${m.id}"] .dr-col[data-channel="${i}"]`;
    const now = host.chain().modules.find((x) => x.id === m.id)?.tables?.[table]?.[i] ?? t.def(i);
    const label = chanNames[i] || noteName(tables.in[i]);
    host.menu(mi, `${t.label}: ${label}`, anchor, [
      fieldItem({ key: "value", label: "value" }, String(now), `a whole number from ${t.min} to ${t.max}${(table as string) === "gate" ? " (0: the note-off of the input ends the note)" : ""}`, (text) => {
          const n = Number(text.trim().replace(/\s*%$/, "").replace(",", "."));
          if (text.trim() === "" || !Number.isInteger(n) || n < t.min || n > t.max) return `a whole number from ${t.min} to ${t.max}`;
          host.closePopup();
          host.apply(setDrumTable(host.chain(), m.id, table, i, n), "");
          return null;
        }),
      ...defaultItems(t, i, now),
      // the default values of the table, to pick directly (the heat attenuation: +100 and 0 %)
      ...factoryDefaults(t, i).map((d) => ({
        label: `default ${valueText(table, d)}`, key: "default n", series: true,
        enabled: d !== now,
        run: () => host.apply(setDrumTable(host.chain(), m.id, table, i, d), ""),
      })),
    ]);
  });
  // the module was drawn again under the pointer (a click, a double click, the end of a drag): the curve is shown again once the display is in the page
  if (hovered && hovered.id === m.id) {
    const again = hovered.channel;
    requestAnimationFrame(() => showCurve(again));
  }
  sliders.addEventListener("pointerleave", hideCurve);
  // a drag edits only the channel where it started
  sliders.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const r = sliders.getBoundingClientRect();
    // a double tap on a slider: the next of its default values (like a knob), not a new value from the position
    const at = channelAt(ev.clientX, r);
    const key = JSON.stringify([host.trackId(), m.id, table, at]);
    if (doubleTap(key)) {
      resetChannel(t, at);
      return;
    }
    sliders.setPointerCapture?.(ev.pointerId);
    dragging = true;
    const set = (e: PointerEvent): void => {
      const f = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      const v = Math.max(t.min, Math.min(t.max, Math.round(t.min + f * span)));
      host.setSilently(setDrumTable(host.chain(), m.id, table, at, v));
      draw(at, v);
      showCurve(at);
    };
    set(ev);
    let moved = false;
    // a mouse that has no button down is only hovering: the drag is over (the button was released somewhere we did not see)
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) up();
      else {
        moved = true;
        set(e);
      }
    };
    const up = (): void => {
      sliders.removeEventListener("pointermove", move);
      sliders.removeEventListener("pointerup", up);
      sliders.removeEventListener("pointercancel", up);
      // a drag is no first tap of a double tap
      if (moved) {
        forgetTap();
        forgetWidgetDefault(host, resetKey(t, at));
      }
      dragging = false;
      host.apply(host.chain(), "");
    };
    sliders.addEventListener("pointermove", move);
    sliders.addEventListener("pointerup", up);
    sliders.addEventListener("pointercancel", up);
  });
  body.append(sliders, names);
  void u;
  return { el: c.el, set: () => undefined, hits: showHits };
}
