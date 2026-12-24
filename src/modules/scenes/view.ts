// scenes: the editor of the scenes (web code). One display, two parts:
//
// - The left part: on top the radio `widgets | table` across its width, under it the buttons of the scenes (as big and as looking as the scene buttons of the Cross module, the `+` is the last one: it adds a scene), at
//   the bottom `apply` across its width (it writes the values of the selected scene into all the widgets that are in it). The part is two buttons wide and gets a column when the buttons do not fit any more.
//   In the widgets mode the scene buttons are radio buttons (one is on); in the table mode they are toggles (any number is on). Each mode keeps its own selection: the knob `scene` and the table `tsel` of the module.
//   The right mouse button on a scene button renames, colours, duplicates or removes the scene, copies and pastes values.
// - The right part: the widgets mode shows the real widgets of the selected scene on the edit grid of the modules: three rows of equal height (a base cell, the size of a knob), each widget in a base cell with its source (`Track ›
//   module`) on top, three to a column, a new column after every three; the table mode shows the table of
//   the scenes that are on, one column for each: a full outer join of the widgets that are in them.
//
// The widgets have the value the scene stores, and a change goes into the scene (one step of the undo history, when the drag is over: a morph that a Crossfader makes from the new value would draw the Track under a drag
// that is going on). Whether a change is heard follows from the Crossfaders: a scene that is at an end of one is morphed again when it changes; a scene that no Crossfader uses has no effect on any knob.

import { areaSize, cell, u } from "../../web/widgets/base.ts";
import { knobWidget } from "../../web/widgets/knob.ts";
import { choiceWidget } from "../../web/widgets/choice.ts";
import { buttonWidget } from "../../web/widgets/button.ts";
import { knobButtonWidget, onArcShift } from "../../web/widgets/knobbutton.ts";
import { valueFieldWidget } from "../../web/widgets/valuefield.ts";
import { noteName, parseNote, parsePc } from "../../ui/edit.ts";
import { PC_NAMES } from "../harmony/core.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { onScenesChanged } from "../../web/scenebus.ts";
import { compareOrder, copyToSceneClip, openSceneMenu, sceneNum, sceneTable } from "../../web/scenepanel.ts";
import type { SceneEditorHost, SceneWidget } from "../../web/scenepanel.ts";
import { KNOB_FACES } from "../../web/moduleviews.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { ScenesViewState } from "./live.ts";
import { setChoice, setKnob } from "../../ui/chain.ts";
import { addScene, removeValue, sceneMode, storeValue } from "../../ui/scenes.ts";
import type { Module } from "../types.ts";
import { SCENES_COLS } from "./definition.ts";
import { setTableScene, tableScenes } from "./ops.ts";

/** The gap between the scene buttons in u, and the height of a button (as in the Cross module). The number of rows of buttons is what fits between the radio and `apply` (measured); this is the first guess. */
const GAP = 0.4;
const BUTTON_H = 4.2;
const FIRST_ROWS = 5;

/** The widgets that are in a scene in the order of the rack: by Track, by module, and by their place in the module counted from the top left, row by row. */
export function orderedWidgets(ed: SceneEditorHost, keys: string[]): { key: string; w: SceneWidget }[] {
  return keys
    .flatMap((key) => {
      const w = ed.widget(key);
      return w ? [{ key, w }] : [];
    })
    .sort((a, b) => compareOrder(a.w.order, b.w.order));
}

export function scenesDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell((m.width ?? SCENES_COLS) * unit.w, 6 * unit.h, "display scenes-ed", { display: id, m: mi });
  const left = h("div", { class: "sc-left" });
  const right = h("div", { class: "sc-right" });
  // the line between the two parts: as high as the body of the module (it reaches over the padding of the display), as far from the buttons on its left as the buttons are from the edge of the module (`--sc-pad`, measured)
  const sep = h("div", { class: "sc-sep" });
  c.area.append(h("div", { class: "sc-col" }, left, sep, right));
  // a scene button is as wide as the scene buttons of the Cross module (the area of a cell of two grid columns)
  const buttonW = areaSize(2 * unit.w, 1).w;

  /** How many rows of scene buttons fit between the radio and `apply`: a column is full when they are all used, only then another column is made. */
  let fitRows = FIRST_ROWS;

  /** What the live path says: the scene that a cable on `scene` selects (the editor shows it, the buttons do not change it while the cable is connected). */
  let cableScene: number | null = null;

  /** A value is being dragged in a widget of the editor: the scenes change live (see `SceneEditorHost.live`) and the display does not draw itself again until the drag is over. */
  let dragging = false;

  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  /** The menus of the editor (a scene button, a widget of a scene) end with the menu of this module (the chain up). */
  const withModule = (ed: SceneEditorHost): SceneEditorHost => ({
    ...ed,
    menu: (x, y, items) => {
      const now = mine();
      ed.menu(x, y, [...items, { label: `Module: ${now.label !== undefined ? `${now.label} [${now.title}]` : now.title}`, key: "module", value: "▸", chain: true, run: () => host.moduleMenu(mi, x, y) }, { label: `Track: ${host.chain().track}`, key: "track", value: "▸", chain: true, run: () => host.trackMenu(x, y) }, { label: "Project", key: "project", value: "▸", chain: true, run: () => host.projectMenu(x, y) }]);
    },
  });

  /** A scene button: the number and the name, in the colour of the scene, as in the Cross module; `on` lights it. */
  const sceneChip = (ed: SceneEditorHost, i: number, on: boolean, click: () => void): HTMLElement => {
    const sc = ed.scenes().scenes[i];
    const b = h("button", { class: `cf-btn sc-chip${sc.color !== undefined ? " coloured" : ""}${Object.keys(sc.values).length === 0 ? " empty" : ""}${on ? " on" : ""}`, title: `scene ${i + 1} ${sc.name}: a click ${click === noClick ? "" : "selects it; "}the right mouse button renames, colours, duplicates or removes it` });
    b.replaceChildren(String(i + 1), h("span", { class: "cf-name", text: sc.name }));
    if (sc.color !== undefined) b.style.setProperty("--sc", ed.colour(sc.color));
    b.addEventListener("click", click);
    b.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      openSceneMenu(withModule(ed), i, ev.clientX, ev.clientY);
    });
    return b;
  };
  const noClick = (): void => undefined;

  const draw = (): void => {
    const ed = host.sceneEditor();
    if (!ed) {
      left.replaceChildren();
      right.replaceChildren(h("div", { class: "scene-empty", text: "no scenes here" }));
      return;
    }
    const now = mine();
    const list = ed.scenes().scenes;
    const table = (now.choices?.find((x) => x.id === "view")?.value ?? 0) === 1;
    const sel = Math.max(0, Math.min(list.length - 1, (cableScene ?? Math.round(now.knobs.find((k) => k.id === "scene")?.value ?? 1)) - 1));
    const on = new Set(tableScenes(now));

    // --- the left part ---
    const cols = Math.max(2, Math.ceil((list.length + 1) / fitRows));
    const leftW = cols * buttonW + (cols - 1) * GAP;
    left.style.width = u(leftW);
    sep.style.left = `calc(${u(leftW)} + var(--sc-pad, ${u(1.5)}))`;
    const radio = h("div", { class: "sc-radio" },
      ...(["widgets", "table"] as const).map((name, k) => h("button", {
        class: `sc-tool${(table ? 1 : 0) === k ? " on" : ""}`,
        text: name,
        title: k === 0 ? "the widgets of one scene" : "the table of the scenes that are on",
        on: { click: () => { if ((table ? 1 : 0) !== k) host.apply(setChoice(host.chain(), m.id, "view", k), ""); } },
      })));
    const grid = h("div", { class: "sc-grid" },
      ...list.map((_sc, i) => sceneChip(ed, i, table ? on.has(i) : i === sel, table
        ? () => host.apply(setTableScene(host.chain(), m.id, i, !on.has(i)), "")
        : () => host.apply(setKnob(host.chain(), m.id, "scene", i + 1), ""))),
      h("button", { class: "cf-btn sc-chip add", text: "+", title: "a new scene", on: { click: () => ed.set(addScene(ed.scenes())) } }));
    grid.style.gridTemplateColumns = `repeat(${cols}, ${u(buttonW)})`;
    const apply = h("button", { class: "sc-tool sc-apply", text: "apply", title: table ? "apply writes the selected scene of the widgets mode (switch to widgets)" : "write the values of the selected scene into all the widgets that are in it (a step of the undo history)", on: { click: () => ed.apply(sel) } });
    apply.disabled = table || list.length === 0;
    left.replaceChildren(radio, grid, apply);

    // --- the right part ---
    if (list.length === 0) {
      right.replaceChildren(h("div", { class: "scene-empty", text: "no scene yet: add one with +, or from the menu of a knob (right mouse button › scenes)" }));
      return;
    }
    if (table) {
      const shown = [...on].filter((i) => i < list.length);
      right.replaceChildren(shown.length === 0 ? h("div", { class: "scene-empty", text: "switch scenes on to compare them" }) : sceneTable(ed, shown) ?? h("div", { class: "scene-empty", text: "no knob or choice is in these scenes yet" }));
      return;
    }
    const items = orderedWidgets(ed, Object.keys(list[sel].values));
    right.replaceChildren(items.length === 0
      ? h("div", { class: "scene-empty", text: "no widget is in this scene yet (right mouse button on a knob › scenes › store)" })
      : h("div", { class: "sc-widgets" }, ...items.map(({ key, w }) => baseCell(`${w.track} › ${w.module}`, widgetEl(ed, sel, key, w)))));
  };

  /** A base cell of the edit grid (a knob is one): the source of the widget (`Track › module`, small, truncated to the cell) on top, the widget in the cell. Three cells make a column, as the three rows of a module. */
  const baseCell = (source: string, widget: HTMLElement): HTMLElement =>
    h("div", { class: "sc-cell" }, h("div", { class: "sc-src", text: source, title: source }), widget);

  /** The widget of one entry of the scene: the real kind of widget, with the stored value, on the edit grid (a knob is 2 columns and 2 rows, a choice 3 columns and 1 row); a change is stored when it is final. */
  const widgetEl = (ed: SceneEditorHost, sel: number, key: string, w: SceneWidget): HTMLElement => {
    const value = ed.scenes().scenes[sel]?.values[key] ?? 0;
    const store = (v: number): void => ed.set(storeValue(ed.scenes(), sel, key, v));
    let el: HTMLElement | null = null;
    // a knob: how a Crossfader takes it on this scene's half of its way
    const def = w.knob ? ed.morphOf?.(key) ?? null : null;
    const morphItem = def !== null && ed.setMorph ? (() => {
      const on = sceneMode(ed.scenes(), sel, key, def) === "switch";
      return [{ label: `${on ? "✓ " : "    "}switch in this scene`, key: "switch in this scene", run: () => ed.setMorph?.(key, sel, on ? "fade" : "switch") }];
    })() : [];
    const menu = (extra: { label: string; key: string; series?: boolean; run(): void; enabled?: boolean }[] = []): void => {
      const r = el?.getBoundingClientRect();
      withModule(ed).menu(r ? r.left : 0, r ? r.bottom : 0, [
        ...extra,
        ...morphItem,
        { label: "copy this value", key: "copy this value", run: () => copyToSceneClip({ kind: "value", key, label: `${w.knob?.label ?? w.choice?.label ?? ""}`, value }) },
        { label: `store the current value (${sceneNum(w.current)})`, key: "store the current value", enabled: w.current !== value, run: () => store(w.current) },
        { label: "remove from this scene", key: "remove from this scene", run: () => ed.set(removeValue(ed.scenes(), sel, key)) },
      ]);
    };
    // a knob of the Knobs module drawn as a button: the same square as in its module; here a tap switches it on or off for this scene (a push or a click button too: the scene holds a state)
    if (w.knob && w.look === "knobButton") {
      const k = w.knob;
      const lit = value >= (k.min + k.max) / 2;
      el = knobButtonWidget(
        { id: k.id, label: k.label, lit, full: true, colour: null, title: `${k.label}: ${lit ? "on" : "off"} in this scene (now ${w.current >= (k.min + k.max) / 2 ? "on" : "off"}); a tap switches it` },
        { press: () => store(lit ? k.min : k.max), open: () => menu() },
      ).el;
      return el;
    }
    if (w.knob) {
      const k = w.knob;
      const track = host.trackId();
      // a drag changes the value in the scene live (a Crossfader that has the scene at an end morphs at once); when it is over it is one step of the undo history
      let moved = false;
      const live = (v: number): void => {
        moved = true;
        dragging = true;
        ed.live?.(storeValue(ed.scenes(), sel, key, v), track);
      };
      const over = (): void => {
        dragging = false;
        if (moved) {
          moved = false;
          ed.commit?.(track);
        }
      };
      // a knob that its module shows as a number field is a number field here too (the Math module): the same look, the same drag, the same way to type a number
      if (w.asField) {
        const pct = k.format === "percent";
        const toPct = (v: number): number => Math.round(((v - k.min) / (k.max - k.min)) * 100);
        const fromPct = (p: number): number => Math.round(k.min + (p / 100) * (k.max - k.min));
        const text = (v: number): string => (k.format === "note" ? noteName(Math.round(v)) : k.format === "pc" ? PC_NAMES[((Math.round(v) % 12) + 12) % 12] : pct ? `${toPct(v)} %` : k.zeroText !== undefined && v === 0 ? k.zeroText : k.unit ? `${v} ${k.unit}` : String(v));
        const edit = (v: number): string => (pct ? String(toPct(v)) : k.format === "note" || k.format === "pc" ? text(v) : String(v));
        const parse = (t: string): number | null => {
          const raw = t.trim().replace(/\s*%$/, "");
          if (k.format === "note") return parseNote(raw) ?? (Number.isInteger(Number(raw)) && raw !== "" ? Number(raw) : null);
          if (k.format === "pc") return parsePc(raw) ?? (Number.isInteger(Number(raw)) && raw !== "" ? Number(raw) : null);
          const n = Number(raw);
          return raw !== "" && Number.isFinite(n) ? (pct ? fromPct(n) : Math.round(n)) : null;
        };
        const f = valueFieldWidget(
          { id: k.id, value, min: k.min, max: k.max, label: k.label, toText: text, toEdit: edit, ...(k.step !== undefined ? { step: k.step } : {}), ...(k.fine !== undefined ? { fine: k.fine } : {}), title: `${k.label}: ${text(value)} in this scene (now ${text(w.current)}); drag up and down, tap and type a number, double click for the default` },
          {
            change: live,
            release: over,
            reset: () => store(k.def),
            commit: (t) => {
              const v = parse(t);
              if (v !== null && v >= k.min && v <= k.max) store(v);
            },
            open: () => menu(),
          },
        );
        el = f.el;
        return el;
      }
      const cellK = knobWidget(
        { ...k, value, face: k.face ? KNOB_FACES[k.face] : undefined, colour: null, scale: 0, lockedNow: false, selected: false, active: true, title: `${k.label}: ${sceneNum(value)} in this scene (now ${sceneNum(w.current)}); drag to change it` },
        {
          change: live,
          changeScale: () => undefined,
          release: over,
          resetScale: () => undefined,
          reset: () => store(k.def),
          open: () => menu(),
        },
      );
      el = cellK.el;
      return el;
    }
    const ch = w.choice!;
    // a choice that its module draws as a button, and a push: the same button, as big as in the module, its box at the height of the middle of the circle of a knob (as `onArc`). A tap
    // steps to the next option; a push is a toggle here (pushed or not in this scene), not a button that is held
    if (w.look === "button") {
      const v = Math.round(value);
      const b = buttonWidget(
        { id: ch.id, ...(w.cols !== undefined ? { cols: w.cols } : {}), label: ch.label, text: w.push ? "" : ch.short?.[v] ?? ch.options[v] ?? "", ...(!w.push && ch.icons?.[v] ? { icon: ch.icons[v] } : {}), lit: w.push ? v === 1 : !ch.plain && v === 1, colour: null, active: false, title: w.push ? `${ch.label}: ${v === 1 ? "pushed" : "not pushed"} in this scene; a tap switches it` : `${ch.label}: ${ch.options[v] ?? v} in this scene (now ${ch.options[w.current] ?? w.current}); a tap steps to the next option` },
        { press: () => store((v + 1) % ch.options.length), pressOnDown: true, open: () => menu(w.push ? [] : ch.options.map((o, i) => ({ label: `${ch.label}: ${o}`, key: "option", series: true, enabled: i !== v, run: () => store(i) }))) },
      ).el;
      b.style.translate = `0 ${u(onArcShift())}`;
      b.classList.add("onarc");
      // in the place of a knob, so it stands where it stands in its module
      el = h("div", { class: "sc-btn", style: `width:${u(w.cols ?? theme.knob.cols)};height:${u(theme.knob.rows)}` }, b);
      return el;
    }
    el = choiceWidget(
      { id: ch.id, label: ch.label, options: ch.options, value, selected: false, active: true, title: `${ch.label}: ${ch.options[value] ?? value} in this scene (now ${ch.options[w.current] ?? w.current}); a tap steps to the next option` },
      {
        next: () => store((Math.round(value) + 1) % ch.options.length),
        open: () => menu(ch.options.map((o, i) => ({ label: `${ch.label}: ${o}`, key: "option", series: true, enabled: i !== Math.round(value), run: () => store(i) }))),
      },
    ).el;
    return el;
  };

  /** Measure the room of the buttons (once the display is in the page); when the number of rows that fit is not the one that was used, draw again with it. */
  const measure = (): void => {
    const grid = left.querySelector<HTMLElement>(".sc-grid");
    if (!grid || !c.el.isConnected) return;
    // the distance of the buttons from the left edge of the display (its cell: the slots of the module, if any, are outside of it) is the distance from them to the line, and from the line to the widgets
    c.el.style.setProperty("--sc-pad", `${Math.max(0, left.getBoundingClientRect().left - c.el.getBoundingClientRect().left)}px`);
    const px = parseFloat(getComputedStyle(grid).getPropertyValue("--u")) || parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--u")) || 8;
    const room = grid.getBoundingClientRect().height / px;
    const rows = Math.max(1, Math.floor((room + GAP + 0.01) / (BUTTON_H + GAP)));
    if (room > 0 && rows !== fitRows) {
      fitRows = rows;
      draw();
    }
  };

  draw();
  // the widgets a scene names may not all be in the page yet while the Tracks are built: once more when they are (and the room of the buttons is measured then)
  queueMicrotask(() => {
    if (c.el.isConnected) {
      draw();
      measure();
    }
  });
  // the scenes changed (edited here or elsewhere, undone, loaded): draw again; stop listening when this display has been taken out of the page
  let missed = 0;
  const off = onScenesChanged(() => {
    if (!c.el.isConnected) {
      if (++missed > 2) off();
      return;
    }
    missed = 0;
    // (not while a value is being dragged in the editor: it would end the drag; the end of the drag draws)
    if (dragging) return;
    draw();
    measure();
  });
  return {
    el: c.el,
    set: () => undefined,
    scenesState: (st: ScenesViewState) => {
      if (st.scene === cableScene) return;
      cableScene = st.scene;
      if (!dragging) draw();
    },
  };
}

export function scenesActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as ScenesViewState | undefined;
  if (!st) return;
  for (const d of displays) d.scenesState?.(st);
}

/** The menu of the module: what a change of the number on `scene` does besides selecting the scene (nothing, or apply it). */
export const scenesMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const now = m.choices?.find((x) => x.id === "onchange")?.value ?? 0;
  const kids = ["select the scene only", "select and apply the scene"].map((name, k) => ({ label: `${now === k ? "✓ " : "    "}${name}`, key: "option", series: true, enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "onchange", k), ""); } }));
  return [
    { label: "on scene change ▸", key: "on scene change", enabled: true, sub: true, children: kids, run: () => host.menu(mi, "what a change of the number on the input scene does", `.mod[data-id="${m.id}"]`, kids) },
  ];
};
