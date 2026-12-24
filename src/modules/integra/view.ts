// integra: the module on the page (web code): the tone browser (by category or by type and bank), the tone panel with its controls, the local presets and the module menu.

import { h } from "../../web/dom.ts";
import type { MenuItem, ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { bankLabel, findTones, toneControls } from "./catalog.ts";
import { deviceEditor, deviceSettings, type EditorState } from "./device-editor.ts";
import { previewMessage } from "./sysex.ts";
import { ccMeaning, rawCC } from "./cc.ts";
import type { CatalogRow, ToneControl, ToneQuery } from "./catalog.ts";
import { addControl, applyLocalPreset, configureExpansion, duplicateLocalPreset, editLocalPreset, nextLocalAddress, presetConflict, removeLocalPreset, selectTone, setLocalPresetCategory, storeLocalPreset } from "./ops.ts";
import { bankAvailable, controlAvailable, CONTROL_ROWS, CONTROL_WIDTH, EXPANSIONS, expansionsOf, integraWidth, presetAvailable, toneAvailable, type IntegraPreset, type IntegraRecall } from "./model.ts";
import type { Module } from "../types.ts";

const LOCAL_PRESET_BANK = "Local Preset";

interface BrowserState extends ToneQuery {
  editPresetName?: string;
  addressDrafts?: Map<string, string[]>;
  browsing: boolean;
  byBank: boolean;
  live: boolean;
  hideControls: boolean;
  scroll: number;
  focusList: boolean;
  editing?: boolean;
  editor?: EditorState;
  preview?: { device: number };
  previewBusy?: boolean;
  previewGeneration?: number;
  previewError?: string;
}

const states = new Map<string, BrowserState>();
const keyOf = (host: RowHost, m: Module): string => JSON.stringify([host.trackId(), m.id]);
function stateOf(host: RowHost, m: Module): BrowserState {
  const key = keyOf(host, m);
  let state = states.get(key);
  if (!state) {
    state = { search: "", category: "", type: "", bank: "", showUnavailable: false,
      browsing: false, byBank: false, live: false, hideControls: false, scroll: 0, focusList: false };
    states.set(key, state);
  }
  return state;
}

let catalog: readonly CatalogRow[] | undefined;
let loading: Promise<readonly CatalogRow[]> | undefined;
function loadCatalog(): Promise<readonly CatalogRow[]> {
  if (!loading) loading = fetch(new URL("./catalog.json", import.meta.url)).then(async (response) => {
    if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
    catalog = await response.json() as CatalogRow[];
    return catalog;
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

function select(
  label: string, choices: readonly string[], value: string, change: (value: string) => void,
  empty = "All", available: (value: string) => boolean = () => true,
): HTMLSelectElement {
  const control = h("select", { class: available(value) ? "" : "integra-bank-unavailable",
    attrs: { "aria-label": label }, title: label,
    on: { change: () => {
      control.classList.toggle("integra-bank-unavailable", !available(control.value));
      change(control.value);
    } } },
  ...choices.map((v) => h("option", { class: available(v) ? "" : "integra-bank-unavailable",
    text: bankLabel(v) || empty, attrs: { value: v } })));
  control.value = value;
  return control;
}

const addressOf = (tone: CatalogRow): string => tone.slice(4, 7).join(":");
const selectedTone = (m: Module): CatalogRow | undefined => catalog?.find((tone) => addressOf(tone) === m.tables?.address?.join(":"));

export function integraMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  const state = stateOf(host, m);
  return [
    { label: "show unavailable tones", key: "show unavailable tones", value: state.showUnavailable ? "on" : "off", enabled: true, run: () => {
      state.showUnavailable = !state.showUnavailable;
      host.applyView(host.chain());
    } },
    { label: "hide unavailable controls", key: "hide unavailable controls", value: state.hideControls ? "on" : "off", enabled: true, run: () => {
      state.hideControls = !state.hideControls;
      host.applyView(host.chain());
    } },
  ];
}

export function integraDisplay(mi: number, m: Module, id: string, _live: unknown, host: RowHost): ModuleDisplay {
  const width = integraWidth(m.knobs);
  const c = cell(width * theme.grid.unit.w, 6 * theme.grid.unit.h, "display integra", { display: id, m: mi });
  const state = stateOf(host, m);
  const body = h("div", { class: "integra-body" });
  c.area.append(body);
  const current = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  const tabs = (show: boolean): void => {
    state.browsing = show;
    if (!show) {
      state.addressDrafts?.clear();
      void stopPreview();
    }
    draw();
  };
  async function stopPreview(): Promise<void> {
    state.previewGeneration = (state.previewGeneration ?? 0) + 1;
    const previous = state.preview;
    if (!previous) return;
    state.preview = undefined;
    const result = await host.deviceSysEx(m.id, [previewMessage(previous.device, 0)]);
    if ("error" in result) state.previewError = result.error;
  }
  const send = (): void => {
    if (!toneAvailable(current())) return;
    if (state.preview) void stopPreview().then(() => host.press(m.id));
    else host.press(m.id);
  };
  const preview = async (): Promise<void> => {
    if (state.previewBusy) return;
    state.previewBusy = true;
    state.previewError = undefined;
    const generation = (state.previewGeneration ?? 0) + 1;
    state.previewGeneration = generation;
    try {
      if (state.preview) {
        await stopPreview();
        return;
      }
      const module = current();
      if (!toneAvailable(module)) {
        state.previewError = "Choose an available tone";
        return;
      }
      const { device, part } = deviceSettings(host, module);
      const stop = await host.deviceSysEx(module.id, [previewMessage(device, 0)]);
      if ("error" in stop) { state.previewError = stop.error; return; }
      if (state.previewGeneration !== generation) return;
      host.press(m.id);
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (state.previewGeneration !== generation) return;
      const started = await host.deviceSysEx(module.id, [previewMessage(device, part)]);
      if ("error" in started) state.previewError = started.error;
      else if (generation !== state.previewGeneration) await host.deviceSysEx(module.id, [previewMessage(device, 0)]);
      else state.preview = { device };
    } finally {
      state.previewBusy = false;
      if (body.isConnected) draw();
    }
  };
  const previewButton = (): HTMLButtonElement => h("button", {
    text: state.preview ? "Stop preview" : "Preview",
    ...(state.previewBusy || (!toneAvailable(current()) && !state.preview) ? { attrs: { disabled: "" } } : {}),
    on: { click: () => void preview() },
  });
  const withCatalog = (fn: (rows: readonly CatalogRow[]) => void): void => {
    if (catalog) {
      fn(catalog);
      return;
    }
    body.replaceChildren(h("span", { text: "Loading tone catalog…" }));
    void loadCatalog().then((rows) => {
      if (body.isConnected) fn(rows);
    }).catch(() => {
      if (body.isConnected) body.replaceChildren(
        h("span", { text: "The tone catalog could not be loaded." }),
        h("button", { text: "Retry", on: { click: draw } }),
        previewButton(),
      h("button", { text: "Done", on: { click: () => tabs(false) } }),
      );
    });
  };

  function controlsMenu(): void {
    const open = (): void => {
      const module = current();
      const tone = selectedTone(module);
      const row = (control: ToneControl, label = control.label): MenuItem => ({
        label, key: "control", series: true,
        value: `CC ${control.cc}`,
        enabled: !module.knobs.some((k) => k.id === control.id),
        run: () => host.apply(addControl(host.chain(), m.id, control), `added ${control.label}`),
      });
      const documented = tone ? toneControls(tone).map((control) => row(control)) : [];
      const all = Array.from({ length: 128 }, (_, cc) => row(rawCC(cc), ccMeaning(cc) ?? "No Roland assignment listed"));
      draw();
      host.menu(mi, "Add control", `.mod[data-id="${m.id}"] .integra-add-control`, [
        ...(documented.length ? [{ label: "selected tone", key: "control", series: true, enabled: false }, ...documented, { label: "", key: "control", series: true, sep: true }] : []),
        { label: "all MIDI CCs", key: "control", series: true, enabled: false },
        ...all,
      ], null);
    };
    if (current().tables?.address && !catalog) withCatalog(open);
    else open();
  }

  const activePreset = (module: Module): IntegraPreset | undefined =>
    module.integraPresets?.find((p) => p.trigger.join(":") === module.tables?.activeLocalPreset?.join(":"));

  function savePreset(): void {
    const module = current();
    const preset = activePreset(module);
    const trigger = preset?.trigger ?? nextLocalAddress(module.integraPresets ?? []);
    const name = preset?.name ?? module.names?.[0];
    if (trigger && name) host.apply(storeLocalPreset(host.chain(), m.id, name, trigger, preset?.trigger), `saved ${name}`);
  }

  function tonePanel(): void {
    const module = current();
    const preset = activePreset(module);
    const address = preset?.trigger ?? module.tables?.address;
    if (address && !module.text && !catalog) {
      void loadCatalog().then(() => {
        if (body.isConnected && !state.browsing) tonePanel();
      }).catch(() => undefined);
    }
    const field = (label: string, value: string | number | undefined): HTMLElement =>
      h("span", { class: "integra-field", title: label, text: String(value ?? "—") });
    const unavailable = !!address && !toneAvailable(module);
    const title = preset?.name ?? module.names?.[0] ?? "Choose a tone";
    const header = h("div", { class: "integra-bar integra-tone-header" },
      h("div", { class: "integra-tone-frame" },
        h("span", {
          class: unavailable ? "integra-title knob-inactive" : "integra-title",
          title: unavailable ? `Tone name: ${title} (unavailable)` : `Tone name: ${title}`,
          text: title,
        }),
        field("Type", module.names?.[1]),
        field("Category", typeof preset?.browserCategory === "string" ? preset.browserCategory : module.text ?? selectedTone(module)?.[1]),
        field("Bank", preset ? LOCAL_PRESET_BANK : module.names?.[2]),
        field("Program", address?.[2]),
        field("Bank MSB", address?.[0]),
        field("Bank LSB", address?.[1])),
      h("button", { text: "Browse…", on: { click: () => tabs(true) } }),
      h("button", { text: "Send", ...(toneAvailable(module) ? {} : { attrs: { disabled: "" } }), on: { click: send } }),
      h("button", { class: "integra-add-control", text: "Add control…", on: { click: controlsMenu } }),
      h("button", { text: preset ? "Save" : "New",
        title: preset ? "Save changes to this local preset" : "Create a local preset",
        ...(address && (preset || nextLocalAddress(module.integraPresets ?? [])) ? {} : { attrs: { disabled: "" } }),
        on: { click: savePreset } }),
      previewButton(),
      h("button", { text: "Part edit…", on: { click: () => {
        void stopPreview();
        state.editing = true;
        state.editor = { group: "part", message: "", busy: false };
        draw();
      } } }),
    );
    const grid = h("div", { class: "integra-controls",
      style: `grid-template-columns:repeat(${width / CONTROL_WIDTH}, minmax(0, 1fr));grid-template-rows:repeat(${CONTROL_ROWS}, minmax(0, 1fr))` });
    module.knobs.forEach((k, i) => {
      const active = controlAvailable(module, k.id);
      if (!active && state.hideControls) return;
      const item = host.compactKnob(mi, module, k, active);
      item.style.gridColumn = String(Math.floor(i / CONTROL_ROWS) + 1);
      item.style.gridRow = String(i % CONTROL_ROWS + 1);
      grid.append(item);
    });
    body.replaceChildren(header, ...(state.previewError ? [h("span", { text: state.previewError, attrs: { role: "status" } })] : []), grid);
  }

  function browser(rows: readonly CatalogRow[]): void {
    const module = current();
    const localPresets = new Map<string, IntegraPreset>();
    const localRows = (module.integraPresets ?? []).map((preset): CatalogRow => {
      const [msb, lsb, program] = preset.trigger;
      const category = typeof preset.browserCategory === "string" ? preset.browserCategory : preset.category ?? "";
      const type = preset.toneNames[1] ?? "";
      const row: CatalogRow = [preset.name, category, type, LOCAL_PRESET_BANK, msb, lsb, program];
      localPresets.set(addressOf(row), preset);
      return row;
    });
    const displayedAddress = (): string | undefined =>
      state.bank === LOCAL_PRESET_BANK ? current().tables?.activeLocalPreset?.join(":") : current().tables?.address?.join(":");
    const available = (tone: CatalogRow): boolean => {
      const preset = localPresets.get(addressOf(tone));
      return preset ? presetAvailable(current(), preset) : bankAvailable(current(), tone[3]);
    };
    const catalogs = rows.filter((t) => state.showUnavailable || bankAvailable(module, t[3]));
    const choices = (at: 1 | 2 | 3): string[] => {
      const values = at === 3 ? [LOCAL_PRESET_BANK, ...rows.map((tone) => tone[3])]
        : [...catalogs, ...localRows].map((tone) => tone[at]);
      return ["", ...new Set(values)].sort();
    };
    const list = h("div", { class: "integra-list", attrs: { role: "listbox", tabindex: "0", "aria-label": "Tones" } });
    let matches: CatalogRow[] = [];
    const choose = (tone: CatalogRow, apply: boolean): void => {
      state.scroll = list.scrollTop;
      state.focusList = true;
      const address = addressOf(tone);
      const preset = localPresets.get(address);
      const changed = address !== displayedAddress() || (!preset && !!activePreset(current()));
      const wasPreviewing = changed && state.preview !== undefined;
      const stopping = changed ? stopPreview() : undefined;
      if (changed || preset) {
        const chain = host.chain();
        host.apply(preset ? applyLocalPreset(chain, m.id, preset) : selectTone(chain, m.id, tone),
          preset ? `recalled ${preset.name}` : "tone selected");
      }
      if (apply || ((changed || preset) && state.live)) {
        if (wasPreviewing) void stopping?.then(send);
        else send();
      }
    };
    const headings = h("div", { class: "integra-result-columns" },
      ...["Tone", "Type", "Category", "Bank", "Program", "Bank MSB", "Bank LSB"].map((label) => h("span", { text: label })));
    const editName = (preset: IntegraPreset): HTMLElement => {
      const edit = h("button", { class: "integra-preset-cell", text: preset.name, title: "Edit Name",
        attrs: { "aria-label": `Edit Name for ${preset.name}` }, on: { click: (event) => {
          event.stopPropagation();
          const input = h("input", { class: "integra-preset-input", attrs: { "aria-label": "Name" }, on: {
            click: (e) => e.stopPropagation(),
            input: () => input.setCustomValidity(""),
            blur: () => queueMicrotask(() => { if (input.isConnected) input.replaceWith(edit); }),
            keydown: (e) => {
              e.stopPropagation();
              if (e.key === "Escape") { e.preventDefault(); input.replaceWith(edit); edit.focus(); }
              if (e.key !== "Enter") return;
              e.preventDefault();
              const name = input.value.trim();
              if (!name) { input.setCustomValidity("Enter a preset name"); input.reportValidity(); return; }
              state.scroll = list.scrollTop;
              host.apply(editLocalPreset(host.chain(), m.id, preset, name, preset.trigger), `edited ${preset.name}`);
            },
          } });
          input.value = preset.name;
          edit.replaceWith(input);
          input.focus();
          input.select();
        } } });
      return edit;
    };

    const categoryCell = (preset: IntegraPreset, value: string): HTMLElement => {
      const key = preset.trigger.join("-");
      return h("button", {
        class: "integra-preset-cell", text: value || "—", title: "Choose Category",
        data: { presetChoice: key }, attrs: { "aria-label": `Choose Category for ${preset.name}` },
        on: { click: (event) => {
          event.stopPropagation();
          const options = [...new Set(rows.map((tone) => tone[1]))].sort((a, b) => a.localeCompare(b));
          host.menu(mi, "Category", `.mod[data-id="${m.id}"] [data-preset-choice="${key}"]`,
            options.map((option) => ({
              label: option, key: "option", series: true, enabled: true, ...(option === value ? { value: "✓" } : {}),
              run: () => {
                if (option === value) return;
                state.scroll = list.scrollTop;
                host.apply(setLocalPresetCategory(host.chain(), m.id, preset.trigger, option), "changed preset category");
              },
            })), null);
        } },
      });
    };

    const addressFields = (preset: IntegraPreset): HTMLElement[] => {
      const key = preset.trigger.join(":");
      const drafts = state.addressDrafts ??= new Map();
      const saved = preset.trigger.map(String);
      let draft = [...drafts.get(key) ?? saved];
      const fields: HTMLElement[] = [];
      const address = (): [number, number, number] => {
        const number = (index: number): number => /^\d+$/.test(draft[index].trim()) ? Number(draft[index]) : NaN;
        return [number(0), number(1), number(2)];
      };
      const validate = (): string | null => presetConflict(host.chain(), m.id, address(), preset.trigger);
      const refresh = (): void => {
        const problem = validate();
        for (const field of fields) {
          field.classList.toggle("integra-address-invalid", !!problem);
          field.setAttribute("aria-invalid", String(!!problem));
          field.title = problem ?? "Press Enter to save the address";
        }
      };
      for (const [index, label] of [[2, "Program"], [0, "Bank MSB"], [1, "Bank LSB"]] as const) {
        const edit = h("button", { class: "integra-preset-cell", text: draft[index], title: `Edit ${label}`,
          attrs: { "aria-label": `Edit ${label} for ${preset.name}` } });
        const field = h("div", { class: "integra-address-field" }, edit);
        fields.push(field);
        edit.onclick = (e) => {
          e.stopPropagation();
          const update = (): void => {
            draft[index] = input.value;
            drafts.set(key, draft);
            refresh();
          };
          const close = (): void => {
            edit.textContent = draft[index];
            input.replaceWith(edit);
          };
          const input = h("input", { class: "integra-preset-input", attrs: { "aria-label": label, inputmode: "numeric" },
            on: {
              click: (event) => event.stopPropagation(),
              input: update,
              blur: () => queueMicrotask(() => { if (input.isConnected) close(); }),
              keydown: (event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  drafts.delete(key);
                  draft = [...saved];
                  for (const [position, cell] of fields.entries()) {
                    const button = cell.querySelector("button");
                    if (button) button.textContent = draft[[2, 0, 1][position]];
                  }
                  close();
                  refresh();
                  edit.focus();
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  update();
                  if (validate()) { close(); edit.focus(); return; }
                  drafts.delete(key);
                  state.scroll = list.scrollTop;
                  host.apply(editLocalPreset(host.chain(), m.id, preset, preset.name, address()), `edited ${preset.name}`);
                }
              },
            } });
          input.value = draft[index];
          edit.replaceWith(input);
          input.focus();
          input.select();
        };
      }
      refresh();
      return fields;
    };
    const renderList = (): void => {
      const localBank = state.bank === LOCAL_PRESET_BANK;
      list.classList.toggle("integra-local-list", localBank);
      matches = findTones(localBank ? localRows : rows, current(), state);
      list.replaceChildren(headings, ...matches.map((tone) => {
        const active = available(tone);
        const preset = localPresets.get(addressOf(tone));
        const columns = [tone[0], tone[2], tone[1], tone[3], tone[6], tone[4], tone[5]]
          .map((value) => h("span", { text: String(value), title: String(value) }));
        const row = h(preset ? "div" : "button", {
          class: `integra-result${active ? "" : " unavailable"}`, attrs: {
            role: "option", "aria-selected": String(addressOf(tone) === displayedAddress()), tabindex: "-1",
          },
          title: active ? `MSB ${tone[4]}, LSB ${tone[5]}, Program ${tone[6]}`
            : `Requires ${preset?.toneNames[2] ?? tone[3]}`,
          on: { click: () => choose(tone, false) },
        });
        if (preset) {
          const name = editName(preset);
          const next = nextLocalAddress(module.integraPresets ?? []);
          const actions = h("div", { class: "integra-preset-actions" },
            h("button", { text: "⧉", title: "Duplicate preset",
              attrs: { "aria-label": "Duplicate preset", ...(next ? {} : { disabled: "" }) },
              on: { click: (e) => {
                e.stopPropagation();
                if (!next) return;
                state.scroll = list.scrollTop;
                state.editPresetName = next.join(":");
                host.apply(duplicateLocalPreset(host.chain(), m.id, preset, next), `duplicated ${preset.name}`);
              } } }),
            h("button", { text: "🗑︎", title: "Delete preset", attrs: { "aria-label": "Delete preset" },
              on: { click: (e) => {
                e.stopPropagation();
                state.scroll = list.scrollTop;
                state.addressDrafts?.delete(preset.trigger.join(":"));
                host.apply(removeLocalPreset(host.chain(), m.id, preset.trigger), `removed ${preset.name}`);
              } } }));
          row.append(name, columns[1], categoryCell(preset, tone[1]),
            columns[3], ...addressFields(preset), actions);
          if (state.editPresetName === addressOf(tone)) {
            state.editPresetName = undefined;
            queueMicrotask(() => { if (name.isConnected) name.click(); });
          }
        } else row.append(...columns);
        return row;
      }));
      if (matches.length === 0) list.append(h("p", { text: localBank ? "No local presets match these filters." : "No tones match these filters." }));
    };
    const filter = (prop: "category" | "type" | "bank", at: 1 | 2 | 3, label: string): HTMLSelectElement =>
      select(label, choices(at), state[prop], (v) => { state[prop] = v; state.scroll = 0; renderList(); list.scrollTop = 0; }, `All ${label.toLowerCase()}`,
        prop === "bank" ? (value) => bankAvailable(current(), value) : undefined);
    const search = h("input", { attrs: { type: "search", placeholder: "Search tones", "aria-label": "Search tones" }, on: {
      input: () => { state.search = search.value; state.scroll = 0; renderList(); list.scrollTop = 0; },
      keydown: (e) => {
        if (e.key === "ArrowDown") { list.focus(); e.preventDefault(); }
        if (e.key === "Enter" && matches[0]) { choose(matches[0], true); e.preventDefault(); }
      },
    } });
    search.value = state.search;
    list.onkeydown = (e): void => {
      if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
      const at = matches.findIndex((tone) => addressOf(tone) === displayedAddress());
      if (e.key === "Enter") {
        if (matches[at]) choose(matches[at], true);
        e.preventDefault();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = matches[Math.max(0, Math.min(matches.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
        if (next) choose(next, false);
        e.preventDefault();
      }
    };
    const switches = h("div", { class: "integra-bar" },
      h("button", { class: state.byBank ? "" : "on", text: "Category", on: { click: () => { state.byBank = false; browser(rows); } } }),
      h("button", { class: state.byBank ? "on" : "", text: "Type / Bank", on: { click: () => { state.byBank = true; browser(rows); } } }),
      search,
      h("button", { text: "Send", ...(toneAvailable(module) ? {} : { attrs: { disabled: "" } }), on: { click: send } }),
      previewButton(),
      h("button", { text: "Done", on: { click: () => tabs(false) } }),
    );
    const category = filter("category", 1, "Categories");
    const bank = filter("bank", 3, "Banks");
    const type = filter("type", 2, "Types");
    const live = h("input", { attrs: { type: "checkbox" }, on: { change: () => { state.live = live.checked; } } });
    live.checked = state.live;
    const filters = h("div", { class: "integra-bar" },
      ...(state.byBank ? [type, bank, category] : [category, type, bank]), h("label", {}, live, " Send while browsing"));
    const expansions = h("div", { class: "integra-bar integra-expansions" },
      ...expansionsOf(module).map((v, i) => {
        const label = `Expansion ${"ABCD"[i]}`;
        return h("label", {}, `${"ABCD"[i]} `, select(label, EXPANSIONS, EXPANSIONS[v] ?? "",
          (bankName) => host.apply(configureExpansion(host.chain(), m.id, i, bankName), "expansions set"), "Empty"));
      }));
    renderList();
    body.replaceChildren(switches, filters, expansions,
      ...(state.previewError ? [h("span", { text: state.previewError, attrs: { role: "status" } })] : []),
      h("div", { class: "integra-list-space" }, list));
    list.scrollTop = state.scroll;
    if (state.focusList) {
      state.focusList = false;
      queueMicrotask(() => {
        list.focus({ preventScroll: true });
        const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!active) return;
        if (active.offsetTop < list.scrollTop + headings.offsetHeight) list.scrollTop = active.offsetTop - headings.offsetHeight;
        else if (active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight)
          list.scrollTop = active.offsetTop + active.offsetHeight - list.clientHeight;
      });
    }
  }

  function draw(): void {
    if (state.editing && state.editor) {
      body.replaceChildren(deviceEditor(host, current(), state.editor, () => { state.editing = false; draw(); }));
    } else if (state.browsing) withCatalog(browser);
    else tonePanel();
  }
  draw();
  return { el: c.el, set: () => undefined };
}


/** Persist the engine's recall in the module so controls show the restored manual values. */
export function integraActivity(state: unknown, _displays: ModuleDisplay[], host: RowHost, id: string): void {
  const recall = state as IntegraRecall;
  const c = host.chain();
  const m = c.modules.find((x) => x.id === id);
  if (!m || !recall?.preset || recall.revision <= (m.tables?.presetRecall?.[0] ?? 0)) return;
  host.applyView(applyLocalPreset(c, id, recall.preset, recall.revision));
}
