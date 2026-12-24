// The pieces that the Scenes module is made of: the menu of a scene button, the copy buffer for scenes and values, and the table of the scenes (a column for each, a row for each widget that is in one
// of them, a value stores, an empty field takes the widget out of that scene). (Web code.)

import { h } from "./dom.ts";
import { colorScene, duplicateScene, fillValues, pasteValues, removeFromScenes, removeScene, removeValue, renameScene, sceneMode, storeValue } from "../ui/scenes.ts";
import type { Scenes } from "../ui/scenes.ts";
import type { Choice, Knob } from "../modules/types.ts";

/** What the panel needs from the page. */
export interface ScenePanelHost {
  scenes(): Scenes;
  /** the user changed the scenes (a step of the undo history) */
  set(next: Scenes): void;
  /** the name of a widget for the table ("Bass › Random › cycle"), or null when it is gone */
  label(key: string): string | null;
  /** apply scene `sceneIndex` to the widgets in it (a step of the undo history) */
  apply(sceneIndex: number): void;
  /** a menu at the pointer */
  menu(x: number, y: number, items: { label: string; key: string; series?: boolean; run(): void; enabled?: boolean; sep?: boolean; value?: string; chain?: boolean; input?: { value: string; hint: string; max?: number; commit(text: string): string | null }; swatches?: { current: number | undefined; pick(hue: number): void } }[]): void;
  /** the CSS colour of a hue */
  colour(hue: number): string;
  /** a value in a scene is being dragged in the Scenes module of the Track `track`: the scenes change now, with no step of the history and no redraw (a Crossfader that has the scene at an end morphs at once; the page does not draw that Track until `commit`) */
  live?(next: Scenes, track: string): void;
  /** the drag is over: one step of the undo history, everything is drawn */
  commit?(track: string): void;
  /** where a widget stands in the rack: its Track, its module and its place in the module (top left first, row by row); the widgets of the scenes are shown in this order */
  order?(key: string): [number, number, number] | null;
  /** the default of a knob's kind in a crossfade (null: not a knob), and to set how a Crossfader takes the knob on the half of scene `i` */
  morphOf?(key: string): "fade" | "switch" | null;
  setMorph?(key: string, i: number, mode: "fade" | "switch"): void;
}

/** A widget that is in a scene, as the page knows it now: where it is and the knob or choice itself (for the way it looks), with the value it has now. */
export interface SceneWidget {
  /** Track, module and place in the module (see `ScenePanelHost.order`) */
  order: [number, number, number];
  /** the name of the Track (shown) */
  track: string;
  moduleId: string;
  module: string;
  knob?: Knob;
  /** the knob is drawn as a number field in its module (a layout item `value`): the editor draws it so too */
  asField?: boolean;
  /** how its module draws it, so the widget view of the Scenes module draws it the same: a button (a choice or a push; `cols`: its width when it is wider than a knob), or a knob of the
   * Knobs module drawn as a button */
  look?: "button" | "knobButton";
  cols?: number;
  /** a gate button (a push): 1 is pushed in the scene */
  push?: boolean;
  choice?: Choice;
  current: number;
}

/** What the Scenes module needs: the panel's host and a look at the widgets. */
export interface SceneEditorHost extends ScenePanelHost {
  widget(key: string): SceneWidget | null;
  /** write every widget that the Crossfader module `moduleId` of the Track `track` reaches, now (one step of the undo history) */
  writeMorph(track: string, moduleId: string): void;
}

/** What was copied: a whole scene (its values) or the value of one widget. Pasting it into a scene adds the widgets to it, or gives them the copied values. */
export type SceneClip = { kind: "scene"; name: string; values: Record<string, number> } | { kind: "value"; key: string; label: string; value: number };
let clip: SceneClip | null = null;
export const copyToSceneClip = (c: SceneClip): void => {
  clip = c;
};

export const sceneNum = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));

/** The menu of a scene button (the right mouse button): rename, duplicate, copy and paste values, colour, remove. */
export function openSceneMenu(host: ScenePanelHost, i: number, x: number, y: number): void {
  const sc = host.scenes().scenes[i];
  if (!sc) return;
  {
    host.menu(x, y, [
      // (typed in the menu itself)
      { label: "name", key: "name", run: () => undefined, input: { value: sc.name, hint: "the name of the scene; Enter takes it", commit: (text) => {
        if (text.trim() === "") return "a scene needs a name";
        host.set(renameScene(host.scenes(), i, text));
        return null;
      } } },
      { label: "duplicate", key: "duplicate", run: () => host.set(duplicateScene(host.scenes(), i)) },
      { label: `copy the values of ${sc.name}`, key: "copy the values of n", run: () => copyToSceneClip({ kind: "scene", name: sc.name, values: { ...sc.values } }) },
      { label: clip === null ? "paste" : clip.kind === "scene" ? `paste the values of ${clip.name} here` : `paste the value of ${clip.label} here`, key: "paste", enabled: clip !== null, run: () => {
        if (clip) host.set(pasteValues(host.scenes(), i, clip.kind === "scene" ? clip.values : { [clip.key]: clip.value }));
      } },
      { label: "", key: "colour", run: () => undefined, swatches: { current: sc.color, pick: (hue) => host.set(colorScene(host.scenes(), i, hue)) } },
      { label: "no colour", key: "no colour", enabled: sc.color !== undefined, run: () => host.set(colorScene(host.scenes(), i, undefined)) },
      { label: "remove", key: "remove", run: () => host.set(removeScene(host.scenes(), i)) },
    ]);
  }
}

/** The order of two places in the rack (Track, module, place in the module); a widget with no place goes last. */
export function compareOrder(a: readonly number[] | null, b: readonly number[] | null): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The table of the widgets that are in the scenes `only` (all scenes without it), one column for each of those scenes: a full outer join: every widget that is in at least one of them is a row, an empty field where a
 * scene does not have it (what the page can name; a widget that is gone is left out).
 */
export function sceneTable(host: ScenePanelHost, only?: readonly number[]): HTMLElement | null {
  const all = host.scenes();
  const shown = all.scenes.map((_sc, i) => i).filter((i) => !only || only.includes(i));
  const s: Scenes = { scenes: all.scenes };
  const keys = [...new Set(shown.flatMap((i) => Object.keys(all.scenes[i].values)))].map((k) => ({ k, label: host.label(k) })).filter((x): x is { k: string; label: string } => x.label !== null).sort((a, b) => compareOrder(host.order?.(a.k) ?? null, host.order?.(b.k) ?? null) || a.label.localeCompare(b.label));
  if (keys.length === 0) return null;
  return h("table", { class: "scene-table" },
    h("thead", {}, h("tr", {}, h("th", { text: "widget" }), h("th", { class: "scene-sqcol" }), ...shown.map((i) => s.scenes[i]).map((sc) => h("th", { text: sc.name, ...(sc.color !== undefined ? { style: `border-bottom:3px solid ${host.colour(sc.color)}` } : {}) })), h("th", { class: "scene-sqcol" }))),
    h("tbody", {}, ...keys.map(({ k, label }) => h("tr", {}, h("td", { class: "scene-name", text: label, title: label }),
      // F: fill, the first value of the row goes into the scenes of the table that do not have the widget
      h("td", { class: "scene-sqcol" }, h("button", { class: "scene-sq", text: "F", title: "fill: the first value of this row goes into the scenes of this table that do not have the widget yet", on: { click: () => host.set(fillValues(host.scenes(), k, shown)) } })),
      ...shown.map((i) => {
        const sc = s.scenes[i];
        const input = h("input", { class: `scene-val${k in sc.values ? "" : " empty"}`, attrs: { type: "text", value: k in sc.values ? sceneNum(sc.values[k]) : "", spellcheck: "false" }, title: "a number stores the value of this widget in this scene; empty takes it out of the scene" });
        input.addEventListener("change", () => {
          const t = input.value.trim().replace(",", ".");
          if (t === "") host.set(removeValue(host.scenes(), i, k));
          else if (Number.isFinite(Number(t))) host.set(storeValue(host.scenes(), i, k, Number(t)));
          else input.value = k in sc.values ? sceneNum(sc.values[k]) : "";
        });
        // a knob in this scene: how a Crossfader takes it on this scene's half of its way, fade (/) or switch (⊓: the scene's value up to the middle); a click changes it. A choice and a push always switch
        const def = host.morphOf?.(k) ?? null;
        // (where there is no switch its place stays empty, so the values of a column stand in a line)
        if (def === null || !host.setMorph || !(k in sc.values)) return h("td", {}, h("div", { class: "scene-cell" }, h("span", { class: "scene-sq scene-morph-none" }), input));
        const mode = sceneMode(all, i, k, def);
        const sw = h("button", { class: `scene-sq scene-morph${mode === "switch" ? " switch" : ""}`, text: mode === "switch" ? "⊓" : "/", title: mode === "switch" ? `${sc.name} switches this knob: its value up to the middle of a crossfade (click: fade)` : `${sc.name} fades this knob: along the line to the other scene (click: switch)`, on: { click: () => host.setMorph?.(k, i, mode === "switch" ? "fade" : "switch") } });
        return h("td", {}, h("div", { class: "scene-cell" }, sw, input));
      }),
      // X: take the widget out of the scenes of the table
      h("td", { class: "scene-sqcol" }, h("button", { class: "scene-sq", text: "×", title: "remove this widget from the scenes of this table", on: { click: () => host.set(removeFromScenes(host.scenes(), k, shown)) } }))))),
  );
}
