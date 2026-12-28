// An end-to-end check in a real browser: synthetic key presses and pointer events through the real
// handlers, and fake MIDI messages through the real routing. Run with `#selftest` in the URL (see
// scripts/browsertest.mjs); the result is written into the page.

import { menuWarnings, recordMenus } from "../ui/menu.ts";
import { laneLoopText } from "../modules/head/core.ts";
import { dataSet } from "../modules/integra/sysex.ts";
import { setDrumTable } from "../modules/drums/ops.ts";
import { addMidiInRow } from "../modules/midi-in/ops.ts";
import { renamePublishRow } from "../modules/publish/ops.ts";
import { addKnob, setKnobButton, setKnobKey, setKnobWidget } from "../modules/knobs/ops.ts";
import { setArpTable } from "../modules/arp/ops.ts";
import { colourOf, renameInput, setChoiceConn, setChoiceMode, setModuleHue } from "../ui/chain.ts";
import { removeIndexPair } from "../modules/index/ops.ts";
import { addHeadLane } from "../modules/head/ops.ts";
import { addCountPair, removeCountPair } from "../modules/count/ops.ts";
import { clearScaleLatched, setScaleKey } from "../modules/scale/ops.ts";
import { clearLatched, setKey } from "../modules/keys/ops.ts";
import { setStepChord } from "../modules/progress/ops.ts";
import { auditionMin } from "../modules/progress/view.ts";
import { parseChord } from "../modules/progress/standard.ts";
import { addScene, colorScene, newScenes, storeValue, widgetKey } from "./../ui/scenes.ts";
import { removeModule, setListMode, upgradeChain, addCcIn, addModule, addPublishRow, emptyChain, exampleChain, setCcInNumber, setChoice, setCollapsed, setConn, setKnob, setScale, setShowOuts, resolve } from "../ui/strip.ts";
import { STRIP_HUES, serializeStrip } from "../ui/project.ts";
import type { StripData, TuringSaved } from "../ui/project.ts";

/** The loops of the Turing, Sequence and Sequencer modules of a Track, as the project keeps them (in the data of each module). */
const tapesOf = (s: StripData): Record<string, TuringSaved> | undefined => s.saves as Record<string, TuringSaved> | undefined;
import type { RackApi } from "./app.ts";
import { useTemplateRoot, templates as templatesAtStart } from "./templates.ts";
import { memoryFolder } from "./memfolder.ts";
import type { Tree } from "./memfolder.ts";
import { serializePreset } from "../ui/preset.ts";
import { MODULE_KINDS } from "../modules/registry.ts";
import type { Chain } from "../modules/types.ts";
import { theme } from "./widgets/theme.ts";
import { createProbes } from "./probe.ts";
import { forgetTap } from "./widgets/base.ts";
import { knobWidget } from "./widgets/knob.ts";
import { valueFieldWidget } from "./widgets/valuefield.ts";
import { faderWidget } from "./widgets/fader.ts";
import { INTERACTIVE, slotTapDelay } from "./stripview.ts";
import { ccLimit } from "../platform/live.ts";
import type { NodeCommand } from "../platform/live.ts";
import { turingBridge, type TuringBridge } from "./turingbridge.ts";
import { storeSlot as storeProgressSlot } from "../modules/progress/ops.ts";
import { CONDITION_FORMAT, addGroup, addLane, fromDisplay, laneCountOf, setTuringName, setTuringTable } from "../modules/turing/ops.ts";
import { DRUM_HITS_FORMAT, hitOf, hitValue } from "../modules/turing/drumhits.ts";
import { decodeCondition, encodeCondition } from "../modules/sequencer/conditions.ts";
import { parseNote } from "../ui/edit.ts";
import { MIX_BLINK_MS } from "../modules/mix/view.ts";
import { EMPTY, edgesOf, editorEdges, setEdgeCell, setEdgeLength } from "../modules/sequencer/edges.ts";
import { settingsOf } from "../modules/sequencer/slotsettings.ts";
import type { TuringCommand } from "./turingbridge.ts";
import { longPressed } from "./longpress.ts";

const press = (key: string, mods: Partial<KeyboardEventInit> = {}) =>
  document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods }));

export async function run(api: RackApi): Promise<void> {
  // #selftest&menus (scripts/browsertest.mjs with MENUS=<file>): every menu the test opens, as the keys of its items, to seed or check the menu order
  const seedMenus = new Set<string>();
  if (location.hash.includes("menus")) recordMenus((keys) => seedMenus.add(JSON.stringify(keys)));
  // the checks send many values within a moment: the rate limit of the controllers is tested in the unit tests
  ccLimit.off = true;
  // a tap on a slot starts connect mode at once in the test (the page waits for a second tap, checked by itself below)
  slotTapDelay.ms = 0;
  auditionMin.ms = 0;
  const answers: string[] = [];
  api.setStripAsk(() => answers.shift() ?? null);
  const out: string[] = [];
  const check = (name: string, ok: boolean, detail = "") => out.push(`${ok ? "ok" : "FAIL"} ${name}${ok ? "" : " " + detail}`);
  /** the text of a menu item as one line (the label and its value are two columns): `label ▸` for a submenu, `✓ label` for an item that is on, `label (value)` for a value */
  const itemLine = (e: Element): string => {
    const l = e.querySelector(".plabel");
    if (!l) return e.textContent ?? "";
    const pv = e.querySelector(".pvalue");
    // (a switch is a box)
    const v = pv?.classList.contains("pcheck") ? (pv.classList.contains("on") ? "on" : "off") : pv?.textContent ?? "";
    const t = l.textContent ?? "";
    return v === "▸" ? `${t} ▸` : v === "✓" ? `✓ ${t}` : v ? `${t} (${v})` : t;
  };
  // an error in a handler of the page (a click, a drag) does not reach the checks that caused it: it is kept here and fails the test at the end (a chain that is changed in place
  // throws in such a handler)
  const pageErrors: string[] = [];
  const onError = (ev: ErrorEvent): void => {
    // (the pointer events of the test are made up: the browser does not let a display capture a pointer that is not really down, which a real mouse always is)
    if (/setPointerCapture/.test(ev.message)) return;
    pageErrors.push(ev.error instanceof Error ? ev.error.stack ?? ev.error.message : ev.message);
  };
  window.addEventListener("error", onError);
  try {
    const strips = () => document.querySelectorAll(".striprow");
    // the entry popup (a small field at a slot or a knob; Enter commits, a wrong text keeps it open and says what is wrong)
    // a field of the open menu by its label (what opened an entry window is a field at the top of the menu); `entry` is then that field
    let fieldNow: HTMLInputElement | null = null;
    const menuField = (label: string): HTMLInputElement | null => (fieldNow = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-row")).find((e) => (e.querySelector(".pinput-label span")?.textContent ?? "") === label)?.querySelector<HTMLInputElement>("input") ?? null);
    const entry = () => document.querySelector<HTMLInputElement>(".popup.entry input.popinput") ?? (fieldNow?.isConnected ? fieldNow : null);
    const entryHint = () => document.querySelector(".popup.entry .pophint")?.textContent ?? (fieldNow?.isConnected ? `${fieldNow.title} ${fieldNow.closest(".pinput-row")?.querySelector(".pinput-why")?.textContent ?? ""}` : "");
    const typeEntry = (text: string) => {
      const i = entry()!;
      i.value = text;
      i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    };
    const first = () => api.rows()[0];
    const titles = (row = 0) => Array.from(api.rows()[row].el.querySelectorAll(".mtitle")).map((e) => e.textContent).join();
    const card = (title: string, row = 0) => Array.from(api.rows()[row].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === title)!;
    const selectModule = (title: string, row = 0) => {
      const head = card(title, row).querySelector<HTMLElement>(".mhead")!;
      head.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 10, pointerId: 5 }));
      head.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 5 }));
    };

    // --- the page: a header, the rack, a plus row ---
    check("one page: a fixed header, the rack and the status line", document.querySelector(".rackhead") !== null && document.querySelector("main.rack") !== null && document.querySelector(".status") !== null);
    check("the header has Panic, Project, the clock status; no transport, no BPM entry, no pages", document.querySelector(".rackhead .panic") !== null && document.querySelectorAll(".rackhead select").length === 0 && document.querySelector("input.bpm") === null && document.querySelector("nav.tabs") === null && Array.from(document.querySelectorAll(".rackhead button")).every((b) => b.textContent !== "▶ Play"));
    check("the project starts with one empty Track and a + row below it", strips().length === 1 && document.querySelector("main.rack > .addrow > button.addstrip") !== null && first().view.chain().modules.length === 0);
    check("the strip keeps no page chrome of its own (no head with buttons, no editor)", document.querySelector(".strip-head") === null && document.querySelector(".editor-preview") === null);

    // --- Tracks: add, rename, move, duplicate, remove ---
    document.querySelector<HTMLElement>("button.addstrip")!.click();
    check("the + row adds a Track with its own colour", strips().length === 2 && api.rows()[1].name === "Track 2");
    check("there is no cursor, no status line of where it is: nothing is marked as selected", document.querySelectorAll(".sel, .msel").length === 0 && document.querySelector(".status")?.hasAttribute("hidden") === true);
    {
      // a message in the status line lies over the bottom of the page: the strips area keeps its height (nothing moves up)
      const rackH = document.querySelector<HTMLElement>("main.rack")!.clientHeight;
      api.say("a message");
      const st = document.querySelector<HTMLElement>(".status")!;
      check("the status line shows a message over the page, the strips area keeps its height", !st.hidden && document.querySelector<HTMLElement>("main.rack")!.clientHeight === rackH && getComputedStyle(st).position === "fixed", `${rackH} -> ${document.querySelector<HTMLElement>("main.rack")!.clientHeight} ${getComputedStyle(st).position}`);
      check("and it lets clicks through to what is under it", getComputedStyle(st).pointerEvents === "none", getComputedStyle(st).pointerEvents);
    }
    // the layout: no padding, a line between the strips, the name column first and nothing but the name in it
    const rowEl = (i: number) => api.rows()[i].el;
    const col = (i: number) => rowEl(i).querySelector<HTMLElement>(".namecol")!;
    check("the strips have no padding and one line between them; the name column comes first", getComputedStyle(rowEl(0)).paddingTop === "0px" && getComputedStyle(rowEl(0)).borderBottomWidth === "1px" && rowEl(0).firstElementChild === col(0));
    const nm = (i: number) => col(i).querySelector(".stripname")?.textContent;
    check("the name column shows the name and nothing but the small triangle", nm(0) === "Track 1" && Array.from(col(0).children).every((e) => e.matches(".stripname, .trackfold")));
    check("it has the colour of the Track, the strip behind the modules a dark one of the same hue", getComputedStyle(col(0)).backgroundColor !== getComputedStyle(rowEl(0).querySelector(".stripwrap")!).backgroundColor && getComputedStyle(col(0)).backgroundColor !== "rgba(0, 0, 0, 0)" && getComputedStyle(rowEl(0).querySelector(".stripwrap")!).backgroundColor !== "rgba(0, 0, 0, 0)");
    check("and the Tracks have different colours", rowEl(0).style.getPropertyValue("--sh") !== rowEl(1).style.getPropertyValue("--sh"));
    // the strip itself: no padding, modules square and transparent
    check("the strip has no padding and no rounded or filled modules", (() => {
      const m = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod"))[0];
      return !m || (getComputedStyle(m).borderTopLeftRadius === "0px" && getComputedStyle(m).backgroundColor === "rgba(0, 0, 0, 0)");
    })() && getComputedStyle(rowEl(0).querySelector(".stripwrap")!).paddingTop === "0px" && getComputedStyle(rowEl(0).querySelector(".chain")!).paddingBottom === "0px");
    check("the columns of all Tracks are equally wide", col(0).offsetWidth === col(1).offsetWidth && col(0).offsetWidth > 0);
    // rename: a tap on the name turns it into an entry field
    const rename = (i: number, text: string, key = "Enter") => {
      col(i).querySelector<HTMLElement>(".stripname")!.click();
      const input = col(i).querySelector<HTMLInputElement>("input.stripname");
      if (!input) return false;
      input.value = text;
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      return true;
    };
    col(1).querySelector<HTMLElement>(".stripname")!.click();
    check("a tap on the name edits it in place", col(1).querySelector("input.stripname") !== null && document.activeElement === col(1).querySelector("input.stripname"));
    col(1).querySelector<HTMLInputElement>("input.stripname")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape leaves it as it was", col(1).querySelector("input") === null && nm(1) === "Track 2");
    rename(1, "Bass");
    check("Enter renames the Track", api.rows()[1].name === "Bass" && nm(1) === "Bass" && api.project().strips[1].name === "Bass" && api.project().strips[1].chain.track === "Bass");
    rename(1, "Track 1");
    check("two Tracks cannot have the same name", api.rows()[1].name === "Bass" && nm(1) === "Bass");
    {
      // a touch in one Track leaves another Track with nothing selected as it is: a redraw took the keyboard away from under a finger playing on it
      const [first, second] = api.rows();
      first.view.clearSelection();
      // (what the Track draws: the one child of its view's root, whatever modules it has at this point)
      const before = first.view.el.firstElementChild;
      second.el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 91, pointerType: "touch" }));
      second.el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 91, pointerType: "touch" }));
      check("a touch in another Track does not draw a Track with nothing selected anew", !!before && before.isConnected);
    }
    // Shift + drag on the name column moves the Track: it follows the pointer, the others make room
    if (api.rows().length >= 2) {
      const names0 = api.rows().map((r) => r.name).join();
      let during = "";
      // `inStrip`: start on the strip area behind the name column instead of on the name column
      const dragTo = (from: number, y: number, inStrip = false) => {
        const startEl = inStrip ? rowEl(from).querySelector<HTMLElement>(".stripwrap")! : col(from);
        const c = startEl.getBoundingClientRect();
        startEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, shiftKey: true, pointerId: 7, pointerType: "mouse", clientX: c.left + 20, clientY: c.top + c.height / 2 }));
        document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: y, pointerId: 7 }));
        during = `${rowEl(from).style.transform}|${rowEl(from === 0 ? 1 : 0).style.transform}`;
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7 }));
      };
      const second = rowEl(1).getBoundingClientRect();
      dragTo(0, second.bottom - 1);
      check("Shift + drag on the name column moves the Track, which follows the pointer while the next one makes room", /^translateY\(/.test(during.split("|")[0]) && /^translateY\(-/.test(during.split("|")[1]) && api.rows().map((r) => r.name).join() === [...names0.split(",").slice(1, 2), names0.split(",")[0], ...names0.split(",").slice(2)].join() && api.project().strips[1].name === names0.split(",")[0], `${during} ${api.rows().map((r) => r.name).join()}`);
      const first2 = rowEl(0).getBoundingClientRect();
      dragTo(1, first2.top + 1, true);
      check("and back up, started on the strip area; nothing stays moved or marked", api.rows().map((r) => r.name).join() === names0 && api.rows().every((r) => r.el.style.transform === "" && !r.el.classList.contains("dragging")));
      // without Shift a drag on the name column does nothing
      const c0 = col(0).getBoundingClientRect();
      col(0).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 8, pointerType: "mouse", clientX: c0.left + 20, clientY: c0.top + 10 }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: second.bottom - 1, pointerId: 8 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 8 }));
      check("a drag without Shift moves nothing", api.rows().map((r) => r.name).join() === names0 && rowEl(0).style.transform === "");
    }
    api.addStrip("Lead");
    check("three Tracks", strips().length === 3 && api.rows().map((r) => r.name).join() === "Track 1,Bass,Lead");
    // the menu: right mouse button or a long press on the name column
    const menuOf = (i: number) => col(i).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 100 }));
    const pick = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem")).find((b) => b.textContent?.startsWith(label))?.click();
    menuOf(1);
    const nameField = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>(".rackmenu .pinput");
    check("the menu of the Track has its name as a field, the colours and the Track's functions", document.querySelectorAll(".rackmenu .swatch").length === 12 && nameField()?.value === api.rows()[1].name && Array.from(document.querySelectorAll(".rackmenu .pitem")).some((b) => (b.textContent ?? "").startsWith("Duplicate")), Array.from(document.querySelectorAll(".rackmenu .pitem")).map((b) => b.textContent).join("|"));
    const hue0 = rowEl(1).style.getPropertyValue("--sh");
    const colorBefore = api.project().strips[1].color;
    document.querySelectorAll<HTMLElement>(".rackmenu .swatch")[11].click();
    check("a colour from the menu paints the name column and the strip, and is saved", rowEl(1).style.getPropertyValue("--sh") === "350" && hue0 !== "350" && api.project().strips[1].color === 350 && document.querySelector(".rackmenu") === null);
    press("z", { ctrlKey: true });
    check("Undo restores the previous Track colour", rowEl(1).style.getPropertyValue("--sh") === hue0 && api.project().strips[1].color === colorBefore);
    press("Z", { ctrlKey: true, shiftKey: true });
    check("Redo restores the selected Track colour", rowEl(1).style.getPropertyValue("--sh") === "350");
    {
      // the name is typed in the menu: Enter renames the Track and closes the menu (and back again)
      menuOf(1);
      const was = api.rows()[1].name;
      nameField()!.value = "Renamed";
      nameField()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      check("the name typed in the menu of the Track renames it", api.rows()[1].name === "Renamed" && document.querySelector(".rackmenu") === null, api.rows()[1].name);
      // typed and not taken with Enter: taken when the menu is closed by a press elsewhere; Escape drops it
      menuOf(1);
      nameField()!.value = "Typed";
      nameField()!.dispatchEvent(new Event("input", { bubbles: true }));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      check("a name typed into the menu of the Track is taken when the menu is closed by a press elsewhere", api.rows()[1].name === "Typed" && document.querySelector(".rackmenu") === null, api.rows()[1].name);
      menuOf(1);
      nameField()!.value = "Dropped";
      nameField()!.dispatchEvent(new Event("input", { bubbles: true }));
      nameField()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      check("Escape drops what was typed", api.rows()[1].name === "Typed", api.rows()[1].name);
      menuOf(1);
      nameField()!.value = was;
      nameField()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    }
    menuOf(2);
    pick("Move up");
    check("the menu moves a Track", api.rows().map((r) => r.name).join() === "Track 1,Lead,Bass", api.rows().map((r) => r.name).join());
    menuOf(1);
    pick("Duplicate");
    check("it duplicates a Track under a new name and its own colour", strips().length === 4 && api.rows()[2].name === "Lead copy" && rowEl(2).style.getPropertyValue("--sh") !== rowEl(1).style.getPropertyValue("--sh"), api.rows().map((r) => r.name).join());
    menuOf(2);
    pick("Remove");
    check("and removes one", strips().length === 3 && api.rows().map((r) => r.name).join() === "Track 1,Lead,Bass");
    check("the menu closes after a choice", document.querySelector(".rackmenu") === null);

    // the load of the engine names each Track by its name (the engine counts by id)
    api.load({ load: 10, peak: 1, late: 0, over4: 0, midiIn: 0, inOut: 0, tracks: [[api.rows()[1].id, 3]] });
    check("the load of the engine names a Track by its name", api.loadText().includes(`${api.rows()[1].name}: 3.0 %`) && (api.rows()[1].id === api.rows()[1].name || !api.loadText().includes(api.rows()[1].id)), api.loadText());
    // --- fixed Track ids: a rename keeps the id; a duplicated or imported Track gets its own; another screen's rename only renames ---
    {
      const ids = (): string[] => api.rows().map((r) => r.id);
      const before = api.rows()[1].id;
      rename(1, "Renamed id");
      check("a renamed Track keeps its id", api.rows()[1].id === before && api.project().strips[1].id === before && api.project().strips[1].name === "Renamed id" && api.project().strips[1].chain.track === "Renamed id", `${before} -> ${api.rows()[1].id}`);
      rename(1, "Lead");
      menuOf(1);
      pick("Duplicate");
      const text = serializeStrip(api.project().strips[1]);
      api.importTrack(text);
      api.importTrack(text);
      check("a duplicated Track and an imported Track get new ids", ids().length === 6 && new Set(ids()).size === 6, ids().join());
      // (the two imported at the end, then the copy below Lead)
      for (const at of [5, 4, 2]) {
        menuOf(at);
        pick("Remove");
      }
      check("(the copies are gone again)", api.rows().map((r) => r.name).join() === "Track 1,Lead,Bass", api.rows().map((r) => r.name).join());
      const p = api.project();
      const el = api.rows()[1].el;
      api.remote({ ...p, strips: p.strips.map((x, i) => (i === 1 ? { ...x, name: "Far", chain: { ...x.chain, track: "Far" } } : x)) });
      check("another screen's rename only renames", api.rows()[1].el === el && api.rows()[1].name === "Far" && nm(1) === "Far" && api.rows()[1].id === p.strips[1].id, `${api.rows()[1].el === el} ${api.rows()[1].name} ${nm(1)}`);
      rename(1, "Lead");
    }

    // --- the strip: the example, keys into a scale ---
    first().view.setChain(exampleChain("Track 1"));
    check("the example strip is Scale, MIDI in, Quantizer, Transposer, MIDI out", titles() === "Scale,MIDI in,Quantizer,Transposer,MIDI out", titles());
    // another screen's knob value (small edits): drawn in place, the Track is not drawn again (that would end a drag on this screen)
    {
      const row = first();
      const m = row.view.chain().modules.find((x) => x.knobs.length > 0 && x.outputsFromKnob === undefined)!;
      const k = m.knobs[0];
      const knobsEl = row.el.querySelector(".knobs");
      const set = k.value === k.min ? k.max : k.min;
      api.remoteUnits([{ at: ["tracks", { k: row.id }, "chain", "modules", { k: m.id }, "knobs", { k: k.id }, "value"], was: k.value, set }]);
      const now = row.view.chain().modules.find((x) => x.id === m.id)!.knobs.find((x) => x.id === k.id)!.value;
      check("another screen's knob value is drawn in place: the Track is not drawn again", now === set && row.el.querySelector(".knobs") === knobsEl, `${now} ${set} ${row.el.querySelector(".knobs") === knobsEl}`);
      api.remoteUnits([{ at: ["tracks", { k: row.id }, "chain", "modules", { k: m.id }, "knobs", { k: k.id }, "value"], was: set, set: k.value }]);
    }
    check("a Track's row is as high as a module, an empty Track's row too; nothing else is in the row", (() => {
      const h1 = first().el.querySelector<HTMLElement>(".chain")!.offsetHeight;
      const hm = card("Quantizer").offsetHeight;
      const he = api.rows()[1].el.querySelector<HTMLElement>(".chain")!.offsetHeight;
      return h1 === hm && he === hm && Math.abs(first().el.offsetHeight - hm - 1) <= 1 && first().el.querySelector(".livestat, .msgline") === null;
    })(), `${first().el.querySelector<HTMLElement>(".chain")!.offsetHeight} ${card("Quantizer").offsetHeight} ${first().el.offsetHeight}`);
    document.querySelector<HTMLElement>(".striprow button.addmod")!.click();
    const picker = Array.from(document.querySelectorAll(".popup .pitem")).map((e) => e.textContent ?? "").join("|");
    const pickerTitles = Array.from(document.querySelectorAll(".popup .pitem")).map((e) => (e.textContent ?? "").split("·")[0].trim());
    check("the picker lists the modules in the order of the alphabet", pickerTitles.length > 10 && pickerTitles.every((t, i) => i === 0 || pickerTitles[i - 1].localeCompare(t, "en", { sensitivity: "base" }) <= 0), pickerTitles.join(","));
    press("Escape");
    // (the parked Sequencer of  is gone; the Sequencer of 2.301, a Sequence and a Head in one, is a new module of that name)
    check("the picker offers the processing modules and no longer the parked Clip; the Sequencer is the one with its own head", picker.includes("Quantizer") && picker.includes("MIDI out") && !picker.includes("Clip") && picker.includes("Sequencer   · lanes of steps kept in 16 memory slots and played by its own head"), picker);

    // --- connect mode, popup, knobs ---
    const rack = document.querySelector<HTMLElement>("main.rack")!;
    const rackScroll = rack.scrollTop;
    const stripTop = first().el.getBoundingClientRect().top;
    const stripHeight = first().el.getBoundingClientRect().height;
    card("Quantizer").querySelector<HTMLElement>('.w-cell.sock[data-slot="pitch"]')!.click();
    check("a tap on an input slot starts connect mode of that strip only", first().el.querySelector(".strip.connecting") !== null && api.rows()[1].el.querySelector(".strip.connecting") === null);
    check("the published names are listed in connect mode, none of a Control track", first().el.querySelector(".buses") !== null && !Array.from(first().el.querySelectorAll(".buses .bus")).some((e) => (e.textContent ?? "").startsWith("control")), Array.from(first().el.querySelectorAll(".buses .bus")).map((e) => e.textContent).join());
    {
      const overlay = first().el.querySelector<HTMLElement>(".buses")!;
      const fixedAtBottom = () => {
        const box = overlay.getBoundingClientRect();
        return getComputedStyle(overlay).position === "fixed" && Math.abs(box.left) < 1 &&
          Math.abs(box.right - document.documentElement.clientWidth) < 1 && Math.abs(box.bottom - window.innerHeight) < 1;
      };
      check("the published picker docks across the viewport without shifting the Track",
        fixedAtBottom() && rack.scrollTop === rackScroll && first().el.getBoundingClientRect().top === stripTop &&
        first().el.getBoundingClientRect().height === stripHeight);
      rack.scrollTop = rack.scrollHeight;
      const box = overlay.getBoundingClientRect();
      check("the published picker is visible and stays at the viewport bottom while the rack scrolls",
        fixedAtBottom() && document.elementFromPoint(box.left + 4, box.bottom - 4)?.closest(".buses") === overlay &&
        getComputedStyle(overlay).overflowY === "auto");
      // (in the last Track the bar covered the output slots) the rack has room under its last Track as high as the bar: scrolled to the end, the last Track is above it
      // (a project with many published names: a tall bar)
      overlay.style.minHeight = "40vh";
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      rack.scrollTop = rack.scrollHeight;
      const lastBottom = api.rows().at(-1)!.el.getBoundingClientRect().bottom;
      check("in connect mode the rack scrolls the last Track above the published picker", lastBottom <= overlay.getBoundingClientRect().top + 1,
        `last Track's bottom ${Math.round(lastBottom)} bar's top ${Math.round(overlay.getBoundingClientRect().top)}`);
      rack.scrollTop = rackScroll;
    }
    first().el.querySelector<HTMLElement>(".strip")!.click();
    check("a tap on an empty area leaves it and the names are gone", first().el.querySelector(".strip.connecting") === null && first().el.querySelector(".buses") === null);
    check("and the room under the last Track is gone with them", rack.style.paddingBottom === "", rack.style.paddingBottom);
    const rootKnob = () => first().el.querySelector<HTMLElement>('.knob[data-knob="span"]')!;
    rootKnob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); // a long press on a touch screen
    check("the menu of a knob opens with the context menu event (right button, long press)", first().el.querySelector(".popup") !== null);
    const items = () => Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
    const clickItem = (test: (t: string) => boolean) => Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => test(itemLine(b)))?.click();
    check("the popup offers the knob's functions and no clip automation", !!menuField("value") && items().includes("connect to ▸") && !items().some((t) => t.startsWith("automation")), items().join("|"));
    // Help: the knob's row in its module's reference, in a new tab
    {
      const opened: unknown[][] = [];
      const open = window.open;
      window.open = ((...a: unknown[]) => { opened.push(a); return null; }) as typeof window.open;
      clickItem((t) => t === "Help");
      window.open = open;
      check("a knob's menu has Help, at the knob's row", opened.length === 1 && opened[0][0] === "docs/modules/quantizer.html#ref-span" && opened[0][1] === "_blank", JSON.stringify(opened));
      rootKnob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    }
    clickItem((t) => t === "connect to ▸");
    check("connect to lists the modules, and no Control track", items().some((t) => t.startsWith("MIDI in")) && !items().some((t) => t.startsWith("Control")), items().join("|"));
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const rootConn = () => JSON.stringify(first().view.chain().modules[2].knobs.find((k) => k.id === "span")!.conn);
    first().view.setChain(setConn(addMidiInRow(first().view.chain(), "midi-in", "cc", 74), "quantizer", { knob: "span" }, { module: "midi-in", out: "cc 74" }));
    check("a knob connected to the controller of MIDI in shows the link", card("Quantizer").querySelector(".knob.linked") !== null, rootConn());
    // the scale of the input has an item of its own: a touch screen has no S key
    rootKnob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    check("the menu of a connected knob has the input scale", !!menuField("input scale"), items().join("|"));
    typeEntry("50");
    check("the scale can be typed (50 % = 0.5)", first().view.chain().modules[2].knobs.find((k) => k.id === "span")!.scale === 0.5);
    // dragging a connected knob: without the scale key it changes the value, with it only the scale of the input
    const knob = () => card("Quantizer").querySelector<HTMLElement>(".knob.linked")!;
    const drag = (withKey: boolean) => {
      const k = knob();
      if (withKey) window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS" }));
      // (a drag starts on the dial: the value and the label around it pan the Track)
      k.querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 50, clientY: 100 }));
      k.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 50, clientY: 70 }));
      k.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 70 }));
      if (withKey) window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyS" }));
    };
    const shown = () => knob().querySelector(".w-num")?.textContent;
    const v0 = shown();
    drag(true);
    check("S + drag changes the scale of the input, not the value", shown() === v0, `${v0} -> ${shown()}`);
    {
      // a drag that starts on the label of the knob (not on its dial) does not move it: it is free for panning the Track
      const k = knob();
      const before = shown();
      const label = Array.from(k.querySelectorAll("text")).at(-1)!;
      label.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 50, clientY: 100 }));
      k.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 50, clientY: 40 }));
      k.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 40 }));
      check("a drag on the label of a knob does not move it, and the label is no part of the drag area (the Track pans there)", shown() === before && label.closest(INTERACTIVE) === null && !!k.querySelector(".knob-dial")?.closest(INTERACTIVE), `${before} -> ${shown()}`);
    }
    drag(false);
    check("a plain drag changes the value", shown() !== v0, `${v0} -> ${shown()}`);
    {
      // a knob locked by hand (its menu) takes no drag: the Track pans; its menu unlocks it
      const menuOf = () => knob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      menuOf();
      clickItem((t) => t.startsWith("lock"));
      const id = knob().dataset.knob ?? "";
      check("lock: the knob is locked, saved with the module, and drawn so", first().view.chain().modules[2].frozen?.includes(`knob:${id}`) === true && knob().classList.contains("frozen"), JSON.stringify(first().view.chain().modules[2].frozen));
      const before = shown();
      const k = knob();
      k.querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 50, clientY: 100 }));
      const row = first().el.querySelector<HTMLElement>(".chain")!;
      const panning = row.classList.contains("panning");
      row.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 50, clientY: 40 }));
      row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 40 }));
      check("a drag on a locked knob does not move it: the Track pans", shown() === before && panning, `${before} -> ${shown()} ${panning}`);
      menuOf();
      check("its menu has unlock", items().some((t) => t.startsWith("unlock")), items().join("|"));
      clickItem((t) => t.startsWith("unlock"));
      check("unlocked: no field left", first().view.chain().modules[2].frozen === undefined && !knob().classList.contains("frozen"));
    }

    // --- a slot connected to a row of MIDI in shows what the row is ---
    first().view.setChain(setConn(addMidiInRow(first().view.chain(), "midi-in", "key", 36), "quantizer", { slot: "scale" }, { module: "midi-in", out: "key 36" }));
    const notesSlot = () => card("Quantizer").querySelector<HTMLElement>('.w-cell.sock[data-slot="scale"]')!;
    check("a slot connected to a key row shows the pitch of the key", (notesSlot().textContent ?? "").includes("C2"), notesSlot().textContent ?? "");
    first().view.setChain(setConn(first().view.chain(), "quantizer", { slot: "scale" }, "none"));
    first().view.setChain(setConn(first().view.chain(), "quantizer", { knob: "span" }, "none"));

    // --- choices ---
    const choice = (id: string) => card("Quantizer").querySelector<HTMLElement>(`.w-cell.choice[data-choice="${id}"]`)!;
    const option = (id: string) => choice(id).querySelector(".w-val")?.textContent;
    check("the Quantizer has span and rise knobs and a seed input (a slot), no seed knob and no reset; no scale, no root and no rule for notes outside the scale", ["span", "rise"].every((k) => card("Quantizer").querySelector(`.knob[data-knob="${k}"]`) !== null) && card("Quantizer").querySelector('.w-cell.sock[data-slot="seed"]') !== null && card("Quantizer").querySelector('.knob[data-knob="seed"]') === null && card("Quantizer").querySelector('[data-slot="reset"]') === null && card("Quantizer").querySelector(".w-cell.choice") === null && card("Quantizer").querySelector('.knob[data-knob="root"]') === null);
    check("the rise is shown as a percent of its range, 50 % to begin with, and span in semitones with a space", (card("Quantizer").querySelector('.knob[data-knob="rise"]')?.textContent ?? "").includes("50 %") && /\d st/.test(card("Quantizer").querySelector('.knob[data-knob="span"]')?.textContent ?? ""), card("Quantizer").querySelector('.knob[data-knob="rise"]')?.textContent ?? "");
    // the bell curve above the knobs, as a line: 2 knobs wide, 1 knob high, -12..+12 semitones, a grey line in the middle
    {
      const disp = () => card("Quantizer").querySelector<HTMLElement>(".w-cell.plot")!;
      const vals = () => (disp().dataset.values ?? "").split(",").map(Number);
      const grid = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      check("the Quantizer has a bell curve display for 25 semitones, 2 knobs wide and 1 knob high, above the knobs", disp() !== null && vals().length === 25 && Math.abs(disp().getBoundingClientRect().width / grid - 16) < 0.2 && Math.abs(disp().getBoundingClientRect().height / grid - 10) < 0.2 && disp().getBoundingClientRect().bottom <= card("Quantizer").querySelector<HTMLElement>('.knob[data-knob="span"]')!.getBoundingClientRect().top + 1, `${vals().length}`);
      check("it is a line curve with a grey line in the middle, not bars", disp().querySelector("path.plot-line") !== null && disp().querySelector(".plot-centre") !== null && disp().querySelector("rect") === null);
      const pathD = () => disp().querySelector("path.plot-line")!.getAttribute("d") ?? "";
      const curveStroke = getComputedStyle(disp().querySelector("path.plot-line")!);
      check("the curve takes its colour and width from the theme (half the former width: 1 px at 8 px per unit)", curveStroke.stroke !== "none" && Math.abs(parseFloat(curveStroke.strokeWidth) - theme.display.curve.width * grid) < 0.2, curveStroke.strokeWidth);
      // span 0: only the note itself, drawn as a single vertical line
      // the drawing fills the box (less its margin): the largest span reaches almost from one end to the other
      first().view.setChain(setKnob(setKnob(first().view.chain(), "quantizer", "span", 12), "quantizer", "rise", 127));
      {
        const box = disp().querySelector<HTMLElement>(".d-in")!.getBoundingClientRect();
        const sv = disp().querySelector("svg")!.getBoundingClientRect();
        const pr = disp().querySelector("path.plot-line")!.getBoundingClientRect();
        const m = theme.display.curve.margin * grid;
        check("the drawing area fills the box less the margin all round", Math.abs(sv.width - (box.width - 2 * m - 2 * (4 * theme.grid.unit.w) / 26 * grid)) < 1 && Math.abs(sv.height - (box.height - 2 * m - (4 * theme.grid.unit.w) / 26 * grid)) < 1 && Math.abs(sv.left - (box.left + m + (4 * theme.grid.unit.w) / 26 * grid)) < 1 && Math.abs(sv.top - (box.top + m + (4 * theme.grid.unit.w) / 26 * grid)) < 1, `${sv.width} ${box.width} ${sv.height} ${box.height}`);
        check("span 12 at rise 100 % is a rectangle from -13 to +13: it reaches the whole width (a half stroke from the frame), and its top and sides are inside the box", Math.abs(pr.width - sv.width) < 2 && pr.left >= box.left && pr.right <= box.right && pr.top >= box.top && pr.bottom <= box.bottom, `${pr.width} ${sv.width}`);
        // one fine line in the middle across the whole height of the box, no other lines
        const cl = disp().querySelector<HTMLElement>(".plot-centre")!.getBoundingClientRect();
        const dbox = disp().querySelector<HTMLElement>(".d-box")!.getBoundingClientRect();
        check("one fine line stands in the middle across the whole height of the display, and there are no other lines", disp().querySelectorAll(".plot-centre").length === 1 && disp().querySelector(".plot-tick") === null && Math.abs((cl.left + cl.right) / 2 - (dbox.left + dbox.right) / 2) < 1 && cl.height >= dbox.height - 2 * 1.5 * grid * theme.display.box.strokeWidth - 1 && cl.width < 2, `${cl.width} ${cl.height} ${dbox.height}`);
        // the dimmed colour of the header background, not the bright bar on top of the module
        const probe = document.createElement("div");
        probe.style.background = theme.display.curve.colour;
        disp().append(probe);
        const dimmed = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const strokeNow = getComputedStyle(disp().querySelector("path.plot-line")!).stroke;
        check("the curve has the dimmed colour of the header background, not the bright bar on top of the module", strokeNow === dimmed && strokeNow !== getComputedStyle(card("Quantizer")).borderTopColor && dimmed !== "rgba(0, 0, 0, 0)", `${strokeNow} ${dimmed}`);
      }
      first().view.setChain(setKnob(setKnob(first().view.chain(), "quantizer", "span", 0), "quantizer", "rise", 64));
      check("without a span only the middle is above 0, a single vertical line", vals()[12] === 100 && vals().filter((v) => v > 0).length === 1 && pathD() === "M 0 100 L 0 0", pathD());
      first().view.setChain(setKnob(setKnob(first().view.chain(), "quantizer", "span", 6), "quantizer", "rise", 127));
      check("rise 100 % is a rectangle with straight sides: the same height within the span, no steps", vals().slice(6, 19).every((v) => v === 100) && vals()[5] === 0 && vals()[19] === 0 && !/[HV]/.test(pathD()) && pathD() === "M -7 100 L -7 0 L 7 0 L 7 100", pathD().slice(0, 60));
      first().view.setChain(setKnob(setKnob(first().view.chain(), "quantizer", "span", 6), "quantizer", "rise", 0));
      check("rise 0 % is a single line in the middle, no spread", vals()[12] === 100 && vals().filter((v) => v > 0).length === 1, vals().join());
      first().view.setChain(setKnob(setKnob(first().view.chain(), "quantizer", "span", 6), "quantizer", "rise", 64));
      check("rise 50 % is a triangle: the same step from one semitone to the next all the way to the end of the span", (() => { const v = vals(); const step = v[12] - v[13]; return Math.abs((v[13] - v[14]) - step) <= 1 && Math.abs((v[15] - v[16]) - step) <= 1 && Math.abs((v[17] - v[18]) - step) <= 1; })(), vals().join());
      check("in between it is a curve: highest in the middle, falling to both sides, nothing beyond +-6", vals()[12] === 100 && vals()[15] > 0 && vals()[15] < 100 && vals()[15] === vals()[9] && vals()[18] < vals()[15] && vals()[19] === 0, vals().join());
      first().view.setChain(setKnob(first().view.chain(), "quantizer", "span", 0));
    }

    // --- collapsing a module ---
    {
      const unit = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      const rowH = () => first().el.querySelector<HTMLElement>(".chain")!.offsetHeight;
      const modH = rowH();
      check("every module has a collapse triangle at the right end of its header", Array.from(first().el.querySelectorAll<HTMLElement>(".mod")).every((m) => m.querySelector(".mhead > .mcollapse:last-child")?.textContent === "◂"));
      // the colour of the triangles is the theme's: the highlight colour of the module (the default) or the text colour
      const triangle = () => getComputedStyle(card("Quantizer").querySelector(".mcollapse")!).color;
      check("by default the triangle has the highlight colour of its module, the colour of the bar on top", triangle() === getComputedStyle(card("Quantizer")).borderTopColor && triangle() !== getComputedStyle(document.body).color, `${triangle()} ${getComputedStyle(card("Quantizer")).borderTopColor}`);
      theme.module.collapse.colour = "var(--text)";
      first().view.setChain(first().view.chain());
      check("the theme can give it the text colour instead", triangle() === getComputedStyle(document.body).color, triangle());
      theme.module.collapse.colour = "var(--c)";
      first().view.setChain(first().view.chain());
      const gapRight = (m: HTMLElement) => m.getBoundingClientRect().right - m.querySelector<HTMLElement>(".mcollapse")!.getBoundingClientRect().right;
      const gapExpanded = gapRight(card("Quantizer"));
      card("Quantizer").querySelector<HTMLElement>(".mcollapse")!.click();
      const q = () => card("Quantizer");
      check("the triangle is as far from the right border of the module expanded as it is collapsed", Math.abs(gapRight(q()) - gapExpanded) <= 1.5, `${gapExpanded} ${gapRight(q())}`);
      check("collapsing leaves a narrow column of one grid unit, the body is gone and the triangle points the other way", q().classList.contains("collapsed") && Math.abs(q().offsetWidth - 4 * unit) < 1 && q().querySelector(".mbody") === null && q().querySelector(".mcollapse")?.textContent === "▸", `${q().offsetWidth} ${unit}`);
      check("the name is turned 90 degrees counterclockwise and the bright bar stays on top", getComputedStyle(q().querySelector(".mtitle")!).writingMode === "vertical-rl" && getComputedStyle(q()).borderTopWidth !== "0px" && getComputedStyle(q()).borderTopColor !== "rgba(0, 0, 0, 0)");
      check("the tinted header fills the whole height of the column and the row keeps its height", Math.abs(q().querySelector<HTMLElement>(".mhead")!.offsetHeight - (q().offsetHeight - 0.5 * unit)) < 2 && rowH() === modH, `${q().querySelector<HTMLElement>(".mhead")!.offsetHeight} ${q().offsetHeight} ${rowH()} ${modH}`);
      check("the state is saved with the project", api.project().strips[0].chain.modules.find((m) => m.type === "quantizer")?.collapsed === true);
      // connecting: a collapsed module on the left stays collapsed, but is widened by its output ports beside the vertical header (no grid), so they can be picked
      const pitchX = (): number => card("MIDI out").querySelector<HTMLElement>('.w-cell.sock[data-slot="pitch"]')!.getBoundingClientRect().left;
      const pitchBefore = pitchX();
      card("MIDI out").querySelector<HTMLElement>('.w-cell.sock[data-slot="pitch"]')!.click();
      // (the outputs of the collapsed module widen the Track: it is scrolled so the slot stays under the pointer)
      check("the slot that starts connect mode stays where it was on the screen, though the collapsed module on its left widens", Math.abs(pitchX() - pitchBefore) < 2, `${pitchBefore} → ${pitchX()}`);
      const qOuts = () => q().querySelector<HTMLElement>(":scope > .outs");
      check("in connect mode a collapsed module on the left shows its output ports beside its header, without its grid", q().classList.contains("collapsed") && q().querySelector(".mbody") === null && qOuts() !== null && !qOuts()!.hidden && qOuts()!.querySelector('.sock.out[data-out="pitch"]') !== null && qOuts()!.getBoundingClientRect().left >= q().querySelector<HTMLElement>(".mhead")!.getBoundingClientRect().right - 1 && q().offsetWidth > 4 * unit + 1, String(q().offsetWidth));
      press("Escape");
      check("and when connect mode is over the slot is still where it was on the screen (no shift back)", Math.abs(pitchX() - pitchBefore) < 2, `${pitchBefore} → ${pitchX()}`);
      check("and it is a narrow column again once connect mode is over", q().classList.contains("collapsed") && Math.abs(q().offsetWidth - 4 * unit) < 1, `${q().offsetWidth} ${first().el.querySelector(".strip.connecting") !== null} ${qOuts() !== null}`);
      // Escape ends connect mode, and so does a press in another Track (two taps on one slot are a double tap: another slot each time)
      card("MIDI out").querySelector<HTMLElement>('.w-cell.sock[data-slot="velocity"]')!.click();
      check("connect mode is on again", first().el.querySelector(".strip.connecting") !== null);
      press("Escape");
      check("Escape ends connect mode", first().el.querySelector(".strip.connecting") === null);
      card("MIDI out").querySelector<HTMLElement>('.w-cell.sock[data-slot="gate"]')!.click();
      check("connect mode is on for the press test", first().el.querySelector(".strip.connecting") !== null);
      api.rows()[1].el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
      check("a press in another Track ends connect mode", first().el.querySelector(".strip.connecting") === null);
      // the menu of a module, and all modules at once
      card("MIDI in").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const menu = () => Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => e.textContent ?? "");
      check("the menu of a module has collapse and collapse all", menu().includes("collapse this module") && menu().includes("collapse all modules"), menu().join("|"));
      {
        const opened: unknown[][] = [];
        const open = window.open;
        window.open = ((...a: unknown[]) => { opened.push(a); return null; }) as typeof window.open;
        Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => b.textContent === "Help")?.click();
        window.open = open;
        check("the module menu has Help, which opens the page of the module's kind", opened.length === 1 && opened[0][0] === "docs/modules/midi-in.html" && opened[0][1] === "_blank", JSON.stringify(opened));
        card("MIDI in").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      }
      Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => b.textContent === "collapse all modules")!.click();
      check("collapse all collapses every module of the strip", first().el.querySelectorAll(".mod.collapsed").length === 5 && rowH() === modH);
      q().querySelector<HTMLElement>(".mcollapse")!.click();
      check("the triangle expands a module again", !q().classList.contains("collapsed") && q().querySelector(".mbody") !== null && first().el.querySelectorAll(".mod.collapsed").length === 4);
      first().view.setChain(first().view.chain().modules.reduce((c2, m) => (m.collapsed ? setCollapsed(c2, m.id, false) : c2), first().view.chain()));
    }

    // --- modules: add and remove ---
    card("Transposer").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    check("the menu of a module (right button, long press) offers add, move and remove", items().some((t) => t.startsWith("add a module after")) && items().includes("remove this module"), items().join("|"));
    check("the menu of a module also offers save preset, load preset and initialize", ["save preset…", "load preset…", "initialize"].every((t) => items().includes(t)), items().join("|"));
    // (the templates are read at the start of the page; the self test begins sooner than a hand can click)
    await templatesAtStart.warm();
    clickItem((t) => t.startsWith("add a module after"));
    clickItem((t) => t.startsWith("Math"));
    check("picking a module adds it after that module", titles() === "Scale,MIDI in,Quantizer,Transposer,Math,MIDI out", titles());
    card("Math").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    clickItem((t) => t === "remove this module");
    check("the menu removes it again", titles() === "Scale,MIDI in,Quantizer,Transposer,MIDI out", titles());

    // --- module templates: a folder in memory as this screen's Projects folder ---
    {
      const saved0 = first().view.chain();
      const until = async (ok: () => boolean): Promise<boolean> => { for (let t = 0; t < 100; t++) { if (ok()) return true; await new Promise((r) => setTimeout(r, 20)); } return ok(); };
      const mods = () => first().view.chain().modules;
      const outTpl = (() => { const m = MODULE_KINDS.find((k) => k.type === "midi-out")!.make("tpl", 0); return serializePreset({ ...m, label: "Synth drums", knobs: m.knobs.map((k) => (k.id === "ch" ? { ...k, value: 10 } : k)) }); })();
      const tree: Tree = { Templates: { "midi-out.json": outTpl } };
      useTemplateRoot(async () => memoryFolder(tree));
      const statusText = () => document.querySelector(".status")?.textContent ?? "";
      const modEl = (id: string) => first().el.querySelector<HTMLElement>(`.mod[data-id="${id}"]`)!;
      card("Transposer").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("templates: the module menu offers save as template (and remove template only when the kind has one)", items().includes("save as template") && !items().includes("remove template"), items().join("|"));
      clickItem((t) => t.startsWith("add a module after"));
      clickItem((t) => t.startsWith("MIDI out"));
      const added = () => mods().find((m) => m.type === "midi-out" && m.label === "Synth drums");
      await until(() => !!added());
      check("templates: an added MIDI out starts as its template: channel 10, named Synth drums; the status says (template)", added()?.knobs.find((k) => k.id === "ch")?.value === 10 && /\(template\)/.test(statusText()), `${JSON.stringify(added()?.knobs.find((k) => k.id === "ch"))} "${statusText()}"`);
      // initialize goes back to the template
      first().view.setChain(setKnob(first().view.chain(), added()!.id, "ch", 3));
      modEl(added()!.id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("templates: a kind with a template offers remove template", items().includes("remove template"), items().join("|"));
      clickItem((t) => t === "initialize");
      await until(() => added()?.knobs.find((k) => k.id === "ch")?.value === 10);
      check("templates: initialize goes back to the template", added()?.knobs.find((k) => k.id === "ch")?.value === 10, JSON.stringify(added()?.knobs.find((k) => k.id === "ch")));
      // a pasted module is not changed by a template
      {
        const plain = mods().find((m) => m.type === "midi-out" && m.label !== "Synth drums")!;
        modEl(plain.id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        clickItem((t) => t.startsWith("copy"));
        card("Transposer").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const n0 = mods().length;
        clickItem((t) => t.startsWith("paste after this module"));
        await until(() => mods().length > n0);
        const pasted = mods().filter((m) => m.type === "midi-out");
        check("templates: a pasted module is not changed by a template", pasted.length === 3 && pasted.filter((m) => m.label === "Synth drums").length === 1, JSON.stringify(pasted.map((m) => [m.label, m.knobs.find((k) => k.id === "ch")?.value])));
      }
      // save as template: a Turing with 3 lanes
      first().view.setChain(addModule(first().view.chain(), "turing", 0));
      const tu = () => mods().filter((m) => m.type === "turing");
      let c = first().view.chain();
      while (laneCountOf(tu()[0]) < 3) { c = addLane(c, tu()[0].id); first().view.setChain(c); }
      modEl(tu()[0].id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      clickItem((t) => t === "save as template");
      await until(() => typeof (tree.Templates as Tree)["turing.json"] === "string");
      check("templates: save as template writes Templates/<type>.json", typeof (tree.Templates as Tree)["turing.json"] === "string", Object.keys(tree.Templates as Tree).join());
      modEl(tu()[0].id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      clickItem((t) => t.startsWith("add a module after"));
      clickItem((t) => t.startsWith("Turing"));
      await until(() => tu().length === 2);
      check("templates: a Turing template keeps its lanes", tu().length === 2 && laneCountOf(tu()[1]) === 3, tu().map((m) => laneCountOf(m)).join());
      // remove template: an added module is as new
      modEl(added()!.id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      clickItem((t) => t === "remove template");
      await until(() => !("midi-out.json" in (tree.Templates as Tree)));
      const before = new Set(mods().map((m) => m.id));
      card("Transposer").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      clickItem((t) => t.startsWith("add a module after"));
      clickItem((t) => t.startsWith("MIDI out"));
      await until(() => mods().filter((m) => m.type === "midi-out").length === 4);
      const fresh = mods().find((m) => !before.has(m.id) && m.type === "midi-out" && m.label === undefined && m.knobs.find((k) => k.id === "ch")?.value === 1);
      check("templates: after remove template an added module is as new", !("midi-out.json" in (tree.Templates as Tree)) && mods().filter((m) => m.type === "midi-out").length === 4 && !!fresh, JSON.stringify(mods().filter((m) => m.type === "midi-out").map((m) => [m.label, m.knobs.find((k) => k.id === "ch")?.value])));
      // the first add of a session waits for the folder (the browser's question): what changes meanwhile stays
      {
        let answer: () => void = () => undefined;
        const late = new Promise<void>((r) => { answer = r; });
        useTemplateRoot(async () => { await late; return memoryFolder({ Templates: { "midi-out.json": outTpl } }); });
        const before = new Set(mods().map((m) => m.id));
        card("Transposer").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        clickItem((t) => t.startsWith("add a module after"));
        clickItem((t) => t.startsWith("MIDI out"));
        const tr = mods().find((m) => m.type === "transposer")!;
        const knob = tr.knobs[0];
        const turned = knob.value === knob.max ? knob.min : knob.max;
        first().view.setChain(setKnob(first().view.chain(), tr.id, knob.id, turned));
        answer();
        const late1 = () => mods().find((m) => !before.has(m.id) && m.type === "midi-out");
        await until(() => !!late1());
        check("templates: an add that waits for the folder keeps what changed meanwhile, and starts as the template", mods().find((m) => m.id === tr.id)?.knobs.find((k) => k.id === knob.id)?.value === turned && late1()?.knobs.find((k) => k.id === "ch")?.value === 10,
          `${mods().find((m) => m.id === tr.id)?.knobs.find((k) => k.id === knob.id)?.value} vs ${turned}; ${JSON.stringify(late1()?.knobs.find((k) => k.id === "ch")?.value)}`);
      }
      // (back to a screen without a Projects folder: no templates, an add at once)
      useTemplateRoot(async () => null, async () => false);
      await templatesAtStart.warm();
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved0);
    }

    // --- scrolling: the wheel and the drag ---
    const chain = first().el.querySelector<HTMLElement>(".chain")!;
    chain.style.maxWidth = "300px";
    const w0 = chain.scrollLeft;
    chain.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, shiftKey: true, bubbles: true, cancelable: true }));
    check("Shift + the wheel scrolls the strip sideways", chain.scrollLeft > w0, `${w0} -> ${chain.scrollLeft}`);
    const plain = new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true });
    chain.dispatchEvent(plain);
    check("the plain wheel is left to the rack (the strip does not take it)", !plain.defaultPrevented);
    const gap = chain.querySelector<HTMLElement>(".mod .mbody") ?? chain;
    const down = (x: number, y: number) => gap.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 9, buttons: 1 }));
    const mv = (x: number, y: number) => chain.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 9, buttons: 1 }));
    const up = () => chain.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 9 }));
    const s1 = chain.scrollLeft;
    down(300, 300);
    mv(250, 302);
    up();
    check("a sideways drag on empty space scrolls the strip", chain.scrollLeft !== s1, `${s1} -> ${chain.scrollLeft}`);
    const s2 = chain.scrollLeft;
    down(300, 300);
    mv(298, 360);
    mv(260, 420); // the first movement decided: up and down
    up();
    check("an up-down drag leaves the strip where it is (it scrolls the rack)", chain.scrollLeft === s2, `${s2} -> ${chain.scrollLeft}`);
    {
      // the middle button drags the Track from anywhere in it, also on a knob (the modules are so full there is hardly a free spot); the knob stays as it is
      const dial = chain.querySelector<HTMLElement>(".knob-dial")!;
      const knobEl = dial.closest<HTMLElement>("[data-knob]");
      const modEl = dial.closest<HTMLElement>(".mod")!;
      const kv = () => first().view.chain().modules.find((x) => x.id === modEl.dataset.id)?.knobs.find((k) => k.id === knobEl?.dataset.knob)?.value;
      const v0 = kv();
      const db = dial.getBoundingClientRect();
      const s3 = chain.scrollLeft;
      const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1, buttons: 4, clientX: db.left + 4, clientY: db.top + 4 });
      dial.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 1, buttons: 4, clientX: db.left + 4, clientY: db.top + 4, pointerId: 19, pointerType: "mouse" }));
      dial.dispatchEvent(md);
      chain.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, button: -1, buttons: 4, clientX: db.left + 4 + (s3 > 40 ? 40 : -40), clientY: db.top + 6, pointerId: 19, pointerType: "mouse" }));
      chain.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 1, buttons: 0, pointerId: 19, pointerType: "mouse" }));
      check("a middle-button drag on a knob scrolls the Track, and the knob stays as it is", chain.scrollLeft !== s3 && kv() === v0, `${s3} -> ${chain.scrollLeft}, ${v0} -> ${kv()}`);
      check("the browser does nothing of its own with the middle button in a Track (no autoscroll)", md.defaultPrevented);
    }
    // Home and End over a Track: its strip to the start and the end
    {
      const rb = first().el.getBoundingClientRect();
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: rb.left + 40, clientY: rb.top + rb.height / 2 }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
      check("End over a Track scrolls its strip to the end", chain.scrollLeft > 0 && Math.abs(chain.scrollLeft + chain.clientWidth - chain.scrollWidth) <= 1, `${chain.scrollLeft} ${chain.clientWidth} ${chain.scrollWidth}`);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
      check("and Home to its start", chain.scrollLeft === 0, String(chain.scrollLeft));
    }
    const colLeft = first().el.querySelector<HTMLElement>(".namecol")!.getBoundingClientRect().left;
    chain.scrollLeft = 0;
    chain.scrollLeft = 80;
    {
      // a Track folds to one line in its colour and comes back, the state is saved with the project
      const rowNow = first().el;
      const fold = rowNow.querySelector<HTMLElement>(".namecol .trackfold")!;
      const hBefore = rowNow.offsetHeight;
      const foldAt = (): string => {
        const fb = fold.getBoundingClientRect();
        const rb = rowNow.getBoundingClientRect();
        return `${Math.round(fb.left - rb.left)} ${Math.round(fb.top - rb.top)}`;
      };
      const foldOpen = foldAt();
      // open: the name runs down the column below the triangle, so the column is narrow (the space below the name is not wasted)
      const nameEl0 = rowNow.querySelector<HTMLElement>(".namecol .stripname")!;
      const colEl = rowNow.querySelector<HTMLElement>(".namecol")!;
      check("an open Track writes its name up a narrow column below the triangle, as a folded module (bottom to top)", getComputedStyle(nameEl0).writingMode === "vertical-rl" && (() => {
        const t = getComputedStyle(nameEl0).transform;
        const mx = new DOMMatrix(t === "none" ? undefined : t);
        return mx.a < -0.99 && mx.d < -0.99;
      })() && colEl.offsetWidth <= 5 * api.zoom() + 1 && nameEl0.getBoundingClientRect().top >= fold.getBoundingClientRect().bottom - 1, `${getComputedStyle(nameEl0).writingMode} ${colEl.offsetWidth} ${api.zoom()}`);
      fold.click();
      check("the triangle in the name column folds the Track to one line without its modules", rowNow.classList.contains("collapsed") && rowNow.querySelector<HTMLElement>(".stripwrap")!.offsetHeight === 0 && rowNow.offsetHeight < hBefore / 2 && fold.textContent === "▾", `${rowNow.offsetHeight} ${hBefore}`);
      check("folded, the name is one line beside the triangle, and the triangle stays where it was", getComputedStyle(nameEl0).writingMode === "horizontal-tb" && foldAt() === foldOpen && nameEl0.getBoundingClientRect().left >= fold.getBoundingClientRect().right - 1, `${getComputedStyle(nameEl0).writingMode} ${foldAt()} ${foldOpen}`);
      check("the folded Track is saved with the project", api.project().strips[0].collapsed === true);
      fold.click();
      check("and the triangle opens it again", !rowNow.classList.contains("collapsed") && rowNow.offsetHeight === hBefore && api.project().strips[0].collapsed === undefined, `${rowNow.offsetHeight} ${hBefore}`);
    }
    check("scrolling a strip sideways leaves its name column and the rack where they are", chain.scrollLeft > 0 && first().el.querySelector<HTMLElement>(".namecol")!.getBoundingClientRect().left === colLeft && document.querySelector<HTMLElement>("main.rack")!.scrollLeft === 0 && first().el.querySelector<HTMLElement>(".stripwrap")!.scrollLeft === 0);
    chain.style.maxWidth = "";

    // --- the strips above publish to the strips below ---
    let pub = addModule(exampleChain("Track 1"), "publish", 4);
    pub = addPublishRow(pub, "publish", { module: "transposer", out: "pitch" });
    first().view.setChain(pub);
    const published = first().view.chain().modules.find((m) => m.type === "publish")!.inputs[0].publishAs ?? "";
    // (the slot's name)
    check("a Publish row gets the name of its source slot", published === "pitch", published);
    check("each strip sees what the strips above publish", api.rows()[1].view.chain().published.includes("pitch") && api.rows()[1].view.chain().publishedTypes?.["pitch"] === "pitch");
    check("and none of what the strips below publish", !first().view.chain().published.includes("pitch"));

    {
      const lower = api.rows()[1];
      const savedLower = lower.view.chain();
      let two = addPublishRow(pub, "publish", { module: "midi-in", out: "gate" });
      two = addModule(two, "publish", two.modules.length);
      two = addPublishRow(two, "publish2", { module: "transposer", out: "pitch" });
      two = setModuleHue(setModuleHue(two, "publish", 142), "publish2", 205);
      first().view.setChain(two);
      const originalRows = two.modules.find((module) => module.id === "publish")!.inputs;
      const firstRow = () => first().el.querySelector('.mod[data-id="publish"] .pubrow input')!;
      const moveMenu = (name: string) => Array.from(first().el.querySelectorAll<HTMLButtonElement>(".popup button.pitem"))
        .find((item) => item.textContent?.trim() === name);
      firstRow().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("the first Publish row can move down but not up", moveMenu("move up")?.disabled === true && moveMenu("move down")?.disabled === false);
      moveMenu("move down")?.click();
      const moved = first().view.chain().modules.find((module) => module.id === "publish")!.inputs;
      check("moving a Publish row keeps its identity and cable", JSON.stringify(moved) === JSON.stringify([originalRows[1], originalRows[0]]));
      const drag = (cancel: boolean): void => {
        const rows = first().el.querySelectorAll<HTMLElement>('.mod[data-id="publish"] .pubrow');
        const grip = rows[1].querySelector<HTMLButtonElement>(".pubgrip")!;
        const grab = grip.getBoundingClientRect();
        const drop = rows[0].getBoundingClientRect();
        const pointer = { bubbles: true, cancelable: true, button: 0, pointerId: 41, pointerType: "mouse", clientX: grab.left + grab.width / 2 };
        grip.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1, clientY: grab.top + grab.height / 2 }));
        grip.dispatchEvent(new PointerEvent("pointermove", { ...pointer, buttons: 1, clientY: drop.top + drop.height / 2 }));
        grip.dispatchEvent(new PointerEvent(cancel ? "pointercancel" : "pointerup", { ...pointer, clientY: drop.top + drop.height / 2 }));
      };
      drag(true);
      check("cancelling a Publish grip drag leaves the row order unchanged",
        first().view.chain().modules.find((module) => module.id === "publish")!.inputs[0].name === originalRows[1].name);
      drag(false);
      check("dragging the Publish grip moves the whole row",
        JSON.stringify(first().view.chain().modules.find((module) => module.id === "publish")!.inputs) === JSON.stringify(originalRows));
      lower.view.setChain(addModule({ ...emptyChain(), track: savedLower.track }, "math", 0));
      lower.el.querySelector<HTMLElement>('.w-cell.sock[data-slot="a1"]')?.click();
      const buttons = Array.from(lower.el.querySelectorAll<HTMLButtonElement>(".buses button.bus"));
      check("the published-slot picker follows Publish row order",
        buttons[0]?.textContent?.trim() === originalRows[0].publishAs &&
        buttons[1]?.textContent?.trim() === originalRows[1].publishAs);
      const colours = buttons.map((button) => button.style.getPropertyValue("--bus-colour"));
      const outlines = buttons.map((button) => getComputedStyle(button).outlineColor);
      check("published buttons and slot icons use the Publish module's output colour",
        colours.join("|") === [colourOf(142), colourOf(142), colourOf(205)].join("|") &&
        buttons.every((button, index) => button.querySelector("svg g")?.getAttribute("stroke") === colours[index]) &&
        outlines[0] === outlines[1] && outlines[1] !== outlines[2], colours.join("|"));
      // a slot cabled to a published name wears that colour too, not the bus's own pink
      buttons[2]?.click();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const sockStroke = lower.el.querySelector<HTMLElement>('.w-cell.sock[data-slot="a1"]')?.querySelector("circle")?.getAttribute("fill") ?? "";
      check("a slot cabled to a published name wears the Publish module's colour", sockStroke === colours[2] && colours[2] !== colourOf(300), `${sockStroke} ${colours[2]}`);
      lower.el.querySelector<HTMLElement>(".strip")?.click();
      lower.view.setChain(savedLower);
      first().view.setChain(pub);
    }

    {
      const colour = () => first().view.chain().modules.find((m) => m.id === "publish")?.hue;
      const original = colour();
      const pickColour = (hue: number) => {
        card("Publish").querySelector(".mhead")?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        first().el.querySelector<HTMLButtonElement>(`.popup .pswatch[title="colour ${hue}"]`)?.click();
      };
      api.flushHistory();
      pickColour(180);
      pickColour(230);
      check("the Publish module takes the two colour edits", colour() === 230);
      press("z", { ctrlKey: true });
      check("Undo takes back only the most recent module colour edit", colour() === 180, String(colour()));
      press("Z", { ctrlKey: true, shiftKey: true });
      check("Redo restores the module colour", colour() === 230, String(colour()));
      press("z", { ctrlKey: true });
      press("z", { ctrlKey: true });
      check("a second Undo restores the original module colour", colour() === original, String(colour()));
      first().view.setChain(pub);
    }

    {
      // a published row can be removed again: the menu of its slot offers it
      const slotName = first().view.chain().modules.find((m) => m.type === "publish")!.inputs[0].name;
      card("Publish").querySelector<HTMLElement>(`.w-cell.sock[data-slot="${slotName}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const items = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem, .popup button, .popup li, .popup div")).map((e) => e.textContent ?? "");
      check("the menu of a published row offers to remove it", items.some((t) => t.startsWith("remove this row")), items.join("|"));
      const rm = Array.from(document.querySelectorAll<HTMLElement>(".popup *")).find((e) => e.children.length === 0 && (e.textContent ?? "").startsWith("remove this row"));
      rm?.click();
      check("and the row is gone", (first().view.chain().modules.find((m) => m.type === "publish")?.inputs.length ?? -1) === 0 && !first().view.chain().published.includes("pitch"), JSON.stringify(first().view.chain().modules.find((m) => m.type === "publish")?.inputs.map((s) => s.name)));
      // the right mouse button on the name field of the row opens the menu of the row, not the one of the module
      first().view.setChain(pub);
      card("Publish").querySelector<HTMLElement>(`.pubrow[data-slot="${slotName}"] input.pubinput`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const labels = Array.from(document.querySelectorAll<HTMLElement>(".popup *")).filter((e) => e.children.length === 0).map((e) => e.textContent ?? "");
      check("the right mouse button on the name field of a published row opens the menu of the row", labels.some((t) => t.startsWith("remove this row")) && labels.includes("published as") && !labels.some((t) => t.includes("collapse this module")), labels.join("|"));
      {
        // its published name is typed in the menu itself: Enter renames what it publishes
        const f = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "published as")?.querySelector<HTMLInputElement>("input");
        const before = f?.value;
        if (f) {
          f.value = "renamed.row";
          f.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const published = first().view.chain().modules.find((m) => m.type === "publish")!.inputs[0].publishAs;
        check("the published name is a field in the menu of the row, with its name; Enter renames it", !!before && published === "renamed.row" && !document.querySelector(".popup"), `${before} -> ${published}`);
        first().view.setChain(pub);
      }
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // also a row that is not connected any more (its source module was removed or the link cut)
      const lone = setConn(pub, "publish", { slot: slotName }, "none");
      first().view.setChain(lone);
      const cell = card("Publish").querySelector<HTMLElement>(`.w-cell.sock[data-slot="${slotName}"]`);
      check("a published row that is not connected is still drawn as a slot", cell !== null);
      cell?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const rm2 = Array.from(document.querySelectorAll<HTMLElement>(".popup *")).find((e) => e.children.length === 0 && (e.textContent ?? "").startsWith("remove this row"));
      check("and its menu offers to remove it too", rm2 !== undefined);
      rm2?.click();
      check("and removes it", (first().view.chain().modules.find((m) => m.type === "publish")?.inputs.length ?? -1) === 0);
      first().view.setChain(pub);
    }

    {
      const upper = first();
      const lower = api.rows()[1];
      const upperSaved = upper.view.chain();
      const lowerSaved = lower.view.chain();
      upper.view.setChain(addModule({ ...emptyChain(), track: upperSaved.track }, "math", 0));
      let below = addModule(addModule({ ...emptyChain(), track: lowerSaved.track }, "math", 0), "publish", 1);
      below = addPublishRow(below, "publish", { module: "math", out: "r1" });
      lower.view.setChain(below);
      const bus = below.modules[1].inputs[0].publishAs!;
      const clickMenu = (row: HTMLElement, label: string): void => {
        Array.from(row.querySelectorAll<HTMLButtonElement>(".popup .pitem"))
          .find((item) => item.textContent?.trim().startsWith(label))?.click();
      };
      const menuOn = (target: HTMLElement | null): void => {
        target?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      };
      const toggleLate = (): void => {
        menuOn(lower.el.querySelector(".pubrow .pubinput"));
        clickMenu(lower.el, "late");
      };
      const slot = () => upper.el.querySelector<HTMLElement>('.w-cell.sock[data-slot="b1"]');
      check("A lower Publish row is hidden from the late picker by default",
        upper.view.chain().laterPublished?.[bus]?.visible === false);
      toggleLate();
      menuOn(slot());
      clickMenu(upper.el, "connect to");
      clickMenu(upper.el, "Published");
      const option = Array.from(upper.el.querySelectorAll<HTMLButtonElement>(".popup .pitem.late"))
        .find((item) => item.textContent?.includes(bus));
      check("The published bus menu marks a late source in orange with a warning",
        !!option && option.textContent?.includes("(late!)") &&
        getComputedStyle(option).color === "rgb(255, 173, 102)", option?.textContent ?? "");
      option?.click();
      const probeText = (): string => {
        slot()?.dispatchEvent(new PointerEvent("pointerenter", { pointerId: 21, pointerType: "mouse" }));
        upper.view.updateProbes(() => ({}) as never);
        const label = document.querySelector(".probe .probe-title")?.textContent ?? "";
        slot()?.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 21, pointerType: "mouse" }));
        return label;
      };
      const title = probeText();
      check("An explicit late connection shows the warning on its input",
        title.includes("(late!)") && title.includes(bus), title);
      toggleLate();
      check("Hiding the Publish row keeps its existing late cable",
        upper.view.chain().laterPublished?.[bus]?.visible === false && probeText().includes("(late!)"));
      upper.view.setChain(upperSaved);
      lower.view.setChain(lowerSaved);
    }

    // --- live: MIDI in, the modules, MIDI out ---
    let c = exampleChain("Track 1");
    c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
    c = setKnob(setKnob(c, "transposer", "steps", 12), "midi-in", "voices", 4);
    first().view.setChain(c);
    api.sent().length = 0;
    api.midi([0x90, 61, 100], "KEYS"); // C# into C major: down to C, up an octave
    check("a note on the input goes through Quantizer and Transposer to the output port", api.sent().length === 1 && api.sent()[0].port === "SYNTH" && api.sent()[0].bytes.join() === "144,72,100", JSON.stringify(api.sent()));
    // the held note is shown on the Quantizer's curve: C# went down to C, so a red dot one semitone to the left of the middle (no green one)
    {
      api.tick(performance.now());
      const disp = card("Quantizer").querySelector<HTMLElement>(".w-cell.plot")!;
      const dots = () => Array.from(disp.querySelectorAll<HTMLElement>(".plot-dot"));
      const cx = (e: HTMLElement) => e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2;
      const sv = disp.querySelector("svg")!.getBoundingClientRect();
      const mid = sv.left + sv.width / 2;
      check("a note that was moved is a red dot instead of the green one, at the distance where it landed: one semitone to the left of the middle", dots().length === 1 && dots()[0].classList.contains("moved") && Math.abs(mid - cx(dots()[0]) - sv.width / 26) < 1.5 && getComputedStyle(dots()[0]).backgroundColor === "rgb(255, 77, 77)", `${dots().length}`);
      // a note in the scale is a green dot in the middle (the messages this second key makes are not what the next checks look at)
      const sent0 = api.sent().length;
      api.midi([0x90, 64, 100], "KEYS");
      api.tick(performance.now());
      check("a note that came out as it went in is a green dot on the middle line, stacked above the first one", dots().length === 2 && !dots()[1].classList.contains("moved") && Math.abs(cx(dots()[1]) - mid) < 1.5 && getComputedStyle(dots()[1]).backgroundColor === "rgb(77, 255, 110)" && dots()[1].getBoundingClientRect().top < dots()[0].getBoundingClientRect().top, `${dots().length}`);
      api.midi([0x80, 64, 0], "KEYS");
      api.sent().length = sent0;
    }
    api.midi([0x80, 61, 0], "KEYS");
    check("the note-off carries the pitch the note-on was sent with", api.sent().length === 2 && api.sent()[1].bytes.join() === "128,72,0", JSON.stringify(api.sent()));
    {
      api.tick(performance.now());
      const disp = card("Quantizer").querySelector<HTMLElement>(".w-cell.plot")!;
      check("when the key is released the dot and the ring are gone", disp.querySelectorAll(".plot-dot").length === 0 && disp.querySelectorAll(".plot-ring").length === 0);
    }
    api.midi([0x90, 61, 100], "OTHER");
    check("a MIDI in that listens to one port ignores the others", api.sent().length === 2);
    {
      // a Scale Track: its MIDI in publishes the pitches and velocities of its last chord; the Quantizer of a Track below takes its scale from it
      const saved0 = first().view.chain();
      const saved1 = api.rows()[1].view.chain();
      let sc = addModule(addModule(emptyChain(), "midi-in", 0), "publish", 1);
      // 16 voices: a chord is a list of pitches, a released key keeps its pitch (its gate is 0)
      sc = setKnob({ ...sc, track: "Track 1", modules: sc.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "SCALEIN" } : m)) }, "midi-in", "voices", 16);
      sc = addPublishRow(addPublishRow(sc, "publish", { module: "midi-in", out: "pitch" }), "publish", { module: "midi-in", out: "velocity" });
      first().view.setChain(sc);
      const names = first().view.chain().modules.find((m) => m.type === "publish")!.inputs.map((x) => x.publishAs ?? x.name);
      check("a MIDI in publishes its pitch and its velocity", names.join() === "pitch,velocity", names.join());
      let q1 = exampleChain("Bass");
      q1 = { ...q1, modules: q1.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      api.rows()[1].view.setChain(setConn(q1, "quantizer", { slot: "scale" }, { bus: "pitch" }));
      const played = (key: number): string => {
        api.sent().length = 0;
        api.midi([0x90, key, 100], "KEYS");
        const got = api.sent().map((m) => m.bytes.join()).join("|");
        api.midi([0x80, key, 0], "KEYS");
        return got;
      };
      check("before a chord has been played on the Scale Track the notes pass unchanged", played(64) === "144,64,100", played(64));
      // a one-step chord of the sequencer: C Eb G
      for (const [n, v] of [[48, 90], [51, 70], [55, 110]]) api.midi([0x90, n, v], "SCALEIN");
      for (const n of [48, 51, 55]) api.midi([0x80, n, 0], "SCALEIN");
      check("after the chord the Quantizer plays in its scale, though the keys were released", played(64) === "144,63,100" && played(62) === "144,63,100", `${played(64)} ${played(62)}`);
      for (const [n, v] of [[60, 80], [64, 80], [67, 80]]) api.midi([0x90, n, v], "SCALEIN");
      for (const n of [60, 64, 67]) api.midi([0x80, n, 0], "SCALEIN");
      check("a new chord is a new scale", played(63) === "144,64,100" || played(63) === "144,62,100", played(63));
      // one message is one evaluation of all Tracks from the top: the Track above takes the key before the Track below, so the Quantizer below has the new pitch as its scale
      // (the Scale Track and the Bass listen to the same keyboard here; the scale is the one key that is played)
      first().view.setChain(setKnob({ ...sc, modules: sc.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m)) }, "midi-in", "voices", 1));
      played(60);
      check("a key played on the keyboard of the Track above is already its scale when the Track below takes the same key", played(63) === "144,63,100", played(63));
      first().view.setChain(setKnob({ ...sc, modules: sc.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "SCALEIN" } : m)) }, "midi-in", "voices", 16));
      // a Scale module in the strip itself: its keys are the scale (C major to begin with)
      let sm = addModule(addModule(addModule(addModule(emptyChain(), "scale", 0), "midi-in", 1), "quantizer", 2), "midi-out", 3);
      sm = { ...sm, track: "Bass", modules: sm.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      api.rows()[1].view.setChain(setConn(sm, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" }));
      check("a Scale module in the strip: C major to begin with, E passes, C# goes down to C", played(64) === "144,64,100" && played(61) === "144,60,100", `${played(64)} ${played(61)}`);
      api.rows()[1].view.setChain(setScaleKey(api.rows()[1].view.chain(), "scale", "latched", 4, 0));
      check("with the key E switched off the note moves to F", played(64) === "144,65,100", played(64));
      // the module as a vertical keyboard: twelve keys (five black) with a weight field next to each
      const scEl = () => api.rows()[1].el;
      const scChain = () => api.rows()[1].view.chain().modules.find((m) => m.type === "scale")!;
      // the module is one keyboard (a display of its own); the weight fields beside the keys are there only while the weights are on
      check("the Scale module has no weight fields while the weights are off", scEl().querySelectorAll(".w-cell.vfield").length === 0, `${scEl().querySelectorAll(".w-cell.vfield").length}`);
      api.rows()[1].view.setChain(setChoice(api.rows()[1].view.chain(), "scale", "weights", 1));
      check("with the weights on there is a field next to each of the twelve keys, and the module has the weights output", scEl().querySelectorAll(".w-cell.vfield").length === 12 && scChain().outputs.includes("weights"), `${scEl().querySelectorAll(".w-cell.vfield").length}`);
      // the switch for the weights is in the menu of the module and of a weight field (and of a key)
      const popupText = (): string => document.querySelector(".popup")?.textContent ?? "";
      const closeMenu = (): void => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 51, pointerType: "mouse" }));
      scEl().querySelector<HTMLElement>(".mod")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const weightsOn = (): boolean => !!Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => b.querySelector(".plabel")?.textContent === "weights")?.querySelector(".pvalue.pcheck.on");
      check("the menu of the Scale module has the switch for the weights", weightsOn(), popupText());
      closeMenu();
      scEl().querySelector<HTMLElement>('.w-cell.vfield[data-field="w0"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("so has the menu of a weight field", weightsOn(), popupText());
      closeMenu();
      // a weight is dragged like a knob
      const wInput = () => scEl().querySelector<HTMLInputElement>('.w-cell.vfield[data-field="w0"] input')!;
      wInput().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 11, pointerType: "mouse", clientX: 50, clientY: 100 }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 50, clientY: 70, pointerId: 11 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 11 }));
      check("dragging a weight field up raises the weight like a knob", scChain().knobs.find((k) => k.id === "w0")!.value === 82 && wInput().value === "65 %", `${scChain().knobs.find((k) => k.id === "w0")!.value} ${wInput().value}`);
      // a tap without a drag lets you type it
      wInput().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 12, pointerType: "mouse", clientX: 50, clientY: 100 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 12 }));
      check("a tap opens the field for typing", !wInput().readOnly);
      check("the field offers the percent to edit, not the stored value", wInput().value === "65");
      wInput().value = "100";
      wInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      check("and Enter sets the weight: typed as a percent (100), stored as 0..127 (127)", scChain().knobs.find((k) => k.id === "w0")!.value === 127, String(scChain().knobs.find((k) => k.id === "w0")!.value));
      // a double click is the default again, 50 %
      wInput().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      check("a double click on a weight sets the default: stored 64, shown 50 %", scChain().knobs.find((k) => k.id === "w0")!.value === 64 && wInput().value === "50 %" && wInput().readOnly, `${scChain().knobs.find((k) => k.id === "w0")!.value} ${wInput().value}`);
      // a Scale module instead of a Scale Track: its keys are published like the chord of a MIDI in
      let sp = addModule(addModule(emptyChain(), "scale", 0), "publish", 1);
      sp = addPublishRow({ ...sp, track: "Track 1" }, "publish", { module: "scale", out: "pitch" });
      first().view.setChain(sp);
      api.rows()[1].view.setChain(setConn(q1, "quantizer", { slot: "scale" }, { bus: "pitch" }));
      check("a Scale module published by a Track is the scale of a Quantizer in the Track below: C major to begin with, C# goes down to C", played(61) === "144,60,100", played(61));
      first().view.setChain(setScaleKey(first().view.chain(), "scale", "latched", 0, 0));
      check("with the key C switched off in the Scale module the same note goes to D", played(61) === "144,62,100", played(61));
      first().view.setChain(saved0);
      api.rows()[1].view.setChain(saved1);
    }

    {
      // the Arp: one page; with a user order the display has two views, switched by the button view at the bottom right: edit (the order: 16 columns, a row for
      // every position, note and octave, some step uses) and live (the cycle as it plays)
      const saved = first().view.chain();
      let ac = addModule(addModule(emptyChain(), "midi-in", 0), "arp", 1);
      ac = { ...ac, track: saved.track };
      ac = setChoice(ac, "arp", "direction", 6);
      first().view.setChain(ac);
      const arp = () => card("Arp");
      const arpMod = () => first().view.chain().modules.find((m) => m.type === "arp")!;
      const arpTable = (t: string, i: number): number => arpMod().tables![t][i];
      const setOrder = (notes: number[], octs: number[] = []): void => {
        let c = first().view.chain();
        for (let i = 0; i < 16; i++) {
          c = setArpTable(c, "arp", "order", i, notes[i] ?? 0);
          c = setArpTable(c, "arp", "octave", i, octs[i] ?? 0);
        }
        first().view.setChain(c);
      };
      const viewBtn = () => arp().querySelector<HTMLElement>('.w-cell.button[data-slot="view"]');
      check("the Arp has one page and a display; with a user order the button view shows edit", arp().querySelector('.w-cell[data-slot="page"]') === null && arp().querySelector("canvas.ar-roll") !== null && (viewBtn()?.textContent ?? "").includes("edit"), viewBtn()?.textContent ?? "none");
      // the canvas is drawn anew after every change: it is looked up for every event (a drag keeps the one it began on)
      let cvA = arp().querySelector<HTMLCanvasElement>("canvas.ar-roll")!;
      const at = (step: number, fy: number) => {
        const r = cvA.getBoundingClientRect();
        // the steps are right of the column of the names (its share of the width is in the theme)
        const left = r.width * theme.arpPreview.names;
        return { clientX: r.left + left + ((step + 0.5) / 16) * (r.width - left), clientY: r.top + fy * r.height };
      };
      const press = (type: string, step: number, fy: number, dy = 0) => {
        if (type === "pointerdown") cvA = arp().querySelector<HTMLCanvasElement>("canvas.ar-roll")!;
        const p = at(step, fy);
        cvA.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 31, clientX: p.clientX, clientY: p.clientY + dy }));
      };
      const cursorAt = (step: number, fy: number): string => {
        cvA = arp().querySelector<HTMLCanvasElement>("canvas.ar-roll")!;
        cvA.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: 31, ...at(step, fy) }));
        return cvA.style.cursor;
      };
      // a new module plays 1 2 … 8: 8 rows, row j (from the bottom) at the height 1 - (j + 1) / 9
      check("edit: 16 columns and a row for every note the steps use (1 … 8: 8 rows); a hand over a step, a cross hair elsewhere", cursorAt(0, 8 / 9) === "grab" && cursorAt(7, 1 / 9) === "grab" && cursorAt(0, 1 / 9) === "crosshair" && cursorAt(12, 8 / 9) === "crosshair", `${cursorAt(0, 8 / 9)} ${cursorAt(7, 1 / 9)} ${cursorAt(0, 1 / 9)}`);
      // the steps the cycle plays (auto: the 4 notes of the preview) bright, the others dark: read while a drag holds the display (a drag draws it at once)
      {
        press("pointerdown", 0, 8 / 9);
        press("pointermove", 0, 8 / 9, 4);
        const cv = cvA;
        const px = (step: number, fy: number): number => {
          const left = cv.width * theme.arpPreview.names;
          const col = (cv.width - left) / 16;
          const d = cv.getContext("2d")!.getImageData(Math.round(left + (step + 0.25) * col), Math.round(cv.height * fy), 1, 1).data;
          return d[0] + d[1] + d[2];
        };
        const [b3, b7] = [px(2, 1 - 3 / 9), px(6, 1 - 7 / 9)];
        press("pointerup", 0, 8 / 9, 4);
        check("the steps the cycle plays are bright, the others dark (auto: 4 notes; step 3 brighter than step 7)", b7 < b3 * 0.8 && b3 > 0, `${b3} ${b7}`);
        check("a press on a step that moves less than a position is a click: the step becomes a rest", arpTable("order", 0) === 0, String(arpTable("order", 0)));
        setOrder([1, 2, 3, 4, 5, 6, 7, 8]);
      }
      // clicks: elsewhere in the column the step goes to that row; on its place it becomes a rest
      press("pointerdown", 0, 1 / 9);
      press("pointerup", 0, 1 / 9);
      check("a click in the column of a step moves it to that row (note 8)", arpTable("order", 0) === 8, String(arpTable("order", 0)));
      press("pointerdown", 0, 1 / 9);
      press("pointerup", 0, 1 / 9);
      check("a click on the place of a step makes it a rest", arpTable("order", 0) === 0, String(arpTable("order", 0)));
      setOrder([]);
      check("every step a rest: one row (note 1), so a click can put a step", cursorAt(0, 0.5) === "crosshair", cursorAt(0, 0.5));
      press("pointerdown", 0, 0.5);
      press("pointerup", 0, 0.5);
      check("a click on a rest puts note 1 there", arpTable("order", 0) === 1 && arpTable("octave", 0) === 0, `${arpTable("order", 0)} ${arpTable("octave", 0)}`);
      // a click that shakes a little (more than 3 pixels, less than a position) is still a click: on a rest it puts the note, elsewhere in a column the step goes there
      press("pointerdown", 1, 0.5);
      press("pointermove", 1, 0.5, 4);
      press("pointerup", 1, 0.5, 4);
      check("a shaky click on a rest still puts the note there", arpTable("order", 1) === 1, String(arpTable("order", 1)));
      setOrder([1, 3]);
      press("pointerdown", 1, 2 / 3);
      press("pointermove", 1, 2 / 3, 4);
      press("pointerup", 1, 2 / 3, 4);
      check("a shaky click elsewhere in the column of a step moves it to that row", arpTable("order", 1) === 1, String(arpTable("order", 1)));
      // a drag is relative, as a knob: one position for every 1.5 grid units; a step alone on its row keeps its place, only the name of the row changes
      const unitPx = api.zoom();
      setOrder(new Array(16).fill(1));
      check("all steps on note 1: one row", cursorAt(1, 0.5) === "grab", cursorAt(1, 0.5));
      press("pointerdown", 1, 0.5);
      press("pointermove", 1, 0.5, -1.6 * unitPx);
      check("a drag of step 2 up by 1.5 units: note 2", arpTable("order", 1) === 2 && arpTable("octave", 1) === 0, `${arpTable("order", 1)} ${arpTable("octave", 1)}`);
      press("pointermove", 1, 0.5, -3.1 * unitPx);
      check("1.5 more: note 3 (its row is named anew)", arpTable("order", 1) === 3 && arpTable("octave", 1) === 0, `${arpTable("order", 1)} ${arpTable("octave", 1)}`);
      press("pointerup", 1, 0.5, -3.1 * unitPx);
      check("dropped: two rows, 1 and 3; step 2 on the upper one", cursorAt(1, 1 / 3) === "grab" && cursorAt(0, 2 / 3) === "grab", `${cursorAt(1, 1 / 3)} ${cursorAt(0, 2 / 3)}`);
      // pointer lock: a drag locks the pointer (the cursor stays where it is, on the bar) and counts the mouse's own movement; the lock ends with the drag. (The page cannot lock
      // without a real user here: the lock is played by hand.)
      {
        setOrder(new Array(16).fill(1));
        const calls: string[] = [];
        const cvL = arp().querySelector<HTMLCanvasElement>("canvas.ar-roll")!;
        cvA = cvL;
        let lockedEl: Element | null = null;
        const realReq = HTMLCanvasElement.prototype.requestPointerLock;
        const realExit = document.exitPointerLock;
        HTMLCanvasElement.prototype.requestPointerLock = function (this: HTMLCanvasElement) {
          calls.push("lock");
          lockedEl = this;
          return Promise.resolve();
        } as typeof realReq;
        document.exitPointerLock = () => {
          calls.push("exit");
          lockedEl = null;
        };
        Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => lockedEl });
        const p0 = at(1, 0.5);
        const ev = (type: string, dy = 0, movementY = 0) => cvL.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 31, clientX: p0.clientX, clientY: p0.clientY + dy, movementY }));
        ev("pointerdown");
        // the first pixels move the cursor (a drag begins: the lock comes); then the cursor stays where it is and only the movement counts
        ev("pointermove", -4, -4);
        ev("pointermove", -4, -(1.6 * unitPx - 4));
        const order2 = arpTable("order", 1);
        ev("pointerup", -4);
        HTMLCanvasElement.prototype.requestPointerLock = realReq;
        document.exitPointerLock = realExit;
        delete (document as unknown as { pointerLockElement?: unknown }).pointerLockElement;
        check("a drag locks the pointer and counts its movement: 1.5 units up is note 2", calls[0] === "lock" && order2 === 2, `${calls.join()} ${order2}`);
        check("and the lock ends with the drag", calls.at(-1) === "exit", calls.join());
        // a click does not lock
        calls.length = 0;
        press("pointerdown", 3, 0.5);
        press("pointerup", 3, 0.5);
        check("a click does not lock the pointer", calls.length === 0, calls.join());
      }
      setOrder([1, 8]);
      press("pointerdown", 1, 1 / 3);
      press("pointermove", 1, 1 / 3, -1.6 * unitPx);
      press("pointerup", 1, 1 / 3, -1.6 * unitPx);
      check("above note 8 comes note 1 an octave up", arpTable("order", 1) === 1 && arpTable("octave", 1) === 1, `${arpTable("order", 1)} ${arpTable("octave", 1)}`);
      // onto the row of another step and on past it: the step goes on with the pointer, the rows pack anew
      setOrder([1, 3, 5]);
      press("pointerdown", 1, 0.5);
      press("pointermove", 1, 0.5, -3.1 * unitPx);
      check("a drag onto the row of another step joins it (note 5)", arpTable("order", 1) === 5, String(arpTable("order", 1)));
      press("pointermove", 1, 0.5, -4.6 * unitPx);
      check("and on past it: note 6", arpTable("order", 1) === 6, String(arpTable("order", 1)));
      press("pointerup", 1, 0.5, -4.6 * unitPx);
      check("dropped: rows 1, 5 and 6, step 2 on the top one", cursorAt(1, 1 / 4) === "grab" && cursorAt(2, 2 / 4) === "grab", `${cursorAt(1, 1 / 4)} ${cursorAt(2, 2 / 4)}`);
      // the names never reach into the steps: with two rows (big) the widest name fits the column of the names
      {
        setOrder([1, 8], [0, -4]);
        press("pointerdown", 0, 1 / 3);
        press("pointermove", 0, 1 / 3, 4);
        const size = Number(cvA.dataset.nameSize ?? 0);
        const g = cvA.getContext("2d")!;
        g.font = `${size}px system-ui, sans-serif`;
        const wide = g.measureText("8-4").width;
        const colW = cvA.width * theme.arpPreview.names;
        press("pointerup", 0, 1 / 3, 4);
        check("the names never reach into the steps: the widest (8-4) fits the column of the names", size > 0 && wide <= colW, `${size} ${wide} ${colW}`);
      }
      // live: the cycle as it plays; a click changes nothing
      first().view.setChain(setChoice(first().view.chain(), "arp", "view", 0));
      check("the button switches to live", (viewBtn()?.textContent ?? "").includes("live"), viewBtn()?.textContent ?? "");
      const before = JSON.stringify(arpMod().tables);
      press("pointerdown", 3, 0.5);
      press("pointermove", 3, 0.5, -5 * unitPx);
      press("pointerup", 3, 0.5, -5 * unitPx);
      check("live: a click or a drag changes nothing", JSON.stringify(arpMod().tables) === before);
      first().view.setChain(setChoice(first().view.chain(), "arp", "view", 1));
      // four user orders, each edited by itself: user 2 has tables of its own, user 1 stays as it is
      check("the order has user 1 .. user 4", JSON.stringify(arpMod().choices!.find((x) => x.id === "direction")!.options.slice(6)) === '["user 1","user 2","user 3","user 4"]');
      first().view.setChain(setChoice(first().view.chain(), "arp", "direction", 7));
      // user 2 is new: 1 … 8, 8 rows; step 3 goes to the row of note 8
      press("pointerdown", 2, 1 / 9);
      press("pointerup", 2, 1 / 9);
      check("with user 2 the display edits user 2: its step 3 goes to note 8, user 1 keeps its own", arpTable("order 2", 2) === 8 && arpTable("order", 2) === 0, `${arpTable("order 2", 2)} ${arpTable("order", 2)}`);
      first().view.setChain(setChoice(first().view.chain(), "arp", "direction", 0));
      check("without a user order there is no button view", viewBtn() === null || viewBtn()!.offsetParent === null || getComputedStyle(viewBtn()!).visibility === "hidden", viewBtn()?.outerHTML.slice(0, 120) ?? "");
      first().view.setChain(saved);
    }

    {
      // the Harmony: three sections side by side: the knobs, the scale (12 keys with a weight each) and the chord (8 notes with a place and an octave)
      const saved = first().view.chain();
      let hc = addModule(addModule(emptyChain(), "midi-in", 0), "harmony", 1);
      hc = { ...hc, track: saved.track };
      first().view.setChain(hc);
      const hm = () => card("Harmony");
      const hTable = (t: string, i: number): number => first().view.chain().modules.find((m) => m.type === "harmony")!.tables![t][i];
      check("the Harmony shows the knobs, the scale and the chord at once", hm().querySelectorAll(".w-cell.knob").length >= 3 && hm().querySelectorAll(".w-cell.vfield").length >= 2 && hm().querySelectorAll(".hm-scale-rows .w-cell.key").length === 12 && hm().querySelectorAll(".hm-chord-rows .hm-row").length === 8, `${hm().querySelectorAll(".w-cell.knob").length} knobs`);
      check("the name of the scale is shown above the keys, with its root: C Major", hm().querySelector(".hm-scalename")?.textContent === "C Major", hm().querySelector(".hm-scalename")?.textContent ?? "");
      check("C major is lit: seven keys on", hm().querySelectorAll(".w-cell.key.on").length === 7, String(hm().querySelectorAll(".w-cell.key.on").length));
      check("the root C is marked", hm().querySelector('.hm-scale-rows .hm-row.root')?.getAttribute("data-pc") === "0");
      check("the name of the chord is shown above its notes: C4 E4 G4 is C", hm().querySelector(".hm-chordname")?.textContent === "C", hm().querySelector(".hm-chordname")?.textContent ?? "");
      hm().querySelector<HTMLElement>('.w-cell.key[data-key="1"]')?.click();
      check("a tap on a key switches its note into the scale", hTable("notes", 1) === 1, String(hTable("notes", 1)));
      check("a note more and the pattern is not in the list: the semitone gaps are shown", /^C \d+$/.test(hm().querySelector(".hm-scalename")?.textContent ?? ""), hm().querySelector(".hm-scalename")?.textContent ?? "");
      // a tap on a weight bar sets it, a second tap at once puts it back to 64 (the first one draws the module again, so the browser's double click would not come)
      const bar = (): HTMLElement => hm().querySelector<HTMLElement>('.hm-row[data-pc="4"] .hm-fader')!;
      const tapBar = (): void => {
        const r = bar().getBoundingClientRect();
        bar().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 23, clientX: r.right - 1, clientY: r.top + r.height / 2 }));
        bar().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 23 }));
      };
      tapBar();
      check("a tap at the right end of a weight bar sets a high weight", hTable("weights", 4) >= 120, String(hTable("weights", 4)));
      tapBar();
      check("a second tap at once puts the weight back to 64 (the DNA)", hTable("weights", 4) === 64, String(hTable("weights", 4)));
      check("a chord that is not in the dictionary shows the places of its notes: 1,3,5", hm().querySelector(".hm-chordname")?.textContent === "1,3,5", hm().querySelector(".hm-chordname")?.textContent ?? "");
      check("the first chord shows 1 3 5 and nothing in the fourth note", Array.from(hm().querySelectorAll<HTMLInputElement>('.hm-chord-rows .w-cell.vfield[data-field^="cpos"] input')).slice(0, 4).map((i) => i.value).join(" ") === "1 3 5 –");
      check("and the names of the notes that come out: with C# in the scale the places 1 3 5 are C D F (C4 D4 F4)", Array.from(hm().querySelectorAll<HTMLInputElement>('.hm-chord-rows .w-cell.vfield[data-field^="p"] input')).map((e) => e.value).filter((t) => t !== "–").join(" ") === "C4 D4 F4");
      // the knobs say what is shown: root D, chord 2 (sus2)
      first().view.setChain(setKnob(setKnob(first().view.chain(), "harmony", "root", 2), "harmony", "chord", 2));
      check("the knobs say what is shown: root D, chord 2 (1 2 5)", hm().querySelector(".hm-scale-rows .hm-row.root")?.getAttribute("data-pc") === "2" && Array.from(hm().querySelectorAll<HTMLInputElement>('.hm-chord-rows .w-cell.vfield[data-field^="cpos"] input')).slice(0, 4).map((i) => i.value).join(" ") === "1 2 5 –");
      // with another child (the mode D) the keys cannot be switched (only the child 0 edits the notes), the tonic of the child is marked
      first().view.setChain(setKnob(setKnob(first().view.chain(), "harmony", "root", 0), "harmony", "child", 2));
      check("with the child 2 (D) the keys are locked and the tonic D is marked", hm().querySelectorAll(".w-cell.key.keylocked").length === 12 && hm().querySelector(".hm-scale-rows .hm-row.tonic")?.getAttribute("data-pc") === "2");
      first().view.setChain(saved);
    }

    {
      // a Publish row that is renamed: what reads the name in the Track below stays connected
      const saved0 = first().view.chain();
      const saved1 = api.rows()[1].view.chain();
      let ca = addPublishRow(addModule(addModule(emptyChain(), "random", 0), "publish", 1), "publish", { module: "random", out: "value" });
      ca = { ...ca, track: saved0.track };
      first().view.setChain(ca);
      const published = first().view.chain().modules.find((m) => m.type === "publish")!.inputs[0].publishAs as string;
      let cb = setConn(addModule(emptyChain(), "random", 0), "random", { knob: "seed" }, { bus: published });
      cb = { ...cb, track: saved1.track };
      api.rows()[1].view.setChain(cb);
      const seedConn = () => api.rows()[1].view.chain().modules.find((m) => m.type === "random")!.knobs.find((k) => k.id === "seed")!.conn;
      check("a Track below reads the name the Track above publishes", api.rows()[1].view.chain().published.includes(published) && (seedConn() as { bus: string }).bus === published, JSON.stringify(seedConn()));
      first().view.setChain(renamePublishRow(first().view.chain(), "publish", "s1", "Beat.value"));
      check("after the rename of the row the Track below reads the new name and is still connected", (seedConn() as { bus: string }).bus === "Beat.value" && api.rows()[1].view.chain().published.includes("Beat.value"), JSON.stringify(seedConn()) + " " + api.rows()[1].view.chain().published.join());
      first().view.setChain(saved0);
      api.rows()[1].view.setChain(saved1);
    }

    {
      // the Head: the knobs and a display of the tape across its width
      const saved = first().view.chain();
      let hc = addModule(addModule(emptyChain(), "turing", 0), "head", 1);
      hc = { ...hc, track: saved.track };
      first().view.setChain(hc);
      const hd = () => card("Head");
      check("the Head has its knobs and a display of the tape across its width", hd().querySelectorAll(".w-cell.knob").length >= 4 && hd().querySelector("canvas.hd-tape") !== null, String(hd().querySelectorAll(".w-cell.knob").length));
      const cvw = hd().querySelector<HTMLElement>("canvas.hd-tape")?.getBoundingClientRect();
      const knobw = hd().querySelector<HTMLElement>(".w-cell.knob")?.getBoundingClientRect();
      check("the display is about as wide as three knobs", !!cvw && !!knobw && cvw.width > knobw.width * 2.5, `${cvw?.width} ${knobw?.width}`);
      const steps = new Array(16).fill(4096);
      const values = () => {
        const knobs = first().view.chain().modules[1].knobs;
        return ["from", "to"].map((id) => knobs.find((k) => k.id === id)?.value).join(",");
      };
      const dragMark = (fromEdge: number, toEdge: number, cancel = false, height = 0.5) => {
        const canvas = hd().querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
        const box = canvas.getBoundingClientRect();
        const send = (type: string, x: number, buttons: number) => canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 12, pointerType: "mouse", button: 0, buttons,
          clientX: box.left + box.width * x / steps.length, clientY: box.top + height * box.height,
        }));
        send("pointerdown", fromEdge, 1);
        send("pointermove", toEdge, 1);
        send(cancel ? "pointercancel" : "pointerup", toEdge, 0);
      };
      first().view.setActivity("head", { tapes: [steps], pos: 0, len: 16, lo: 0, hi: 15 });
      dragMark(0, 3);
      check("dragging the middle of the Head's start marker sets From, preserving automatic End", values() === "4,0", values());
      first().view.setActivity("head", { tapes: [steps], pos: 3, len: 16, lo: 3, hi: 15 });
      dragMark(16, 8, false, 0.95);
      check("dragging near the bottom of the Head's end marker sets the inclusive To", values() === "4,8", values());
      first().view.setChain(setChoice(first().view.chain(), "head", "link", 1));
      first().view.setActivity("head", { tapes: [steps], pos: 3, len: 16, lo: 3, hi: 7 });
      dragMark(3, 5, true);
      check("cancelling a Head marker drag leaves the range alone", values() === "4,8", values());
      dragMark(3, 5);
      check("dragging a linked Head marker moves both ends together", values() === "6,10", values());
      // freeze, mode and goto lands: two buttons and a menu entry, as on the Sequencer
      {
        const button = (id: string): HTMLElement | null => hd().querySelector<HTMLElement>(`[data-choice="${id}"], .w-cell.button[data-slot="${id}"]`);
        const head = hd().querySelector<HTMLElement>(".mhead")!;
        const r = head.getBoundingClientRect();
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
        const fields = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice"));
        const lines = fields.map((e) => e.querySelector(".plabel")?.textContent ?? "");
        const sel = fields.find((e) => e.querySelector(".plabel")?.textContent === "goto lands")?.querySelector("select");
        if (sel) {
          sel.value = "1";
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const gotolands = first().view.chain().modules[1].choices?.find((x) => x.id === "gotolands")?.value;
        check("Head: freeze and mode are buttons, goto lands is in the menu", !!button("freeze") && !!button("mode") && lines.includes("goto lands") && gotolands === 1,
          `${!!button("freeze")} ${!!button("mode")} ${lines.join(" | ")} → ${gotolands}`);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      // goto mode: a click on a step of the loop range sends the target (a click outside it nothing), a click on the waiting step takes it back
      {
        const sent: NodeCommand[] = [];
        api.watchNodeCommands((cmd) => sent.push(cmd));
        first().view.setChain(setChoice(first().view.chain(), "head", "mode", 1));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
        first().view.setActivity("head", { tapes: [steps], pos: 6, len: 16, lo: 5, hi: 9, goto: null });
        const click = (step: number): void => {
          const canvas = hd().querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
          const box = canvas.getBoundingClientRect();
          const at = (type: string, buttons: number): void => { canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 13, pointerType: "mouse", button: 0, buttons, clientX: box.left + box.width * (step + 0.5) / steps.length, clientY: box.top + box.height * 0.6 })); };
          at("pointerdown", 1);
          at("pointerup", 0);
        };
        click(2);
        click(7);
        check("Head goto mode: a click on a step of the range sends the target, outside it nothing", sent.length === 1 && sent[0].op === "goto" && sent[0].pos === 7, JSON.stringify(sent));
        sent.length = 0;
        // (review) the first step of the range, beside the `from` marker: below the marker's upper band a click is a goto, not a marker drag
        click(5);
        check("Head goto mode: a click on the first step of the range (beside its marker) sends the target", sent.length === 1 && sent[0].op === "goto" && sent[0].pos === 5, JSON.stringify(sent));
        sent.length = 0;
        first().view.setActivity("head", { tapes: [steps], pos: 6, len: 16, lo: 5, hi: 9, goto: 7 });
        click(7);
        check("Head goto mode: a click on the waiting step takes it back", sent.length === 1 && sent[0].op === "goto" && sent[0].pos === null, JSON.stringify(sent));
        api.watchNodeCommands(null);
      }
      // the line inside a step (shared with the Sequencer): with div 4 half way through step 7 a white line with a dark edge runs through its middle (seen over the
      // white bar at the head too); with div 1 none
      {
        const edgeAt = (): number[] => {
          const cv = hd().querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
          const g = cv.getContext("2d")!;
          const dpr = cv.width / cv.getBoundingClientRect().width;
          const lw = Math.max(1, Math.round(1.5 * dpr));
          // the middle of the dark edge left of the line
          const x = Math.round(cv.width * 6.5 / steps.length - lw / 2) - 1;
          return [g.getImageData(x, Math.round(cv.height * 0.5), 1, 1).data[1], g.getImageData(x + Math.round(lw / 2) + 1, Math.round(cv.height * 0.5), 1, 1).data[1]];
        };
        first().view.setActivity("head", { tapes: [steps], pos: 6, len: 16, lo: 0, hi: 15, goto: null, phase: 0.5, div: 4 });
        const on = edgeAt();
        first().view.setActivity("head", { tapes: [steps.slice()], pos: 6, len: 16, lo: 0, hi: 15, goto: null, phase: 0.5, div: 1 });
        const off = edgeAt();
        check("Head: the line inside a step runs through the step the head is on (div 4, half way: white with a dark edge), with div 1 there is none",
          on[0] < 120 && on[1] > 200 && off[0] !== on[0], `div 4 edge ${on[0]} line ${on[1]}, div 1 ${off[0]} ${off[1]}`);
      }
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      // a Turing lane has a select mode button in its header; in that mode a drag on the bars selects steps in its lane instead of drawing
      let tc = addModule(emptyChain(), "turing", 0);
      tc = { ...tc, track: saved.track };
      first().view.setChain(tc);
      const tcard = card("Turing");
      const sid0 = tc.modules.find((m) => m.type === "turing")!.id;
      // the line inside a step: with div 4 half way through step 3 a white line runs through its middle; with div 1 none
      {
        const turingView = (div: number): void => first().view.setActivity(sid0, { rev: 9001 + div, vrev: 9001 + div, rec: false, filled: [], active: 0, selected: 0,
          lanes: [{ steps: new Array(16).fill(0), length: 16, head: 2 }, { steps: new Array(16).fill(0), length: 16, head: 2 }], phase: 0.5, div });
        const px = (): number[] => {
          const cv = tcard.querySelector<HTMLCanvasElement>("canvas.tu-loop")!;
          const r = cv.getBoundingClientRect();
          const dpr = cv.width / r.width;
          // (with its cover: the step cursor behind is white too, but faint)
          return Array.from(cv.getContext("2d")!.getImageData(Math.round((2.5 * r.width / 16) * dpr), Math.round(r.height * 0.4 * dpr), 1, 1).data.slice(0, 4));
        };
        const solidWhite = (p: number[]): boolean => Math.min(...p.slice(0, 3)) > 200 && p[3] > 200;
        turingView(4);
        const on = px();
        turingView(1);
        const off = px();
        check("Turing: the line inside a step runs through the step it is on (div 4, half way), with div 1 there is none",
          solidWhite(on) && !solidWhite(off), `div 4 ${on.join(",")} div 1 ${off.join(",")}`);
      }
      const selBtn = tcard.querySelector<HTMLElement>(".tu-selbtn");
      const bars = tcard.querySelector<HTMLCanvasElement>("canvas.tu-loop");
      check("a Turing lane has a select mode button in its header", !!selBtn && !!tcard.querySelector(".tu-hd"), "");
      if (selBtn && bars) {
        selBtn.click();
        const br = bars.getBoundingClientRect();
        const at = { bubbles: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: br.left + br.width * 0.1, clientY: br.top + br.height * 0.5 };
        bars.dispatchEvent(new PointerEvent("pointerdown", at));
        bars.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
        const g = bars.getContext("2d");
        const lit = g?.getImageData(Math.round(bars.width * 0.1), Math.round(bars.height * 0.2), 1, 1).data;
        const dark = g?.getImageData(Math.round(bars.width * 0.9), Math.round(bars.height * 0.2), 1, 1).data;
        const none = tcard.querySelector<HTMLElement>(".tu-clrsel");
        check("with a selection the button that clears it is red", !!none && none.classList.contains("has"), none?.className ?? "none");
        const i1 = tcard.querySelector<SVGElement>(".tu-selbtn svg")?.getBoundingClientRect();
        const i2 = tcard.querySelector<SVGElement>(".tu-clrsel svg")?.getBoundingClientRect();
        check("the icon of the button that clears the selection is as big as the one of the select mode button", !!i1 && !!i2 && Math.abs(Math.min(i1.width, i1.height) - Math.min(i2.width, i2.height)) < 1.5, `${i1?.width}x${i1?.height} ${i2?.width}x${i2?.height}`);
        // the menu of a lane has submenus that open beside their item while the mouse is over it
        bars.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: br.left + 20, clientY: br.top + 10 }));
        const parentItem = document.querySelector<HTMLElement>(".popup .psubwrap");
        check("the right click menu of a lane has submenus", !!parentItem, "");
        if (parentItem) {
          parentItem.dispatchEvent(new MouseEvent("mouseenter"));
          const fly = parentItem.querySelector<HTMLElement>(".flyout");
          const item = parentItem.querySelector<HTMLElement>(".pitem")?.getBoundingClientRect();
          const fr = fly?.getBoundingClientRect();
          check("a submenu opens beside its item while the mouse is over it (over it when the window has no room beside it)", !!fly && getComputedStyle(fly).display !== "none" && !!fr && !!item && fr.width > 50 && fr.left >= 0 && fr.right <= window.innerWidth, `${fr?.left} ${item?.right}`);
          parentItem.dispatchEvent(new MouseEvent("mouseleave"));
        }
        // The two grids are inline fields in the same lane menu.
        const gridField = (axis: "x" | "y"): HTMLInputElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) .pinput-row"))
          .find((row) => row.querySelector(".pinput-label span")?.textContent === `${axis}-grid`)?.querySelector("input") ?? undefined;
        const openGridMenu = (): void => {
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          const header = card("Turing").querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!;
          const hr = header.getBoundingClientRect();
          header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: hr.left + 3, clientY: hr.top + 3 }));
        };
        const editGrid = (axis: "x" | "y", value: string): void => {
          const field = gridField(axis);
          if (!field) return;
          field.value = value;
          field.dispatchEvent(new Event("input", { bubbles: true }));
          field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        };
        const moduleHeader = card("Turing").querySelector<HTMLElement>(".mhead")!;
        const mr = moduleHeader.getBoundingClientRect();
        moduleHeader.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: mr.left + 3, clientY: mr.top + 3 }));
        check("the module menu starts with blank inline defaults for both grids", gridField("x")?.value === "" && gridField("y")?.value === "");
        editGrid("x", "4 3");
        editGrid("y", "4 2");
        check("the module menu saves numeric defaults for both axes", gridField("x")?.value === "4 3" && gridField("y")?.value === "4 2");
        openGridMenu();
        check("new lanes show 0 for both inherited grids", gridField("x")?.value === "0" && gridField("y")?.value === "0");
        editGrid("x", "4 3");
        const gridTables = first().view.chain().modules.find((m) => m.id === sid0)?.tables;
        check("Enter saves the inline x-grid and keeps the lane menu open", gridField("x")?.value === "4 3" && !document.querySelector(".popup.entry") &&
          gridTables?.gridstep?.[0] === 4 && gridTables?.gridaccent?.[0] === 3, "");
        editGrid("y", "4 2");
        const withGrid = first().view.chain();
        check("the 14-bit lane y-grid saves its interval and accent", gridField("y")?.value === "4 2" && withGrid.modules[0].tables?.yGridStep?.[0] === 4 && withGrid.modules[0].tables?.yGridAccent?.[0] === 2);
        editGrid("y", "0");
        const inherited = first().view.chain();
        first().view.setChain(setTuringTable(setTuringTable(inherited, sid0, "displayLow", 0, 1), sid0, "displayHigh", 0, 17));
        first().view.setActivity(sid0, {
          rev: 902, vrev: 902, rec: false, lanes: [{ steps: Array(16).fill(0), length: 16, head: -1 }],
          filled: [], active: -1, selected: -1,
        });
        const alphaAt = (fraction: number): number => {
          const gridCanvas = card("Turing").querySelector<HTMLCanvasElement>(".tu-loop")!;
          const y = gridCanvas.height - Math.round(gridCanvas.height * fraction);
          return gridCanvas.getContext("2d")!.getImageData(3, y, 1, 1).data[3];
        };
        check("the inherited y-grid uses the lane’s relabeled scale and paints stronger accents", alphaAt(0.5) > alphaAt(0.25) && alphaAt(0.25) > 0, `${alphaAt(0.5)} / ${alphaAt(0.25)}`);
        openGridMenu();
        editGrid("y", "");
        check("a blank lane grid overrides the module grid with off", gridField("y")?.value === "" && first().view.chain().modules[0].tables?.yGridStep?.[0] === 0 && alphaAt(0.5) === 0);
        editGrid("y", "4 2 3");
        first().view.setActivity(sid0, {
          rev: 903, vrev: 903, rec: false, lanes: [{ steps: Array(16).fill(0), length: 16, head: -1 }],
          filled: [], active: -1, selected: -1,
        });
        check("the saved y-grid anchor adds accents at its displayed phase while the minor grid stays put",
          first().view.chain().modules[0].tables?.yGridAnchor?.[0] === 3 && alphaAt(0.125) > alphaAt(0.25) && alphaAt(0.25) > 0,
          `${alphaAt(0.125)} / ${alphaAt(0.25)}`);
        openGridMenu();
        check("the inline y-grid field reopens with its anchor", gridField("y")?.value === "4 2 3");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        let hoverGrid = withGrid;
        for (const [table, value] of [["fmt", 1], ["yGridStep", 5], ["yGridAccent", 10], ["yGridAnchor", 100]] as const) {
          hoverGrid = setTuringTable(hoverGrid, sid0, table, 0, value);
        }
        first().view.setChain(hoverGrid);
        card("Turing").querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn.on')?.click();
        first().view.setActivity(sid0, {
          rev: 904, vrev: 904, rec: false, lanes: [{ steps: Array(16).fill(0), length: 16, head: -1 }],
          filled: [], active: -1, selected: -1,
        });
        const hoverCanvas = card("Turing").querySelector<HTMLCanvasElement>(".tu-loop")!;
        const hoverRect = hoverCanvas.getBoundingClientRect();
        const anchorRow = hoverCanvas.height - Math.round(12800 / 16383 * hoverCanvas.height);
        const pointer = { bubbles: true, pointerId: 86, pointerType: "mouse", button: 0, clientX: hoverRect.left + 3,
          clientY: hoverRect.top + (anchorRow + 0.75) / hoverCanvas.height * hoverRect.height };
        hoverCanvas.dispatchEvent(new PointerEvent("pointermove", pointer));
        const tip = document.querySelector(".tu-tip")?.textContent;
        check("hovering the painted 7-bit y-grid anchor shows exactly 100", tip?.split("\n")[0] === "100", tip);
        hoverCanvas.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
        hoverCanvas.dispatchEvent(new PointerEvent("pointerup", pointer));
        check("clicking the y-grid anchor sets the same 7-bit value the tooltip showed", tapesOf(api.project().strips[0])?.[sid0]?.lanes[0][0] === 12800);
        for (const [fmt, name, shown] of [[1, "7-bit", true], [2, "pitch", false], [3, "drum", false]] as const) {
          first().view.setChain(setTuringTable(withGrid, sid0, "fmt", 0, fmt));
          openGridMenu();
          check(`the ${name} lane ${shown ? "offers" : "hides"} the y-grid option`, !!gridField("y") === shown);
        }
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(withGrid);
        // the module can be made wider with the handle at its right edge, and it is saved with the module
        const handle = card("Turing").querySelector<HTMLElement>(".mresize");
        const wide0 = card("Turing").getBoundingClientRect().width;
        const lanes0 = card("Turing").querySelector<HTMLElement>(".tu-lanes")?.getBoundingClientRect().width ?? 0;
        const side0 = card("Turing").querySelector<HTMLElement>(".tu-side")?.getBoundingClientRect().width ?? 0;
        check("a Turing module has a handle at its right edge", !!handle, "");
        if (handle) {
          const hr = handle.getBoundingClientRect();
          handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 2, pointerType: "mouse", button: 0, buttons: 1, clientX: hr.left + 2, clientY: hr.top + 20 }));
          document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 2, pointerType: "mouse", buttons: 1, clientX: hr.left + 2 + 80, clientY: hr.top + 20 }));
          document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 2, pointerType: "mouse", button: 0, buttons: 0, clientX: hr.left + 82, clientY: hr.top + 20 }));
          const lanes1 = card("Turing").querySelector<HTMLElement>(".tu-lanes")?.getBoundingClientRect().width ?? 0;
          const side1 = card("Turing").querySelector<HTMLElement>(".tu-side")?.getBoundingClientRect().width ?? 0;
          check("the whole of the extra width goes to the lanes: the side column keeps its width", lanes1 > lanes0 + 20 && Math.abs(side1 - side0) < 1, `${lanes0} ${lanes1} ${side0} ${side1}`);
          const wide1 = card("Turing").getBoundingClientRect().width;
          check("dragging the handle makes the module wider and the width is in the module", wide1 > wide0 + 20 && (first().view.chain().modules.find((m) => m.type === "turing")?.width ?? 0) > 16, `${wide0} ${wide1}`);
          card("Turing").querySelector<HTMLElement>(".mresize")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
          check("a double click on the handle is the standard width again", first().view.chain().modules.find((m) => m.type === "turing")?.width === undefined, "");
        }
        // the groups: the menu of the module adds one; every lane has a button for it, a click puts the lane into it (the output group 1) and takes it out again
        {
          const head = card("Turing").querySelector<HTMLElement>(".mhead")!;
          head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const item = (start: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith(start));
          check("the menu of the Turing module has add group and no all outputs", !!item("add group") && !item("all outputs"), Array.from(document.querySelectorAll(".popup .pitem")).map((b) => b.textContent).join("|"));
          item("add group")!.click();
          const tm = () => first().view.chain().modules.find((m) => m.type === "turing")!;
          const btns = () => Array.from(card("Turing").querySelectorAll<HTMLButtonElement>('.tu-lane .tu-grp[data-group="1"]'));
          check("a group is an output, and every lane has its button", tm().outputs.includes("group 1") && btns().length === tm().inputs.filter((x) => /^in \d+$/.test(x.name)).length, `${tm().outputs.join(",")} ${btns().length}`);
          btns()[1].click();
          check("a click puts the lane into the group", tm().tables!.group[1] === 1 && btns()[1].classList.contains("on") && !btns()[0].classList.contains("on"), `${tm().tables!.group.slice(0, 3)}`);
          card("Turing").querySelectorAll<HTMLButtonElement>('.tu-lane .tu-grp[data-group="0"]')[1].click();
          check("group 0 takes it out again", tm().tables!.group[1] === 0, `${tm().tables!.group.slice(0, 3)}`);
          card("Turing").querySelectorAll<HTMLButtonElement>(".tu-lane .tu-voice")[0].click();
          const rows = Array.from(document.querySelectorAll(".popup .pitem")).map((x) => x.textContent ?? "");
          check("the voice button of a lane offers swap voices and the free numbers", rows.some((t) => t.includes("swap voices")) && rows.some((t) => t.trim() === "3"), rows.slice(0, 6).join("|"));
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        }
        {
          // Shift + drag on the name of a lane moves the lane, not the Track: lane 1 (named "mov") goes below lane 2
          const tid = first().view.chain().modules.find((m) => m.type === "turing")!.id;
          first().view.setChain(setTuringName(first().view.chain(), tid, 0, "mov"));
          const order0 = api.rows().map((r) => r.name).join(",");
          const hd = card("Turing").querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!;
          const laneEl0 = card("Turing").querySelector<HTMLElement>('.tu-lane[data-lane="0"]')!;
          const lane1 = card("Turing").querySelector<HTMLElement>('.tu-lane[data-lane="1"]')!.getBoundingClientRect();
          const hr0 = hd.getBoundingClientRect();
          const at = { clientX: hr0.left + 4, clientY: lane1.top + lane1.height / 2 };
          hd.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, shiftKey: true, pointerId: 71, pointerType: "mouse", clientX: hr0.left + 4, clientY: hr0.top + 4 }));
          laneEl0.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 1, shiftKey: true, pointerId: 71, pointerType: "mouse", ...at }));
          laneEl0.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, shiftKey: true, pointerId: 71, pointerType: "mouse", ...at }));
          const tmod = () => first().view.chain().modules.find((m) => m.type === "turing")!;
          const shownNames = () => Array.from(card("Turing").querySelectorAll<HTMLElement>(".tu-lanes .tu-lane")).map((el) => el.querySelector(".tu-name")!.textContent);
          check("Shift + drag on the name of a lane moves it in the view alone, and the Track stays where it is", (tmod().names?.[0] ?? "") === "mov" && shownNames()[1] === "mov" && api.rows().map((r) => r.name).join(",") === order0, `${tmod().names?.slice(0, 3).join(",")} | ${shownNames().join(",")}`);
          // the views: eight of them, the sort button; another view has the lanes as they stand, and going back brings the order again
          const viewBtns = () => Array.from(card("Turing").querySelectorAll<HTMLButtonElement>(".tu-viewbtn"));
          check("a Turing has eight view buttons and a sort button", viewBtns().length === 8 && !!card("Turing").querySelector(".tu-sort"), String(viewBtns().length));
          viewBtns()[1].click();
          check("view 2 has its own order", shownNames()[0] === "mov" && tmod().views?.at === 1, shownNames().join(","));
          viewBtns()[0].click();
          check("view 1 is as it was left", shownNames()[1] === "mov" && viewBtns()[0].classList.contains("on"), shownNames().join(","));
          card("Turing").querySelector<HTMLButtonElement>(".tu-sort")!.click();
          check("sorted, the lanes stand by voice", shownNames()[0] === "mov", shownNames().join(","));
          card("Turing").querySelector<HTMLButtonElement>(".tu-sort")!.click();
          const had = tmod().outputs.filter((o) => /^group [1-9]/.test(o)).length;
          card("Turing").querySelector<HTMLButtonElement>(".tu-addgroup")!.click();
          check("the + after the groups adds a group", tmod().outputs.filter((o) => /^group [1-9]/.test(o)).length === had + 1, tmod().outputs.join(","));
          {
            const last = () => card("Turing").querySelector<HTMLButtonElement>(`.tu-filter[data-filter="${had + 1}"]`)!;
            check("a group without lanes has no background", last().classList.contains("tu-empty"), last().className);
            last().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
            const drop = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith("drop group"));
            check("the menu of an empty group drops it", !!drop, "no drop group");
            drop?.click();
            check("and the group is gone", tmod().outputs.filter((o) => /^group [1-9]/.test(o)).length === had, tmod().outputs.join(","));
          }
          card("Turing").querySelector<HTMLButtonElement>('.tu-filter[data-filter="0"]')!.click();
          const visible = () => Array.from(card("Turing").querySelectorAll<HTMLElement>(".tu-lanes .tu-lane")).filter((el) => el.style.display !== "none").length;
          check("the button of a group takes its lanes out of the view", visible() === tmod().inputs.filter((x, i) => /^in d+$/.test(x.name) && (tmod().tables!.group[i] ?? 0) !== 0).length, String(visible()));
          card("Turing").querySelector<HTMLButtonElement>('.tu-filter[data-filter="0"]')!.click();
          first().view.setChain(setTuringName(first().view.chain(), tid, 1, ""));
        }
        // the menus: the module menu has its fixed order and offers what the menu of a lane
        // offers of the module; the menu of a lane ends with the module menu
        {
          const tcard = card("Turing");
          const hr = tcard.querySelector<HTMLElement>(".mhead")!.getBoundingClientRect();
          // (where it opens is placed after the drawing: checked in the browser, not here)
          tcard.querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: hr.right - 30, clientY: hr.top + hr.height / 2 }));
          const labels = Array.from(document.querySelectorAll<HTMLElement>(".popup > .pitem, .popup > .psubwrap > .pitem")).map((b) => (b.textContent ?? "").trim());
          check("the module menu: its name and face first (the menu order, src/ui/menuorder.ts), remove last, then the menu of the Track, and it has the lanes in view", labels[0] === "hide input slots" && labels.at(-4) === "remove this module" && labels.at(-3) === "Help" && (labels.at(-2) ?? "").startsWith("Track:") && (labels.at(-1) ?? "").startsWith("Project") && labels.some((t) => t.startsWith("lanes in view")), labels.join(" | "));
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          const loop = tcard.querySelector<HTMLElement>("canvas.tu-loop")!;
          const lr = loop.getBoundingClientRect();
          loop.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: lr.left + 10, clientY: lr.top + 5 }));
          const lane = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")).map((b) => (b.textContent ?? "").trim());
          // a press of the right button on a free place of a module does not start the pan of the Track (it took the pointer, and the menu event went to the strip: the menu of the Track)
          {
            const free = tcard.querySelector<HTMLElement>(".ins")!;
            const strip = tcard.closest<HTMLElement>(".chain")!;
            free.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 2, buttons: 2, pointerId: 61, pointerType: "mouse" }));
            const panning = strip.classList.contains("panning");
            document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 2, pointerId: 61, pointerType: "mouse" }));
            strip.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 2, pointerId: 61, pointerType: "mouse" }));
            check("a press of the right button in a module does not pan the Track (its menu is the module's)", !panning, "");
          }
          check("the menu of a step ends with every scope around it, up to the Project: Lane, Module: Turing, Track, Project", (lane.at(-4) ?? "").startsWith("Lane:") && (lane.at(-3) ?? "").startsWith("Module: Turing") && (lane.at(-2) ?? "").startsWith("Track:") && (lane.at(-1) ?? "").startsWith("Project"), lane.join(" | "));

          // two columns: a setting with options is a field to pick from in the menu; a switch says on or off (the lane menu, on the name of the lane)
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          {
            const hd0 = tcard.querySelector<HTMLElement>(".tu-hd")!.getBoundingClientRect();
            tcard.querySelector<HTMLElement>(".tu-hd")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: hd0.left + 3, clientY: hd0.top + 3 }));
          }
          const pick = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).map((e) => e.querySelector(".plabel")?.textContent ?? "");
          const values = Array.from(document.querySelectorAll<HTMLElement>(".popup .prow")).map(itemLine);
          check("a setting with options is a field to pick from, a switch says on or off", ["draw as", "show as", "bars from", "lanes in view"].every((n) => pick.includes(n)) && values.includes("show hidden lanes (off)"), `${pick.join(",")} / ${values.join(" | ")}`);
          {
            // up the chain: the lane's last line opens the module menu in its place, with a way back; its last line the menu of the Track; that one's the Project; then the Application
            const item = (sel: string, start: string): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(sel)).find((e) => itemLine(e).startsWith(start));
            item(".popup > .pitem, .popup > .psubwrap > .pitem", "Module:")!.click();
            const mod = Array.from(document.querySelectorAll<HTMLElement>(".popup > .pitem, .popup > .psubwrap > .pitem")).map(itemLine);
            check("Module: opens the module menu in place, with a way back", mod[0] === "◂ back" && mod.includes("remove this module"), mod.slice(0, 3).join(" | "));
            item(".popup > .pitem, .popup > .psubwrap > .pitem", "Track:")!.click();
            const track = Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem")).map(itemLine);
            check("Track: opens the menu of the Track (the page's), with its name as a field and the next two scopes at its end: Project, Application", !document.querySelector(".popup") && !!document.querySelector(".rackmenu .pinput") && (track.at(-2) ?? "").startsWith("Project:") && (track.at(-1) ?? "").startsWith("Application"), track.join(" | "));
            item(".rackmenu .pitem", "Project:")!.click();
            const proj = Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem")).map(itemLine);
            check("Project: has new, open, save with their keys, a way back, and the Application at its end", proj[0] === "◂ back" && proj.includes("Save (Ctrl+S)") && proj.at(-1) === "Application ▸", proj.join(" | "));
            item(".rackmenu .pitem", "Application")!.click();
            const app = Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .plabel")).map((e) => e.textContent ?? "");
            check("the Application: how knobs turn, the monitor, the MIDI ports, the folder; the top: nothing wider", app.includes("knobs turn") && app.includes("MIDI monitor") && app.includes("MIDI ports") && !app.some((t) => t.startsWith("Project:")), app.join(" | "));
            document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          }
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        }
        // an edit of the tape is one step of the undo history, and the undo puts the loop back
        const sid = tc.modules.find((m) => m.type === "turing")!.id;
        const tape = (): number | undefined => tapesOf(api.project().strips[0])?.[sid]?.lanes[0]?.[2];
        api.flushHistory();
        const was = tape();
        for (const at of [2, 3]) turingBridge.current?.command(saved.track, sid, { op: "set", lane: 0, at, value: 4321 });
        api.flushHistory();
        check("a burst of tape edits changes the loop", tape() === 4321, String(tape()));
        press("z", { ctrlKey: true });
        check("Ctrl+Z undoes the whole burst as one step and puts the loop back", tape() === was, `${tape()} ${was}`);
        press("Z", { ctrlKey: true, shiftKey: true });
        check("Ctrl+Shift+Z puts the edit back", tape() === 4321, String(tape()));
        check("in select mode a click on the bars lights that step instead of drawing", !!lit && !!dark && lit[3] > dark[3] + 20, `${lit?.join()} ${dark?.join()}`);
      }
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      let chain = addModule({ ...emptyChain(), track: saved.track }, "sequence", 0);
      chain = addLane(chain, "sequence");
      [4, 4, 8].forEach((length, lane) => { chain = setTuringTable(chain, "sequence", "length", lane, length); });
      first().view.setChain(chain);
      const module = card("Sequence");
      const lanes = Array.from(module.querySelectorAll<HTMLElement>(".tu-lane"));
      const canvases = lanes.map((lane) => lane.querySelector<HTMLCanvasElement>(".tu-loop")!);
      first().view.setActivity("sequence", {
        rev: 1, vrev: 1, rec: false,
        lanes: [4, 4, 8].map((length) => ({ length, head: -1, steps: Array.from({ length }, () => 4096) })),
        filled: [], active: -1, selected: -1,
      });
      const clickStep = (canvas: HTMLCanvasElement, column: number, end = column): void => {
        const rect = canvas.getBoundingClientRect();
        const at = { bubbles: true, button: 0, buttons: 1, pointerType: "mouse", pointerId: 37,
          clientX: rect.left + rect.width * (column + 0.5) / 8, clientY: rect.top + rect.height / 2 };
        canvas.dispatchEvent(new PointerEvent("pointerdown", at));
        const release = { ...at, clientX: rect.left + rect.width * (end + 0.5) / 8 };
        if (end !== column) canvas.dispatchEvent(new PointerEvent("pointermove", release));
        canvas.dispatchEvent(new PointerEvent("pointerup", { ...release, buttons: 0 }));
      };
      const alpha = (lane: number, column: number, y: number): number => {
        const canvas = canvases[lane];
        return canvas.getContext("2d")!.getImageData(Math.floor(canvas.width * (column + 0.5) / 8), Math.floor(canvas.height * y), 1, 1).data[3];
      };
      check("short lanes draw dimmed repetitions on the common grid", alpha(0, 1, 0.9) > alpha(0, 5, 0.9) && alpha(0, 5, 0.9) > 0);
      lanes[0].querySelector<HTMLButtonElement>(".tu-selbtn")!.click();
      clickStep(canvases[0], 1);
      check("Row Select highlights only the clicked lane on the common grid", alpha(0, 1, 0.3) > alpha(0, 2, 0.3) && alpha(1, 1, 0.3) === alpha(1, 2, 0.3));
      clickStep(canvases[0], 1);
      check("clicking the only selected step in Row Select clears it", alpha(0, 1, 0.3) === alpha(0, 2, 0.3));
      clickStep(canvases[0], 1);
      clickStep(canvases[0], 1, 2);
      check("dragging from the only selected step still extends to a range", alpha(0, 1, 0.3) > alpha(0, 0, 0.3) && alpha(0, 2, 0.3) > alpha(0, 0, 0.3));
      const global = module.querySelector<HTMLButtonElement>(".tu-globalsel");
      global?.click();
      clickStep(canvases[0], 1);
      check("Global Select highlights only lanes with the source lane's length", !!global && alpha(0, 1, 0.3) > alpha(0, 2, 0.3) && alpha(1, 1, 0.3) > alpha(1, 2, 0.3) && alpha(2, 1, 0.3) === alpha(2, 2, 0.3));
      clickStep(canvases[0], 5);
      check("clicking a repeated step leaves the real selection in place", !!global && alpha(0, 1, 0.3) > alpha(0, 2, 0.3) && alpha(0, 5, 0.3) === alpha(0, 6, 0.3));
      clickStep(canvases[1], 1);
      check("clicking the only selected column in another matching lane clears Global Select", alpha(0, 1, 0.3) === alpha(0, 2, 0.3) && alpha(1, 1, 0.3) === alpha(1, 2, 0.3));
      global?.click();
      const before = tapesOf(api.project().strips[0])?.sequence?.lanes[0]?.join(",");
      clickStep(canvases[0], 5);
      check("clicking a repeated step in draw mode leaves the tape unchanged", tapesOf(api.project().strips[0])?.sequence?.lanes[0]?.join(",") === before);
      module.querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
      const header = lanes[0].querySelector<HTMLElement>(".tu-hd")!;
      const hr = header.getBoundingClientRect();
      header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: hr.left + 3, clientY: hr.top + 3 }));
      const display = document.querySelector<HTMLSelectElement>('select.pselect[title^="step display"]');
      if (display) {
        display.value = "1";
        display.dispatchEvent(new Event("change", { bubbles: true }));
      }
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      const stretched = card("Sequence").querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] .tu-loop')!;
      clickStep(stretched, 5);
      const stretchedTape = tapesOf(api.project().strips[0])?.sequence?.lanes[0];
      check("a stretched lane maps the full width to its real steps and keeps its length",
        !!display && (stretchedTape?.[2] ?? 0) > 0 && first().view.chain().modules[0].tables?.length?.[0] === 4);
      first().view.setChain(saved);
    }

    // --- the Heads on a Sequence: a step cursor in each Head's colour where it plays, the Head's own as given by the page (`readers`) ---
    {
      const saved = first().view.chain();
      first().view.setChain(addModule({ ...emptyChain(), track: saved.track }, "sequence", 0));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      first().view.setActivity("sequence", { rev: 7001, vrev: 7001, rec: false, lanes: [{ steps: [0, 0, 0, 0], length: 4, head: -1 }, { steps: [0, 0, 0, 0], length: 4, head: -1 }], filled: [true], active: 0, selected: 0,
        readers: [{ out: "tape 1", pos: 6, hue: 240 }] });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const cv = card("Sequence").querySelector<HTMLCanvasElement>(`.tu-lane[data-lane="0"] canvas.tu-loop`);
      const px = (step: number): number[] => (cv ? Array.from(cv.getContext("2d")!.getImageData(Math.round(((step + 0.5) * cv.width) / 4), Math.round(cv.height * 0.3), 1, 1).data.slice(0, 3)) : []);
      const blue = (c: number[]): boolean => c.length === 3 && c[2] > c[0] + 30 && c[2] > c[1] + 30;
      check("sequence: a Head that plays tape 1 at 6 (round 4 steps: step 3) is a cursor in its colour there, not elsewhere", !!cv && blue(px(2)) && !blue(px(0)), `${px(2)} / ${px(0)}`);
      first().view.setChain(saved);
    }

    // --- the Sequencer's page (§7): lead and tail areas, their lane menu items, the playing and pending slot, the red differences of `on store` ---
    {
      const saved = first().view.chain();
      let chain = addLane(setKnob(addModule({ ...emptyChain(), track: saved.track }, "sequencer", 0), "sequencer", "length", 6), "sequencer");
      chain = setEdgeLength(setEdgeLength(setEdgeLength(chain, "sequencer", 0, "tail", 3), "sequencer", 1, "tail", 1), "sequencer", 0, "lead", 2);
      first().view.setChain(chain);
      const sq = (): HTMLElement => card("Sequencer");
      const lane = (i: number): HTMLElement => sq().querySelector<HTMLElement>(`.tu-lane[data-lane="${i}"]`)!;
      const area = (i: number, which: "lead" | "tail" | "loop"): HTMLCanvasElement | null => lane(i)?.querySelector<HTMLCanvasElement>(`canvas.tu-${which}`) ?? null;
      const editor = () => first().view.chain().modules.find((m) => m.id === "sequencer")!;
      const lanes2 = [[12000, 12000, 12000, 12000, 12000, 12000], [12000, 12000, 12000, 12000, 12000, 12000]];
      let rev = 1000;
      const activity = (node: Record<string, unknown> = {}, active = 0): void => first().view.setActivity("sequencer", {
        rev: ++rev, vrev: rev, rec: false, lanes: lanes2.map((steps) => ({ steps: steps.slice(), length: 6, head: -1 })), filled: [true, false, true], active, selected: active,
        node: { tapes: [], pos: 0, len: 6, lo: 0, hi: 5, playing: 0, pending: null, stored: null, ...node },
      });
      activity();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const ratio = (i: number, which: "lead" | "tail"): number => (area(i, which)?.getBoundingClientRect().width ?? 0) / Math.max(1, area(i, "loop")?.getBoundingClientRect().width ?? 1);
      check("sequencer: lead and tail areas appear with a lane's lengths and are as wide as the longest",
        !!area(0, "lead") && !!area(1, "lead") && !!area(0, "tail") && !!area(1, "tail") && Math.abs(ratio(0, "tail") - 0.5) < 0.08 && Math.abs(ratio(1, "tail") - 0.5) < 0.08 && Math.abs(ratio(0, "lead") - 2 / 6) < 0.08,
        `tail ${ratio(0, "tail").toFixed(2)} ${ratio(1, "tail").toFixed(2)} lead ${ratio(0, "lead").toFixed(2)}`);
      // a drag in the tail area: the cell under the pointer, one step of the history
      api.flushHistory();
      {
        const cv = area(0, "tail")!;
        const r = cv.getBoundingClientRect();
        const at = (kind: string, buttons: number): void => { cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 41, clientX: r.left + r.width * (0.5 / 3), clientY: r.top + r.height * 0.5 })); };
        at("pointerdown", 1);
        at("pointermove", 1);
        at("pointerup", 0);
      }
      api.flushHistory();
      // (a Sequencer's cells live in the slot the editor shows: slot 1 here; an edit is in the edit buffer until it is stored)
      const tail0 = (): number => editorEdges(editor(), 0)[0].tail[0];
      const drawn = tail0();
      press("z", { ctrlKey: true });
      check("sequencer: a drag in the tail area sets the cell (one undo step)", Math.abs(drawn - 8192) < 400 && tail0() === EMPTY, `${drawn} -> ${tail0()}`);
      // a step drawn by hand is drawn at once into the page's own copy of the lane: the view it was given (the engine's, or the proxy's copy that the patches apply to) stays as it came
      {
        const given = { rev: ++rev, vrev: rev, rec: false, lanes: lanes2.map((steps) => ({ steps: steps.slice(), length: 6, head: -1 })), filled: [true, false, true], active: 0, selected: 0,
          node: { tapes: [], pos: 0, len: 6, lo: 0, hi: 5, playing: 0, pending: null, stored: null } };
        first().view.setActivity("sequencer", given);
        const cv = area(1, "loop")!;
        const r = cv.getBoundingClientRect();
        const fire = (kind: string, buttons: number): void => void cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 43, clientX: r.left + r.width * (2.5 / 6), clientY: r.top + r.height * 0.9 }));
        // (the middle of step 2, half way up: lit by a bar of 12000, dark under a low one)
        const lit = (): number => cv.getContext("2d")!.getImageData(Math.round(cv.width * (2.5 / 6)), Math.round(cv.height * 0.5), 1, 1).data[3];
        fire("pointerdown", 1);
        fire("pointerup", 0);
        check("sequencer: a drawn step is drawn at once and leaves the view it was given as it came", lit() < 40 && given.lanes[1].steps[2] === 12000, `lit ${lit()} given ${given.lanes[1].steps[2]}`);
        api.flushHistory();
        activity();
      }
      // the lane menu: lead, tail, take lead, take tail, and the scopes up to the Project
      {
        const hd = lane(0).querySelector<HTMLElement>(".tu-hd")!;
        const r = hd.getBoundingClientRect();
        hd.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 2, clientY: r.top + 2 }));
        const items = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem, .popup:not(.flyout) .pinput-row")).map((e) => e.querySelector(".pinput-label span")?.textContent ?? itemLine(e));
        check("sequencer: the lane menu offers gated (its head plays the lanes; review I-6)", items.includes("gated (off)"), items.join(" | "));
        check("sequencer: the lane menu offers loop, after length mode, and loop steps after it (main or lane)",
          items.indexOf("loop") === items.indexOf("length mode") + 1 && items.includes("loop") && items.indexOf("loop steps") === items.indexOf("loop") + 1, items.join(" | "));
        // a main lane (length main, loop main): its length mode and loop steps are the module's, shown dimmed
        {
          const selOf = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) .pchoice")).find((e) => e.querySelector(".plabel")?.textContent === label)?.querySelector("select");
          const modeSel = selOf("length mode");
          const loopSel = selOf("loop");
          const stepsField = menuField("loop steps");
          const knobOf = (k: string): number => editor().knobs.find((x) => x.id === k)?.value ?? 0;
          const mainText = laneLoopText(knobOf("from"), knobOf("to"));
          check("sequencer: a main lane's length mode, loop and loop steps are dimmed and show the module's (loop: main)",
            !!loopSel?.disabled && loopSel.selectedIndex === 0 && !!modeSel?.disabled && modeSel.selectedIndex === (editor().choices?.find((x) => x.id === "lengthmode")?.value ?? 0) && !!stepsField?.disabled && stepsField.value === mainText,
            `${loopSel?.disabled} ${loopSel?.selectedIndex} ${modeSel?.disabled} ${modeSel?.selectedIndex} ${stepsField?.disabled} "${stepsField?.value}" "${mainText}"`);
        }
        check("sequencer: lane menu has lead, tail, take lead, take tail and ends with Module, Track, Project",
          items.some((t) => t.startsWith("lead")) && items.some((t) => t.startsWith("tail")) && items.includes("take lead (on)") && items.includes("take tail (on)") && (items.at(-3) ?? "").startsWith("Module:") && (items.at(-2) ?? "").startsWith("Track:") && (items.at(-1) ?? "").startsWith("Project"),
          items.join(" | "));
        // Help (user docs): a lane's menu opens the lane settings of Lanes and steps
        {
          const opened: unknown[] = [];
          const open = window.open;
          window.open = ((u: unknown) => { opened.push(u); return null; }) as typeof window.open;
          Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) .pitem")).find((e) => itemLine(e) === "Help")?.click();
          window.open = open;
          check("sequencer: the lane menu's Help opens the lane settings", opened[0] === "docs/lanes/settings.html", JSON.stringify(opened));
        }
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      // the module menu: write through, a list of its options (review C-1)
      {
        const head = sq().querySelector<HTMLElement>(".mhead")!;
        const r = head.getBoundingClientRect();
        const open = (): HTMLElement[] => {
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
          return Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"));
        };
        open();
        const fields = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice"));
        // (fields with options, and the items: write through is a checkmark item)
        const lines = [...fields().map((e) => e.querySelector(".plabel")?.textContent ?? ""), ...Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => (e.querySelector(".plabel")?.textContent ?? "").replace("✓", "").trim())];
        // (on slot change is a button on the face, so it takes a cable; cue at beside it)
        const faceButtons = Array.from(sq().querySelectorAll<HTMLElement>('[data-choice="slotchange"], .w-cell.button[data-slot="slotchange"], [data-choice="cueat"], .w-cell.button[data-slot="cueat"]')).length;
        // the cue at button shows the name the user gave the sync input
        {
          const before = first().view.chain();
          first().view.setChain(setChoice(renameInput(before, "sequencer", "sync 2", "4Bar"), "sequencer", "cueat", 3));
          const text = sq().querySelector<HTMLElement>('[data-choice="cueat"], .w-cell.button[data-slot="cueat"]')?.textContent ?? "";
          check("sequencer: cue at shows the name of its sync input", text.includes("4Bar"), text);
          first().view.setChain(before);
        }
        first().view.setChain(setChoice(first().view.chain(), "sequencer", "slotchange", 2));
        open();
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => (e.querySelector(".plabel")?.textContent ?? "").trim() === "write through")?.click();
        const choice = (id: string): number | undefined => editor().choices?.find((x) => x.id === id)?.value;
        check("sequencer: on slot change and cue at are buttons on the face; the module menu sets write through; no mode, no goto lands (review C-1)",
          !lines.includes("on slot change") && faceButtons === 2 && lines.includes("write through") && !lines.includes("goto lands") && !lines.includes("mode") && !lines.includes("edits") && choice("slotchange") === 2 && choice("writethrough") === 1,
          `${faceButtons} ${lines.join(" | ")} → ${choice("slotchange")} ${choice("writethrough")}`);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(setChoice(setChoice(first().view.chain(), "sequencer", "slotchange", 0), "sequencer", "writethrough", 0));
      }
      // the slot that plays has its own colour; the slot that is pending blinks
      activity({ playing: 2, pending: 5 });
      const slot = (s: number): HTMLElement => sq().querySelector<HTMLElement>(`.tu-slot[data-slot="${s}"]`)!;
      check("sequencer: the playing slot has its colour, a pending slot blinks",
        slot(2).classList.contains("playing") && !slot(0).classList.contains("playing") && slot(5).classList.contains("pending") && getComputedStyle(slot(2)).backgroundColor !== getComputedStyle(slot(1)).backgroundColor && getComputedStyle(slot(5)).animationName !== "none",
        `${slot(2).className} / ${slot(5).className} ${getComputedStyle(slot(5)).animationName}`);
      // the countdown (§8): the pending slot shows the steps until it lands (? while not known), the field right of cue at the steps until
      // the next cue point; cue at is dimmed while `left` is patched; cue steps is on the face only with cue at steps
      {
        activity({ playing: 2, pending: 5, left: 7, cueLeft: 7 });
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const field = (): string => sq().querySelector<HTMLInputElement>('.w-cell.cueleft input')?.value ?? "";
        const pendingText = slot(5).textContent;
        const fieldText = field();
        // (a read-only entry field with its label above, level with cue at beside it)
        {
          const fr = sq().querySelector<HTMLElement>(".w-cell.cueleft")?.getBoundingClientRect();
          const cr = sq().querySelector<HTMLElement>('.w-cell.button[data-slot="cueat"]')?.getBoundingClientRect();
          const input = sq().querySelector<HTMLInputElement>(".w-cell.cueleft input");
          const label = sq().querySelector<HTMLElement>(".w-cell.cueleft .f-label");
          check("sequencer: the left field is a read-only field, its label above, level with cue at and as tall",
            !!fr && !!cr && !!input && input.readOnly && !!label && label.textContent === "left" && label.getBoundingClientRect().bottom <= input.getBoundingClientRect().top + 1 && Math.abs(fr.top - cr.top) < 2 && Math.abs(fr.height - cr.height) < 2 && fr.width > cr.width * 0.8,
            `field ${fr?.top},${fr?.height},${fr?.width} cue at ${cr?.top},${cr?.height},${cr?.width} ro ${input?.readOnly}`);
        }
        activity({ playing: 2, pending: 5, left: null, cueLeft: null });
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        check("sequencer: a pending slot counts down to its switch (−7, ? while not known); the field beside cue at shows the steps to the next cue point",
          pendingText === "\u22127" && fieldText === "7" && slot(5).textContent === "?" && field() === "?" && slot(2).textContent === "3", `${pendingText} ${fieldText} ${slot(5).textContent} ${field()} ${slot(2).textContent}`);
        activity({ playing: 2, pending: null });
        const before = first().view.chain();
        const at = before.modules.findIndex((x) => x.id === "sequencer");
        const knobs = addModule(before, "knobs", at);
        const kn = knobs.modules[at];
        const withLeft = setConn(knobs, "sequencer", { slot: "left" }, { module: kn.id, out: kn.outputs[0] });
        const cueAtOff = (): boolean => sq().querySelector<HTMLElement>('.w-cell.button[data-slot="cueat"]')?.classList.contains("dimmed") ?? false;
        const offBefore = cueAtOff();
        first().view.setChain(withLeft);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const offWith = cueAtOff();
        // (cue steps is in the module menu, pre div a field on the face)
        const stepsBtn = (): boolean => { const b = sq().querySelector('.w-cell.button[data-slot="cuesteps"]'); return b !== null && !b.classList.contains("w-hidden"); };
        first().view.setChain(setChoice(before, "sequencer", "cueat", 1));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const stepsOff = stepsBtn();
        const stepsOn = sq().querySelector('[data-knob="prediv"]') !== null;
        first().view.setChain(before);
        check("sequencer: cue at is dimmed while left is patched; cue steps is not on the face, pre div is", !offBefore && offWith && !stepsOff && stepsOn, `${offBefore} ${offWith} ${stepsOff} ${stepsOn} ${kn.type} ${JSON.stringify(withLeft.modules.find((x) => x.id === "sequencer")?.inputs.find((x) => x.name === "left")?.conn)}`);
      }
      // the memory buttons of a module that plays a slot of its own: a click shows the slot (follow off), a shift-click queues it, the slot menu plays, copies and
      // pastes it, load reverts to the playing slot. (The commands are watched on their way to the engine.)
      {
        const sent: (TuringCommand | NodeCommand)[] = [];
        const real = turingBridge.current!;
        turingBridge.current = { ...real, command: (t, id, cmd) => { sent.push(cmd); real.command(t, id, cmd); } };
        api.watchNodeCommands((cmd) => sent.push(cmd));
        first().view.setChain(setChoice(first().view.chain(), "sequencer", "follow", 1));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        activity();
        const follow = (): number | undefined => editor().choices?.find((x) => x.id === "follow")?.value;
        slot(3).click();
        activity();
        check("sequencer: a memory click shows the slot and turns follow off", sent.some((c) => c.op === "show" && c.slot === 3) && follow() === 0, `${JSON.stringify(sent)} follow ${follow()}`);
        sent.length = 0;
        slot(4).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
        check("sequencer: a shift-click queues the slot for the end of the pass", sent.length === 1 && sent[0].op === "queue" && sent[0].slot === 4 && sent[0].at === "loopEnd", JSON.stringify(sent));
        // with `on slot change` immediate or loop end a click shows the slot and plays it then; with ignore it only shows it (above)
        // (only with follow on; with follow off a click only takes the slot into the edit buffer)
        for (const [change, at] of [[1, "now"], [2, "loopEnd"]] as const) {
          first().view.setChain(setChoice(setChoice(first().view.chain(), "sequencer", "slotchange", change), "sequencer", "follow", 1));
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          activity();
          sent.length = 0;
          slot(2).click();
          check(`sequencer: follow on, on slot change ${change === 1 ? "immediate" : "loop end"}: a click shows the slot and plays it ${at === "now" ? "at once" : "at the loop end"}`,
            sent.some((c) => c.op === "show" && c.slot === 2) && sent.some((c) => c.op === "queue" && c.slot === 2 && c.at === at), JSON.stringify(sent));
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          activity();
          sent.length = 0;
          slot(6).click();
          check(`sequencer: follow off, on slot change ${change === 1 ? "immediate" : "loop end"}: a click only shows the slot, nothing is queued`,
            follow() === 0 && sent.some((c) => c.op === "show" && c.slot === 6) && !sent.some((c) => c.op === "queue"), `${JSON.stringify(sent)} follow ${follow()}`);
        }
        first().view.setChain(setChoice(first().view.chain(), "sequencer", "slotchange", 0));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        activity();
        sent.length = 0;
        sent.length = 0;
        const slotMenu = (s: number): string[] => {
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          const r = slot(s).getBoundingClientRect();
          slot(s).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 2, clientY: r.top + 2 }));
          return Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")).map((e) => itemLine(e).trim());
        };
        const menuItem = (label: string): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === label);
        const items = slotMenu(5);
        check("sequencer: the slot menu plays, stores into, copies and pastes the slot and ends with its scopes",
          ["play now", "cue legato", "cue restart", "store here", "copy slot", "paste slot"].every((x) => items.includes(x)) && (items.at(-1) ?? "").startsWith("Project"), items.join(" | "));
        // store here: the edit buffer into that slot
        menuItem("store here")?.click();
        check("sequencer: store here writes the edit buffer into the slot", sent.some((c) => c.op === "store" && c.slot === 5) && !document.querySelector(".popup"), JSON.stringify(sent));
        sent.length = 0;
        slotMenu(5);
        // cue legato and cue restart queue the slot for the cue point
        menuItem("cue legato")?.click();
        slotMenu(5);
        menuItem("cue restart")?.click();
        check("sequencer: cue legato and cue restart queue the slot for the cue point", sent.some((c) => c.op === "queue" && c.slot === 5 && c.at === "legato") && sent.some((c) => c.op === "queue" && c.slot === 5 && c.at === "loopEnd"), JSON.stringify(sent));
        sent.length = 0;
        slotMenu(5);
        menuItem("play now")?.click();
        check("sequencer: play now queues the slot to play at once and closes the menu", sent.some((c) => c.op === "queue" && c.slot === 5 && c.at === "now") && !document.querySelector(".popup"), JSON.stringify(sent));
        sent.length = 0;
        // the two memory buttons are revert and store of the edit buffer's slot, the playing one or another; dimmed without edits
        const memBtns = (): HTMLButtonElement[] => Array.from(sq().querySelectorAll<HTMLButtonElement>(".tu-memgroup .tu-btn"));
        const labels = (): string => memBtns().map((b) => `${b.textContent}${b.disabled ? "-" : ""}`).join(",");
        const press = (label: string): void => memBtns().find((b) => b.textContent === label)?.click();
        activity({ changed: true }, 0);
        const onPlaying = labels();
        press("revert");
        press("store");
        check("sequencer: on the playing slot the buttons are revert (the slot into the editor again) and store", onPlaying === "revert,store" && sent.length === 2 && sent[0].op === "show" && sent[0].slot === 0 && sent[1].op === "store" && sent[1].slot === 0,
          `${onPlaying} ${JSON.stringify(sent)}`);
        sent.length = 0;
        // nothing changed in the editor: revert and store are dimmed
        activity({ changed: false }, 0);
        check("sequencer: on the playing slot without changes revert and store are dimmed", labels() === "revert-,store-", labels());
        activity({ changed: true }, 2);
        const onOther = labels();
        const fits = memBtns().every((b) => b.scrollWidth <= b.clientWidth + 1);
        press("revert");
        press("store");
        check("sequencer: on another slot the buttons are revert and store of that slot too (the label fits)", onOther === "revert,store" && fits && sent.length === 2 && sent[0].op === "show" && sent[0].slot === 2 && sent[1].op === "store" && sent[1].slot === 2,
          `${onOther} fits ${fits} ${JSON.stringify(sent)}`);
        sent.length = 0;
        // a click on another slot with edits not stored: a popup asks store, discard or cancel first
        const popupItems = (): string[] => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => itemLine(e).trim());
        slot(4).click();
        const asked = popupItems();
        const shownEarly = sent.some((c) => c.op === "show");
        menuItem("cancel")?.click();
        const cancelled = !sent.some((c) => c.op === "show" || c.op === "store") && !document.querySelector(".popup");
        slot(4).click();
        menuItem("store")?.click();
        const stored = sent.findIndex((c) => c.op === "store" && c.slot === 2) >= 0 && sent.findIndex((c) => c.op === "store" && c.slot === 2) < sent.findIndex((c) => c.op === "show" && c.slot === 4);
        sent.length = 0;
        slot(4).click();
        menuItem("discard")?.click();
        const discarded = !sent.some((c) => c.op === "store") && sent.some((c) => c.op === "show" && c.slot === 4);
        check("sequencer: a click on another slot with edits not stored asks store, discard or cancel first", asked.join(",") === "store,discard,cancel" && !shownEarly && cancelled && stored && discarded,
          `${asked.join(",")} early ${shownEarly} cancel ${cancelled} store ${stored} discard ${discarded}`);
        // cancel loads nothing and leaves follow as it was
        first().view.setChain(setChoice(first().view.chain(), "sequencer", "follow", 1));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        activity({ changed: true }, 0);
        slot(4).click();
        menuItem("cancel")?.click();
        check("sequencer: cancel in the popup leaves follow on", follow() === 1, `follow ${follow()}`);
        first().view.setChain(setChoice(first().view.chain(), "sequencer", "follow", 0));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        activity();
        sent.length = 0;
        slotMenu(2);
        menuItem("copy slot")?.click();
        slotMenu(6);
        const paste = menuItem("paste slot");
        const enabled = !!paste && !paste.classList.contains("disabled");
        paste?.click();
        check("sequencer: copy slot and paste slot send the slot's lanes into the other slot", enabled && sent.filter((c) => c.op === "slotLane" && c.slot === 6).length === 3, `${enabled} ${JSON.stringify(sent.map((c) => c.op))}`);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        turingBridge.current = real;
        api.watchNodeCommands(null);
      }
      // the switches and goto (§4): follow, freeze and edit|goto are buttons; in goto mode a click on a step sends the target instead of editing, a click on the
      // waiting target takes it back; the step cursor is drawn only while the editor shows the playing slot
      {
        const button = (id: string): HTMLElement | null => sq().querySelector<HTMLElement>(`[data-choice="${id}"], .w-cell.button[data-slot="${id}"]`);
        check("sequencer: follow and freeze are buttons; no mode button (goto is in the step menu)", !!button("follow") && !!button("freeze") && !button("mode"), ["follow", "freeze", "mode"].map((id) => String(!!button(id))).join(" "));
        const sent: (TuringCommand | NodeCommand)[] = [];
        const real = turingBridge.current!;
        turingBridge.current = { ...real, command: (t, id, cmd) => { sent.push(cmd); real.command(t, id, cmd); } };
        api.watchNodeCommands((cmd) => sent.push(cmd));
        activity();
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        // the step menu: goto now and goto cue; on the waiting step goto back; a click on a step edits as always
        const stepMenu = (step: number): string[] => {
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          const cv = area(0, "loop")!;
          const r = cv.getBoundingClientRect();
          cv.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width * (step + 0.5) / 6, clientY: r.top + r.height * 0.5 }));
          return Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => itemLine(e).trim());
        };
        const stepItem = (label: string): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === label);
        const items = stepMenu(2);
        stepItem("goto cue")?.click();
        check("sequencer: the step menu has goto now and goto cue; goto cue sends the step to land at the cue point",
          items.includes("goto now") && items.includes("goto cue") && !items.includes("goto back") && sent.some((c) => c.op === "goto" && c.pos === 2 && c.at === "cue"), `${items.join(" | ")} ${JSON.stringify(sent)}`);
        sent.length = 0;
        activity({ goto: 2, gotoLeft: 3 });
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const back = stepMenu(2);
        stepItem("goto back")?.click();
        check("sequencer: on the waiting step the menu has goto back, which takes it back", back.includes("goto back") && !back.includes("goto now") && sent.some((c) => c.op === "goto" && c.pos === null), `${back.join(" | ")} ${JSON.stringify(sent)}`);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        turingBridge.current = real;
        api.watchNodeCommands(null);
        activity();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
        const head = (): number[] => {
          const cv = area(0, "loop")!;
          return Array.from(cv.getContext("2d")!.getImageData(Math.floor(cv.width * 0.5 / 6), Math.floor(cv.height * 0.9), 1, 1).data);
        };
        activity({ pos: 0, playing: 0 });
        const shown = head().join(",");
        activity({ pos: 0, playing: 1 });
        const other = head().join(",");
        check("sequencer: the step cursor only while the editor shows the playing slot", shown !== other, `${shown} / ${other}`);
      }
      // write through off (the default): a step of the playing slot that differs from the stored slot is red, the others green; after a store (the slot equals the editor) none is red
      const pixel = (step: number): number[] => {
        const cv = area(0, "loop")!;
        return Array.from(cv.getContext("2d")!.getImageData(Math.floor(cv.width * (step + 0.5) / 6), Math.floor(cv.height * 0.9), 1, 1).data);
      };
      // (the canvases get their size in the next frame; then each activity is painted at once, read before the engine sends its own view)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      activity({ stored: [[12000, 3000, 12000, 12000, 12000, 12000], lanes2[1]] });
      const red = (p: number[]): boolean => p[0] > 200 && p[1] < 120;
      const before = `${pixel(0)} ${pixel(1)}`;
      const differs = red(pixel(1)) && !red(pixel(0));
      activity({ stored: lanes2.map((s) => s.slice()) });
      check("sequencer: write through off marks changed steps red, store clears them", differs && !red(pixel(1)), `before ${before} after ${pixel(0)} ${pixel(1)}`);
      // clear (and the other edits of the loops) never touch the lead and tail cells
      first().view.setChain(setEdgeCell(first().view.chain(), "sequencer", 0, "tail", 1, 4321, 0));
      turingBridge.current?.command(saved.track, "sequencer", { op: "clear" });
      check("sequencer: clear leaves the tail cells", edgesOf(editor(), 0)[0].tail[1] === 4321, String(edgesOf(editor(), 0)[0].tail[1]));
      first().view.setChain(saved);
    }

    // --- drum hits: a click on a step's hit button: no hit -> fixed at 100 -> random; a double click: no hit; a drag above it draws the velocity ---
    {
      // (frames, but never longer than a timer: the headless page may draw no frame for a while)
      const frames = (n: number): Promise<void> => new Promise((done) => {
        let left = n;
        const next = (): void => { if (--left <= 0) done(); else requestAnimationFrame(next); };
        requestAnimationFrame(next);
        setTimeout(done, 50 * n);
      });
      const saved = first().view.chain();
      let chain = addModule(addModule({ ...emptyChain(), track: saved.track }, "knobs", 0), "sequencer", 1);
      chain = setEdgeLength(setTuringTable(setKnob(chain, "sequencer", "length", 4), "sequencer", "fmt", 0, DRUM_HITS_FORMAT), "sequencer", 0, "tail", 2);
      first().view.setChain(chain);
      await new Promise((r) => setTimeout(r, 50));
      turingBridge.current?.command(saved.track, "sequencer", { op: "tape", lane: 0, steps: [0, 0, 0, 0] });
      await new Promise((r) => setTimeout(r, 50));
      const steps = (): number[] => tapesOf(api.project().strips[0])?.sequencer?.lanes[0]?.slice(0, 4) ?? [];
      const cv = (): HTMLCanvasElement => card("Sequencer").querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] canvas.tu-loop')!;
      const press = (step: number, y: number): void => {
        const r = cv().getBoundingClientRect();
        const at = { clientX: r.left + r.width * (step + 0.5) / 4, clientY: r.top + r.height * y, button: 0, pointerType: "mouse", pointerId: 72, bubbles: true };
        cv().dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 }));
        cv().dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
      };
      // (the engine has the edit, and the page has drawn the view that has it: a second press reads the step as the page shows it)
      const settle = async (): Promise<void> => {
        await new Promise((r) => setTimeout(r, 120));
        await frames(2);
      };
      // (what the page shows for a step: its tooltip, from the view the page holds; a press reads the step from there)
      const shows = async (step: number, text: string): Promise<boolean> => {
        for (let k = 0; k < 20; k++) {
          const r = cv().getBoundingClientRect();
          cv().dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + r.width * (step + 0.5) / 4, clientY: r.top + r.height * 0.5, pointerType: "mouse", pointerId: 72, bubbles: true }));
          if ((document.querySelector(".tu-tip")?.textContent ?? "").includes(text)) return true;
          await settle();
        }
        return false;
      };
      forgetTap();
      press(0, 0.98);
      await settle();
      const a = hitOf(steps()[0] ?? 0);
      await shows(0, "fixed");
      forgetTap();
      press(0, 0.98);
      await settle();
      const b = hitOf(steps()[0] ?? 0);
      forgetTap();
      press(1, 0.98);
      press(1, 0.98);
      await settle();
      const c = steps()[1];
      forgetTap();
      press(2, 0.05);
      await settle();
      const d = hitOf(steps()[2] ?? 0);
      check("drum hits: a click on the hit button gives a fixed hit at 100, another makes it random, a double click no hit, a press high in the step a loud fixed hit",
        a.kind === "fixed" && Math.abs(a.vel - 100) <= 1 && b.kind === "random" && b.vel === a.vel && c === 0 && d.kind === "fixed" && d.vel > 110,
        `${JSON.stringify(a)} ${JSON.stringify(b)} ${c} ${JSON.stringify(d)}`);
      // a step changed to no hit has no bar to be red: its button is red; an unchanged step without a hit stays grey
      await frames(2);
      first().view.setActivity("sequencer", { rev: 9101, vrev: 9101, rec: false, lanes: [{ steps: [0, 0, 0, 0], length: 4, head: -1 }, { steps: [0, 0, 0, 0], length: 4, head: -1 }], filled: [], active: 0, selected: 0,
        node: { tapes: [], pos: 0, len: 4, lo: 0, hi: 3, playing: 0, pending: null, stored: [[114 * 128, 0, 0, 0], [0, 0, 0, 0]], at: [0, 0] } });
      const px = (step: number): number[] => Array.from(cv().getContext("2d")!.getImageData(Math.floor(cv().width * (step + 0.5) / 4), cv().height - 2, 1, 1).data);
      const isRed = (p: number[]): boolean => p[0] > 200 && p[1] < 120 && p[2] < 120;
      check("drum hits: a step changed to no hit has a red button, an unchanged one without a hit not", isRed(px(0)) && !isRed(px(1)), `${px(0)} / ${px(1)}`);
      // the tooltip says what a press there gives (as on any lane): on the hit button what a click makes of the step, above it the step's kind with the velocity of that height
      const tipOver = (step: number, y: number): string => {
        const r = cv().getBoundingClientRect();
        cv().dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + r.width * (step + 0.5) / 4, clientY: r.top + r.height * y, pointerType: "mouse", pointerId: 72, bubbles: true }));
        return (document.querySelector(".tu-tip")?.textContent ?? "").split("\n")[0];
      };
      const onButton = tipOver(1, 0.98);
      const low = tipOver(1, 0.7);
      check("drum hits: the tooltip on a step without a hit says what a press gives, a fixed hit at 100 (101 after rounding) on the button, a quiet fixed hit low above it",
        onButton === `${hitOf(hitValue("fixed", 100)).vel} fixed` && /^\d+ fixed$/.test(low) && Number(low.split(" ")[0]) < 60, `${onButton} / ${low}`);
      // the selection edit on drum hits: set all (or a held A) gives the selected steps, or the whole lane, the hit and the velocity of the pressed step; a rubber band (or a
      // held 1–8) bends the velocities of the hits near it, steps without a hit stay without
      {
        const holdKey = async (code: string, f: () => void): Promise<void> => {
          window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
          f();
          window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
          await settle();
        };
        // (the engine's tape and the view the page edits from, at once: the headless page may draw the engine's view late)
        let rev = 9200;
        const tape = async (values: number[]): Promise<void> => {
          turingBridge.current?.command(saved.track, "sequencer", { op: "tape", lane: 0, steps: values });
          await settle();
          rev++;
          first().view.setActivity("sequencer", { rev, vrev: rev, rec: false, lanes: [{ steps: values.slice(), length: 4, head: -1 }, { steps: [0, 0, 0, 0], length: 4, head: -1 }], filled: [], active: 0, selected: 0,
            node: { tapes: [], pos: 0, len: 4, lo: 0, hi: 3, playing: 0, pending: null, stored: null, at: [0, 0] } });
        };
        const kinds = (): string => steps().map((v) => { const h = hitOf(v); return h.kind === "none" ? "-" : `${h.kind[0]}${h.vel}`; }).join(" ");
        const f100 = `f${hitOf(hitValue("fixed", 100)).vel}`;
        await tape([0, 0, 0, 0]);
        forgetTap();
        await holdKey("KeyA", () => press(2, 0.98));
        check("drum hits: a held A on a hit button gives every step of the lane the hit", kinds() === [f100, f100, f100, f100].join(" "), kinds());
        const fifty = hitValue("fixed", 50);
        await tape([0, fifty, 0, fifty]);
        forgetTap();
        await holdKey("KeyA", () => press(1, 0.05));
        check("drum hits: a held A on a velocity gives every step that velocity, a step without a hit a fixed hit", /^f1[12]\d f1[12]\d f1[12]\d f1[12]\d$/.test(kinds()) && new Set(steps()).size === 1, kinds());
        await tape([fifty, fifty, 0, fifty]);
        forgetTap();
        await holdKey("Digit1", () => press(1, 0.05));
        const vel = (k: number): number => hitOf(steps()[k] ?? 0).vel;
        check("drum hits: a held 1 bends the neighbours' velocities half way, a step without a hit stays without, the rest as it was",
          vel(1) > 110 && Math.abs(vel(0) - (50 + vel(1)) / 2) <= 2 && steps()[2] === 0 && vel(3) === 50, kinds());
        // the lane's own mode set all, on a selection of steps 0 and 1
        first().view.setChain(setTuringTable(first().view.chain(), "sequencer", "selectionEdit", 0, 1));
        await settle();
        const selBtn = (): HTMLButtonElement => card("Sequencer").querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn')!;
        selBtn().click();
        {
          const r = cv().getBoundingClientRect();
          const pt = (step: number, buttons: number) => ({ clientX: r.left + r.width * (step + 0.5) / 4, clientY: r.top + r.height * 0.5, button: 0, buttons, pointerType: "mouse", pointerId: 74, bubbles: true });
          cv().dispatchEvent(new PointerEvent("pointerdown", pt(0, 1)));
          cv().dispatchEvent(new PointerEvent("pointermove", pt(1, 1)));
          cv().dispatchEvent(new PointerEvent("pointerup", pt(1, 0)));
        }
        selBtn().click();
        await tape([0, 0, 0, 0]);
        forgetTap();
        press(0, 0.98);
        await settle();
        check("drum hits: set all on a selection gives its steps the hit, the others not", kinds() === `${f100} ${f100} - -`, kinds());
        card("Sequencer").querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
        first().view.setChain(setTuringTable(first().view.chain(), "sequencer", "selectionEdit", 0, 0));
        await settle();
      }
      // the tail cells as the steps: the button gives a fixed hit at 100, a press high in a cell a loud hit; nothing scaled as drum velocity
      {
        const tcv = (): HTMLCanvasElement => card("Sequencer").querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] canvas.tu-tail')!;
        const tpress = (cell: number, y: number): void => {
          const r = tcv().getBoundingClientRect();
          const at = { clientX: r.left + r.width * (cell + 0.5) / 2, clientY: r.top + r.height * y, button: 0, pointerType: "mouse", pointerId: 73, bubbles: true };
          tcv().dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 }));
          document.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
        };
        const cell = (k: number): number => editorEdges(first().view.chain().modules.find((x) => x.id === "sequencer")!, 0)[0].tail[k];
        forgetTap();
        tpress(0, 0.98);
        forgetTap();
        tpress(1, 0.05);
        await settle();
        const t0 = hitOf(cell(0)), t1 = hitOf(cell(1));
        check("drum hits: a tail cell's button gives a fixed hit at 100, a press high in a cell a loud fixed hit",
          t0.kind === "fixed" && Math.abs(t0.vel - 100) <= 1 && t1.kind === "fixed" && t1.vel > 110, `${cell(0)} ${cell(1)} ${JSON.stringify(t0)} ${JSON.stringify(t1)}`);
        // the edits are in the edit buffer: the slot keeps its cells, store is offered and writes them in
        const kept = (k: number): number => edgesOf(first().view.chain().modules.find((x) => x.id === "sequencer")!, 0)[0].tail[k];
        const storeBtn = (): HTMLButtonElement | undefined => Array.from(card("Sequencer").querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "store");
        let offered = false;
        for (let f = 0; f < 30 && !offered; f++) {
          await frames(1);
          offered = storeBtn()?.disabled === false;
        }
        const before = `${kept(0)} ${kept(1)}`;
        storeBtn()?.click();
        await settle();
        check("drum hits: a tail edit stays out of the slot until store, which is offered and writes it", before === `${EMPTY} ${EMPTY}` && offered && kept(0) === cell(0) && kept(1) === cell(1),
          `before ${before} offered ${offered} after ${kept(0)} ${kept(1)}`);
        // a step cursor on the lead or tail cell that plays, while the editor shows the slot whose cells they are
        const top = (): number => Array.from(tcv().getContext("2d")!.getImageData(Math.floor(tcv().width * 0.25), 1, 1, 1).data)[0];
        const withAt = (edgeAt: unknown): void => first().view.setActivity("sequencer", { rev: 9102, vrev: 9102, rec: false, lanes: [{ steps: [0, 0, 0, 0], length: 4, head: -1 }, { steps: [0, 0, 0, 0], length: 4, head: -1 }], filled: [], active: 0, selected: 0,
          node: { tapes: [], pos: 0, len: 4, lo: 0, hi: 3, playing: 0, pending: null, stored: null, at: [0, 0], edgeAt } as never });
        withAt([null, null]);
        await frames(2);
        const off = top();
        withAt([{ edge: "tail", slot: 0, k: 0 }, null]);
        await frames(2);
        const on = top();
        withAt([{ edge: "tail", slot: 1, k: 0 }, null]);
        await frames(2);
        const other = top();
        check("sequencer: a step cursor on the tail cell that plays, not when the cells are another slot's", on > off + 40 && Math.abs(other - off) < 10, `off ${off} on ${on} other slot ${other}`);
      }
      first().view.setChain(saved);
    }

    // --- condition lanes on the Sequencer's page: show as, the dots and characters, the step menu, a drag, pre dimmed, what is not offered ---
    {
      const saved = first().view.chain();
      const C = (kind: number, length = 1, passes = 0): number => encodeCondition({ kind, length, passes });
      const SEL = C(1, 4, 0b0001), FILL = C(2), PRE = C(4), FIRST = C(6);
      let chain = addModule(addModule({ ...emptyChain(), track: saved.track }, "knobs", 0), "sequencer", 1);
      chain = setTuringTable(setKnob(chain, "sequencer", "length", 4), "sequencer", "fmt", 0, CONDITION_FORMAT);
      first().view.setChain(chain);
      const tape = (steps: number[]): void => { turingBridge.current?.command(saved.track, "sequencer", { op: "tape", lane: 0, steps }); };
      const steps = (): number[] => tapesOf(api.project().strips[0])?.sequencer?.lanes[0]?.slice(0, 4) ?? [];
      const sq = (): HTMLElement => card("Sequencer");
      const loop = (): HTMLCanvasElement => sq().querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] canvas.tu-loop')!;
      let rev = 5000;
      const activity = (lane0: number[], node: Record<string, unknown> = {}): void => first().view.setActivity("sequencer", {
        rev: ++rev, vrev: rev, rec: false, lanes: [{ steps: lane0.slice(), length: 4, head: -1 }, { steps: [0, 0, 0, 0], length: 4, head: -1 }], filled: [], active: 0, selected: 0,
        // (each lane reads the step at the head: all lanes follow the main loop)
        node: { tapes: [], pos: 0, len: 4, lo: 0, hi: 3, playing: 0, pending: null, stored: null, ...node, at: [node.pos ?? 0, node.pos ?? 0] },
      });
      // (timers, not frames: after an undo by the keyboard the headless page may draw no frame for a while; the canvases take their size when they are drawn)
      const show = async (lane0: number[]): Promise<void> => {
        // (a press of an earlier check must not make a double click with the next one)
        forgetTap();
        tape(lane0);
        await new Promise((r) => setTimeout(r, 50));
        activity(lane0);
      };
      const at = (cv: HTMLCanvasElement, step: number, y: number, columns = 4) => {
        const r = cv.getBoundingClientRect();
        return { clientX: r.left + r.width * (step + 0.5) / columns, clientY: r.top + r.height * y };
      };
      // (always the canvas on the page: a Row Select or a cleared selection draws the page again)
      const poke = (_cv: HTMLCanvasElement, kind: string, step: number, y: number, buttons: number): void => {
        const cv = loop();
        cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 71, ...at(cv, step, y) }));
      };
      const closeMenu = (): void => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      const rclick = (el: HTMLElement, x: number, y: number): void => { el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y })); };
      const menuLines = (): string[] => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem, .popup .pchoice")).map((e) => e.querySelector(".plabel")?.textContent?.trim() ?? itemLine(e));
      const pick = (label: string, option: number): void => {
        const sel = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).find((e) => e.querySelector(".plabel")?.textContent?.trim() === label)?.querySelector("select");
        if (!sel) return;
        sel.value = String(option);
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const alphaMax = (step: number): number => {
        const cv = loop();
        const w = Math.floor(cv.width / 4);
        const data = cv.getContext("2d")!.getImageData(step * w, 0, w, cv.height).data;
        let best = 0;
        for (let k = 3; k < data.length; k += 4) best = Math.max(best, data[k]);
        return best;
      };

      // show as: condition on the Sequencer, not on a Sequence
      {
        const optionsOf = (hd: HTMLElement): string[] => {
          const r = hd.getBoundingClientRect();
          rclick(hd, r.left + 2, r.top + 2);
          const field = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).find((e) => e.querySelector(".plabel")?.textContent?.trim() === "show as");
          const options = Array.from(field?.querySelectorAll("option") ?? []).map((o) => o.textContent?.trim() ?? "");
          closeMenu();
          return options;
        };
        const onSequencer = optionsOf(sq().querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!);
        first().view.setChain(addModule({ ...emptyChain(), track: saved.track }, "sequence", 0));
        const onSequence = optionsOf(card("Sequence").querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!);
        first().view.setChain(chain);
        check("condition lane: show as offers condition on the Sequencer only", onSequencer.some((o) => o.endsWith("condition")) && !onSequence.some((o) => o.endsWith("condition")), `${onSequencer.join(",")} / ${onSequence.join(",")}`);
      }
      await new Promise((r) => setTimeout(r, 20));

      // the step cursor on a condition lane (a faint column), and each step's last decision: bright when it was true, normal when false; on a step select only
      // the dot that made it true is bright
      {
        const pixel = (step: number, y: number): number => {
          const cv = loop();
          return cv.getContext("2d")!.getImageData(Math.round(cv.width * (step + 0.5) / 4), Math.round(cv.height * y), 1, 1).data[3];
        };
        await show([FILL, FILL, 0, 0]);
        // (read at once: the page paints a view as it comes, and the engine's own view of the stopped Sequencer, its head on 1, may come after a wait)
        activity([FILL, FILL, 0, 0], { pos: 2, decided: [[1, 0, -1, -1], null] });
        const truthy = alphaMax(0), falsy = alphaMax(1), cursor = pixel(2, 0.5), none = pixel(3, 0.5);
        check("condition lane: the step cursor is drawn; a step whose last decision was true is brighter than one that was false", truthy > falsy + 60 && cursor > none + 30, `true ${truthy} false ${falsy} cursor ${cursor} none ${none}`);
        // every lane has the cursor column, a value lane too (lane 2 here, its steps 0: only the column is drawn)
        {
          const valueLoop = sq().querySelector<HTMLCanvasElement>('.tu-lane[data-lane="1"] canvas.tu-loop')!;
          const vpix = (step: number): number => valueLoop.getContext("2d")!.getImageData(Math.round(valueLoop.width * (step + 0.5) / 4), Math.round(valueLoop.height * 0.3), 1, 1).data[3];
          check("a value lane has the step cursor too: a column on the step under the head", vpix(2) > vpix(3) + 30, `cursor ${vpix(2)} other ${vpix(3)}`);
        }
        // the condition under the cursor is drawn at full strength, as a value lane lights its bar there (here a fill whose last decision was false)
        activity([FILL, FILL, 0, 0], { pos: 1, decided: [[1, 0, -1, -1], null] });
        const atCursor = alphaMax(1), wasTrue = alphaMax(0);
        check("condition lane: the condition under the cursor is drawn at full strength", atCursor > 240 && atCursor >= wasTrue - 10, `cursor ${atCursor} true ${wasTrue}`);
        const BOTH = C(1, 2, 0b11);
        await show([BOTH, 0, 0, 0]);
        activity([BOTH, 0, 0, 0], { pos: 3, decided: [[2, -1, -1, -1], null] });
        // (read at once: during a wait the page's real engine may draw its own view over this one, as the cursor check above)
        const upper = pixel(0, 0.25), lower = pixel(0, 0.75);
        check("condition lane: on a step select only the dot that made it true is bright", upper > lower + 60, `dot 2 ${upper} dot 1 ${lower}`);
      }

      // a step select: its dots (pass 1 at the bottom bigger and brighter); a click on the third dot plays pass 3 too, one undo step
      await show([SEL, 0, 0, 0]);
      {
        const cv = loop();
        const px = (y: number): number => cv.getContext("2d")!.getImageData(Math.floor(cv.width / 8), Math.floor(cv.height * y), 1, 1).data[3];
        const drawn = px(1 - 0.5 / 4) > px(1 - 2.5 / 4) && px(1 - 2.5 / 4) > 0;
        api.flushHistory();
        poke(cv, "pointerdown", 0, 1 - 2.5 / 4, 1);
        poke(cv, "pointerup", 0, 1 - 2.5 / 4, 0);
        api.flushHistory();
        const toggled = decodeCondition(steps()[0] ?? 0).passes;
        press("z", { ctrlKey: true });
        check("condition lane: step select draws its dots, a click on a dot toggles the pass (one undo step)", drawn && toggled === 0b0101 && decodeCondition(steps()[0] ?? 0).passes === 0b0001,
          `drawn ${drawn} ${px(1 - 0.5 / 4)}/${px(1 - 2.5 / 4)} toggled ${toggled.toString(2)} undone ${decodeCondition(steps()[0] ?? 0).passes.toString(2)}`);
      }

      // two quick clicks on two dots of one step toggle both passes: no double click (review I-2)
      await show([SEL, 0, 0, 0]);
      {
        const cv = loop();
        for (const y of [1 - 1.5 / 4, 1 - 2.5 / 4]) {
          poke(cv, "pointerdown", 0, y, 1);
          poke(cv, "pointerup", 0, y, 0);
        }
        const passes = decodeCondition(steps()[0] ?? 0);
        check("condition lane: quick clicks on two dots toggle both passes (review I-2)", passes.kind === 1 && passes.passes === 0b0111, JSON.stringify(passes));
      }

      // the step menu: kind, then for a step select its length and passes; with a selection all its steps
      await show([0, 0, 0, 0]);
      {
        const cv = loop();
        const p = at(cv, 1, 0.5);
        rclick(cv, p.clientX, p.clientY);
        pick("condition", 2);
        closeMenu();
        const one = steps()[1];
        // a selection of steps 2 and 3 (Row Select), then the menu of step 2
        sq().querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn')!.click();
        poke(cv, "pointerdown", 2, 0.5, 1);
        poke(cv, "pointermove", 3, 0.5, 1);
        poke(cv, "pointerup", 3, 0.5, 0);
        sq().querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn')!.click();
        const q = at(loop(), 2, 0.5);
        rclick(loop(), q.clientX, q.clientY);
        pick("condition", 1);
        closeMenu();
        const both = steps().slice(2, 4);
        activity(steps());
        rclick(loop(), q.clientX, q.clientY);
        const lines = menuLines();
        pick("length", 7);
        closeMenu();
        activity(steps());
        rclick(loop(), q.clientX, q.clientY);
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => e.querySelector(".plabel")?.textContent?.trim() === "pass 8")?.click();
        closeMenu();
        const last = steps().slice(2, 4).map((v) => decodeCondition(v));
        sq().querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
        check("condition lane: the step menu sets kind, length and passes; with a selection all selected steps",
          one === FILL && both.every((v) => decodeCondition(v).kind === 1) && lines.includes("length") && lines.includes("pass 2") && last.every((c) => c.length === 8 && c.passes === 0b10000001),
          `${one} ${both.join(",")} [${lines.join(" | ")}] ${JSON.stringify(last)}`);
      }

      // a drag paints the condition of the step it starts on, one undo step
      await show([FILL, 0, 0, 0]);
      {
        const cv = loop();
        api.flushHistory();
        poke(cv, "pointerdown", 0, 0.5, 1);
        poke(cv, "pointermove", 1, 0.5, 1);
        poke(cv, "pointermove", 2, 0.5, 1);
        poke(cv, "pointerup", 2, 0.5, 0);
        api.flushHistory();
        const painted = steps().slice(0, 3);
        press("z", { ctrlKey: true });
        check("condition lane: a drag paints the first step's condition (one undo step)", painted.every((v) => v === FILL) && steps()[1] === 0 && steps()[2] === 0, `${painted.join(",")} → ${steps().join(",")}`);
      }

      // a click on a condition step (not a step select) opens the choice of the condition at once; one picked is set
      await show([PRE, 0, 0, 0]);
      {
        const cv = loop();
        poke(cv, "pointerdown", 0, 0.5, 1);
        poke(cv, "pointerup", 0, 0.5, 0);
        const early = document.querySelector(".popup") !== null;
        // (it opens once no second click has come)
        await new Promise((r) => setTimeout(r, 500));
        const lines = menuLines();
        // (it opens where the click was, not beside the lane)
        // (to the right of the pointer, or to its left when there is no room)
        const clickX = at(loop(), 0, 0.5).clientX;
        const pr = document.querySelector(".popup")?.getBoundingClientRect();
        check("condition lane: the choice of a click opens at the click, not beside the lane", !!pr && (Math.abs(pr.left - clickX) < 3 || Math.abs(pr.right - clickX) < 3), `popup ${pr?.left}..${pr?.right} click ${clickX}`);
        const plain = (e: HTMLElement): string => (e.querySelector(".plabel")?.textContent ?? itemLine(e)).replace(/^✓/, "").trim();
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => plain(e) === "first")?.click();
        closeMenu();
        check("condition lane: a click on a condition step opens the conditions (after the time of a double click); one picked is set", !early && lines.includes("fill") && lines.includes("pre") && steps()[0] === FIRST, `${early} ${lines.join(" | ")} → ${steps()[0]}`);
      }

      // the loop markers: the triangle of `to` at the right end of the loop, dragged two steps left: to is 2; a press on a step below it still draws
      await show([0, 0, 0, 0]);
      {
        const cv = loop();
        const r = cv.getBoundingClientRect();
        const fire = (kind: string, x: number, buttons: number): void => void cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 72, clientX: x, clientY: r.top + 2 }));
        // (the triangles had grown and the place to grab them shrunk) a press 9 px beside the line, a third down the lane, still grabs it
        cv.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 0, pointerType: "mouse", pointerId: 72, clientX: r.right - 9, clientY: r.top + r.height * 0.35 }));
        const reach = cv.style.cursor;
        const dpr = cv.width / r.width;
        const pixel = (left: number): number => cv.getContext("2d")!.getImageData(Math.round(cv.width - left * dpr), Math.round(dpr), 1, 1).data[0];
        // (4..8 px was barely visible: the Head's triangle, 12 % of the lane; a quarter of a step on each side of the line grabs, the middle half of every
        // step edits)
        const tri = Math.max(3, Math.round(r.height * 0.12));
        const stepW = r.width / 4;
        const cursorAt = (left: number): string => {
          cv.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 0, pointerType: "mouse", pointerId: 72, clientX: r.right - left, clientY: r.top + r.height * 0.35 }));
          return cv.style.cursor;
        };
        const quarter = cursorAt(stepW * 0.2), middle = cursorAt(stepW * 0.3);
        check("a Sequencer's loop marker: grabbed within a quarter of a step beside its line, not in the step's middle half; the triangle is the Head's (12 % of the lane)",
          reach === "ew-resize" && quarter === "ew-resize" && middle !== "ew-resize" && pixel(tri * 0.5) > 200 && pixel(tri + 3) < 200,
          `${reach} ${quarter} ${middle} ${pixel(tri * 0.5)} ${pixel(tri + 3)} lane ${r.width}x${r.height}`);
        cv.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 0, pointerType: "mouse", pointerId: 72, clientX: r.right - 1, clientY: r.top + 2 }));
        const cursor = cv.style.cursor;
        fire("pointerdown", r.right - 1, 1);
        fire("pointermove", r.right - 1 - r.width / 2, 1);
        fire("pointerup", r.right - 1 - r.width / 2, 0);
        const to = first().view.chain().modules.find((x) => x.id === "sequencer")?.knobs.find((k) => k.id === "to")?.value;
        check("a Sequencer's loop marker: over its triangle the cursor says drag; a drag of to two steps left sets to 2", cursor === "ew-resize" && to === 2, `${cursor} ${to}`);
        first().view.setChain(chain);
        await show([0, 0, 0, 0]);
      }
      // a lane loop: its markers in the lane's colour; a drag of its `to` two steps left sets the lane's loop steps to 1 2 (the main loop's `to` stays)
      // (a lane loop needs a length of its own: a main lane plays the main loop)
      const mainLen = chain.modules.find((x) => x.id === "sequencer")?.knobs.find((k) => k.id === "length")?.value ?? 16;
      first().view.setChain(setTuringTable(setTuringTable(setTuringTable(chain, "sequencer", "length", 0, mainLen), "sequencer", "freeloop", 0, 1), "sequencer", "hue", 0, 0));
      await show([0, 0, 0, 0]);
      {
        const cv = loop();
        const r = cv.getBoundingClientRect();
        const fire = (kind: string, x: number, buttons: number): void => void cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 73, clientX: x, clientY: r.top + 2 }));
        const dpr = cv.width / r.width;
        const tri = Math.max(3, Math.round(r.height * 0.12));
        const rgb = Array.from(cv.getContext("2d")!.getImageData(Math.round(cv.width - tri * 0.5 * dpr), Math.round(dpr), 1, 1).data.slice(0, 3));
        fire("pointerdown", r.right - 1, 1);
        fire("pointermove", r.right - 1 - r.width / 2, 1);
        fire("pointerup", r.right - 1 - r.width / 2, 0);
        const mod = first().view.chain().modules.find((x) => x.id === "sequencer");
        const steps = [mod?.tables?.loopfrom?.[0], mod?.tables?.loopto?.[0]];
        check("a Sequencer's lane loop: its markers in the lane's colour; a drag of its to two steps left sets its loop steps to 1 2, not the main loop's to",
          Math.min(...rgb) < 200 && steps[0] === 1 && steps[1] === 2 && mod?.knobs.find((k) => k.id === "to")?.value !== 2, `rgb ${rgb.join(",")} steps ${steps.join(" ")} to ${mod?.knobs.find((k) => k.id === "to")?.value}`);
        first().view.setChain(chain);
        await show([0, 0, 0, 0]);
      }

      // slot settings: markers not as the playing slot keeps them are red (the slot's `to` 2 against the editor's whole loop), as kept they are white again
      await show([0, 0, 0, 0]);
      {
        const cv = loop();
        const r = cv.getBoundingClientRect();
        const dpr = cv.width / r.width;
        const tri = Math.max(3, Math.round(r.height * 0.12));
        const pixel = (): number[] => Array.from(cv.getContext("2d")!.getImageData(Math.round(cv.width - tri * 0.5 * dpr), Math.round(dpr), 1, 1).data.slice(0, 3));
        const kept = settingsOf(first().view.chain().modules.find((x) => x.id === "sequencer")!);
        activity([0, 0, 0, 0], { stored: [[0, 0, 0, 0], [0, 0, 0, 0]], storedSettings: { ...kept, to: 2 } });
        const differs = pixel();
        activity([0, 0, 0, 0], { stored: [[0, 0, 0, 0], [0, 0, 0, 0]], storedSettings: kept });
        const same = pixel();
        check("a Sequencer's slot settings: loop markers not as the playing slot keeps them are red, as kept white",
          differs[0] > 200 && differs[1] < 120 && Math.min(...same) > 200, `differs ${differs.join(",")} same ${same.join(",")}`);
      }

      // the line inside a step: with div 4 (as the engine says it plays: a cable may make it) and the head half way through step 1 a white line runs through the middle
      // of that step
      await show([0, 0, 0, 0]);
      {
        // (the second lane: an ordinary one; the first is a condition lane with marks of its own)
        const lane2 = (): HTMLCanvasElement => sq().querySelector<HTMLCanvasElement>('.tu-lane[data-lane="1"] canvas.tu-loop')!;
        const px = (step: number): number[] => {
          const cv = lane2();
          const r = cv.getBoundingClientRect();
          const dpr = cv.width / r.width;
          return Array.from(cv.getContext("2d")!.getImageData(Math.round((step * r.width / 4) * dpr), Math.round(r.height * 0.4 * dpr), 1, 1).data.slice(0, 4));
        };
        // (with its cover: the step cursor behind is white too, but faint)
        const white = (p: number[]): boolean => Math.min(...p.slice(0, 3)) > 200 && p[3] > 200;
        activity([0, 0, 0, 0], { phase: 0.5, div: 4 });
        const a = [px(0.5), px(0.75)];
        activity([0, 0, 0, 0], { phase: 0.75, div: 4 });
        const b = [px(0.5), px(0.75)];
        check("a Sequencer's line inside the step: with div 4 it runs through the step the head is on (half way: the middle, then three quarters)",
          white(a[0]) && !white(a[1]) && !white(b[0]) && white(b[1]), `${a.map((p) => p.join(",")).join(" ")} → ${b.map((p) => p.join(",")).join(" ")}`);
      }

      // pre steps are dimmed while they are not known; (step 2, away from the loop markers at both ends): no cable on pre and no step of the lane that decides
      await show([0, PRE, 0, 0]);
      {
        const unknown = alphaMax(1);
        await show([FIRST, PRE, 0, 0]);
        const decided = alphaMax(1);
        const knobs = first().view.chain().modules.find((m) => m.type === "knobs")!;
        first().view.setChain(setConn(first().view.chain(), "sequencer", { slot: "pre" }, { module: knobs.id, out: knobs.outputs[0] }));
        await show([0, PRE, 0, 0]);
        const fed = alphaMax(1);
        check("condition lane: pre steps are dimmed while pre has no cable and no step of the lane decides", unknown < decided * 0.6 && unknown < fed * 0.6, `${unknown} / ${decided} / ${fed}`);
        first().view.setChain(chain);
      }

      // not offered: randomize, euclid, ramp, step locks; a double click sets none
      await show([FILL, FILL, 0, 0]);
      {
        const cv = loop();
        const p = at(cv, 0, 0.5);
        rclick(cv, p.clientX, p.clientY);
        const stepLines = menuLines();
        closeMenu();
        const hd = sq().querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!;
        const r = hd.getBoundingClientRect();
        rclick(hd, r.left + 2, r.top + 2);
        const laneLines = menuLines();
        closeMenu();
        // a selection of the lane's steps, then randomize: nothing changes
        sq().querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn')!.click();
        poke(cv, "pointerdown", 0, 0.5, 1);
        poke(cv, "pointermove", 3, 0.5, 1);
        poke(cv, "pointerup", 3, 0.5, 0);
        sq().querySelector<HTMLButtonElement>('.tu-lane[data-lane="0"] .tu-selbtn')!.click();
        const before = steps().join(",");
        Array.from(sq().querySelectorAll<HTMLButtonElement>("button.tu-act")).find((b) => b.textContent === "randomize")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 72 }));
        const kept = steps().join(",") === before;
        sq().querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
        activity(steps());
        forgetTap();
        poke(cv, "pointerdown", 1, 0.5, 1);
        poke(cv, "pointerup", 1, 0.5, 0);
        poke(cv, "pointerdown", 1, 0.5, 1);
        poke(cv, "pointerup", 1, 0.5, 0);
        check("condition lane: no randomize, euclid, ramp or step locks; double-click sets none",
          stepLines.includes("condition") && !stepLines.includes("value") && !stepLines.includes("fill") && !stepLines.some((t) => t.startsWith("lock")) && !laneLines.includes("enable step locks") && kept && steps()[1] === 0 && steps()[0] === FILL,
          `[${stepLines.join(" | ")}] [${laneLines.slice(0, 40).join(" | ")}] kept ${kept} ${steps().join(",")}`);
      }
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      const chain = setKnob(addModule({ ...emptyChain(), track: saved.track }, "sequence", 0), "sequence", "length", 6);
      first().view.setChain(chain);
      const lane = (i: number): HTMLElement => card("Sequence").querySelector<HTMLElement>(`.tu-lane[data-lane="${i}"]`)!;
      const loop = (i: number): HTMLCanvasElement => lane(i).querySelector("canvas.tu-loop")!;
      const rightClick = (el: HTMLElement, x = 0.25): void => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width * x, clientY: r.top + r.height / 2 }));
      };
      const selectionMode = (): HTMLSelectElement | null =>
        document.querySelector<HTMLSelectElement>('.popup:not(.flyout) select[title^="mode"]');
      const rubberField = (label: string): HTMLInputElement | undefined => {
        const rows = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) .pinput-row"));
        return rows.find((row) => row.querySelector(".pinput-label span")?.textContent === label)?.querySelector("input") ?? undefined;
      };
      const enterRubberField = (label: string, value: string): void => {
        const field = rubberField(label);
        if (!field) return;
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      };
      const choose = (mode: HTMLSelectElement, value: string): void => {
        mode.value = value;
        mode.dispatchEvent(new Event("change", { bubbles: true }));
      };
      rightClick(lane(0).querySelector(".tu-hd")!);
      const laneMode = selectionMode();
      if (laneMode) choose(laneMode, "1");
      // (the selection edit is a setting of the lane: in the lane menu only, an item belongs to the narrowest scope it acts on)
      check("the lane menu holds the selection-edit mode", laneMode?.value === "1" || !!laneMode);
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      const originals = [[1000, 2000, 3000, 4000, 5000, 6000], [600, 500, 400, 300, 200, 100]];
      let revision = 0;
      const seed = (): void => {
        originals.forEach((steps, i) => turingBridge.current?.command(saved.track, "sequence", { op: "tape", lane: i, steps }));
        first().view.setActivity("sequence", {
          rev: ++revision, vrev: revision, rec: false, lanes: originals.map((steps) => ({ steps: steps.slice(), length: 6, head: -1 })),
          filled: [], active: -1, selected: -1,
        });
      };
      const point = (kind: string, at: number, value: number, buttons = 1): void => {
        const cv = loop(0);
        const r = cv.getBoundingClientRect();
        cv.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, buttons, pointerType: "mouse", pointerId: 39,
          clientX: r.left + r.width * (at + 0.5) / 6, clientY: r.top + r.height * (1 - value / 16383) }));
      };
      seed();
      const global = () => card("Sequence").querySelector<HTMLButtonElement>(".tu-globalsel")!;
      global().click();
      point("pointerdown", 1, 8000);
      point("pointermove", 3, 8000);
      point("pointerup", 3, 8000, 0);
      global().click();
      api.flushHistory();
      point("pointerdown", 2, 8000);
      point("pointerup", 2, 8000, 0);
      const read = (i: number): string => tapesOf(api.project().strips[0])?.sequence?.lanes[i].slice(0, 6).join(",") ?? "";
      check("Set all on a global selection writes only the touched lane", read(0) === "1000,8000,8000,8000,5000,6000" && read(1) === originals[1].join(","), `${read(0)} / ${read(1)}`);
      api.flushHistory();
      press("z", { ctrlKey: true });
      check("Undo restores all steps from the selection edit together", read(0) === originals[0].join(","), read(0));

      rightClick(lane(0).querySelector(".tu-hd")!);
      const mode = selectionMode();
      if (mode) choose(mode, "2");
      check("choosing Rubber band keeps the lane menu open and shows editable Span and Curve fields",
        selectionMode()?.value === "2" && rubberField("span")?.value === "4" && rubberField("curve")?.value === "0" && !!document.querySelector('.popup:not(.flyout) select[title^="boundary"]'));
      enterRubberField("span", "2");
      enterRubberField("curve", "+35");
      check("Span and Curve can be saved inline without closing the lane menu", selectionMode()?.value === "2" && rubberField("span")?.value === "2" && rubberField("curve")?.value === "35");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      rightClick(lane(0).querySelector(".tu-hd")!);
      check("the lane menu shows the saved Span and Curve when it is opened again", rubberField("span")?.value === "2" && rubberField("curve")?.value === "35");
      enterRubberField("curve", "0");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      seed();
      point("pointerdown", 2, 8000);
      point("pointermove", 3, 7000);
      point("pointermove", 3, 8000);
      point("pointerup", 3, 8000, 0);
      check("rubber band keeps its original anchor and recalculates from the tape before the drag", read(0) === "1000,4500,8000,6500,5000,6000" && read(1) === originals[1].join(","), read(0));
      card("Sequence").querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
      // held keys: A sets the whole lane without a selection, 1–8 a rubber band moving that many steps on either side; the step menu holds the selection edit
      const holding = (code: string, f: () => void): void => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
        f();
        window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
      };
      const tap = (): void => { point("pointerdown", 2, 8000); point("pointerup", 2, 8000, 0); };
      api.flushHistory();
      seed();
      holding("KeyA", tap);
      check("a held A sets the whole lane when no step is selected", read(0) === "8000,8000,8000,8000,8000,8000" && read(1) === originals[1].join(","), `${read(0)} / ${read(1)}`);
      seed();
      holding("Digit1", tap);
      check("a held 1 is a rubber band that moves only the neighbours", read(0) === "1000,4500,8000,6500,5000,6000", read(0));
      seed();
      holding("Numpad2", tap);
      check("a held 2 on the number pad moves two steps on either side", read(0) === "2667,5333,8000,7333,6667,6000", read(0));
      seed();
      tap();
      check("without a held key and a selection only the step is drawn", read(0) === "1000,2000,8000,4000,5000,6000", read(0));
      // a key held as the step menu opens: the value typed in it goes as that mode
      const typeStep = (text: string): void => {
        const field = rubberField("value");
        if (!field) return;
        field.value = text;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      };
      seed();
      holding("KeyA", () => rightClick(loop(0), 1.5 / 6));
      typeStep("7000");
      check("a value typed in a step menu opened with A held goes to the whole lane", read(0) === "7000,7000,7000,7000,7000,7000", read(0));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      seed();
      holding("Digit1", () => rightClick(loop(0), 2.5 / 6));
      typeStep("8000");
      check("a value typed in a step menu opened with 1 held moves the neighbours as a rubber band", read(0) === "1000,4500,8000,6500,5000,6000", read(0));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      seed();
      rightClick(loop(0), 2.5 / 6);
      typeStep("8000");
      check("a value typed in a step menu opened without a key goes to the step alone", read(0) === "1000,2000,8000,4000,5000,6000", read(0));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      rightClick(loop(0));
      const stepMode = selectionMode();
      if (stepMode) choose(stepMode, "1");
      check("the step menu holds the selection edit mode (for touch screens), the lane's own setting", stepMode?.value === "1" && first().view.chain().modules.find((x) => x.type === "sequence")?.tables?.selectionEdit?.[0] === 1,
        document.querySelector(".popup:not(.flyout)")?.textContent?.slice(0, 200) ?? "no menu");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      let chain = addLane(addModule({ ...emptyChain(), track: saved.track }, "sequence", 0), "sequence");
      chain = setTuringTable(setKnob(chain, "sequence", "length", 8), "sequence", "edit", 1, 0);
      first().view.setChain(chain);
      const lane = (i: number): HTMLCanvasElement => card("Sequence").querySelector<HTMLCanvasElement>(`.tu-lane[data-lane="${i}"] .tu-loop`)!;
      const original = [10, 20, 30, 40, 50, 60, 70, 80];
      const locks = [0, 0, 1, 0, 0, 1, 1, 0];
      [0, 1, 2].forEach((i) => turingBridge.current?.command(saved.track, "sequence", { op: "tape", lane: i, steps: original, locks }));
      first().view.setActivity("sequence", {
        rev: 1, vrev: 1, rec: false, lanes: [0, 1, 2].map(() => ({ steps: original.slice(), locks: locks.slice(), length: 8, head: -1 })),
        filled: [], active: -1, selected: -1,
      });
      const point = (type: string, step: number, ctrlKey = false): void => {
        const loop = lane(0);
        const r = loop.getBoundingClientRect();
        const options = { bubbles: true, cancelable: true, clientX: r.left + r.width * (step + 0.5) / 8, clientY: r.top + r.height / 2, ctrlKey };
        loop.dispatchEvent(type === "contextmenu" ? new MouseEvent(type, options) : new PointerEvent(type, {
          ...options, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerType: "mouse", pointerId: 41,
        }));
      };
      const global = () => card("Sequence").querySelector<HTMLButtonElement>(".tu-globalsel")!;
      const button = (label: string): HTMLButtonElement | null =>
        card("Sequence").querySelector<HTMLButtonElement>(`.tu-edit-actions button[aria-label="${label}"]`);
      const editRow = card("Sequence").querySelector<HTMLElement>(".tu-edit-actions");
      const boxes = Array.from(editRow?.querySelectorAll("button") ?? []).map((el) => el.getBoundingClientRect());
      const rowBox = editRow?.getBoundingClientRect();
      const otherGap = parseFloat(getComputedStyle(card("Sequence").querySelector<HTMLElement>(".tu-editgroup > .tu-row")!).columnGap);
      check("the six buttons fill the edit row at its original height and gap",
        !!rowBox && boxes.length === 6 && boxes.every((box, i) => Math.abs(box.height - rowBox.height) < 0.5
          && Math.abs(box.width - boxes[0].width) < 0.5 && (i === 0 || Math.abs(box.left - boxes[i - 1].right - otherGap) < 0.5))
        && Math.abs(boxes[0].left - rowBox.left) < 0.5 && Math.abs(boxes[5].right - rowBox.right) < 0.5);
      const clearButton = () => card("Sequence").querySelector<HTMLButtonElement>(".tu-clrsel")!;
      const disabledStyle = getComputedStyle(button("Move left")!);
      const rotateStyle = getComputedStyle(button("Rotate left")!);
      check("disabled move and clear buttons keep the normal frame and use the disabled fill",
        clearButton().disabled && disabledStyle.opacity === "1" && disabledStyle.borderColor === rotateStyle.borderColor
        && disabledStyle.backgroundColor !== rotateStyle.backgroundColor && disabledStyle.backgroundColor === getComputedStyle(clearButton()).backgroundColor);
      check("rotate uses loop icons and move uses arrows and requires a selection",
        !!button("Rotate left")?.querySelector("svg") && !!button("Rotate right")?.querySelector("svg")
        && button("Move left")?.textContent === "<" && button("Move right")?.textContent === ">" && !!button("Move left")?.disabled);
      global().click();
      point("pointerdown", 2);
      point("pointerup", 2);
      point("pointerdown", 5, true);
      point("pointermove", 6, true);
      point("pointerup", 6, true);
      global().click();
      const state = () => tapesOf(api.project().strips[0])?.sequence;
      const lit = (i: number, step: number): boolean => {
        const loop = lane(i);
        return (loop.getContext("2d")?.getImageData(Math.floor(loop.width * (step + 0.5) / 8), Math.floor(loop.height * 0.2), 1, 1).data[3] ?? 0) > 0;
      };
      api.flushHistory();
      point("contextmenu", 2);
      const popup = document.querySelector(".popup:not(.flyout)");
      check("move actions have moved out of the step menu", !!popup && !Array.from(popup.querySelectorAll(".plabel")).some((el) => /^move (left|right)$/i.test(el.textContent ?? "")));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      button("Move left")?.click();
      const shifted = "10,30,20,40,60,70,50,80";
      check("Move left slides disjoint blocks only in the global selection's edit-enabled lanes",
        state()?.lanes[0].slice(0, 8).join(",") === shifted && state()?.lanes[2].slice(0, 8).join(",") === shifted && state()?.lanes[1].slice(0, 8).join(",") === original.join(","));
      check("Move left carries the locks and highlight to the new positions",
        state()?.locks?.[0].slice(0, 8).join(",") === "0,1,0,0,1,1,0,0" && [1, 4, 5].every((step) => lit(0, step)) && !lit(0, 2) && !lit(1, 1));
      button("Move left")?.click();
      check("the Move button moves the updated selection on a second click", state()?.lanes[0].slice(0, 8).join(",") === "30,10,20,60,70,40,50,80");
      button("Move left")?.click();
      check("Move left wraps at the first step and fills its gap", state()?.lanes[0].slice(0, 8).join(",") === "80,10,60,70,20,40,50,30" && lit(0, 7) && !lit(0, 0));
      button("Move right")?.click();
      check("Move right wraps the last step back to the first", state()?.lanes[0].slice(0, 8).join(",") === "30,10,20,60,70,40,50,80" && lit(0, 0) && !lit(0, 7));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      api.flushHistory();
      press("z", { ctrlKey: true });
      check("Undo restores the original tape after a burst of moves", state()?.lanes[0].slice(0, 8).join(",") === original.join(","));
      button("Rotate left")?.click();
      check("Rotate left cycles values in the selected columns", state()?.lanes[0].slice(0, 8).join(",") === "40,20,30,50,10,60,70,80");
      card("Sequence").querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
      check("clearing the selection disables both move buttons and Clear Selection", !!button("Move left")?.disabled && !!button("Move right")?.disabled && clearButton().disabled);
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      let chain = addLane(addModule({ ...emptyChain(), track: saved.track }, "sequence", 0), "sequence");
      // (lane 3 has a length of its own, dynamic: the main lanes keep one length)
      chain = setTuringTable(setTuringTable(setKnob(chain, "sequence", "length", 8), "sequence", "length", 2, 8), "sequence", "lengthMode", 2, 1);
      first().view.setChain(chain);
      const initial = [[10, 20, 30, 40, 50, 60, 70, 80], [11, 21, 31, 41, 51, 61, 71, 81], [12, 22, 32, 42, 52, 62, 72, 82]];
      initial.forEach((steps, lane) => turingBridge.current?.command(saved.track, "sequence", { op: "tape", lane, steps }));
      first().view.setActivity("sequence", {
        rev: 1, vrev: 1, rec: false, lanes: initial.map((steps) => ({ steps: steps.slice(), length: 8, head: -1 })),
        filled: [], active: -1, selected: -1,
      });
      const cv = (lane: number): HTMLCanvasElement => card("Sequence").querySelector<HTMLCanvasElement>(`.tu-lane[data-lane="${lane}"] canvas`)!;
      const mouse = (lane: number, at: number, context = false, ctrlKey = false): void => {
        const target = cv(lane);
        const r = target.getBoundingClientRect();
        const p = { bubbles: true, cancelable: true, ctrlKey, clientX: r.left + r.width * (at + 0.5) / 8, clientY: r.top + r.height / 2 };
        if (context) target.dispatchEvent(new MouseEvent("contextmenu", p));
        else {
          target.dispatchEvent(new PointerEvent("pointerdown", { ...p, button: 0, buttons: 1, pointerType: "mouse", pointerId: 72 }));
          target.dispatchEvent(new PointerEvent("pointerup", { ...p, button: 0, buttons: 0, pointerType: "mouse", pointerId: 72 }));
        }
      };
      const item = (label: string): HTMLButtonElement | undefined => Array.from(document.querySelectorAll<HTMLButtonElement>(".popup:not(.flyout) button.pitem"))
        .find((button) => button.querySelector(".plabel")?.textContent === label);
      const read = (lane: number, length = 8): string => tapesOf(api.project().strips[0])?.sequence?.lanes[lane].slice(0, length).join(",") ?? "";
      const highlighted = (lane: number, at: number): boolean => {
        const canvas = cv(lane);
        return (canvas.getContext("2d")?.getImageData(Math.floor(canvas.width * (at + 0.5) / 8), Math.floor(canvas.height * 0.2), 1, 1).data[3] ?? 0) > 0;
      };
      const global = () => card("Sequence").querySelector<HTMLButtonElement>(".tu-globalsel")!;
      global().click();
      mouse(0, 1);
      mouse(0, 3, false, true);
      global().click();
      check("global selection matches lane length and fixed or dynamic mode", highlighted(0, 1) && highlighted(1, 1) && !highlighted(2, 1));
      mouse(0, 3, true);
      item("move here")?.click();
      check("Move here slides the selection directly to the clicked step across matching lanes",
        read(0) === "10,30,50,20,60,40,70,80" && read(1) === "11,31,51,21,61,41,71,81" && read(2) === initial[2].join(","));
      mouse(0, 3, true);
      item("copy")?.click();
      mouse(0, 5, true);
      check("the fixed step menu offers both Paste and Paste insert", !item("paste")?.disabled && !!item("paste insert"));
      item("paste")?.click();
      check("global Paste overlays each matching clipboard lane at the clicked step and preserves gaps",
        read(0) === "10,30,50,20,60,20,70,40" && read(1) === "11,31,51,21,61,21,71,41");
      mouse(0, 5, true);
      item("cut")?.click();
      check("global fixed Cut compacts the lane and rotates selected steps to the end",
        read(0) === "10,30,50,20,60,70,20,40" && read(1) === "11,31,51,21,61,71,21,41");

      const local = () => card("Sequence").querySelector<HTMLButtonElement>('.tu-lane[data-lane="2"] .tu-selbtn')!;
      local().click();
      mouse(2, 1);
      mouse(2, 3, false, true);
      local().click();
      mouse(2, 1, true);
      item("copy")?.click();
      api.flushHistory();
      mouse(2, 1, true);
      item("delete")?.click();
      const length = (): number => first().view.chain().modules[0].tables?.length?.[2] ?? 0;
      check("dynamic Delete shortens only the selected lane", length() === 6 && read(2, 6) === "12,32,52,62,72,82");
      mouse(2, 2, true);
      item("paste insert")?.click();
      check("dynamic Paste insert opens the full span and Delete leaves the clipboard intact",
        length() === 9 && read(2, 9) === "12,32,22,0,42,52,62,72,82");
      api.flushHistory();
      press("z", { ctrlKey: true });
      check("Undo puts the clipboard-edited lane's tape and length back together", length() === 8 && read(2) === initial[2].join(","));
      // the keys over a lane: Ctrl+X cuts and Delete deletes the selected steps of the lane under the mouse
      let rev = 1;
      const keySelect = (): void => {
        // (the lane lengths the view works with come from the engine's activity, which the undo before has not sent yet)
        rev++;
        first().view.setActivity("sequence", {
          rev, vrev: rev, rec: false, lanes: initial.map((_steps, lane) => ({ steps: tapesOf(api.project().strips[0])!.sequence!.lanes[lane].slice(0, 8), length: 8, head: -1 })),
          filled: [], active: -1, selected: -1,
        });
        card("Sequence").querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
        local().click();
        mouse(2, 1);
        mouse(2, 3, false, true);
        local().click();
        card("Sequence").querySelector<HTMLElement>('.tu-lane[data-lane="2"]')!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
      };
      keySelect();
      api.flushHistory();
      press("x", { ctrlKey: true });
      check("Ctrl+X over a dynamic lane cuts its selected steps", length() === 6 && read(2, 6) === "12,32,52,62,72,82", `${length()} ${read(2, 6)}`);
      api.flushHistory();
      press("z", { ctrlKey: true });
      keySelect();
      api.flushHistory();
      press("Delete");
      check("the Delete key over a dynamic lane deletes its selected steps", length() === 6 && read(2, 6) === "12,32,52,62,72,82", `${length()} ${read(2, 6)}`);
      api.flushHistory();
      press("z", { ctrlKey: true });
      card("Sequence").querySelector<HTMLButtonElement>(".tu-clrsel")?.click();
      first().view.setChain(saved);
    }

    {
      // the Echo: four knobs that can be connected, and three choices as buttons
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "echo", 0), track: saved.track });
      const ec = card("Echo");
      const ecv = ec.querySelector<HTMLCanvasElement>("canvas.hd-tape");
      check("the Echo has a display of its repetitions that runs the whole height of the module, to the right of its knobs", !!ecv && ecv.getBoundingClientRect().width > 30 && ecv.getBoundingClientRect().height > 100, `${ecv?.getBoundingClientRect().width} ${ecv?.getBoundingClientRect().height}`);
      check("the Echo has its seven knobs, three buttons and no framed groups, and only six slots (the multitap slots are off)", ec.querySelectorAll(".w-cell.knob").length === 7 && ec.querySelectorAll(".w-cell.button").length === 3 && ec.querySelectorAll(".tu-group").length === 0, `${ec.querySelectorAll(".w-cell.knob").length} ${ec.querySelectorAll(".w-cell.button").length} ${ec.querySelectorAll(".tu-group").length}`);
      check("the multitap slots are not there while they are off (seven slots), and appear when they are switched on (ten)", ec.querySelectorAll(".ins > *").length === 7 && (() => { first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules.find((m) => m.type === "echo")!.id, "multitap", 1)); return card("Echo").querySelectorAll(".ins > *").length === 10; })(), `${ec.querySelectorAll(".ins > *").length}`);
      first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules.find((m) => m.type === "echo")!.id, "multitap", 0));
      first().view.setChain(saved);
    }

    {
      // the function generator: six knobs, the curve display, six buttons; the page of the points has 16 steps with four fields
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "funcgen", 0), track: saved.track });
      const fc = card("Function");
      check("the function generator has three knobs (length, decay, skew) in the mode points, a curve display and four buttons", fc.querySelectorAll(".w-cell.knob:not(.w-hidden)").length === 3 && !!fc.querySelector("canvas.hd-tape") && fc.querySelectorAll(".w-cell.button:not(.w-hidden)").length === 4, `${fc.querySelectorAll(".w-cell.knob:not(.w-hidden)").length} ${fc.querySelectorAll(".w-cell.button:not(.w-hidden)").length}`);
      check("the length of a new function generator (no tempo, so in ms) is one bar at 120 bpm: 2000 ms", (fc.querySelector('.w-cell.knob[data-knob="length"]')?.textContent ?? "").includes("2000 ms"), fc.querySelector('.w-cell.knob[data-knob="length"]')?.textContent ?? "none");
      const fid = first().view.chain().modules.find((m) => m.type === "funcgen")!.id;
      check("every button of the function generator shows its choice, and the reset input is a slot, not a button", [...fc.querySelectorAll<HTMLElement>(".w-cell.button")].every((b) => (b.textContent ?? "").trim().length > 0) && !!fc.querySelector('.sock[data-slot="reset"], .w-cell.sock[data-slot="reset"]'), [...fc.querySelectorAll<HTMLElement>(".w-cell.button")].map((b) => (b.textContent ?? "").trim()).join("|"));
      const rs = fc.querySelector<HTMLElement>('.w-cell.button[data-slot="restart"]');
      check("without a gate the restart button of the function generator shows free and is dimmed", !!rs && rs.classList.contains("off") && (rs.textContent ?? "").includes("free"), `${rs?.className} ${rs?.textContent}`);
      rs?.click();
      check("a click on the dimmed restart button does nothing: it does not flash and the choice stays", !!rs && !rs.classList.contains("pressed") && first().view.chain().modules.find((m) => m.type === "funcgen")!.choices!.find((x) => x.id === "restart")!.value === 1, `${rs?.className}`);
      first().view.setChain({ ...addModule(addModule(emptyChain(), "midi-in", 0), "funcgen", 1), track: saved.track });
      const rs2 = card("Function").querySelector<HTMLElement>('.w-cell.button[data-slot="restart"]');
      check("with a gate it shows its choice and is not dimmed", !!rs2 && !rs2.classList.contains("off") && (rs2.textContent ?? "").includes("new gate"), `${rs2?.className} ${rs2?.textContent}`);
      first().view.setChain({ ...addModule(emptyChain(), "funcgen", 0), track: saved.track });
      // dragging the second point (its level is 100 %, at the top) down to the middle: its level is about 50 % after the drag
      const dcv3 = card("Function").querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const r3 = dcv3.getBoundingClientRect();
      const x1 = r3.left + 9 + (r3.width - 18) * 0.063;
      const ptr = (type: string, x: number, y: number): boolean => dcv3.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 7 }));
      check("the cursor over the editing display of the function generator is a cross hair, over a point a hand", (() => {
        ptr("pointermove", r3.left + r3.width * 0.7, r3.top + r3.height * 0.5);
        const away = dcv3.style.cursor;
        ptr("pointermove", x1, r3.top + 9);
        return away === "crosshair" && dcv3.style.cursor === "grab";
      })(), dcv3.style.cursor);
      ptr("pointerdown", x1, r3.top + 9);
      ptr("pointermove", x1, r3.top + r3.height / 2);
      ptr("pointerup", x1, r3.top + r3.height / 2);
      const lv = first().view.chain().modules.find((m) => m.type === "funcgen")!.tables!.level[1];
      check("dragging a point of the function generator down changes its level", lv > 400 && lv < 600, String(lv));
      // the right mouse button on the curve (not on a point) offers to add a point
      const dcv = card("Function").querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const dr = dcv.getBoundingClientRect();
      dcv.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: dr.left + dr.width * 0.5, clientY: dr.top + dr.height * 0.25 }));
      const menuText = document.querySelector(".popup")?.textContent ?? "";
      check("the right mouse button on the curve of the function generator offers to add a point here", menuText.includes("add point here"), menuText.slice(0, 80));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      // the right mouse button on the first point (at the left, the level of the first point is 0: the bottom)
      const dcv2 = card("Function").querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const dr2 = dcv2.getBoundingClientRect();
      const p0 = { x: dr2.left + 9, y: dr2.bottom - 9 };
      dcv2.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p0.x, clientY: p0.y }));
      const menuText2 = [...document.querySelectorAll(".popup")].map((x) => x.textContent ?? "").join(" ");
      check("on a point it offers remove, set sustain point and clear sustain", ["remove point", "set sustain point", "clear sustain"].every((t) => menuText2.includes(t)), menuText2.slice(0, 120));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      first().view.setChain(saved);
    }

    {
      // the Head: the right mouse button on a lane of its (read only) display gives the menu of the lane, as the Turing lanes have it
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "head", 0), track: saved.track });
      const hv = first().el.querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const hr = hv.getBoundingClientRect();
      hv.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: hr.left + hr.width * 0.5, clientY: hr.top + hr.height * 0.5 }));
      const headMenu = [...document.querySelectorAll(".popup .pitem")].map((x) => x.textContent ?? "").join("|");
      check("the display of the Head has a menu for a lane: draw as, show as, scale, bars from, lanes in view, hide", ["draw as", "show as", "scale of the bars", "bars from", "lanes in view", "hide this lane"].every((t) => headMenu.includes(t)), headMenu.slice(0, 160));
      // three lanes, one in view: a drag up and down in the display scrolls the lanes, and so do the page keys and the wheel; the display shows where it is (the thumb)
      let hc = addHeadLane(addHeadLane({ ...addModule(emptyChain(), "head", 0), track: saved.track }, "head"), "head");
      hc = setChoice(hc, "head", "lanesview", 1);
      first().view.setChain(hc);
      const hd = (): HTMLCanvasElement => first().el.querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const thumbTop = (): string => first().el.querySelector<HTMLElement>(".hd-frame .tu-thumb")?.style.top ?? "";
      check("with fewer lanes in view than there are the Head display scrolls: the cursor over it is up and down", hd().style.cursor === "ns-resize", hd().style.cursor);
      const box = hd().getBoundingClientRect();
      const ptr = (type: string, y: number, buttons: number): boolean => hd().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: y, button: 0, buttons, pointerId: 11, pointerType: "mouse" }));
      ptr("pointerdown", box.bottom - 2, 1);
      ptr("pointermove", box.bottom - 2 - box.height * 1.05, 1);
      ptr("pointerup", box.bottom - 2 - box.height * 1.05, 0);
      check("dragging up in the display scrolls to the next lane", thumbTop() !== "0%", thumbTop());
      const afterDrag = thumbTop();
      first().el.querySelector<HTMLElement>(".mod .display.head")?.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
      check("PageDown over the display scrolls the lanes on", thumbTop() !== afterDrag, `${afterDrag} -> ${thumbTop()}`);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true, cancelable: true }));
      check("and PageUp back to the first lane", thumbTop() === "0%", thumbTop());
      // Home and End over the display: the last and the first lane
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
      const atEnd = thumbTop();
      check("End over the display goes to the last lane", atEnd !== "0%" && atEnd !== afterDrag, `${afterDrag} -> ${atEnd}`);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
      check("and Home to the first lane", thumbTop() === "0%", thumbTop());
      first().el.querySelector<HTMLElement>(".mod .display.head")?.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      for (const [type, title] of [["turing", "Turing"], ["sequence", "Sequence"]]) {
        const fresh = { ...addModule(emptyChain(), type, 0), track: saved.track };
        const hidden = { ...fresh, modules: fresh.modules.map((mod) => ({ ...mod, hideIns: true })) };
        first().view.setChain(hidden);
        const laneCount = () => card(title).querySelectorAll(".tu-lane").length;
        const originalCount = laneCount();
        card(title).querySelector(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const add = [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")].find((item) => itemLine(item).trim() === "add lane");
        add?.click();
        check(`${title} can add a lane from the module menu with input slots hidden`,
          !card(title).querySelector(".ins") && laneCount() === originalCount + 1 && !document.querySelector(".popup"), "");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        const chain = addLane(fresh, type);
        first().view.setChain(setChoice(chain, type, "lanesview", 1));
        const visibleLane = () => [...card(title).querySelectorAll<HTMLElement>(".tu-lane")].find((el) => el.style.display !== "none")!;
        const wheel = (init: WheelEventInit) => visibleLane().querySelector("canvas")!.dispatchEvent(
          new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init }),
        );
        const initial = visibleLane().dataset.lane;
        const down = wheel({ deltaY: 100 });
        const next = visibleLane().dataset.lane;
        const up = wheel({ deltaY: -100 });
        const atTop = wheel({ deltaY: -100 });
        check(`${title} scrolls its lanes with the wheel and keeps the wheel at the lane boundary`,
          initial === "0" && next === "1" && visibleLane().dataset.lane === "0" && !down && !up && !atTop,
          `${initial} -> ${next} -> ${visibleLane().dataset.lane}`);
        first().view.setChain(chain);
        check(`${title} lets the wheel scroll the Tracks when all lanes are visible`, wheel({ deltaY: 100 }), "");
      }
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      const openAddMenu = (title: string, label: string) => {
        const mod = card(title);
        mod.querySelector(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        return [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")].find((item) => itemLine(item).trim() === label);
      };
      for (const [type, title, label, added] of [
        ["head", "Head", "add lane", 1],
        ["logic", "Logic", "add input", 1],
        ["concat", "Concat", "add input", 1],
        ["repeat", "Repeat", "add pair", 1],
        ["count", "Count", "add pair", 3],
        ["midi-out", "MIDI out", "add CC row", 1],
      ] as const) {
        const fresh = addModule(emptyChain(), type, 0);
        const mod = { ...fresh.modules[0], hideIns: true };
        first().view.setChain({ ...fresh, track: saved.track, modules: [mod] });
        openAddMenu(title, label)?.click();
        check(`${title} can use "${label}" with input slots hidden`,
          !card(title).querySelector(".ins") && first().view.chain().modules[0].inputs.length === mod.inputs.length + added &&
          (type !== "midi-out" || entry()?.value === "0"), "");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      for (const [type, title, label] of [
        ["count", "Count", "add pair"],
        ["index", "Index", "add a channel"],
        ["delay", "Delay", "add a channel"],
        ["midi-out", "MIDI out", "add CC row"],
      ] as const) {
        const fresh = { ...addModule(emptyChain(), type, 0), track: saved.track };
        const limit = fresh.modules[0].laneSlots?.max ?? 128;
        const addMenuItem = () => {
          card(title).querySelector(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          return [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")].find((item) => itemLine(item).trim().startsWith(label));
        };
        let full = fresh;
        if (type === "midi-out") {
          for (let n = 0; n < limit; n++) full = addCcIn(full, type);
          first().view.setChain(fresh);
        } else {
          first().view.setChain(fresh);
          for (let n = fresh.modules[0].outputs.length; n < limit; n++) {
            card(title).querySelector<HTMLElement>(".ins .w-cell.add")?.click();
          }
          full = first().view.chain();
          first().view.setChain(fresh);
        }
        const before = !!card(title).querySelector(".ins .w-cell.add") && addMenuItem()?.disabled === false;
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(full);
        check(`${title} shows both add controls below the limit and neither at capacity`,
          before && !card(title).querySelector(".ins .w-cell.add") && !addMenuItem(), "");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        if (type === "midi-out") continue;
        const remove = type === "count" ? removeCountPair : removeIndexPair;
        const oneFree = remove(full, type, 1);
        const twoFree = remove(oneFree, type, 1);
        first().view.setChain(twoFree);
        addMenuItem();
        first().view.setChain(oneFree);
        const openAddItem = () => [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")].find((item) => itemLine(item).trim().startsWith(label));
        const updated = openAddItem();
        const currentCount = type === "count" || updated?.textContent?.includes(`(${limit - 1} of ${limit})`) === true;
        first().view.setChain(full);
        const disabledAtLimit = openAddItem()?.disabled === true;
        first().view.setChain(oneFree);
        openAddItem()?.click();
        check(`${title} updates an open add menu as rows change and closes it after refilling the freed slot`,
          currentCount && disabledAtLimit && first().view.chain().modules[0].outputs.length === limit &&
          !card(title).querySelector(".ins .w-cell.add") && !document.querySelector(".popup"), "");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      const publish = addModule(addModule(emptyChain(), "knobs", 0), "publish", 1);
      first().view.setChain({ ...publish, track: saved.track, modules: [publish.modules[0], { ...publish.modules[1], hideIns: true }] });
      openAddMenu("Publish", "publish an output")?.click();
      card("Knobs").querySelector<HTMLElement>(".sock.out.cand")?.click();
      const row = first().view.chain().modules[1].inputs[0];
      check("Publish can pick and publish an output from its module menu with input slots hidden",
        !card("Publish").querySelector(".ins") && !!row?.publishAs && typeof row.conn !== "string" && "module" in row.conn && row.conn.module === "knobs", "");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }

    {
      // Turing: with fewer lanes in view than there are, a drag on a lane header scrolls the lanes (and does not pan the Track)
      const saved = first().view.chain();
      let tc = addLane(addLane({ ...addModule(emptyChain(), "turing", 0), track: saved.track }, "turing"), "turing");
      tc = setChoice(tc, "turing", "lanesview", 1);
      first().view.setChain(tc);
      const shown = (): string => [...card("Turing").querySelectorAll<HTMLElement>(".tu-lane")].filter((e) => e.style.display !== "none").map((e) => e.dataset.lane).join(",");
      const before = shown();
      {
        // the steps menu (⚙) has the field euclidean; a wrong number is refused with what is wrong, a good one fills and closes the menu
        card("Turing").querySelector<HTMLElement>(".tu-gear")!.click();
        const field = (): HTMLInputElement | null => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent?.trim() === "euclidean")?.querySelector<HTMLInputElement>("input") ?? null;
        const f0 = field();
        if (f0) {
          f0.value = "x";
          f0.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const refused = !!field() && (document.querySelector(".popup")?.textContent ?? "").includes("a whole number");
        const f1 = field();
        if (f1) {
          f1.value = "3";
          f1.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        check("the steps menu of a Turing has the field euclidean: a wrong number is refused, 3 is taken and the menu closes", !!f0 && refused && !document.querySelector(".popup"), `${!!f0} ${refused} ${!!document.querySelector(".popup")}`);
      }
      {
        // a lane has a step menu (on its steps) and a lane menu (anywhere else on the lane, or Lane ▸ from the step menu); the lane menu holds the lane's settings
        const saved = first().view.chain();
        first().view.setChain({ ...addModule(emptyChain(), "turing", 0), track: saved.track });
        const tm = () => first().view.chain().modules[0];
        const tid = tm().id;
        const lane0 = () => card("Turing").querySelector<HTMLElement>('.tu-lane[data-lane="0"]')!;
        const items = (): string[] => Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem, .popup:not(.flyout) > .pinput-row, .popup:not(.flyout) > .pswatches")).map((e) =>
          e.classList.contains("pswatches") ? "swatches" : e.classList.contains("pinput-row") ? `${e.querySelector(".pinput-label span")?.textContent?.trim()} [${e.querySelector("input")?.value}]` : itemLine(e).trim());
        const closeMenu = () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        const rclick = (el: Element) => {
          closeMenu();
          const r = el.getBoundingClientRect();
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
        };
        const field = (name: string): HTMLInputElement | null => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent?.trim() === name)?.querySelector<HTMLInputElement>("input") ?? null;
        const enter = (name: string, text: string): boolean => {
          const f = field(name);
          if (!f) return false;
          f.value = text;
          f.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          return true;
        };
        const header = () => lane0().querySelector<HTMLElement>(".tu-hd")!;
        const button = (text: string) => Array.from(lane0().querySelectorAll<HTMLElement>(".tu-btn")).find((b) => b.textContent === text)!;
        rclick(header());
        const fromHeader = items();
        check("the lane menu opens from the name of a lane: name, length, length mode, range, display range, defaults (the fields at the top), the colours, the colour of the module, gated first; no step items; it ends with Module, Track, Project",
          fromHeader.slice(0, 10).join(" | ") === "name [] | length [main] | length mode | range [0 16383] | display range [] | defaults [] | voice 1 ▸ | swatches | the colour of the module | gated (off)" && !fromHeader.some((t) => t.startsWith("lock step")) && (fromHeader.at(-3) ?? "").startsWith("Module:") && (fromHeader.at(-2) ?? "").startsWith("Track:") && (fromHeader.at(-1) ?? "").startsWith("Project"), fromHeader.join(" | "));
        // A range edit redraws the lane before the engine has sent another view.
        const paintedAtMidHeight = (): boolean => {
          const canvas = lane0().querySelector<HTMLCanvasElement>("canvas.tu-loop")!;
          const pixel = canvas.getContext("2d")!.getImageData(Math.floor(canvas.width / 4), Math.floor(canvas.height / 2), 1, 1).data;
          return pixel[3] > 0;
        };
        first().view.setActivity(tid, {
          rev: 0, vrev: 1, rec: false, lanes: [{ steps: [4096, 4096], length: 2, head: -1 }],
          filled: [], active: -1, selected: -1,
        });
        const beforeRange = paintedAtMidHeight();
        enter("range", "0 4096");
        check("editing the high bound immediately rescales the existing bars with the default fit", !beforeRange && paintedAtMidHeight(), "");
        rclick(header());
        enter("range", "0 16383");
        first().view.setChain(setTuringTable(first().view.chain(), tid, "fmt", 0, 2));
        rclick(header());
        const lowPitch = field("range")?.value?.split(" ")[0];
        enter("range", "1-C G9");
        check("a pitch range accepts the octave before the note", lowPitch === "C-1" && tm().tables!.low[0] === fromDisplay(2, 24), String(tm().tables!.low[0]));
        rclick(header());
        enter("range", "C-1 G9");
        check("the displayed negative octave is accepted as written", tm().tables!.low[0] === 0, String(tm().tables!.low[0]));
        first().view.setChain(setTuringTable(first().view.chain(), tid, "fmt", 0, 0));
        rclick(header());
        enter("length", "8");
        check("length from the lane menu: 8", tm().tables!.length[0] === 8, String(tm().tables!.length[0]));
        rclick(header());
        enter("length", "main");
        check("main follows the length of the module (0)", tm().tables!.length[0] === 0, String(tm().tables!.length[0]));
        rclick(header());
        enter("length", "0x");
        check("a wrong length is refused, the field stays", !!field("length") && (document.querySelector(".popup")?.textContent ?? "").includes("main"), document.querySelector(".popup")?.textContent?.slice(-80) ?? "");
        first().view.setChain(setTuringTable(first().view.chain(), tid, "fmt", 0, 1));
        rclick(header());
        enter("range", "100 C3");
        check("low and high from the lane menu, as the lane writes them (7 bit: 100; a note name in every format)", tm().tables!.low[0] === fromDisplay(1, 100) && tm().tables!.high[0] === fromDisplay(2, parseNote("C3")!), `${tm().tables!.low[0]} ${tm().tables!.high[0]}`);
        first().view.setChain(setTuringTable(first().view.chain(), tid, "fmt", 0, 0));
        rclick(header());
        enter("range", "0 20000");
        check("a value past the range is refused (14 bit: 0 to 16383)", !!field("range") && tm().tables!.high[0] === fromDisplay(2, parseNote("C3")!), String(tm().tables!.high[0]));
        for (const [label, value] of [["range", "0 1920"], ["display range", "1 16"], ["name", "Draft"]]) {
          const input = field(label);
          if (!input) continue;
          input.focus();
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        document.querySelector<HTMLButtonElement>(".popup .pclose")?.click();
        check("closing the lane menu saves all edited fields without Enter",
          tm().tables?.high[0] === 1920 && tm().tables?.displayLow?.[0] === 1 &&
          tm().tables?.displayHigh?.[0] === 16 && tm().names?.[0] === "Draft");
        rclick(header());
        enter("display range", "");
        rclick(header());
        enter("name", "Kick");
        check("the name from the lane menu", (tm().names ?? [])[0] === "Kick", String((tm().names ?? [])[0]));
        rclick(header());
        document.querySelectorAll<HTMLElement>(".popup .pswatch")[3]?.click();
        const hue = tm().tables!.hue[0];
        rclick(header());
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => itemLine(e).trim() === "the colour of the module")?.click();
        check("a swatch of the lane menu colours the lane, the colour of the module takes it back", hue >= 0 && tm().tables!.hue[0] === -1, `${hue} ${tm().tables!.hue[0]}`);
        rclick(header());
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => itemLine(e).trim().startsWith("gated"))?.click();
        check("gated from the lane menu", tm().tables!.gated[0] === 1, String(tm().tables!.gated[0]));
        rclick(button("edit"));
        const fromEdit = items()[1];
        const grp = lane0().querySelector<HTMLElement>(".tu-grp");
        if (grp) rclick(grp);
        const fromGroup = grp ? items()[1] : "length [main]";
        check("the lane menu opens from the lane's buttons too (edit, a group button)", fromEdit === "length [main]" && fromGroup === "length [main]", `${fromEdit} ${fromGroup}`);
        closeMenu();
        const edit0 = tm().tables!.edit[0];
        button("edit").click();
        check("a left click on edit still switches edit", tm().tables!.edit[0] !== edit0, `${edit0} ${tm().tables!.edit[0]}`);
        // the step menu: what acts on a step or the selection, then the scopes around it: the lane, the module, the Track, the Project
        rclick(lane0().querySelector("canvas.tu-loop")!);
        const steps = items();
        check("the step menu: lock step, copy, paste, select all, fill; no settings of the lane; it ends with Lane: Kick, Module, Track, Project",
          steps.some((t) => t.startsWith("value [")) && steps.includes("lock step") && steps.some((t) => t.startsWith("fill")) && !steps.some((t) => t.startsWith("length")) && !steps.some((t) => t.startsWith("lanes in view")) && steps.at(-4) === "Lane: Kick ▸" && (steps.at(-3) ?? "").startsWith("Module:") && (steps.at(-2) ?? "").startsWith("Track:") && (steps.at(-1) ?? "").startsWith("Project"), steps.join(" | "));
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => itemLine(e).trim() === "Lane: Kick ▸")?.click();
        const laneIn = items();
        check("Lane: opens the lane menu in place, with a way back", laneIn[0] === "◂ back" && laneIn[1].startsWith("name [") && laneIn[2] === "length [main]", laneIn.slice(0, 3).join(" | "));
        check("and it ends with the scopes around it: Module, Track, Project", (laneIn.at(-3) ?? "").startsWith("Module:") && (laneIn.at(-2) ?? "").startsWith("Track:") && (laneIn.at(-1) ?? "").startsWith("Project"), laneIn.slice(-4).join(" | "));
        closeMenu();
        // Lane ▸ opens only in place (its fields cannot be used in a menu beside it): no flyout under it
        rclick(lane0().querySelector("canvas.tu-loop")!);
        const laneItem = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")).find((e) => itemLine(e).trim().startsWith("Lane: "));
        check("Lane: has no menu beside it (it opens in place)", !!laneItem && !laneItem.closest(".psubwrap"), laneItem?.parentElement?.className ?? "none");
        closeMenu();
        // a swatch closes the menu (as every menu with swatches)
        rclick(header());
        document.querySelectorAll<HTMLElement>(".popup .pswatch")[2]?.click();
        check("a swatch of the lane menu closes the menu", !document.querySelector(".popup"), "");
        first().view.setChain(setTuringTable(first().view.chain(), tid, "hue", 0, -1));
        // a Sequence has no gated
        first().view.setChain({ ...addModule(emptyChain(), "sequence", 0), track: saved.track });
        rclick(card("Sequence").querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!);
        check("the lane menu of a Sequence has no gated", items()[1] === "length [main]" && !items().some((t) => t.startsWith("gated")), items().slice(0, 8).join(" | "));
        const removeLaneItem = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".popup:not(.flyout) button.pitem"))
          .find((button) => button.querySelector(".plabel")?.textContent === "remove this lane");
        turingBridge.current?.command(saved.track, "sequence", { op: "tape", lane: 0, steps: [100] });
        turingBridge.current?.command(saved.track, "sequence", { op: "tape", lane: 1, steps: [200] });
        api.flushHistory();
        removeLaneItem()?.click();
        const tapes = () => tapesOf(api.project().strips[0])?.sequence?.lanes.map((steps) => steps[0]).join(",");
        check("the lane context menu removes the named lane and its tape", tapes() === "200" && card("Sequence").querySelectorAll(".tu-lane").length === 1, tapes());
        rclick(card("Sequence").querySelector(".tu-hd")!);
        check("the lane context menu disables removal of the last lane", !!removeLaneItem()?.disabled);
        closeMenu();
        api.flushHistory();
        press("z", { ctrlKey: true });
        check("Undo restores the removed lane and its original tape", tapes() === "100,200" && card("Sequence").querySelectorAll(".tu-lane").length === 2, tapes());
        closeMenu();
        // duplicate lane: a lane at the end with the lane's settings and tape; add lane: a new lane takes the last lane's settings
        {
          first().view.setChain(setTuringTable(first().view.chain(), "sequence", "fmt", 1, 2));
          api.flushHistory();
          rclick(card("Sequence").querySelector<HTMLElement>('.tu-lane[data-lane="1"] .tu-hd')!);
          Array.from(document.querySelectorAll<HTMLButtonElement>(".popup:not(.flyout) button.pitem")).find((b) => b.querySelector(".plabel")?.textContent === "duplicate lane")?.click();
          closeMenu();
          const sq = () => first().view.chain().modules.find((x) => x.id === "sequence")!;
          check("duplicate lane: a third lane with the lane's tape and settings", tapes() === "100,200,200" && sq().tables!.fmt[2] === 2, `${tapes()} ${sq().tables!.fmt[2]}`);
          // (the lane's settings and its tape and memory, as an import brings them, are one step of the history)
          api.flushHistory();
          press("z", { ctrlKey: true });
          const undone = `${tapes()} ${card("Sequence").querySelectorAll(".tu-lane").length}`;
          press("Z", { ctrlKey: true, shiftKey: true });
          check("duplicate lane (as an import): one undo takes back the lane and its tape, one redo brings both", undone === "100,200 2" && tapes() === "100,200,200" && card("Sequence").querySelectorAll(".tu-lane").length === 3,
            `${undone} → ${tapes()} ${card("Sequence").querySelectorAll(".tu-lane").length}`);
          first().view.setChain(setTuringTable(first().view.chain(), "sequence", "fmt", 2, 1));
          card("Sequence").querySelector(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const add = [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")].find((item) => itemLine(item).trim() === "add lane");
          add?.click();
          closeMenu();
          check("add lane: the new lane takes the settings of the last lane", !!add && sq().tables!.fmt[3] === 1 && card("Sequence").querySelectorAll(".tu-lane").length === 4, `${!!add} ${sq().tables!.fmt[3]}`);
        }
        for (const [type, title] of [["sequence", "Sequence"], ["turing", "Turing"]]) {
          const chain = addModule({ ...emptyChain(), track: saved.track }, type, 0);
          const id = chain.modules[0].id;
          first().view.setChain(setTuringTable(chain, id, "fmt", 0, 1));
          const snap = (lane: number) => {
            rclick(card(title).querySelector<HTMLElement>(`.tu-lane[data-lane="${lane}"] .tu-hd`)!);
            return Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((el) => el.querySelector(".plabel")?.textContent === "snap");
          };
          check(`${title} shows Snap on both 7-bit and 14-bit lanes`, !!snap(0) && !!snap(1));
          snap(1)?.click();
          const values = first().view.chain().modules[0].tables!.snap;
          check(`${title} toggles Snap for the chosen lane only`, values[0] === 0 && values[1] === 1);
          closeMenu();
        }
        // copy, paste and clear slot on a Turing and a Sequence too, and play and cue
        for (const [type, title] of [["turing", "Turing"], ["sequence", "Sequence"]]) {
          first().view.setChain(addModule({ ...emptyChain(), track: saved.track }, type, 0));
          const sent: { op: string; slot?: number; steps?: unknown }[] = [];
          const real: TuringBridge = turingBridge.current!;
          turingBridge.current = { ...real, command: (t, id, cmd) => { sent.push(cmd); real.command(t, id, cmd); } };
          const slotMenu = (k: number): string[] => {
            rclick(card(title).querySelector<HTMLElement>(`.tu-slot[data-slot="${k}"]`)!);
            return Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((x) => itemLine(x).trim());
          };
          const item = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === label);
          // the active slot is what the lanes play: red as a Sequencer's playing slot, the others not
          const redSlots = (): string => Array.from(card(title).querySelectorAll<HTMLElement>(".tu-slot.playing")).map((x) => x.dataset.slot).join(",");
          // (the slots are painted when the lanes' state comes: a few frames)
          for (let k = 0; k < 30 && redSlots() === ""; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
          const reds = redSlots();
          check(`${title}: the active slot is painted as playing (red)`, reds === "0", reds);
          const items = slotMenu(1);
          item("copy slot")?.click();
          closeMenu();
          slotMenu(4);
          item("paste slot")?.click();
          closeMenu();
          const pasted = sent.filter((c) => c.op === "slotLane" && c.slot === 4).length;
          sent.length = 0;
          slotMenu(4);
          item("clear slot")?.click();
          closeMenu();
          const cleared = sent.filter((c) => c.op === "slotLane" && c.slot === 4 && c.steps === null).length;
          turingBridge.current = real;
          // (play now, cue legato and cue restart on every module with a slot switch, as on the Sequencer)
          check(`${title}: a slot's menu has play now, cue legato, cue restart, copy, paste and clear slot; paste and clear send the slot's lanes`,
            ["play now", "cue legato", "cue restart", "copy slot", "paste slot", "clear slot"].every((x) => items.includes(x)) && pasted === 2 && cleared === 2, `${items.join(" | ")} ${pasted} ${cleared}`);
        }
        // Mix and Progress: copy, paste and clear slot too
        for (const [type, title] of [["mix", "Mix"], ["progress", "Progress"]]) {
          let chain = addModule({ ...emptyChain(), track: saved.track }, type, 0);
          if (type === "progress") chain = storeProgressSlot(chain, chain.modules[0].id, 3);
          first().view.setChain(chain);
          const el = card(title).querySelector<HTMLElement>('.tu-slot[data-slot="3"]');
          if (el) rclick(el);
          const items = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((x) => itemLine(x).trim());
          if (type === "progress") Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === "clear slot")?.click();
          closeMenu();
          const emptied = type !== "progress" || !first().view.chain().modules[0].memory?.[3];
          check(`${title}: a slot's menu has copy, paste and clear slot`, !!el && ["copy slot", "paste slot", "clear slot"].every((x) => items.includes(x)) && emptied, `${items.join(" | ")} ${emptied}`);
          if (type === "progress") check("Progress: a slot's menu has play now, cue legato and cue restart", ["play now", "cue legato", "cue restart"].every((x) => items.includes(x)), items.join(" | "));
        }
        {
          // show values: a switch in the lane menu; the bars stay, the value of each step is written on them
          const chain = addModule({ ...emptyChain(), track: saved.track }, "sequence", 0);
          const id = chain.modules[0].id;
          first().view.setChain(setTuringTable(chain, id, "fmt", 0, 2));
          const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
          await frames();
          const cv = () => card("Sequence").querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] canvas.tu-loop')!;
          const pixels = (): number => {
            const c = cv();
            const d = c.getContext("2d")?.getImageData(0, 0, c.width, c.height).data;
            let h = 0;
            if (d) for (let k = 0; k < d.length; k += 4) h = (h * 31 + d[k] + d[k + 3]) >>> 0;
            return h;
          };
          const before = pixels();
          rclick(card("Sequence").querySelector<HTMLElement>('.tu-lane[data-lane="0"] .tu-hd')!);
          const item = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((el) => el.querySelector(".plabel")?.textContent === "show values");
          item?.click();
          closeMenu();
          await frames();
          check("the lane menu has show values; it switches the lane's labels on", !!item && first().view.chain().modules[0].tables!.showvalues[0] === 1);
          check("show values writes on the lane's canvas", pixels() !== before, `${before}`);
          // (the hover in edit mode: only the value a click sets, the step's own is on its bar)
          {
            const c = cv();
            const box = c.getBoundingClientRect();
            c.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: box.left + box.width / 32, clientY: box.top + box.height / 2 }));
            const text = document.querySelector<HTMLElement>(".tu-tip")?.textContent ?? "";
            c.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
            check("show values: the hover says only the value a click sets (the step's own is on its bar)", text !== "" && !text.includes("("), text);
          }
        }
        for (const [type, title] of [["sequence", "Sequence"], ["turing", "Turing"]]) {
          let chain = addModule({ ...emptyChain(), track: saved.track }, type, 0);
          chain = setTuringTable(setTuringTable(setTuringTable(setTuringTable(chain, type, "fmt", 0, 1),
            type, "high", 0, 15 * 128), type, "displayLow", 0, 1), type, "displayHigh", 0, 16);
          first().view.setChain(chain);
          const lane = () => card(title).querySelector<HTMLElement>('.tu-lane[data-lane="0"]')!;
          lane().querySelector<HTMLButtonElement>(".tu-selbtn.on")?.click();
          const resetStep = () => {
            const canvas = lane().querySelector("canvas.tu-loop")!;
            const box = canvas.getBoundingClientRect();
            const pointer = { bubbles: true, cancelable: true, button: 0, pointerId: 31, pointerType: "mouse",
              clientX: box.left + box.width / 32, clientY: box.top + box.height / 2 };
            for (let press = 0; press < 2; press++) {
              canvas.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
              canvas.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
            }
          };
          const tape = () => tapesOf(api.project().strips[0])?.[type]?.lanes[0];
          const seed = () => turingBridge.current?.command(saved.track, type, { op: "set", lane: 0, at: 0, value: 128 });
          seed();
          rclick(lane().querySelector(".tu-hd")!);
          enter("defaults", "8 12");
          closeMenu();
          resetStep();
          check(`${title} double-click writes the first lane default in its display range`, tape()?.[0] === 7 * 128, String(tape()?.[0]));
          resetStep();
          check(`${title} double-click cycles to the second lane default`, tape()?.[0] === 11 * 128, String(tape()?.[0]));
          const steps = tape() ?? [];
          first().view.setActivity(type, {
            rev: 1, vrev: 1, rec: false, lanes: [{ steps, length: 16, head: 0 }],
            filled: [], active: -1, selected: -1,
          });
          const canvas = lane().querySelector("canvas.tu-loop")!;
          const box = canvas.getBoundingClientRect();
          canvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
            clientX: box.left + box.width / 32, clientY: box.top + box.height / 2 }));
          // (the step menu sets the default from a step; the defaults field is the lane's, in the lane menu)
          check(`${title} step menu offers set default, the lane's defaults field is not in it`, !field("defaults") && Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).some((item) => itemLine(item).trim() === "set default"));
          Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((item) => itemLine(item).trim() === "set default")?.click();
          rclick(lane().querySelector(".tu-hd")!);
          check(`${title} Set default captures the step as the only default`, field("defaults")?.value === "12");
          closeMenu();
          rclick(lane().querySelector(".tu-hd")!);
          enter("defaults", "");
          closeMenu();
          rclick(lane().querySelector(".tu-hd")!);
          check(`${title} clearing the defaults in the lane menu empties the field`, field("defaults")?.value === "");
          closeMenu();
          seed();
          resetStep();
          check(`${title} clearing defaults leaves normal step editing`, tape()?.[0] === 960, String(tape()?.[0]));
        }
        for (const [type, title, outputs] of [
          ["sequence", "Sequence", ["tape 1"]],
          ["turing", "Turing", ["cv 1", "tape 1"]],
        ] as const) {
          const chain = addModule({ ...emptyChain(), track: saved.track }, type, 0);
          first().view.setChain(setShowOuts(setTuringTable(chain, type, "hue", 0, 205), type, true));
          const fill = (out: string) => card(title).querySelector(`.outscol [data-out="${out}"] svg text`)?.getAttribute("fill");
          check(`${title} output labels use their own lane's colour`,
            outputs.every((out) => fill(out) === colourOf(205)) && fill("tape 2") !== colourOf(205));
        }
        for (const [type, title] of [["sequence", "Sequence"], ["turing", "Turing"]]) {
          let chain = addModule({ ...emptyChain(), track: saved.track }, type, 0);
          const stepMenu = () => {
            const canvas = card(title).querySelector<HTMLCanvasElement>('.tu-lane[data-lane="0"] canvas.tu-loop')!;
            const box = canvas.getBoundingClientRect();
            canvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
              clientX: box.left + box.width / 32, clientY: box.top + box.height / 2 }));
          };
          const step = () => tapesOf(api.project().strips[0])?.[type]?.lanes[0]?.[0];
          first().view.setChain(setTuringTable(chain, type, "high", 0, 3000));
          stepMenu();
          const value = field("value")!;
          const typeValue = (text: string) => {
            value.value = text;
            value.dispatchEvent(new Event("input", { bubbles: true }));
          };
          typeValue("16384");
          check(`${title} step value above the 14-bit limit is red`, value.classList.contains("bad") && !value.classList.contains("warn"));
          value.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          check(`${title} step menu rejects the out-of-format value and stays open`, value.isConnected && step() !== 16384);
          typeValue("3421");
          check(`${title} valid step value outside the lane range is orange`, value.classList.contains("warn") && !value.classList.contains("bad"));
          value.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          check(`${title} step menu accepts the orange value`, step() === 3421 && !value.isConnected, String(step()));
          chain = setTuringTable(first().view.chain(), type, "fmt", 0, 2);
          first().view.setChain(chain);
          stepMenu();
          enter("value", "C3");
          check(`${title} step menu accepts a note name in pitch format`, step() === fromDisplay(2, parseNote("C3")!), String(step()));
        }
        for (const [type, title] of [["sequence", "Sequence"], ["turing", "Turing"]]) {
          let chain = addGroup(addModule({ ...emptyChain(), track: saved.track }, type, 0), type);
          chain = setShowOuts(chain, type, true);
          first().view.setChain(chain);
          const label = (id: string) => card(title).querySelector(`.outscol [data-out="${id}"] svg text`)?.textContent;
          const edit = (text: string): HTMLInputElement => {
            const input = field("name")!;
            input.focus();
            input.value = text;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            return input;
          };
          const group = () => card(title).querySelector('.tu-filter[data-filter="1"]')!;
          const lane = () => card(title).querySelector('.tu-lane[data-lane="0"] .tu-hd')!;
          check(`an unnamed ${title} tape is labelled cv 1 tape`, label("tape 1") === "cv 1 tape");
          rclick(group());
          const duplicate = edit("step");
          check(`${title} group name turns red before Enter for an existing output`, duplicate.classList.contains("bad"));
          duplicate.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          check(`${title} rejects a duplicate group name and keeps its field open`, !!field("name") && label("group 1") === "group 1");
          const colour = () => document.querySelector<HTMLButtonElement>(".popup .pswatch")!;
          const pickColour = () => {
            const swatch = colour();
            swatch.focus();
            swatch.click();
          };
          edit("Beats");
          const swatch = colour();
          swatch.focus();
          const module = first().view.chain().modules[0];
          check(`${title} applies the group name on blur before the next control activates`,
            module.groupLooks?.[1]?.name === "Beats" && swatch.isConnected);
          swatch.click();
          check(`${title} a colour click applies a valid pending group name`, label("group 1") === "Beats" && !field("name"));
          rclick(group());
          const invalid = edit("step");
          colour().focus();
          check(`${title} invalid group edit reverts on blur`, invalid.value === "Beats" && !invalid.classList.contains("bad"));
          pickColour();
          rclick(group());
          check(`${title} an invalid group draft reopens as the saved name`, field("name")?.value === "Beats" && !field("name")?.classList.contains("bad"));
          closeMenu();
          rclick(lane());
          const laneDuplicate = edit("Beats");
          check(`${title} rejects a lane name taken by a group as it is typed`, laneDuplicate.classList.contains("bad"));
          laneDuplicate.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          check(`${title} keeps a duplicate lane name open`, !!field("name"));
          edit("Kick");
          pickColour();
          check(`${title} a colour click applies the valid lane name to its outputs`,
            label("tape 1") === "Kick tape" &&
            (type !== "turing" || label("cv 1") === "Kick"));
          rclick(lane());
          edit("Beats");
          document.querySelector<HTMLButtonElement>(".popup .pclose")!.click();
          rclick(lane());
          check(`${title} closing an invalid lane draft restores the saved name`, field("name")?.value === "Kick");
          closeMenu();
        }
        // one page: no tabs, no lanes page; a Turing with 16 lanes is as wide as a new one; a project saved on the lanes page loads on the one page
        first().view.setChain({ ...addModule(emptyChain(), "turing", 0), track: saved.track });
        // (the display: more lanes have more input slots, which take columns of their own)
        const dispW = () => card("Turing").querySelector<HTMLElement>(".display.turing")!.offsetWidth;
        const w4 = dispW();
        check("a Turing has one page: no tabs", !card("Turing").querySelector(".dr-tabs") && !!card("Turing").querySelector(".tu-lanes"), "");
        let many = first().view.chain();
        for (let k = 0; k < 12; k++) many = addLane(many, many.modules[0].id);
        first().view.setChain(many);
        check("the display of a Turing with 16 lanes is as wide as a new one's", dispW() === w4, `${w4} ${dispW()}`);
        const old = first().view.chain();
        first().view.setChain({ ...old, modules: old.modules.map((x) => ({ ...x, choices: [...(x.choices ?? []).filter((c) => c.id !== "page"), { id: "page", label: "page", options: ["main", "lanes"], value: 1 }] })) });
        check("a Turing saved on its lanes page shows the one page", !card("Turing").querySelector(".dr-tabs") && !!card("Turing").querySelector(".tu-lanes"), "");
        // the memory blocks of other modules have the Turing's sizes: its slots, and edit buttons of a normal row's height (not stretched)
        {
          let mc = addModule(addModule(addModule(emptyChain(), "turing", 0), "progress", 1), "mix", 2);
          first().view.setChain({ ...mc, track: saved.track });
          const slotH = (title: string) => Math.round(card(title).querySelector<HTMLElement>(".tu-memgroup .tu-slot")!.getBoundingClientRect().height);
          const editH = (title: string) => Math.max(...Array.from(card(title).querySelectorAll<HTMLElement>(".tu-editgroup .tu-btn")).map((b) => Math.round(b.getBoundingClientRect().height)));
          const t = slotH("Turing");
          const te = editH("Turing");
          check("the memory slots of Progress and Mix are as high as the Turing's", slotH("Progress") === t && slotH("Mix") === t, `${t} ${slotH("Progress")} ${slotH("Mix")}`);
          // the edit block fills the rest of the column, its buttons take the room; the buttons of a row are equally wide, so the two above stand over the four below
          const fills = (title: string) => {
            const side = card(title).querySelector<HTMLElement>(".tu-side")!.getBoundingClientRect();
            const ed = card(title).querySelector<HTMLElement>(".tu-editgroup")!.getBoundingClientRect();
            return Math.abs(side.bottom - ed.bottom) <= 2;
          };
          check("the edit block of Progress fills the rest of the column, its buttons taller than a row; Mix's buttons are a row high", fills("Progress") && editH("Progress") > te && editH("Mix") === te, `${fills("Progress")} ${editH("Progress")} ${editH("Mix")} ${te}`);
          const rowsEven = (title: string) => Array.from(card(title).querySelectorAll<HTMLElement>(".tu-editgroup > .tu-row")).every((row) => {
            const ws = Array.from(row.children).map((c) => Math.round((c as HTMLElement).getBoundingClientRect().width));
            return Math.max(...ws) - Math.min(...ws) <= 1;
          });
          const rowWidths = (title: string) => Array.from(card(title).querySelectorAll<HTMLElement>(".tu-editgroup > .tu-row")).map((row) => Array.from(row.children).map((c) => Math.round((c as HTMLElement).getBoundingClientRect().width)).join("/")).join(" | ");
          check("the buttons of each row of Progress's edit block are equally wide", rowsEven("Progress"), rowWidths("Progress"));
          mc = emptyChain();
        }
        first().view.setChain(saved);
      }
      const hdr = card("Turing").querySelector<HTMLElement>(".tu-lane .tu-hd")!;
      const hb = hdr.getBoundingClientRect();
      const ev = (type: string, y: number, buttons: number): void => { hdr.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: hb.left + 4, clientY: y, button: 0, buttons, pointerId: 1, pointerType: "mouse" })); };
      ev("pointerdown", hb.bottom - 2, 1);
      ev("pointermove", hb.bottom - 2 - hb.height * 1.5, 1);
      ev("pointerup", hb.bottom - 2 - hb.height * 1.5, 0);
      check("dragging a Turing lane header up scrolls the lanes", shown() !== before, `${before} -> ${shown()}`);
      first().view.setChain(saved);
    }

    {
      // Scale: the piano keys of the strip: a press holds a key, Shift latches it, a long press does not, the name of the lowest key drags the octave, Page up/down move it
      const saved = first().view.chain();
      first().view.setChain({ ...clearScaleLatched(addModule(emptyChain(), "scale", 0), "scale"), track: saved.track });
      const key = (pc: number): HTMLElement => card("Scale").querySelector<HTMLElement>(`.w-cell.key[data-key="k${pc}"]`)!;
      check("the Scale is the keyboard of twelve keys, five of them black, and no weight fields while the weights are off", card("Scale").querySelectorAll(".w-cell.key").length === 12 && card("Scale").querySelectorAll(".w-cell.key.black").length === 5 && card("Scale").querySelectorAll(".w-cell.vfield").length === 0, `${card("Scale").querySelectorAll(".w-cell.key").length}`);
      const tab = (name: string): number[] => first().view.chain().modules[0].tables?.[name] ?? [];
      const knobOf = (): number => first().view.chain().modules[0].knobs.find((k) => k.id === "octave")?.value ?? -9;
      const sp = (type: string, el: Element, extra: object = {}): void => void el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 31, pointerType: "mouse", ...extra }));
      sp("pointerdown", key(7));
      check("a press holds the key (G)", tab("held")[7] > 0 && key(7).classList.contains("on"), String(tab("held")[7]));
      sp("pointerup", key(7));
      check("and lets it go again", tab("held")[7] === 0 && !key(7).classList.contains("on"), String(tab("held")[7]));
      sp("pointerdown", key(7), { shiftKey: true });
      sp("pointerup", key(7), { shiftKey: true });
      check("Shift and a press latches it", tab("latched")[7] > 0 && key(7).classList.contains("latched"), String(tab("latched")[7]));
      sp("pointerdown", key(7));
      sp("pointerup", key(7));
      check("a press on a latched key lets it go", tab("latched")[7] === 0, String(tab("latched")[7]));
      // a long press: any timer it starts is run by hand; the key is not latched (latch mode in the menu is the latch for a finger)
      const realTimeout = window.setTimeout;
      const timer: { fire: (() => void) | null } = { fire: null };
      (window as unknown as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
        timer.fire = fn;
        return 1;
      };
      sp("pointerdown", key(4));
      (window as unknown as { setTimeout: unknown }).setTimeout = realTimeout;
      timer.fire?.();
      check("a long press does not latch the key (E): it plays while it is held", tab("latched")[4] === 0 && tab("held")[4] > 0, `${tab("latched")[4]} ${tab("held")[4]}`);
      sp("pointerup", key(4));
      check("and it goes when it is let go", tab("latched")[4] === 0 && tab("held")[4] === 0, `${tab("latched")[4]} ${tab("held")[4]}`);
      sp("pointerdown", key(6));
      check("a black key is a key of its own", tab("held")[6] > 0, String(tab("held")[6]));
      sp("pointerup", key(6));
      // the octave: Page down over the keys, and a drag on the name of the lowest key
      const o0 = knobOf();
      check("the lowest key shows its name", (key(0).querySelector(".k-label")?.textContent ?? "") === `C${o0}`, key(0).querySelector(".k-label")?.textContent ?? "");
      key(3).dispatchEvent(new PointerEvent("pointerenter", { pointerId: 32, pointerType: "mouse" }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
      check("Page down over the keys moves the octave down", knobOf() === o0 - 1, `${o0} ${knobOf()}`);
      key(3).dispatchEvent(new PointerEvent("pointerleave", { pointerId: 32, pointerType: "mouse" }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true, cancelable: true }));
      check("and not when the pointer is elsewhere", knobOf() === o0 - 1, `${o0} ${knobOf()}`);
      const label = key(0).querySelector(".k-label")!;
      label.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 10, clientY: 100, button: 0, buttons: 1, pointerId: 33, pointerType: "mouse" }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 10, clientY: 70, pointerId: 33 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 33 }));
      check("a drag up on the name of the lowest key raises the octave and plays nothing", knobOf() > o0 - 1 && tab("held").every((v) => v === 0), `${o0} ${knobOf()}`);
      first().view.setChain(saved);
    }
    {
      // Cerberus: the button of the pool says `pool`, is dim while a pitch or a pool is not connected, and is not dim when both are
      const saved = first().view.chain();
      let c3 = addModule(addModule({ ...emptyChain(), track: saved.track }, "keys", 0), "cerberus", 1);
      first().view.setChain(c3);
      const cer = (): HTMLElement => Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Cerberus")!;
      const poolBtn = (): HTMLElement => cer().querySelector<HTMLElement>('.w-cell.button[data-slot="toggle"]')!;
      check("the pool button says pool, with no name above it", (poolBtn().textContent ?? "").trim() === "pool", poolBtn().textContent ?? "");
      check("it is dim while there is no pool connected", poolBtn().classList.contains("off"));
      c3 = setConn(first().view.chain(), c3.modules[1].id, { slot: "pool" }, { module: c3.modules[0].id, out: "pitch" });
      first().view.setChain(c3);
      check("and not dim when pitch and pool are connected", !poolBtn().classList.contains("off"));
      first().view.setChain(saved);
    }
    {
      // the cable mode that was ignore is called locked: the cable alone is the value, and the knob cannot be dragged
      const saved = first().view.chain();
      let c3 = addModule(addModule({ ...emptyChain(), track: saved.track }, "math", 0), "arp", 1);
      c3 = setConn(c3, c3.modules[1].id, { knob: "glen" }, { module: c3.modules[0].id, out: "r1" });
      c3 = setListMode(c3, c3.modules[1].id, "glen", 0);
      first().view.setChain(c3);
      const arpCard = card("Arp");
      const knobCell = arpCard.querySelector<HTMLElement>('.knob[data-knob="glen"]')!;
      knobCell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const modes = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => itemLine(e).trim()).filter((t) => t.includes("cable:"));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      check("the cable modes of a knob say locked, not ignore", modes.some((t) => t.includes("cable: locked")) && !modes.some((t) => t.includes("ignore")), modes.join(" | "));
      const dial = knobCell.querySelector<HTMLElement>(".knob-dial")!;
      const db = dial.getBoundingClientRect();
      const v0 = first().view.chain().modules[1].knobs.find((k) => k.id === "glen")!.value;
      dial.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 41, pointerType: "mouse", clientX: db.left + 5, clientY: db.top + 5 }));
      for (const dy of [10, 40, 80]) knobCell.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 1, pointerId: 41, pointerType: "mouse", clientX: db.left + 5, clientY: db.top + 5 - dy }));
      knobCell.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 41, pointerType: "mouse" }));
      check("a knob in locked does not move when dragged", first().view.chain().modules[1].knobs.find((k) => k.id === "glen")!.value === v0, String(first().view.chain().modules[1].knobs.find((k) => k.id === "glen")!.value));
      first().view.setChain(saved);
    }
    {
      // a button of the live processing takes a cable: its menu connects it and offers the modes; it shows the option its cable makes; locked, a click changes nothing
      const saved = first().view.chain();
      let cc = addModule(addModule({ ...emptyChain(), track: saved.track }, "knobs", 0), "arp", 1);
      first().view.setChain(cc);
      const btn = (id: string) => card("Arp").querySelector<HTMLElement>(`.w-cell.button[data-slot="${id}"]`)!;
      const menuOf = (id: string): string[] => {
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        btn(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const items = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")).map((e) => itemLine(e).trim());
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        return items;
      };
      const orderMenu = menuOf("direction");
      check("the menu of a button that takes a cable has connect, connect to and disconnect", orderMenu.includes("connect") && orderMenu.some((t) => t.startsWith("connect to")) && orderMenu.includes("disconnect"), orderMenu.join(" | "));
      first().view.setChain(setChoice(first().view.chain(), cc.modules[1].id, "direction", 6));
      const viewMenu = menuOf("view");
      check("a button of editing (the Arp's view) takes no cable", !viewMenu.includes("connect"), viewMenu.join(" | "));
      first().view.setChain(setChoice(first().view.chain(), cc.modules[1].id, "direction", 0));
      // a Knobs knob at 3 (7 bit: 384 on the cable) is index 3 of the order
      const kid = cc.modules[0].knobs[0].id;
      cc = setKnob(first().view.chain(), cc.modules[0].id, kid, 3);
      cc = setChoiceConn(cc, cc.modules[1].id, "direction", { module: cc.modules[0].id, out: cc.modules[0].outputs[0] });
      first().view.setChain(cc);
      const connected = menuOf("direction");
      check("while connected its menu has the modes, offset ticked", connected.includes("✓ cable: offset") && connected.some((t) => t.endsWith("cable: locked")), connected.join(" | "));
      check("a connected button wears the colour of its source", btn("direction").classList.contains("linked"), btn("direction").className);
      first().view.setChain(setChoiceMode(first().view.chain(), cc.modules[1].id, "direction", 0));
      api.tick(performance.now());
      check("it shows the option its cable makes (locked, index 3)", (btn("direction").querySelector(".b-label")?.textContent ?? "") === "pend. ×2", btn("direction").querySelector(".b-label")?.textContent ?? "");
      const v0 = first().view.chain().modules[1].choices!.find((x) => x.id === "direction")!.value;
      btn("direction").querySelector<HTMLElement>(".b-box")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      btn("direction").click();
      check("locked, a click changes nothing and the button is dimmed", first().view.chain().modules[1].choices!.find((x) => x.id === "direction")!.value === v0 && btn("direction").classList.contains("dimmed"), `${v0} ${btn("direction").className}`);
      // a button drawn with an icon (the Echo's shape) and its tooltip follow the cable too
      {
        let ec = addModule(addModule({ ...emptyChain(), track: saved.track }, "knobs", 0), "echo", 1);
        const kk = ec.modules[0];
        ec = setKnob(ec, kk.id, kk.knobs[0].id, 1);
        ec = setChoiceMode(setChoiceConn(ec, ec.modules[1].id, "panshape", { module: kk.id, out: kk.outputs[0] }), ec.modules[1].id, "panshape", 0);
        first().view.setChain(ec);
        api.tick(performance.now());
        const shape = card("Echo").querySelector<HTMLElement>('.w-cell.button[data-slot="panshape"]')!;
        const points = shape.querySelector("polyline")?.getAttribute("points") ?? "";
        check("a button with an icon shows the icon of the option its cable makes (rising ramp), and its tooltip shows the source and option", points === "0.5,3.5 9.5,0.5" && shape.title.includes("Knobs ›") && shape.title.includes("rising ramp"), `${points} | ${shape.title}`);
      }
      first().view.setChain(saved);
    }
    {
      // a field or knob that is connected says what it is connected to in its tooltip, not how to use it
      const saved = first().view.chain();
      let c2 = addModule(addModule({ ...emptyChain(), track: saved.track }, "math", 0), "math", 1);
      // (a Math operand is cabled on its slot)
      c2 = setConn(c2, c2.modules[1].id, { slot: "a1" }, { module: c2.modules[0].id, out: "r1" });
      first().view.setChain(c2);
      const second = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).filter((e) => e.querySelector(".mtitle")?.textContent === "Math")[1];
      const aField = second.querySelector<HTMLElement>('.w-cell.vfield[data-field="a"]')!;
      const bField = second.querySelector<HTMLElement>('.w-cell.vfield[data-field="b"]')!;
      check("a number field that is connected says where it comes from", aField.title.includes("Math") && aField.title.includes("r1"), aField.title);
      check("one that is not connected still says how to use it", bField.title.includes("drag"), bField.title);
      first().view.setChain(saved);
    }
    {
      const saved = first().view.chain();
      let math = addModule({ ...emptyChain(), track: saved.track }, "math", 0);
      math = setChoice(math, "math", "operation", 0);
      math = setKnob(math, "math", "b", 63);
      first().view.setChain(math);
      const field = (id: string) => card("Math").querySelector<HTMLElement>(`[data-field="${id}"]`)!;
      const input = (id: string) => field(id).querySelector<HTMLInputElement>("input")!;
      const menu = (el: HTMLElement) => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const pick = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"))
        .find((item) => item.textContent?.trim() === label)?.click();
      check("Math shows all six named inputs", ["a1", "b1", "a2", "b2", "a3", "b3"]
        .every((id) => card("Math").querySelector(`.ins [data-slot="${id}"]`)));
      menu(field("a"));
      pick("7-bit");
      menu(field("a"));
      const valueEntry = menuField("value");
      if (valueEntry) {
        valueEntry.value = "64";
        valueEntry.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      api.tick(performance.now());
      check("A 7-bit Math field stores 64 as 8192 and shows 64", input("a").value === "64" &&
        first().view.chain().modules[0].knobs.find((knob) => knob.id === "a")?.value === 8192, input("a").value);
      menu(field("a"));
      pick("14-bit");
      check("Changing an operand to 14-bit shows its existing 14-bit value", input("a").value === "8192", input("a").value);
      menu(field("r1"));
      pick("7-bit");
      api.tick(performance.now());
      check("The result field has its own 7-bit setting", input("r1").value === "64", input("r1").value);
      menu(card("Math").querySelector<HTMLElement>(".mhead")!);
      const floating = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"))
        .find((item) => itemLine(item).startsWith("float ("));
      floating?.click();
      check("Math can enable floating-point intermediates from its module menu",
        first().view.chain().modules[0].tables?.mathFloat?.[0] === 1);
      let wired = addModule(first().view.chain(), "math", 1);
      const source = wired.modules[0].id;
      const dest = wired.modules[1].id;
      wired = setConn(wired, dest, { slot: "a1" }, { module: source, out: "r1" });
      first().view.setChain(wired);
      api.tick(performance.now());
      const connected = first().el.querySelector<HTMLInputElement>(`.mod[data-id="${dest}"] [data-field="a"] input`);
      check("A connected Math operand displays the cable value and disables entry",
        connected?.value === "8192" && connected.getAttribute("aria-disabled") === "true", connected?.value);
      first().view.setChain(saved);
    }
    {
      // the Curve module: the curve of its knob in a square box, the knob right under it, and a drag on the knob bends the curve at once
      const saved = first().view.chain();
      const track = api.rows()[0].name;
      first().view.setChain({ ...addModule(addModule({ ...emptyChain(), track }, "midi-in", 0), "curve", 1), track });
      const box = () => card("Curve").querySelector<HTMLElement>(".w-cell.plot")!;
      const pathD = () => box().querySelector("path.plot-line")?.getAttribute("d") ?? "";
      const unit = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      const r = box().getBoundingClientRect();
      check("a Curve shows its curve in a square box of 2 grid units (one column), the knob right under it", Math.abs(r.width / unit - 8) < 0.2 && Math.abs(r.height / unit - 8) < 0.2 && card("Curve").querySelector<HTMLElement>('.knob[data-knob="curve"]')!.getBoundingClientRect().top >= r.bottom - 1, `${r.width / unit}x${r.height / unit}`);
      check("only the curve is in the box (no line in the middle, no other line), from the lower left to the upper right", box().querySelector(".plot-centre") === null && box().querySelector("path.plot-diag") === null && box().querySelectorAll("path").length === 2 && pathD().startsWith("M -1 100") && pathD().endsWith("L 1 0"), pathD().slice(0, 40));
      check("at 50 % the curve is the straight line itself (it goes through the middle of the box)", pathD().includes("L 0 50") && box().dataset.curve === "50", pathD());
      check("the curve is as thick and as bright as the velocity curve of the Drums module: 2 pixels, in the bright colour of the module (its bar on top), in the grey frame of a display", Math.abs(parseFloat(getComputedStyle(box().querySelector("path.plot-line")!).strokeWidth) - theme.display.curve.bright.width * unit) < 0.2 && getComputedStyle(box().querySelector("path.plot-line")!).stroke === getComputedStyle(card("Curve")).borderTopColor && parseFloat(getComputedStyle(box().querySelector(".d-box")!).borderTopWidth) > 0, `${getComputedStyle(box().querySelector("path.plot-line")!).strokeWidth} ${getComputedStyle(box().querySelector("path.plot-line")!).stroke} ${getComputedStyle(card("Curve")).borderTopColor}`);
      // the line lies a hair inside the frame: it does not touch it on any side
      {
        const lineR = box().querySelector("path.plot-line")!.getBoundingClientRect();
        const frameR = box().querySelector(".d-box")!.getBoundingClientRect();
        check("a tiny gap lies between the curve and the frame: it does not touch it on any side", lineR.left - frameR.left > 0.5 && frameR.right - lineR.right > 0.5 && lineR.top - frameR.top > 0.5 && frameR.bottom - lineR.bottom > 0.5, `${lineR.left - frameR.left} ${frameR.right - lineR.right} ${lineR.top - frameR.top} ${frameR.bottom - lineR.bottom}`);
      }
      // at the ends the curve is one flat line, as the velocity curve of the Drums module: nothing goes through at 0 %, everything is at the top at 100 %
      const curveId = (): string => first().view.chain().modules.find((x) => x.type === "curve")!.id;
      const ys = (): number[] => [...pathD().matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)].map((g) => Number(g[2]));
      first().view.setChain(setKnob(first().view.chain(), curveId(), "curve", 0));
      check("at 0 % the curve is the flat line along the bottom alone (nothing goes through, not even the greatest value)", ys().every((y) => y === 100) && box().dataset.curve === "0", pathD().slice(0, 40));
      first().view.setChain(setKnob(first().view.chain(), curveId(), "curve", 100));
      check("at 100 % it is the flat line along the top alone (everything at the top, whatever comes in: no step up at its left end)", ys().every((y) => y === 0) && box().dataset.curve === "100", pathD().slice(0, 40));
      first().view.setChain(setKnob(first().view.chain(), curveId(), "curve", 50));
      check("back at 50 % it is the straight line again", pathD().includes("L 0 50"), pathD().slice(0, 40));
      const knob = (): HTMLElement => card("Curve").querySelector<HTMLElement>('.knob[data-knob="curve"]')!;
      knob().querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 31, clientX: 100, clientY: 300 }));
      knob().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 31, clientX: 100, clientY: 340 }));
      const bent = pathD();
      knob().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 31, clientX: 100, clientY: 340 }));
      check("a drag on the knob bends the curve at once, without a redraw of the page", bent.startsWith("M -1 100") && !bent.includes("L 0 50"), bent.slice(0, 40));
      first().view.setChain(saved);
    }

    {
      // Scenes and the Crossfader module: the knobs and choices that are in both scenes follow the position; one drag is one step of the undo history
      const saved = first().view.chain();
      const track = api.rows()[0].id;
      const named = api.rows()[0].name;
      first().view.setChain({ ...addModule(addModule({ ...emptyChain(), track: named }, "math", 0), "crossfader", 1), track: named });
      const mod = (type: string) => first().view.chain().modules.find((m) => m.type === type)!;
      const mid = mod("math").id;
      const knobV = (id: string): number => mod("math").knobs.find((k) => k.id === id)!.value;
      const choiceV = (id: string): number => mod("math").choices!.find((x) => x.id === id)!.value;
      // the menu of a knob or a number field offers the scenes: a new scene with its value, then the values are stored from there
      Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Math")!.querySelector<HTMLElement>('.w-cell.vfield[data-field="a"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("the menu of a number field has the entry scenes", (document.querySelector(".popup")?.textContent ?? "").includes("scenes"), document.querySelector(".popup")?.textContent ?? "");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 41, pointerType: "mouse" }));
      let sc = addScene(addScene(newScenes()));
      sc = storeValue(storeValue(sc, 0, widgetKey(track, mid, "knob", "a"), 10), 1, widgetKey(track, mid, "knob", "a"), 30);
      sc = storeValue(sc, 0, widgetKey(track, mid, "knob", "b"), 5);
      sc = storeValue(storeValue(sc, 0, widgetKey(track, mid, "choice", "operation"), 0), 1, widgetKey(track, mid, "choice", "operation"), 3);
      api.setScenes(sc);
      api.flushHistory();
      const t0 = performance.now();
      api.tick(t0 + 50);
      check("a Crossfader that is seen for the first time writes nothing", knobV("a") === 4 && choiceV("operation") === 2, `${knobV("a")} ${choiceV("operation")}`);
      first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 8192));
      api.tick(t0 + 150);
      check("the position morphs a knob that is in both scenes (10 to 30, half way: 20)", knobV("a") === 20, String(knobV("a")));
      check("a knob that is in one scene only is not touched", knobV("b") === 4, String(knobV("b")));
      check("a choice jumps at the switch point (50 %): the position is just above it", choiceV("operation") === 3, String(choiceV("operation")));
      // the frames: a widget that is in a scene has a thin frame; the one that a Crossfader wrote has the colour of its transient; moved by hand it is grey again
      {
        const mathEl = (): HTMLElement => Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Math")!;
        const frame = (id: string): HTMLElement | null => mathEl().querySelector<HTMLElement>(`.w-cell[data-skey$="knob${id}"]`);
        check("a widget that is in a scene has a frame, one that is not has none", frame("a")?.classList.contains("in-scene") === true && frame("c")?.classList.contains("in-scene") === false, `${frame("a")?.className} | ${frame("c")?.className}`);
        check("the frame of a widget that a Crossfader wrote has the colour of its transient", (frame("a")?.style.getPropertyValue("--sf") ?? "").includes("color-mix"), frame("a")?.getAttribute("style") ?? "");
        first().view.setChain(setKnob(first().view.chain(), mid, "a", 3));
        api.tick(t0 + 160);
        check("moved by hand it is grey again", (frame("a")?.style.getPropertyValue("--sf") ?? "") === "", frame("a")?.getAttribute("style") ?? "");
        // the menu of the widget: scenes > sync to Cross brings the value back that the Crossfader writes (10 .. 30 at the middle: 20)
        const popupButton = (text: string): HTMLButtonElement | undefined => Array.from(document.querySelectorAll<HTMLButtonElement>(".popup button.pitem")).find((b) => (b.textContent ?? "").includes(text));
        mathEl().querySelector<HTMLElement>('.w-cell.vfield[data-field="a"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        popupButton("scenes")?.click();
        const syncItem = popupButton("sync to Cross");
        check("the menu has sync to Cross with the value that the Crossfader writes", !!syncItem && itemLine(syncItem).includes("(20)"), syncItem ? itemLine(syncItem) : "none");
        syncItem?.click();
        check("sync to Cross puts the value back, the frame has the colour again", knobV("a") === 20 && (frame("a")?.style.getPropertyValue("--sf") ?? "").includes("color-mix"), `${knobV("a")} ${frame("a")?.getAttribute("style")}`);
        // the menu of the Crossfader: write the morph now
        first().view.setChain(setKnob(first().view.chain(), mid, "a", 3));
        const crossHead = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Cross")!.querySelector<HTMLElement>(".mhead")!;
        crossHead.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        popupButton("write the morph now")?.click();
        check("write the morph now sets every widget it reaches", knobV("a") === 20, String(knobV("a")));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 81, pointerType: "mouse" }));
      }
      api.flushHistory();
      const undoBtn = Array.from(api.header().querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Undo")!;
      undoBtn.click();
      check("one drag of the fader is one step: an undo brings back the position and the knobs", mod("crossfader").knobs.find((k) => k.id === "position")!.value === 0 && knobV("a") === 4, `${mod("crossfader").knobs.find((k) => k.id === "position")!.value} ${knobV("a")}`);
      first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 16383));
      api.tick(t0 + 250);
      check("at B the knob has B's value and the choice has jumped", knobV("a") === 30 && choiceV("operation") === 3, `${knobV("a")} ${choiceV("operation")}`);
      // a morph that only moves knobs draws them in place: the Track is not drawn again (a redraw of every Track it touches at every step made the drag of a Crossfader lag). Here the choice stays
      // (it is past the middle already): only the knob moves, from 30 back towards 10
      first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 12000));
      const mathBefore = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Math")!;
      api.tick(t0 + 300);
      const shownA = mathBefore.querySelector<HTMLInputElement>('.w-cell.vfield[data-field="a"] input')?.value;
      check("a morph that moves only knobs draws them in place, without drawing the Track again", mathBefore.isConnected && knobV("a") === 25 && shownA === "25", `${mathBefore.isConnected} ${knobV("a")} ${shownA}`);
      // a scene button applies the scene
      first().view.setChain(setKnob(first().view.chain(), mid, "a", 99));
      api.setScenes(sc);
      first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 0));
      api.tick(t0 + 350);
      check("back at A: A's value", knobV("a") === 10 && choiceV("operation") === 0, `${knobV("a")} ${choiceV("operation")}`);
      {
        // a rename changes no scene key (they hold the Track's id): the Crossfader still moves the knob
        const renameFirst = (text: string): void => {
          api.rows()[0].el.querySelector<HTMLElement>(".namecol .stripname")!.click();
          const input = api.rows()[0].el.querySelector<HTMLInputElement>(".namecol input.stripname")!;
          input.value = text;
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        };
        const was = api.rows()[0].name;
        renameFirst("Scene rename");
        first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 16383));
        api.tick(t0 + 400);
        check("a scene moves a knob of a renamed Track", knobV("a") === 30 && api.rows()[0].name === "Scene rename", `${knobV("a")} ${api.rows()[0].name}`);
        renameFirst(was);
        first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "position", 0));
        api.tick(t0 + 450);
      }
      // the slim module: the buttons of the scenes B (top) and A (bottom) show the numbers in the colour of the scene; a click opens the list of the scenes (with the colours)
      api.setScenes(colorScene(sc, 1, 150));
      first().view.setChain(first().view.chain());
      const cfCard = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Cross")!;
      const cfA = cfCard.querySelector<HTMLElement>(".cf-btn.cf-a")!;
      const cfB = cfCard.querySelector<HTMLElement>(".cf-btn.cf-b")!;
      check("the Crossfader has a fader and two scene buttons: B on top, A at the bottom", !!cfCard.querySelector("canvas.cf-fader") && cfB.compareDocumentPosition(cfA) === Node.DOCUMENT_POSITION_FOLLOWING && cfA.firstChild?.textContent === "1" && cfB.firstChild?.textContent === "2", `${cfA.textContent} ${cfB.textContent}`);
      check("the buttons show the name of their scene under the number", cfA.querySelector(".cf-name")?.textContent === api.scenes().scenes[0].name && cfB.querySelector(".cf-name")?.textContent === api.scenes().scenes[1].name, `${cfA.querySelector(".cf-name")?.textContent} ${cfB.querySelector(".cf-name")?.textContent}`);
      {
        // an empty scene (no widget in it) is drawn without its colour as a background
        const withEmpty = colorScene(addScene(api.scenes()), 2, 150);
        api.setScenes(withEmpty);
        first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "b", 3));
        const card3 = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Cross")!;
        const b3 = card3.querySelector<HTMLElement>(".cf-btn.cf-b")!;
        const a3 = card3.querySelector<HTMLElement>(".cf-btn.cf-a")!;
        check("the button of an empty scene has no background, one of a scene with widgets is not marked empty", b3.classList.contains("empty") && getComputedStyle(b3).backgroundColor === "rgba(0, 0, 0, 0)" && !a3.classList.contains("empty"), `${b3.className} ${getComputedStyle(b3).backgroundColor} | ${a3.className}`);
        api.setScenes(colorScene(sc, 1, 150));
        first().view.setChain(setKnob(first().view.chain(), mod("crossfader").id, "b", 2));
      }
      check("the button of a coloured scene has its colour, one of an uncoloured scene has none", cfB.classList.contains("coloured") && !cfA.classList.contains("coloured"), `${cfB.className} | ${cfA.className}`);
      check("the Crossfader has no switch knob any more", !mod("crossfader").knobs.some((k) => k.id === "switch"));
      cfB.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 51, pointerType: "mouse", clientY: 100 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 51, pointerType: "mouse", clientY: 100 }));
      check("a click on a scene button opens the list of the scenes", (document.querySelector(".popup")?.textContent ?? "").includes("Scene 1") && !!document.querySelector(".popup .pitem.coloured"), document.querySelector(".popup")?.textContent ?? "");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 52, pointerType: "mouse" }));
      // the Scenes module: the real widgets of the selected scene with the stored values; a tap on a choice changes the scene, not the knob; copy and paste between scenes
      {
        const before = first().view.chain();
        first().view.setChain({ ...addModule(before, "scenes", 3), track });
        api.setScenes(sc);
        const ed = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Scenes")!;
        check("the Scenes module has the buttons of the scenes, and the widgets of the first scene as its module shows them (the number fields of the Math module are number fields, its operation a button as in Math)", ed.querySelectorAll(".sc-grid .sc-chip").length === 3 && ed.querySelectorAll(".sc-grid .sc-chip.add").length === 1 && !!ed.querySelector(".sc-widgets .w-cell.vfield") && !ed.querySelector(".sc-widgets .knob") && !!ed.querySelector(".sc-widgets .sc-btn .w-cell.button[data-slot=\"operation\"]"), ed.querySelector(".sc-body")?.textContent ?? "");
        // the widgets are in the order of the rack: by Track, by module and by their place in the module (top left first, row by row), not in the order they were stored
        {
          let q = addScene(addScene(newScenes()));
          q = storeValue(q, 0, widgetKey(track, mid, "knob", "c"), 7);
          q = storeValue(q, 0, widgetKey(track, mid, "choice", "operation"), 1);
          q = storeValue(q, 0, widgetKey(track, mid, "knob", "b"), 3);
          q = storeValue(q, 0, widgetKey(track, mid, "knob", "a"), 10);
          api.setScenes(q);
          const order = Array.from(Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Scenes")!.querySelectorAll<HTMLElement>(".sc-widgets [data-knob], .sc-widgets [data-field], .sc-widgets [data-choice], .sc-widgets .w-cell.button[data-slot]")).map((e) => e.dataset.knob ?? e.dataset.field ?? e.dataset.choice ?? e.dataset.slot);
          check("the widgets stand in the order of the rack: by their place in the module, row by row", order.join() === "a,b,operation,c", order.join());
          api.setScenes(colorScene(sc, 1, 150));
        }
        // a drag in the editor is live: the scene is at an end of the Crossfader (its position 0 is the scene A), so the widget follows at once, and the editor is not drawn again under the drag
        {
          const card = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Scenes")!;
          const input = card.querySelector<HTMLInputElement>('.sc-widgets .w-cell.vfield[data-field="a"] input')!;
          const was = knobV("a");
          input.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 91, pointerType: "mouse", clientY: 300 }));
          document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 91, pointerType: "mouse", clientY: 240 }));
          api.tick(t0 + 500);
          const during = knobV("a");
          check("a drag in the editor is live: the widget of the active scene follows while it goes on", during !== was && during === api.scenes().scenes[0].values[widgetKey(track, mid, "knob", "a")], `${was} ${during} ${api.scenes().scenes[0].values[widgetKey(track, mid, "knob", "a")]}`);
          check("the editor is not drawn again under the drag", card.contains(input) && input.isConnected);
          document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 91, pointerType: "mouse", clientY: 240 }));
          api.setScenes(colorScene(sc, 1, 150));
        }
        // a source drives the module: a rise on its apply input writes the selected scene (here the scene 1: a = 10) into the widgets, silently
        {
          const withDrv = addModule(first().view.chain(), "math", 0);
          const drv = withDrv.modules[0].id;
          const scenesId = withDrv.modules.find((m) => m.type === "scenes")!.id;
          first().view.setChain({ ...setConn(setKnob(setKnob(withDrv, drv, "a", 0), drv, "b", 1), scenesId, { slot: "apply" }, { module: drv, out: "r1" }), track });
          api.setScenes(colorScene(sc, 1, 150));
          api.tick(t0 + 700);
          first().view.setChain(setKnob(first().view.chain(), mid, "a", 99));
          api.tick(t0 + 750);
          const aNow = (): number => first().view.chain().modules.find((m) => m.id === mid)!.knobs.find((k) => k.id === "a")!.value;
          check("nothing applies while the apply input is low", aNow() === 99, String(aNow()));
          first().view.setChain(setKnob(first().view.chain(), drv, "a", 12000));
          api.tick(t0 + 800);
          check("a rise on the apply input writes the selected scene into its widgets", aNow() === 10, String(aNow()));
          first().view.setChain(before);
          first().view.setChain({ ...addModule(first().view.chain(), "scenes", 3), track });
        }
        const opBefore = choiceV("operation");
        // (the operation is a button in Math: a button in the Scenes module too; it steps at the press)
        ed.querySelector<HTMLElement>(".sc-widgets .sc-btn .w-cell.button")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 61, pointerType: "mouse" }));
        check("a tap on a choice of the Scenes module changes the value in the scene, not the choice of the module", choiceV("operation") === opBefore && api.scenes().scenes[0].values[widgetKey(track, mid, "choice", "operation")] !== 0, `${choiceV("operation")} ${api.scenes().scenes[0].values[widgetKey(track, mid, "choice", "operation")]}`);
        const scenesCard = (): HTMLElement => Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Scenes")!;
        const radio = (name: string): HTMLButtonElement => Array.from(scenesCard().querySelectorAll<HTMLButtonElement>(".sc-radio .sc-tool")).find((b) => b.textContent === name)!;
        check("in the widgets mode the first scene is on (one button, a radio) and apply can be pressed", scenesCard().querySelectorAll(".sc-chip.on").length === 1 && !scenesCard().querySelector<HTMLButtonElement>(".sc-apply")!.disabled);
        radio("table").click();
        check("the radio shows the table of the scenes that are on (the first two to begin with: two columns of scenes), apply is dimmed", !!scenesCard().querySelector(".scene-table") && scenesCard().querySelectorAll(".scene-table th:not(.scene-sqcol)").length === 3 && scenesCard().querySelectorAll(".sc-chip.on").length === 2 && scenesCard().querySelector<HTMLButtonElement>(".sc-apply")!.disabled, `${scenesCard().querySelectorAll(".scene-table th:not(.scene-sqcol)").length} ${scenesCard().querySelectorAll(".sc-chip.on").length}`);
        // in the table mode the buttons are toggles: the second scene goes off, and on again
        scenesCard().querySelectorAll<HTMLButtonElement>(".sc-grid .sc-chip")[1].click();
        const offNow = scenesCard().querySelectorAll(".sc-chip.on").length === 1 && scenesCard().querySelectorAll(".scene-table th:not(.scene-sqcol)").length === 2;
        scenesCard().querySelectorAll<HTMLButtonElement>(".sc-grid .sc-chip")[1].click();
        check("in the table mode the buttons are toggles: one click takes a scene out of the table (one column), another puts it back", offNow && scenesCard().querySelectorAll(".sc-chip.on").length === 2 && scenesCard().querySelectorAll(".scene-table th:not(.scene-sqcol)").length === 3, `${offNow} ${scenesCard().querySelectorAll(".sc-chip.on").length}`);
        // the columns of the table: F fills a row (the first value goes into the scenes of the table that do not have it), X takes the widget out of every scene; both as high as the fields
        {
          const rowOf = (id: string): HTMLElement => Array.from(scenesCard().querySelectorAll<HTMLElement>(".scene-table tbody tr")).find((r) => (r.querySelector(".scene-name")?.textContent ?? "").endsWith(`› ${id}`))!;
          const keyB = widgetKey(track, mid, "knob", "b");
          const hasB = (i: number): boolean => keyB in api.scenes().scenes[i].values;
          const before = [hasB(0), hasB(1)];
          const fill = rowOf("b1").querySelectorAll<HTMLButtonElement>(".scene-sq:not(.scene-morph)")[0];
          const field = rowOf("b1").querySelector<HTMLElement>(".scene-val")!;
          check("the square buttons are as high as the fields", Math.abs(fill.getBoundingClientRect().height - field.getBoundingClientRect().height) < 1 && Math.abs(fill.getBoundingClientRect().width - fill.getBoundingClientRect().height) < 1, `${fill.getBoundingClientRect().width}x${fill.getBoundingClientRect().height} ${field.getBoundingClientRect().height}`);
          fill.click();
          check("F copies the first value of the row into the scenes that do not have the widget", before[0] && !before[1] && hasB(1) && api.scenes().scenes[1].values[keyB] === api.scenes().scenes[0].values[keyB], `${before} ${hasB(1)}`);
          // fade or switch belongs to the knob and the scene: a switch in front of the value of each scene that has the knob; a click switches it for that scene alone
          const switches = (): HTMLButtonElement[] => Array.from(rowOf("b1").querySelectorAll<HTMLButtonElement>(".scene-morph"));
          const modeIn = (i: number): string | undefined => api.scenes().scenes[i].modes?.[keyB];
          check("each scene of the row has its own switch, in front of the value: fade", switches().length === 2 && switches().every((b) => b.textContent === "/") && !!switches()[0].nextElementSibling?.matches(".scene-val"), `${switches().map((b) => b.textContent)}`);
          switches()[1].click();
          check("a click on the switch of the second scene: that scene switches the knob, the first still fades", switches()[1].textContent === "⊓" && switches()[0].textContent === "/" && modeIn(1) === "switch" && modeIn(0) === undefined, `${switches().map((b) => b.textContent)} ${modeIn(0)} ${modeIn(1)}`);
          switches()[1].click();
          check("and another click fades it again (nothing stored: the default of the knob)", switches()[1].textContent === "/" && modeIn(1) === undefined, `${modeIn(1)}`);
          check("a choice has no switch (it always switches)", rowOf("operation") ? rowOf("operation").querySelectorAll(".scene-morph").length === 0 : true);
          rowOf("b1").querySelectorAll<HTMLButtonElement>(".scene-sq:not(.scene-morph)")[1].click();
          check("X takes the widget out of the scenes of the table (here both)", !hasB(0) && !hasB(1), `${hasB(0)} ${hasB(1)}`);
          api.setScenes(colorScene(sc, 1, 150));
        }
        radio("widgets").click();
        {
          // the menu of a scene button (drawn with the page's menus) ends with the menu of the module, which opens with its last line (always the chain up)
          // (the Track renamed first: its id stays, the menu shows the name)
          const renameFirst = (text: string): void => {
            api.rows()[0].el.querySelector<HTMLElement>(".namecol .stripname")!.click();
            const input = api.rows()[0].el.querySelector<HTMLInputElement>(".namecol input.stripname")!;
            input.value = text;
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          };
          const wasName = api.rows()[0].name;
          renameFirst("Scenes host");
          const chip = scenesCard().querySelector<HTMLElement>(".sc-chip:not(.add)")!;
          const cr = chip.getBoundingClientRect();
          chip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: cr.left + 5, clientY: cr.top + 5 }));
          const nameField = document.querySelector<HTMLInputElement>(".rackmenu .pinput");
          check("the name of a scene is a field in its menu, with a dark background", !!nameField && nameField.value === api.scenes().scenes[0].name && getComputedStyle(nameField).backgroundColor === "rgb(58, 58, 64)", `${nameField?.value} ${nameField ? getComputedStyle(nameField).backgroundColor : ""}`);
          const chipItems = Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem"));
          const lastItem = chipItems.at(-3);
          check("the menu of a scene button ends with Module: Scenes, the Track and the Project", !!lastItem && itemLine(lastItem).startsWith("Module: Scenes") && itemLine(chipItems.at(-2)!).startsWith("Track:") && itemLine(chipItems.at(-1)!).startsWith("Project"), chipItems.map(itemLine).join(" | "));
          check("the Track in that menu is named by its name, not its id", itemLine(chipItems.at(-2)!).startsWith("Track: Scenes host"), itemLine(chipItems.at(-2)!));
          lastItem?.click();
          const title = document.querySelector(".popup .ptitle")?.textContent ?? "";
          check("and that opens the menu of the Scenes module", !document.querySelector(".rackmenu") && title.startsWith("Scenes"), title);
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          renameFirst(wasName);
        }
        check("back in the widgets mode the selection of that mode is as it was: one scene on", scenesCard().querySelectorAll(".sc-chip.on").length === 1 && !!scenesCard().querySelector(".sc-widgets"), `${scenesCard().querySelectorAll(".sc-chip.on").length}`);
        first().view.setChain(before);
      }
      // the Voice module: 16 memory slots and two sections of 8 rows (as the chord of Harmony); a click on a slot selects it
      {
        const before = first().view.chain();
        first().view.setChain({ ...addModule(before, "voice", 3), track });
        const vc = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Voice")!;
        check("the Voice module has 16 memory slots and 16 rows in one frame with a line between the two columns", vc.querySelectorAll(".tu-slot").length === 16 && vc.querySelectorAll(".hm-row").length === 16 && vc.querySelectorAll(".hm-chord").length === 1 && vc.querySelectorAll(".vc-sep").length === 1, `${vc.querySelectorAll(".tu-slot").length} ${vc.querySelectorAll(".hm-row").length}`);
        // the slots on top, 8 by 2, the rows under them, as wide
        const slotsBox = vc.querySelector<HTMLElement>(".vc-slots")!.getBoundingClientRect();
        const rowsBox = vc.querySelector<HTMLElement>(".vc-rows")!.getBoundingClientRect();
        const tops = new Set(Array.from(vc.querySelectorAll<HTMLElement>(".tu-slot")).map((e) => Math.round(e.getBoundingClientRect().top)));
        check("the voicings are on top in two lines of 8, the rows under them as wide", tops.size === 2 && slotsBox.bottom <= rowsBox.top && Math.abs(slotsBox.left - rowsBox.left) < 1 && Math.abs(slotsBox.width - rowsBox.width) < 1, `${tops.size} ${slotsBox.bottom} ${rowsBox.top} ${slotsBox.width} ${rowsBox.width}`);
        // a tap on the place of a row puts the place as it is shown (counted from 1) into the field to be edited, not the stored number
        const placeInput = vc.querySelector<HTMLInputElement>('.hm-row[data-row="0"] .w-cell.vfield[data-field="vpos0"] input')!;
        placeInput.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 71, pointerType: "mouse", clientY: 50 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 71, pointerType: "mouse", clientY: 50 }));
        check("the place of a row is edited as it is shown: the first row (place 1) says 1, not 0", placeInput.value === "1", placeInput.value);
        placeInput.blur();
        // dragging the place of an empty row up: the row is not dimmed any more while the drag goes on, and dimmed again when it goes back to –
        const emptyRow = vc.querySelector<HTMLElement>('.hm-row[data-row="15"]')!;
        const emptyInput = emptyRow.querySelector<HTMLInputElement>('.w-cell.vfield[data-field="vpos15"] input')!;
        const wasOff = emptyRow.classList.contains("off");
        emptyInput.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 72, pointerType: "mouse", clientY: 200 }));
        document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 72, pointerType: "mouse", clientY: 150 }));
        const during = emptyRow.classList.contains("off");
        document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 72, pointerType: "mouse", clientY: 200 }));
        const back = emptyRow.classList.contains("off");
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 72, pointerType: "mouse", clientY: 200 }));
        check("dragging the place of an empty row up makes the row live at once, dragging back dims it again", wasOff && !during && back, `${wasOff} ${during} ${back}`);
        vc.querySelectorAll<HTMLElement>(".tu-slot")[2].click();
        check("a click on a slot selects the voicing", mod("voice").knobs.find((k) => k.id === "slot")!.value === 3, String(mod("voice").knobs.find((k) => k.id === "slot")!.value));
        first().view.setChain(before);
      }
      // renaming the Track keeps the values of its widgets; a module that is removed takes its values with it
      api.setScenes(sc);
      first().view.setChain(removeModule(first().view.chain(), mid));
      check("a module that is removed is gone from the scenes", Object.keys(api.scenes().scenes[0].values).length === 0, JSON.stringify(api.scenes().scenes[0].values));
      first().view.setChain(saved);
      api.setScenes(newScenes());
      api.flushHistory();
    }
    {
      // the Knobs module: the menu of a knob has `name…`; the name is the label of the knob and the name of its output
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "knobs", 0), track: saved.track });
      const card = (): HTMLElement => Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod")).find((e) => e.querySelector(".mtitle")?.textContent === "Knobs")!;
      card().querySelector<HTMLElement>('.w-cell.knob[data-knob="k1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      // (the name is a field in the menu, in the group of the names at its top)
      const nameRow = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "name");
      check("the menu of a knob of the Knobs module has the field name", !!nameRow);
      const field = nameRow?.querySelector<HTMLInputElement>("input") ?? null;
      if (field) {
        field.value = "cutoff";
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      const m = first().view.chain().modules[0];
      check("the name is the label of the knob and the name of its output", m.knobs[0].label === "cutoff" && m.outputs.join() === "cutoff", `${m.knobs[0].label} ${m.outputs.join()}`);
      {
        // the unit after the number, typed in the menu exactly as it is to appear
        const typeUnit = (text: string): void => {
          card().querySelector<HTMLElement>('.w-cell.knob[data-knob="k1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const field = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "unit")?.querySelector<HTMLInputElement>("input");
          if (field) {
            field.value = text;
            field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          }
        };
        const num = (): string => card().querySelector('.w-cell.knob[data-knob="k1"] .w-num')?.textContent ?? "";
        const v = Math.round(first().view.chain().modules[0].knobs[0].value);
        typeUnit("/16");
        check("a unit typed in the menu follows the number as it is: /16", num() === `${v}/16`, num());
        typeUnit(" ms");
        check("with a space when it has one: ms", num() === `${v} ms`, num());
        typeUnit("");
        check("empty: the number alone", num() === String(v), num());
      }
      // a knob drawn as a button: the menu offers it; a push button is on while held, a toggle switches at the press
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      card().querySelector<HTMLElement>('.w-cell.knob[data-knob="k1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const lines = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
      check("display offers a button", lines().some((l) => l.startsWith("display")) && document.querySelector(".popup") !== null, lines().join("|"));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      let kc = setKnobWidget(first().view.chain(), first().view.chain().modules[0].id, "k1", "button");
      first().view.setChain(kc);
      const btn = () => card().querySelector<HTMLElement>('.w-cell.knobbtn[data-knob="k1"]')!;
      const kval = () => first().view.chain().modules[0].knobs[0].value;
      check("drawn as a button: a box where the circle was, the name under it, off", !!btn() && !btn().classList.contains("lit") && btn().querySelector(".kb-name")?.textContent === "cutoff" && kval() === 0, String(kval()));
      btn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 41 }));
      check("a push button is on while held: lit, the top of the range", btn().classList.contains("lit") && kval() === 127, String(kval()));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 41 }));
      // held buttons: a long press of a finger on the button opens no menu (it is held as long as the finger likes), on its name it does; the name is not held
      const heldMenuK = (btnEl: HTMLElement, box: string, name: string): string => {
        const lp = (el: Element): void => {
          const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
          longPressed.add(ev);
          el.dispatchEvent(ev);
        };
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        lp(btnEl.querySelector(box)!);
        const onBox = document.querySelector(".popup") !== null;
        lp(btnEl.querySelector(name)!);
        const onName = document.querySelector(".popup") !== null;
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        btnEl.querySelector(name)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 43 }));
        const held = btnEl.classList.contains("pressed");
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 43 }));
        return `menu on the box ${onBox}, on the name ${onName}, held from the name ${held}`;
      };
      check("a push button: a long press opens its menu on its name only, and the name is not held", heldMenuK(btn(), ".kb-box", ".kb-name") === "menu on the box false, on the name true, held from the name false", heldMenuK(btn(), ".kb-box", ".kb-name"));
      // a key of the computer keyboard plays the button (key down: button down, key up: button up); the box shows the key
      const press = (type: "keydown" | "keyup"): void => { document.body.dispatchEvent(new KeyboardEvent(type, { key: "q", code: "KeyQ", bubbles: true, cancelable: true })); };
      first().view.setChain(setKnob(setKnobKey(first().view.chain(), first().view.chain().modules[0].id, "k1", "q"), first().view.chain().modules[0].id, "k1", 0));
      check("a button with a key shows it in its box: Q", btn().querySelector(".kb-key")?.textContent === "Q", btn().querySelector(".kb-key")?.textContent ?? "no key");
      press("keydown");
      check("its key down: the push button is on, lit", kval() === 127 && btn().classList.contains("lit"), String(kval()));
      press("keyup");
      btn().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      {
        const keyField = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "key")?.querySelector<HTMLInputElement>("input");
        check("the menu of a button has the key field, showing Q", keyField?.value === "Q", keyField ? keyField.value : lines().join("|"));
      }
      {
        // (a list of options is a field to pick from, its label alone)
        const row = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).find((e) => e.querySelector(".plabel")?.textContent === "display");
        const sel = row?.querySelector<HTMLSelectElement>("select");
        check("its menu: display is a field showing button (push), its options knob, field and the three buttons; no button item of its own, no size", !!sel && sel.options[sel.selectedIndex]?.text === "button (push)" && Array.from(sel.options).map((o) => o.text).join("|") === "knob|field|button (click)|button (push)|button (toggle)" && !lines().some((l) => l.startsWith("button") || l.startsWith("size")), `${sel ? Array.from(sel.options).map((o) => o.text).join("|") : "no field"} / ${lines().join("|")}`);
      }
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // (the push button lets go 40 ms after the release at the earliest: the test sets it off itself)
      kc = setKnob(setKnobButton(first().view.chain(), first().view.chain().modules[0].id, "k1", { mode: "toggle" }), first().view.chain().modules[0].id, "k1", 0);
      first().view.setChain(kc);
      check("a toggle; a button of the Knobs module is always a square", kval() === 0 && btn().classList.contains("full"), String(kval()));
      const box = btn().querySelector<HTMLElement>(".kb-box")!.getBoundingClientRect();
      check("the square is square", Math.abs(box.width - box.height) < 1, `${box.width} ${box.height}`);
      btn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 42 }));
      check("a press switches it on", kval() === 127 && btn().classList.contains("lit"), String(kval()));
      btn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 43 }));
      check("and off again", kval() === 0 && !btn().classList.contains("lit"), String(kval()));
      press("keydown");
      press("keyup");
      check("its key switches a toggle on at the press", kval() === 127 && btn().classList.contains("lit"), String(kval()));
      press("keydown");
      check("and off at the next", kval() === 0, String(kval()));
      press("keyup");
      first().view.setChain(saved);
    }
    {
      // probe windows: the pointer on a connected input opens a window with its source and values, leaving closes it; "watch values" keeps one with a cross
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(addModule(emptyChain(), "keys", 0), "transposer", 1), track: saved.track });
      const sock = (): HTMLElement => document.querySelector<HTMLElement>(".mod[data-id=\"" + first().view.chain().modules[1].id + "\"] .sock[data-slot=\"pitch\"]")!;
      const open = (): number => document.querySelectorAll(".probe").length;
      const before = open();
      sock().dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, pointerId: 21, pointerType: "mouse" }));
      first().view.updateProbes(() => ({}) as never);
      const win = document.querySelector<HTMLElement>(".probe");
      check("the pointer on a connected input opens a window with its source", open() === before + 1 && (win?.textContent ?? "").includes("Keys"), win?.textContent ?? "");
      sock().dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerId: 21, pointerType: "mouse" }));
      check("leaving closes it", open() === before);
      sock().dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, pointerId: 21, pointerType: "mouse" }));
      first().view.updateProbes(() => ({}) as never);
      check("the frame wears the colour of the provider", document.querySelector<HTMLElement>(".probe")?.style.getPropertyValue("--probe") !== "");
      sock().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("a right click on the input closes the window before the menu opens", open() === before);
      // the menu that the right click opened goes with a press elsewhere
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 22, pointerType: "mouse" }));
      // a window that stays: a click on its numbers freezes them, and the window stays where it is (the class of a locked widget took it out of its place)
      {
        const tr = first().view.chain().modules[1].id;
        const probes = createProbes(() => first().view.chain(), first().el);
        probes.pin(tr, "pitch", null);
        probes.update(() => ({}) as never);
        const pinned = (): HTMLElement => Array.from(document.querySelectorAll<HTMLElement>(".probe.pinned")).at(-1)!;
        const was = pinned().getBoundingClientRect();
        pinned().querySelector<HTMLElement>(".probe-body")!.click();
        const now = pinned().getBoundingClientRect();
        check("a click on a watch window's numbers freezes them and the window stays where it is", getComputedStyle(pinned()).position === "fixed" && Math.abs(now.top - was.top) < 1 && Math.abs(now.left - was.left) < 1, `${getComputedStyle(pinned()).position} ${was.top} → ${now.top}`);
        probes.clear();
      }
      first().view.setChain({ ...saved });
    }
    {
      // a Count with two pairs: the slots of a pair side by side (count n left of cycles n, the same row); a row's name typed; a row's colour from its menu
      const saved = first().view.chain();
      let cc = addModule(emptyChain(), "count", 0);
      cc = addCountPair(cc, cc.modules[0].id);
      first().view.setChain({ ...cc, track: saved.track });
      const ct = (): HTMLElement => card("Count");
      const sock = (name: string): DOMRect => ct().querySelector<HTMLElement>(`.ins .sock[data-slot="${name}"]`)!.getBoundingClientRect();
      const [a1, b1, p1, a2, p2] = [sock("count 1"), sock("cycles 1"), sock("progress 1"), sock("count 2"), sock("progress 2")];
      check("a Count: count, cycles and progress of a row side by side; the next row under it, in the same columns", Math.abs(a1.top - b1.top) < 1 && Math.abs(a1.top - p1.top) < 1 && b1.left > a1.left + 1 && p1.left > b1.left + 1 && a2.top > a1.top + 1 && Math.abs(a2.left - a1.left) < 1 && Math.abs(p2.left - p1.left) < 1, `${a1.left},${a1.top} ${b1.left} ${p1.left} | ${a2.left},${a2.top} ${p2.left}`);
      const nameField = (): HTMLInputElement => ct().querySelector<HTMLInputElement>('.ct-row[data-row="1"] .ct-name')!;
      check("each row has a name field, its number as the placeholder", nameField()?.placeholder === "2", nameField()?.placeholder ?? "none");
      nameField().value = "Bar";
      nameField().dispatchEvent(new Event("change"));
      check("a name typed into a row is kept", first().view.chain().modules[0].names?.[1] === "Bar", String(first().view.chain().modules[0].names?.[1]));
      ct().querySelector<HTMLElement>('.ct-row[data-row="1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const swatch = document.querySelector<HTMLElement>(".popup .pswatch:nth-child(3)");
      swatch?.click();
      const hue = first().view.chain().modules[0].tables?.hue?.[1] ?? -1;
      check("the menu of a row gives it a colour", hue >= 0, String(hue));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }
    {
      // Select: two inputs and the buttons 0, 1 and + to begin with; the + button adds inputs (twelve at most, in two columns, the + gone when full) and the knob follows; the menu of the module takes the last one away
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "select", 0), track: saved.track });
      const ins = (): HTMLElement => card("Select").querySelector<HTMLElement>(".ins")!;
      const btns = (): HTMLElement[] => Array.from(card("Select").querySelectorAll<HTMLElement>(".sel-btn"));
      const nIn = (): number => first().view.chain().modules[0].inputs.length;
      check("a Select has two inputs, no + slot, and the buttons 0, 1 and +", ins().querySelectorAll(".sock").length === 2 && ins().querySelectorAll(".sock.add").length === 0 && btns().map((b) => b.textContent).join() === "0,1,+", btns().map((b) => b.textContent).join());
      for (let i = 0; i < 12; i++) card("Select").querySelector<HTMLElement>(".sel-plus")?.click();
      check("the + button adds inputs up to twelve and is gone then", nIn() === 12 && btns().length === 12 && card("Select").querySelector(".sel-plus") === null, `${nIn()} ${btns().length}`);
      check("twelve inputs stand in two columns", new Set(Array.from(ins().querySelectorAll<HTMLElement>(".sock")).map((e) => Math.round(e.getBoundingClientRect().left))).size === 2);
      check("twelve buttons 0 to 11 are there, one lit", btns().length === 12 && card("Select").querySelectorAll(".sel-btn.on").length === 1);
      btns()[7].click();
      check("a click on the button 7 sets the knob to 7 and lights it", first().view.chain().modules[0].knobs.find((k) => k.id === "select")?.value === 7 && btns()[7].classList.contains("on"));
      btns()[7].click();
      check("a click on the button that is on keeps it on", btns()[7].classList.contains("on") && card("Select").querySelectorAll(".sel-btn.on").length === 1);
      first().view.setChain(saved);
    }
    {
      // Route: one input, two outputs and the buttons 0, 1, + to begin with; the + adds outputs (they are drawn in the output panel), the menu of the module takes the last away
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "route", 0), track: saved.track });
      const btns = (): HTMLElement[] => Array.from(card("Route").querySelectorAll<HTMLElement>(".sel-btn"));
      const outs = (): string[] => first().view.chain().modules[0].outputs;
      check("a Route has one input slot and the buttons 0, 1 and +", card("Route").querySelectorAll(".ins .sock").length === 1 && btns().map((b) => b.textContent).join() === "0,1,+", btns().map((b) => b.textContent).join());
      for (let i = 0; i < 12; i++) card("Route").querySelector<HTMLElement>(".sel-plus")?.click();
      check("the + button adds outputs up to twelve and is gone then", outs().length === 12 && btns().length === 12 && card("Route").querySelector(".sel-plus") === null, `${outs().length}`);
      btns()[5].click();
      check("a click on the button 5 selects the output 5", first().view.chain().modules[0].knobs.find((k) => k.id === "select")?.value === 5 && btns()[5].classList.contains("on"));
      first().view.setChain(saved);
    }
    {
      // Keys and Scale take nothing from the bus: their note inputs are connected by hand
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(addModule(emptyChain(), "scale", 0), "keys", 1), track: saved.track });
      const cards = Array.from(api.rows()[0].el.querySelectorAll<HTMLElement>(".mod"));
      check("Keys and Scale have the three note inputs, none of them connected", cards.every((cd) => cd.querySelectorAll(".ins .sock").length === 3) && first().view.chain().modules.every((m) => m.inputs.every((x) => x.conn === "none")), String(cards.map((cd) => cd.querySelectorAll(".ins .sock").length)));
      // the notes that come in light the keys as if they were played: a Keys on the left plays E and G (latched) into a Scale and a second Keys
      let nc = addModule(addModule(addModule(emptyChain(), "keys", 0), "scale", 1), "keys", 2);
      nc = clearScaleLatched(nc, "scale");
      nc = setKey(setKey(nc, "keys", "latched", 52, 90), "keys", "latched", 55, 90);
      for (const to of ["scale", "keys2"]) for (const slot of ["pitch", "gate", "velocity"]) nc = setConn(nc, to, { slot }, { module: "keys", out: slot });
      first().view.setChain({ ...nc, track: saved.track });
      const skey = (pc: number): HTMLElement | null => api.rows()[0].el.querySelector<HTMLElement>(`.mod[data-id="scale"] .w-cell.key[data-key="k${pc}"]`);
      const waitLit = async (ok: () => boolean): Promise<boolean> => { for (let t = 0; t < 100; t++) { api.tick(performance.now()); if (ok()) return true; await new Promise((r) => setTimeout(r, 20)); } return ok(); };
      check("a note that comes in lights the Scale's key of its name (E and G), the others stay dark", await waitLit(() => !!skey(4)?.classList.contains("on") && !!skey(7)?.classList.contains("on")) && !skey(0)?.classList.contains("on"), `${skey(4)?.className} ${skey(7)?.className}`);
      // the second Keys: the white key E3 (52) is painted as a key that is down (darker than a key that is up)
      // (the canvas is looked up each time: the page may draw the module anew)
      const litAt = (): boolean | null => {
        const cv2 = api.rows()[0].el.querySelector<HTMLCanvasElement>(`.mod[data-id="keys2"] canvas.hd-tape`);
        if (!cv2) return null;
        const whites = Math.floor(first().view.chain().modules[2].width ?? 7);
        const dpr = window.devicePixelRatio || 1;
        const px = cv2.getContext("2d")!.getImageData(Math.round((cv2.clientWidth / whites) * 2.5 * dpr), Math.round((cv2.clientHeight - 6) * dpr), 1, 1).data;
        return px[0] + px[1] + px[2] < 600;
      };
      check("and it lights the key of a Keys module", await waitLit(() => litAt() === true), "");
      // let go on the left: the keys go dark
      first().view.setChain(clearLatched(first().view.chain(), "keys"));
      check("when the note ends its key goes dark", await waitLit(() => !skey(4)?.classList.contains("on")), `${skey(4)?.className}`);
      check("and on the Keys module too", await waitLit(() => litAt() === false), "");
      first().view.setChain(saved);
    }
    {
      // Keys: a press plays the key while it is held (it is not a change of the project), Shift latches it, and the height of the click can be the velocity
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "keys", 0), track: saved.track });
      const kv = (): HTMLCanvasElement => card("Keys").querySelector<HTMLCanvasElement>("canvas.hd-tape")!;
      const kb = kv().getBoundingClientRect();
      const tab = (name: string): number[] => first().view.chain().modules[0].tables?.[name] ?? [];
      const whites = Math.floor(first().view.chain().modules[0].width ?? 7);
      // the third white key of the octave (E3: MIDI 52), near the bottom; the octave knob is 3 and the keyboard starts at the C of it (48)
      const kx = kb.left + (kb.width / whites) * 2.5;
      const ky = kb.bottom - 3;
      const kp = (type: string, y: number, shift = false): void => void kv().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: kx, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 7, pointerType: "mouse", shiftKey: shift }));
      kp("pointerdown", ky);
      check("a press holds the key (E3) with the velocity of the knob", tab("held")[52] === 100, String(tab("held")[52]));
      kp("pointerup", ky);
      check("and it is up again when the mouse is let go", tab("held")[52] === 0, String(tab("held")[52]));
      // fingers (src/web/keyholds.ts): every touch event on the keyboard lists the fingers on it now, and the keys under them are what is held; the pointer events of
      // the fingers still come (the pinch of the rack hears them), the keyboard leaves them to the touch events
      {
        const fp = (el: Element, type: string, id: number, x: number, y: number, primary: boolean): void => void el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: id, pointerType: "touch", isPrimary: primary }));
        const T = (id: number, x: number, el: Element = kv()): Touch => new Touch({ identifier: id, target: el, clientX: x, clientY: ky });
        const te = (type: string, on: Touch[], changed: Touch[], el: Element = kv()): TouchEvent => {
          const e = new TouchEvent(type, { bubbles: true, cancelable: true, touches: on, targetTouches: on, changedTouches: changed });
          el.dispatchEvent(e);
          return e;
        };
        // C3, E3, G3
        const xs = [0.5, 2.5, 4.5].map((w) => kb.left + (kb.width / whites) * w);
        const held = (): string => [48, 52, 55].map((n) => tab("held")[n]).join(" ");
        fp(kv(), "pointerdown", 51, xs[0], ky, true);
        const claimed = te("touchstart", [T(1, xs[0])], [T(1, xs[0])]);
        check("a finger on a key holds it, and the keyboard claims the touch (touchstart default prevented: Safari's own gestures took fingers away)", held() === "100 0 0" && claimed.defaultPrevented, held());
        fp(kv(), "pointerdown", 52, xs[1], ky, false);
        te("touchstart", [T(1, xs[0]), T(2, xs[1])], [T(2, xs[1])]);
        fp(kv(), "pointerdown", 53, xs[2], ky, false);
        te("touchstart", [T(1, xs[0]), T(2, xs[1]), T(3, xs[2])], [T(3, xs[2])]);
        check("three fingers on the keys: a chord, no pinch", held() === "100 100 100", held());
        // finger 1 came up and nothing was said of it; a move of finger 3 lists the fingers on the keyboard now
        te("touchmove", [T(2, xs[1]), T(3, xs[2])], [T(3, xs[2])]);
        check("a finger missing from the list of any touch event is up: its key goes", held() === "0 100 100", held());
        te("touchmove", [T(2, xs[1]), T(3, xs[0])], [T(3, xs[0])]);
        check("a finger that slides onto another key plays that one", held() === "100 100 0", held());
        te("touchend", [], [T(2, xs[1]), T(3, xs[0])]);
        check("no finger on the keyboard: no key held", held() === "0 0 0", held());
        [51, 52, 53].forEach((id, i) => fp(document.body, "pointerup", id, xs[i], ky, i === 0));
        // two fingers: the first one decides (src/web/gesture.ts) — elsewhere, a second finger on the keys pinches and plays nothing
        const name = first().el.querySelector(".namecol") ?? first().el;
        fp(name, "pointerdown", 31, 5, 5, true);
        fp(kv(), "pointerdown", 32, xs[1], ky, false);
        te("touchstart", [T(4, xs[1])], [T(4, xs[1])]);
        check("a first finger elsewhere: a second finger on the keys pinches and does not play the key", held() === "0 0 0", held());
        te("touchend", [], [T(4, xs[1])]);
        fp(document.body, "pointerup", 32, xs[1], ky, false);
        fp(document.body, "pointerup", 31, 5, 5, true);
        // a key held while the Track is drawn anew (a short tap of a second finger on a slot, a touch in another Track): the keyboard is the module's, the same canvas
        // in the new drawing (src/web/keyboard.ts) — the finger's events still reach the page, and what sounds and what is drawn is one table
        const before = kv();
        /** is the white key E3 drawn as down (darker than a key that is up)? */
        const drawnDown = (): boolean => {
          const dpr = window.devicePixelRatio || 1;
          const px = kv().getContext("2d")!.getImageData(Math.round((kv().clientWidth / whites) * 2.5 * dpr), Math.round((kv().clientHeight - 6) * dpr), 1, 1).data;
          return px[0] + px[1] + px[2] < 600;
        };
        fp(kv(), "pointerdown", 35, xs[1], ky, true);
        te("touchstart", [T(5, xs[1])], [T(5, xs[1])]);
        first().view.setChain({ ...first().view.chain() });
        const same = kv() === before && before.isConnected;
        te("touchmove", [T(5, xs[1])], [T(5, xs[1])]);
        const during = `${tab("held")[52]} ${drawnDown()}`;
        te("touchend", [], [T(5, xs[1])]);
        fp(document.body, "pointerup", 35, xs[1], ky, true);
        check("a Track drawn anew keeps the keyboard (the same canvas, on the page) while a finger holds a key", same, "");
        check("the key stays held and drawn down, and when the finger comes up it is let go and drawn up", during === "100 true" && tab("held")[52] === 0 && !drawnDown(), `${during} → ${tab("held")[52]} ${drawnDown()}`);
        // the octave changed while a key is held: the finger keeps its note (as on a keyboard of wood); a move to another key plays it in the new octave
        fp(kv(), "pointerdown", 36, xs[1], ky, true);
        te("touchstart", [T(7, xs[1])], [T(7, xs[1])]);
        first().view.setChain(setKnob(first().view.chain(), "keys", "octave", 4));
        te("touchmove", [T(7, xs[1])], [T(7, xs[1])]);
        const kept = `${tab("held")[52]} ${tab("held")[64]}`;
        te("touchmove", [T(7, xs[0])], [T(7, xs[0])]);
        const moved = `${tab("held")[52]} ${tab("held")[60]}`;
        te("touchend", [], [T(7, xs[0])]);
        fp(document.body, "pointerup", 36, xs[0], ky, true);
        check("an octave change while a key is held: it keeps sounding its note, the next key plays in the new octave", kept === "100 0" && moved === "0 100" && tab("held")[60] === 0, `${kept} / ${moved} / ${tab("held")[60]}`);
        first().view.setChain(setKnob(first().view.chain(), "keys", "octave", 3));
        // Panic lets go of a key held by a finger
        fp(kv(), "pointerdown", 45, xs[1], ky, true);
        te("touchstart", [T(6, xs[1])], [T(6, xs[1])]);
        const heldBefore = tab("held")[52];
        document.querySelector<HTMLElement>(".rackhead button.panic")?.click();
        check("Panic lets go of a key held by a finger", heldBefore === 100 && tab("held")[52] === 0, `${heldBefore} → ${tab("held")[52]}`);
        te("touchend", [], [T(6, xs[1])]);
        fp(document.body, "pointerup", 45, xs[1], ky, true);
        // the same for the keys of Scale: each key is the module's for its whole life (src/web/keyboard.ts), its fingers are the touch events'
        first().view.setChain({ ...addModule(emptyChain(), "scale", 0), track: saved.track });
        const sk = (pc: number): HTMLElement => card("Scale").querySelector<HTMLElement>(`.w-cell.key[data-key="k${pc}"]`)!;
        const sx = (pc: number): number => { const r = sk(pc).getBoundingClientRect(); return r.left + r.width / 2; };
        const ST = (id: number, pc: number): Touch => new Touch({ identifier: id, target: sk(pc), clientX: sx(pc), clientY: sk(pc).getBoundingClientRect().bottom - 3 });
        const stab = (): number[] => first().view.chain().modules[0].tables?.held ?? [];
        const sheld = (): string => [1, 3, 6].map((pc) => stab()[pc]).join(" ");
        // (C#, D#, F#: not in the C major the module starts with)
        const pcs = [1, 3, 6];
        const skBefore = pcs.map((pc) => sk(pc));
        const claimedS = te("touchstart", [ST(11, 1)], [ST(11, 1)], sk(1));
        te("touchstart", [ST(12, 3)], [ST(12, 3)], sk(3));
        te("touchstart", [ST(13, 6)], [ST(13, 6)], sk(6));
        check("three fingers on keys of Scale: each holds its key, and the touch is claimed", sheld() === "100 100 100" && claimedS.defaultPrevented && pcs.every((pc) => sk(pc).classList.contains("on")), sheld());
        first().view.setChain({ ...first().view.chain() });
        check("a Track drawn anew keeps the keys of Scale (the same elements, on the page) while they are held", pcs.every((pc, n) => sk(pc) === skBefore[n] && skBefore[n].isConnected) && sheld() === "100 100 100", sheld());
        te("touchend", [], [ST(12, 3)], sk(3));
        check("a finger that comes up lets its key go and the key goes dark; the others stay", sheld() === "100 0 100" && !sk(3).classList.contains("on") && sk(1).classList.contains("on"), sheld());
        document.querySelector<HTMLElement>(".rackhead button.panic")?.click();
        check("Panic lets go of the keys of Scale held by hand", sheld() === "0 0 0" && !sk(1).classList.contains("on"), sheld());
        te("touchend", [], [ST(11, 1)], sk(1));
        te("touchend", [], [ST(13, 6)], sk(6));
        // the mouse
        const sr = sk(1).getBoundingClientRect();
        sk(1).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: sr.left + 3, clientY: sr.bottom - 3, button: 0, buttons: 1, pointerId: 47, pointerType: "mouse" }));
        const mouseHeld = stab()[1];
        sk(1).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, clientX: sr.left + 3, clientY: sr.bottom - 3, button: 0, buttons: 0, pointerId: 47, pointerType: "mouse" }));
        check("the mouse plays a key of Scale while it is down", mouseHeld > 0 && stab()[1] === 0, `${mouseHeld} ${stab()[1]}`);
        first().view.setChain({ ...addModule(emptyChain(), "keys", 0), track: saved.track });
        await new Promise((r) => setTimeout(r, 150));
      }
      // a long press (any timer it starts is run by hand) does not latch the key: latch mode in the menu is the latch for a finger
      {
        const realTimeout = window.setTimeout;
        const timer: { fire: (() => void) | null } = { fire: null };
        (window as unknown as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
          timer.fire = fn;
          return 1;
        };
        kp("pointerdown", ky);
        (window as unknown as { setTimeout: unknown }).setTimeout = realTimeout;
        timer.fire?.();
        check("a long press does not latch the key: it plays while it is held", tab("latched")[52] === 0 && tab("held")[52] === 100, `${tab("latched")[52]} ${tab("held")[52]}`);
        kp("pointerup", ky);
        check("and it goes when it is let go", tab("latched")[52] === 0 && tab("held")[52] === 0, `${tab("latched")[52]} ${tab("held")[52]}`);
      }
      kp("pointerdown", ky, true);
      kp("pointerup", ky, true);
      check("Shift and a press latches the key, it stays", tab("latched")[52] === 100, String(tab("latched")[52]));
      kp("pointerdown", ky, true);
      kp("pointerup", ky, true);
      check("Shift and a press again lets it go", tab("latched")[52] === 0, String(tab("latched")[52]));
      // the cursor is a cross hair, and a tip says the key and the velocity under it
      kv().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: kx, clientY: ky, pointerId: 11, pointerType: "mouse" }));
      const tipText = document.querySelector<HTMLElement>(".tu-tip")?.textContent ?? "";
      check("the keyboard has a cross hair cursor and a tip with the key and its velocity", kv().style.cursor === "crosshair" && /E3 \(52\) · velocity 100/.test(tipText), `${kv().style.cursor} ${tipText}`);
      kv().dispatchEvent(new PointerEvent("pointerleave", { pointerId: 11, pointerType: "mouse" }));
      // the buttons beside the octave knob
      const octNow = (): number => first().view.chain().modules[0].knobs.find((k) => k.id === "octave")?.value ?? -9;
      card("Keys").querySelector<HTMLElement>('.kb-oct button[title="an octave up"]')?.click();
      check("the octave button up raises the octave by one", octNow() === 4, String(octNow()));
      card("Keys").querySelector<HTMLElement>('.kb-oct button[title="an octave down"]')?.click();
      card("Keys").querySelector<HTMLElement>('.kb-oct button[title="an octave down"]')?.click();
      check("and the button down lowers it", octNow() === 2, String(octNow()));
      card("Keys").querySelector<HTMLElement>('.kb-oct button[title="an octave up"]')?.click();
      // the latch button does what Shift does
      first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules[0].id, "latch", 1));
      kp("pointerdown", ky);
      kp("pointerup", ky);
      check("with the latch button on a press latches the key", tab("latched")[52] === 100, String(tab("latched")[52]));
      kp("pointerdown", ky);
      kp("pointerup", ky);
      first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules[0].id, "latch", 0));
      kp("pointerdown", ky, true);
      kp("pointerup", ky, true);
      check("with the latch off a plain press on a latched key lets it go", tab("latched")[52] === 100, String(tab("latched")[52]));
      kp("pointerdown", ky);
      kp("pointerup", ky);
      check("and the key is not latched any more", tab("latched")[52] === 0 && tab("held")[52] === 0, `${tab("latched")[52]} ${tab("held")[52]}`);
      first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules[0].id, "yvel", 1));
      const kb2 = kv().getBoundingClientRect();
      const ky2 = kb2.top + kb2.height * 0.9;
      const kx2 = kb2.left + (kb2.width / whites) * 2.5;
      kv().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: kx2, clientY: ky2, button: 0, buttons: 1, pointerId: 8, pointerType: "mouse" }));
      const low = tab("held")[52];
      kv().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, clientX: kx2, clientY: ky2, button: 0, buttons: 0, pointerId: 8, pointerType: "mouse" }));
      kv().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: kx2, clientY: kb2.top + kb2.height * 0.55, button: 0, buttons: 1, pointerId: 9, pointerType: "mouse" }));
      const high = tab("held")[52];
      kv().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, clientX: kx2, clientY: kb2.top + kb2.height * 0.55, button: 0, buttons: 0, pointerId: 9, pointerType: "mouse" }));
      check("with the velocity from the height the lower end of the key is louder", low > high && high > 0, `${high} < ${low}`);
      first().view.setChain(saved);
    }

    {
      // the Logic module: an operation button, two inputs, a + slot that adds more up to six
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "logic", 0), track: saved.track });
      const lg = (): HTMLElement => card("Logic");
      check("the Logic module has an operation button showing AND and two inputs", !!lg().querySelector('.w-cell.button[data-slot="operation"]') && (lg().querySelector('.w-cell.button[data-slot="operation"]')?.textContent ?? "").includes("AND") && lg().querySelectorAll('.sock[data-slot^="in "]').length === 2, `${lg().querySelectorAll('.sock[data-slot^="in "]').length}`);
      for (let k = 0; k < 6; k++) lg().querySelector<HTMLElement>(".sock.add")?.click();
      check("the + slot adds inputs up to six and is gone then", lg().querySelectorAll('.sock[data-slot^="in "]').length === 6 && !lg().querySelector(".sock.add"), `${lg().querySelectorAll('.sock[data-slot^="in "]').length}`);
      first().view.setChain(saved);
    }

    {
      // a range of its own for any knob: the menu of the knob › range…, two numbers, cut to the limits of the module; full range gives them back
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "gate", 0), track: saved.track });
      const gk = () => first().view.chain().modules[0].knobs.find((k) => k.id === "length")!;
      const hardMax = gk().max;
      const hardMin = gk().min;
      const menuOf = () => card("Gate").querySelector<HTMLElement>('.knob[data-knob="length"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const item = (start: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith(start));
      menuOf();
      check("the menu of a knob has range", !!menuField("range") && !item("full range"), Array.from(document.querySelectorAll(".popup .pitem")).map((b) => b.textContent).join("|"));
      menuField("range");
      typeEntry("20 400");
      check("two numbers give the knob a range of its own", gk().min === 20 && gk().max === 400 && gk().value <= 400, `${gk().min} ${gk().max} ${gk().value}`);
      menuOf();
      menuField("range");
      typeEntry(`${hardMin - 5} ${hardMax + 1000}`);
      check("what is outside the limits of the module is cut off", gk().max === hardMax && gk().min === hardMin, `${gk().min} ${gk().max}`);
      menuOf();
      item("full range")!.click();
      check("full range gives the knob the range of the module again", gk().userRange === undefined && gk().max === hardMax, `${gk().min} ${gk().max}`);
      menuOf();
      menuField("range");
      typeEntry("20 400");
      menuOf();
      menuField("range");
      typeEntry("");
      check("blank range restores the full range", gk().userRange === undefined && gk().min === hardMin && gk().max === hardMax && entry() === null);
      menuOf();
      item("set default")!.click();
      check("set default captures the current knob setting", gk().userDefaults?.length === 1 && gk().userDefaults?.[0] === gk().value);
      menuOf();
      const list = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label"))
        .find((item) => item.querySelector("span")?.textContent === "defaults")?.querySelector("input");
      if (list) {
        list.value = "20 40";
        list.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      check("the knob defaults field saves a space-separated list in order", gk().userDefaults?.join() === "20,40");
      menuOf();
      menuField("display range");
      typeEntry("0 100");
      menuOf();
      menuField("display unit");
      typeEntry("%");
      check("the menu stores display endpoints and unit", gk().displayRange?.join(",") === "0,100" && gk().displayUnit === "%");
      menuOf();
      menuField("display range");
      entry()!.value = "1 100";
      entry()!.dispatchEvent(new Event("input", { bubbles: true }));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      check("clicking outside a knob entry saves the edited display range", gk().displayRange?.join(",") === "1,100" && entry() === null);
      menuOf();
      item("render as")!.click();
      item("bar bottom")!.click();
      check("render as changes the same knob's presentation", gk().style === "bar bottom");
      first().view.setChain({ ...addModule(emptyChain(), "knobs", 0), track: saved.track });
      const custom = () => first().view.chain().modules[0].knobs[0];
      const customMenu = () => card("Knobs").querySelector<HTMLElement>('.knob[data-knob="k1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      customMenu();
      menuField("display range");
      typeEntry("0 100");
      customMenu();
      menuField("range");
      check("a scaled Knobs control opens its range editor with raw limits", entry()?.value === "0 127");
      typeEntry("64 127");
      check("the raw range 64 to 127 is accepted with a display scale", custom().min === 64 && custom().max === 127 && custom().displayRange?.[1] === 100);
      customMenu();
      menuField("range");
      typeEntry("");
      check("clearing a scaled Knobs range restores 0 to 127", custom().min === 0 && custom().max === 127 && custom().displayRange?.[1] === 100);


      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }

    {
      // Compare: no input slots, the knobs a and b, the five outputs
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "compare", 0), track: saved.track });
      const cm = first().el.querySelector<HTMLElement>('.mod[data-type="compare"]');
      const kn = cm ? Array.from(cm.querySelectorAll<HTMLElement>(".knob")).map((k) => k.dataset.knob).join(",") : "";
      check("Compare: the knobs a and b, no input slots", kn === "a,b" && cm!.querySelectorAll(".ins .sock").length === 0, kn);
      check("and the outputs <, <=, ==, >=, >", first().view.chain().modules[0].outputs.join(" ") === "a<b a<=b a==b a>=b a>b", first().view.chain().modules[0].outputs.join(" "));
      first().view.setChain(saved);
    }

    {
      // the box of a centred button is at the height of the middle of the circle of the knob beside it
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "clock", 0), track: saved.track });
      const ck = first().el.querySelector<HTMLElement>('.mod[data-type="clock"]')!;
      const box = ck.querySelector<HTMLElement>('.w-cell.button .b-box')!.getBoundingClientRect();
      const knob = ck.querySelector<HTMLElement>('.w-cell.knob[data-knob="tempo"]')!;
      const arc = knob.querySelector<SVGPathElement>("svg path")!.getBoundingClientRect();
      // (the arc is open at the bottom: its middle is half its width below its top)
      const arcMiddle = arc.top + arc.width / 2;
      check("Clock: the box of run is at the height of the middle of the circle of tempo", Math.abs((box.top + box.height / 2) - arcMiddle) < 2.5, `${box.top + box.height / 2} ${arcMiddle}`);
      first().view.setChain(saved);
    }

    {
      // Progress: the chord row; a press puts the cursor on a step and lets it be heard; a letter begins a chord name, Enter takes it; Delete empties a step
      const saved = first().view.chain();
      // (a new Progress starts empty, I – vi – IV – V written for the test)
      const C0 = { root: 0, mode: 0 };
      const iviIVV = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((c, [at, t]) => setStepChord(c, "progress", at as number, parseChord(t as string, C0)!), addModule(emptyChain(), "progress", 0));
      first().view.setChain({ ...iviIVV, track: saved.track });
      const pg = (): HTMLElement => first().el.querySelector<HTMLElement>('.mod[data-type="progress"]')!;
      const names = (): string => Array.from(pg().querySelectorAll<HTMLElement>(".pg-step")).slice(0, 8).map((e) => e.querySelector<HTMLInputElement>(".pg-entry")?.value || "·").join(" ");
      check("the chord row shows I – vi – IV – V in C, the empty steps go on", names() === "C · Am · F · G ·", names());
      const step = (i: number): HTMLElement => pg().querySelector<HTMLElement>(`.pg-step[data-step="${i}"]`)!;
      const listen = (): number => first().view.chain().modules[0].knobs.find((k) => k.id === "listen")!.value;
      step(1).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 70 }));
      check("a press on a step puts the cursor on it, nothing is heard", step(1).classList.contains("cursor") && listen() === 0, `${step(1).className} ${listen()}`);
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 70 }));
      step(1).querySelector<HTMLElement>(".pg-hear")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 71 }));
      check("holding its dot: its chord is heard (the step before goes on: C)", step(1).classList.contains("cursor") && listen() === 2, `${step(1).className} ${listen()}`);
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 71 }));
      check("and no more when it is let go", listen() === 0, String(listen()));
      pg().querySelector<HTMLElement>(".w-cell.progress")!.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true, cancelable: true }));
      // (the field of the step with the cursor)
      const field = (): HTMLInputElement | null => pg().querySelector<HTMLInputElement>(".pg-step.cursor .pg-entry");
      check("a letter begins a chord name in the field of the step", field()?.value === "D" && document.activeElement === field(), field()?.value ?? "none");
      field()!.value = "Dm7";
      field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      field()?.blur();
      check("Enter writes it, and the cursor goes on to the next step", names() === "C Dm7 Am · F · G ·" && pg().querySelector(".pg-step.cursor")?.getAttribute("data-step") === "2", `${names()} ${pg().querySelector(".pg-step.cursor")?.getAttribute("data-step")}`);
      pg().querySelector<HTMLElement>(".w-cell.progress")!.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
      check("Delete empties the step with the cursor (Dm7 goes on)", names() === "C Dm7 · · F · G ·", names());
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      check("Enter puts the focus into the field of the step with the cursor", document.activeElement === field());
      field()!.value = "Hm7";
      field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      check("a name that is not a chord is refused (the field stays, marked)", !!field() && field()!.classList.contains("bad"), field()?.className ?? "none");
      field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      check("Escape: as it was, the focus out", document.activeElement !== field() && field()?.value === "", field()?.value ?? "none");
      {
        // a press into the field takes the focus, without the audition
        const f = step(4).querySelector<HTMLInputElement>(".pg-entry")!;
        f.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 74 }));
        check("a press into the field: the step gets the cursor, nothing is heard", step(4).classList.contains("cursor") && listen() === 0, `${step(4).className} ${listen()}`);
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 74 }));
      }
      pg().querySelector<HTMLElement>(".w-cell.progress")!.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
      // the locks: the menu of the knob locks it to the step with the cursor; there the knob is on a brighter ground and the step has a dot; the mouse over the knob lights its steps
      // (a press on the step that has the cursor would take it away, press only where it is not)
      if (!step(4).classList.contains("cursor")) step(4).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 72 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 72 }));
      const spanKnob = (): HTMLElement => pg().querySelector<HTMLElement>('.w-cell.knob[data-knob="span"]')!;
      spanKnob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const lockItem = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => itemLine(b).startsWith("lock to step 5"));
      check("the menu of span offers to lock it to the step with the cursor", !!lockItem, Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine).join("|"));
      lockItem?.click();
      const pm = () => first().view.chain().modules[0];
      check("locked: the step has the value of the knob (0: a fixed point), with a ring", pm().tables?.["lock span"]?.[4] === 0 && step(4).querySelector(".pg-lock.fixed") !== null, `${pm().tables?.["lock span"]?.[4]}`);
      check("with the cursor on the step the knob is on a brighter ground", spanKnob().classList.contains("steplocked"), spanKnob().className);
      spanKnob().dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
      check("the mouse over the knob lights the steps where it is locked", step(4).classList.contains("lockhint") && !step(2).classList.contains("lockhint"));
      spanKnob().dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
      {
        // the knobs of the methods; substitute, borrow and lead into can be locked to a step, cadence and turnaround cannot (they belong to the progression)
        const kn = (id: string): HTMLElement | null => pg().querySelector<HTMLElement>(`.w-cell.knob[data-knob="${id}"]`);
        check("a Progress has the knobs substitute, borrow, lead into, cadence and turnaround", ["substitute", "borrow", "lead", "cadence", "turnaround"].every((id) => kn(id) !== null) && (kn("lead")!.textContent ?? "").includes("lead into"), ["substitute", "borrow", "lead", "cadence", "turnaround"].map((id) => `${id}:${kn(id) ? "y" : "n"}`).join(" "));
        const menuOf = (id: string): string[] => {
          kn(id)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          return Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
        };
        const leadMenu = menuOf("lead");
        check("lead into can be locked to the step with the cursor", leadMenu.some((x) => x.startsWith("lock to step 5")), leadMenu.join("|"));
        const cadenceMenu = menuOf("cadence");
        check("cadence cannot be locked to a step", !cadenceMenu.some((x) => x.startsWith("lock to step")), cadenceMenu.join("|"));
        // length and div are fields sharing the first cell; the styles in one cell over cadence over turnaround, left of the steps
        const box = (sel: string): DOMRect => pg().querySelector<HTMLElement>(sel)!.getBoundingClientRect();
        const len = box('[data-field="length"]');
        const dv = box('[data-field="div"]');
        const st = box(".progress-styles");
        const cad = kn("cadence")!.getBoundingClientRect();
        const tur = kn("turnaround")!.getBoundingClientRect();
        check("length over div, as fields, in the first cell; the styles beside them, cadence and turnaround under the styles, all left of the steps", Math.abs(len.left - dv.left) < 1 && dv.top >= len.bottom - 1 && st.left >= len.right - 1 && Math.abs(cad.left - st.left) < 1 && cad.top >= st.bottom - 1 && tur.top >= cad.bottom - 1 && tur.right <= step(0).getBoundingClientRect().left + 1, `len ${len.left},${len.top} div ${dv.left},${dv.top} styles ${st.left},${st.bottom} cad ${cad.left},${cad.top} tur ${tur.top},${tur.right}`);
      }
      {
        // the cursor moved by a press into the field of a step: the knobs follow its locks
        const entry = (i: number): HTMLInputElement => step(i).querySelector<HTMLInputElement>(".pg-entry")!;
        entry(2).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 75 }));
        check("a press into the field of a step without locks: the knob not on the brighter ground", !spanKnob().classList.contains("steplocked"), spanKnob().className);
        entry(4).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 76 }));
        check("into the field of the step where span is locked: the knob on the brighter ground", spanKnob().classList.contains("steplocked") && step(4).classList.contains("cursor"), `${spanKnob().className} cursor at ${pg().querySelector(".pg-step.cursor")?.getAttribute("data-step")} lock ${JSON.stringify(pm().tables?.["lock span"]?.slice(0, 8))}`);
      }
      {
        // autolock: a knob turned with the cursor on a step is locked there
        const auto = (): HTMLElement => pg().querySelector<HTMLElement>(".pg-autolock")!;
        auto().click();
        check("autolock on: the button red", auto().classList.contains("on"));
        if (!step(6).classList.contains("cursor")) step(6).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 77 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 77 }));
        const riseKnob = (): HTMLElement => pg().querySelector<HTMLElement>('.w-cell.knob[data-knob="rise"]')!;
        check("a knob not locked there looks as it is", !riseKnob().classList.contains("steplocked"), riseKnob().className);
        const before = pm().knobs.find((k) => k.id === "rise")!.value;
        riseKnob().querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 78, clientX: 50, clientY: 200 }));
        riseKnob().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 78, clientX: 50, clientY: 150 }));
        riseKnob().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 78, clientX: 50, clientY: 150 }));
        const locked = pm().tables?.["lock rise"]?.[6] ?? -1;
        check("turned: it is locked to step 7, the knob of all steps as it was", locked >= 0 && locked !== before && pm().knobs.find((k) => k.id === "rise")!.value === before, `lock ${locked} knob ${pm().knobs.find((k) => k.id === "rise")!.value} before ${before}`);
        auto().click();
        check("autolock off", !auto().classList.contains("on"));
        // a press on the step that has the cursor takes it away
        step(6).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 79 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 79 }));
        check("a press on the step with the cursor: no step has it, the knob as for all steps", pg().querySelector(".pg-step.cursor") === null && !riseKnob().classList.contains("steplocked"), String(pg().querySelector(".pg-step.cursor")?.getAttribute("data-step")));
      }
      spanKnob().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => itemLine(b).startsWith("remove all locks"))?.click();
      check("remove all locks takes them away", pm().tables?.["lock span"]?.every((v) => v < 0) === true && step(4).querySelector(".pg-lock") === null);
      {
        // the root is typed as a note name (E, f, Bb) or a number
        const typeRoot = (text: string): void => {
          pg().querySelector<HTMLElement>('.w-cell.knob[data-knob="root"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const field = menuField("value");
          if (field) {
            field.value = text;
            field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          }
        };
        const root = (): number => pm().knobs.find((k) => k.id === "root")!.value;
        const before = root();
        typeRoot("E");
        check("the root typed as E", root() === 4, String(root()));
        typeRoot("f");
        check("as f (small letter)", root() === 5, String(root()));
        typeRoot("Bb");
        check("as Bb", root() === 10, String(root()));
        typeRoot("2");
        check("as a number", root() === 2, String(root()));
        typeRoot(String(before));
        // a click on the number of a knob opens the same field
        const num = (): SVGTextElement => pg().querySelector<SVGTextElement>('.w-cell.knob[data-knob="root"] .w-num')!;
        num().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 81, clientX: 10, clientY: 10 }));
        num().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerId: 81, clientX: 10, clientY: 10 }));
        const field = document.querySelector<HTMLInputElement>(".popup.entry input.popinput");
        check("a click on the number of a knob opens the field to type its value", !!field, document.querySelector(".popup")?.outerHTML.slice(0, 120) ?? "no popup");
        if (field) {
          field.value = "G";
          field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        check("and what is typed there is the value", root() === 7, String(root()));
        typeRoot(String(before));
      }
      {
        // the row is as long as the progression; while length is dragged it follows at once (the knob is not drawn again: the drag goes on)
        const lenKnob = pg().querySelector<HTMLElement>('[data-field="length"]')!;
        const row = (): HTMLElement => pg().querySelector<HTMLElement>(".w-cell.progress")!;
        const w0 = row().getBoundingClientRect().width;
        check("length 8: eight steps", pg().querySelectorAll(".pg-step").length === 8, String(pg().querySelectorAll(".pg-step").length));
        lenKnob.querySelector(".vf-input")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 73, clientX: 50, clientY: 300 }));
        lenKnob.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 73, clientX: 50, clientY: 200 }));
        const during = pg().querySelectorAll(".pg-step").length;
        const n = pm().knobs.find((k) => k.id === "length")!.value;
        check("while length is dragged the row grows with it (same knob: no redraw)", n > 8 && during === n && row().getBoundingClientRect().width > w0 && lenKnob.isConnected, `${n} ${during} ${w0} -> ${row().getBoundingClientRect().width}`);
        lenKnob.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 73, clientX: 50, clientY: 200 }));
        check("and it stays so after the drag", pg().querySelectorAll(".pg-step").length === pm().knobs.find((k) => k.id === "length")!.value);
      }
      {
        // the number of a step is its switch: the plan may change the step
        const sw = (): HTMLElement => step(5).querySelector<HTMLElement>(".pg-free")!;
        // (a new module has every step free but the first, step 5 is made as written first)
        if (sw().classList.contains("on")) sw().click();
        check("a step as written has its number dark, a held step shows the chord that goes on, dimmed", !!sw() && !sw().classList.contains("on") && step(5).querySelector<HTMLInputElement>(".pg-entry.held")?.placeholder === "F", step(5).innerHTML.slice(0, 200));
        sw().click();
        check("a click on the number frees it (lit, stored)", sw().classList.contains("on") && pm().tables?.free?.[5] === 1, String(pm().tables?.free?.[5]));
        sw().click();
        check("and again: as written", !sw().classList.contains("on") && pm().tables?.free?.[5] === 0);
      }
      {
        // the styles: + opens the styles to add, a click on one takes it away
        const box = (): HTMLElement => pg().querySelector<HTMLElement>(".progress-styles")!;
        const names = (): string => Array.from(box().querySelectorAll<HTMLElement>(".pg-st:not(.add)")).map((e) => e.textContent).join(" ");
        box().querySelector<HTMLElement>(".pg-st.add")!.click();
        const offered = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
        check("+ offers the 17 styles", offered.includes("reggae") && offered.includes("latin") && offered.filter((t) => !/Module|Track|Project|Help/.test(t)).length === 17, offered.join("|"));
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => itemLine(b) === "reggae")!.click();
        check("a style picked is in the list, and stored with the module", names() === "reggae" && pm().tables?.styles?.[0] === 9, names());
        box().querySelector<HTMLElement>('.pg-st[data-style="reggae"]')!.click();
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => itemLine(b).startsWith("remove reggae"))!.click();
        check("a click on it and remove takes it away", names() === "", names());
      }
      {
        // the side (the memory and the edit actions) right of the chord row; store and load the whole editing area; clear
        const side = (): HTMLElement => pg().querySelector<HTMLElement>(".pg-side")!;
        const row = pg().querySelector<HTMLElement>(".w-cell.progress")!.getBoundingClientRect();
        check("the side is right of the chord row, with 16 slots, load and store, and the edit group", !!side() && side().getBoundingClientRect().left >= row.right - 1 && side().querySelectorAll(".tu-slot").length === 16 && Array.from(side().querySelectorAll(".tu-memgroup .tu-btn")).map((b) => b.textContent).join(" ") === "load store", `${side()?.getBoundingClientRect().left} ${row.right}`);
        const btn = (t: string): HTMLElement => Array.from(side().querySelectorAll<HTMLElement>(".tu-btn")).find((b) => b.textContent === t)!;
        side().querySelectorAll<HTMLElement>(".tu-slot")[3].click();
        // the progression as it plays is stored with the slot: a load plays it, not a new draw (the plan the page was told last: given here, store at once)
        first().view.setActivity(pm().id, { step: 0, running: false, plan: [{ root: 7, type: 0 }, { root: 9, type: 1 }], mem: { slot: 3, loads: 0, loadedSlot: null } } as never);
        btn("store").click();
        check("store fills the selected slot", side().querySelectorAll(".tu-slot")[3].classList.contains("filled") && !!pm().memory?.[3], String(pm().memory?.length));
        const held = pm().memory?.[3]?.tables;
        check("store keeps the progression as it plays with the slot", held?.planroot?.[0] === 7 && held?.planroot?.[1] === 9 && held?.plantype?.[1] === 1 && (held?.planarea?.[0] ?? -1) >= 0, `${JSON.stringify(held?.planroot?.slice(0, 4))} ${held?.planarea}`);
        const before = names();
        btn("clear").click();
        check("clear empties the progression", Array.from(pg().querySelectorAll(".pg-step .pg-name")).length === 0, names());
        btn("load").click();
        check("load brings it back", names() === before, `${before} / ${names()}`);
        // what differs from the slot loaded is red: a knob, a step; follow off: the dice throw the editor's plan, its chords not stored are red, store keeps it
        const tell = (st: object): void => first().view.setActivity(pm().id, { step: 0, running: false, plan: [{ root: 7, type: 0 }, { root: 9, type: 1 }], mem: { slot: 3, loads: 0, loadedSlot: null }, ...st } as never);
        first().view.setChain(setStepChord(setKnob(first().view.chain(), pm().id, "tension", 100), pm().id, 1, { root: 4, type: 1 }));
        tell({});
        const knobEl = (id: string): HTMLElement => pg().querySelector<HTMLElement>(`.w-cell.knob[data-knob="${id}"]`)!;
        const stepAt = (i: number): HTMLElement => pg().querySelector<HTMLElement>(`.pg-step[data-step="${i}"]`)!;
        check("a knob turned after the load is red, one as stored is not", knobEl("tension").classList.contains("differs") && !knobEl("span").classList.contains("differs") && getComputedStyle(knobEl("tension").querySelector(".w-num")!).fill === "rgb(255, 77, 77)", knobEl("tension").className);
        check("the slot that plays is red (follow on: the one loaded), as on the Sequencer", side().querySelectorAll(".tu-slot")[3].classList.contains("playing") && side().querySelectorAll(".tu-slot.playing").length === 1, Array.from(side().querySelectorAll(".tu-slot.playing")).map((e) => e.textContent).join(" "));
        tell({ follow: false, mem: { slot: 5, loads: 0, loadedSlot: null, tape: 5 } });
        check("follow off: the slot of the tape is red", side().querySelectorAll(".tu-slot")[5].classList.contains("playing") && side().querySelectorAll(".tu-slot.playing").length === 1, Array.from(side().querySelectorAll(".tu-slot.playing")).map((e) => e.textContent).join(" "));
        tell({ mem: { slot: 3, loads: 0, loadedSlot: null, pending: 6, left: 3 } });
        check("a slot that waits for the cue point blinks and counts down, as on the Sequencer", side().querySelectorAll(".tu-slot")[6].classList.contains("pending") && side().querySelectorAll(".tu-slot")[6].textContent === "\u22123", `${side().querySelectorAll(".tu-slot")[6].className} ${side().querySelectorAll(".tu-slot")[6].textContent}`);
        tell({});
        check("a step changed after the load is red, the others not", stepAt(1).classList.contains("differs") && !stepAt(0).classList.contains("differs"), stepAt(1).className);
        tell({ plan: [{ root: 7, type: 0 }, { root: 5, type: 0 }] });
        check("follow on: a chord of the playing progression not as stored is red (no write through: store keeps it)", stepAt(1).querySelector(".pg-plan")!.classList.contains("differs") && !stepAt(0).querySelector(".pg-plan")!.classList.contains("differs"), stepAt(1).querySelector(".pg-plan")!.className);
        btn("freeze").click();
        check("freeze: the button lit, the choice on; again: off", btn("freeze").classList.contains("on") && pm().choices?.find((x) => x.id === "freeze")?.value === 1, btn("freeze").className);
        btn("freeze").click();
        check("freeze off again", !btn("freeze").classList.contains("on") && pm().choices?.find((x) => x.id === "freeze")?.value === 0, btn("freeze").className);
        check("the dice is off with follow on", btn("dice").classList.contains("off") && btn("follow").classList.contains("on"), btn("dice").className);
        btn("follow").click();
        check("follow off: the follow choice off, the dice usable", (pm().choices?.find((x) => x.id === "follow")?.value ?? 1) === 0 && !btn("dice").classList.contains("off"), btn("dice").className);
        btn("dice").click();
        check("the dice throw a seed for the editor's plan", (pm().knobs.find((k) => k.id === "dice")?.value ?? 0) > 0, String(pm().knobs.find((k) => k.id === "dice")?.value));
        tell({ follow: false, editPlan: [{ root: 7, type: 0 }, { root: 2, type: 1 }] });
        const planEl = (i: number): HTMLElement => stepAt(i).querySelector<HTMLElement>(".pg-plan")!;
        check("follow off: the chord row shows the editor's plan, its chords not as stored red", planEl(1).classList.contains("differs") && !planEl(0).classList.contains("differs"), `${planEl(0).className} / ${planEl(1).className} ${planEl(1).textContent}`);
        btn("store").click();
        check("store keeps the editor's plan with follow off", pm().memory?.[3]?.tables.planroot?.[1] === 2, JSON.stringify(pm().memory?.[3]?.tables.planroot?.slice(0, 3)));
        tell({ follow: false, editPlan: [{ root: 7, type: 0 }, { root: 2, type: 1 }] });
        check("after store nothing is red", pg().querySelectorAll(".differs").length === 0, Array.from(pg().querySelectorAll(".differs")).map((e) => e.className).join("|"));
      }
      // Help (user docs): the menu of a Progress step (titled `step 2`) is about Progress, not about the steps of a lane
      {
        step(1).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 0));
        const opened: unknown[] = [];
        const open = window.open;
        window.open = ((u: unknown) => { opened.push(u); return null; }) as typeof window.open;
        Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) .pitem")).find((e) => itemLine(e) === "Help")?.click();
        window.open = open;
        check("a Progress step's menu: Help opens the page of Progress", opened[0] === "docs/modules/progress.html", JSON.stringify(opened));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      first().view.setChain(saved);
    }

    {
      // the widget view of the Scenes module draws the buttons as their modules do (as big); a push and a knob drawn as a button are toggles there
      const saved = first().view.chain();
      const savedScenes = api.scenes();
      let sb = addModule(addModule(addModule(emptyChain(), "repeat", 0), "knobs", 1), "scenes", 2);
      sb = setChoice(setKnobWidget(sb, sb.modules[1].id, "k1", "button"), sb.modules[2].id, "view", 0);
      sb = { ...sb, track: saved.track };
      first().view.setChain(sb);
      const [rid, kid] = [sb.modules[0].id, sb.modules[1].id];
      const pushKey = widgetKey(api.rows()[0].id, rid, "push", "repeat");
      const kbKey = widgetKey(api.rows()[0].id, kid, "knob", "k1");
      api.setScenes(storeValue(storeValue(addScene(newScenes()), 0, pushKey, 1), 0, kbKey, 0));
      const scEl = (): HTMLElement => first().el.querySelector<HTMLElement>('.mod[data-type="scenes"]')!;
      const pushBtn = (): HTMLElement | null => scEl().querySelector<HTMLElement>('.sc-btn .w-cell.button[data-slot="repeat"]');
      const moduleBtn = first().el.querySelector<HTMLElement>('.mod[data-type="repeat"] .w-cell.button[data-slot="repeat"]');
      check("the widget view draws a push as the button of its module, as big, lit while it is pushed in the scene", !!pushBtn() && pushBtn()!.classList.contains("lit") && !!moduleBtn && Math.abs(pushBtn()!.getBoundingClientRect().width - moduleBtn.getBoundingClientRect().width) < 1, `${pushBtn()?.className} ${pushBtn()?.getBoundingClientRect().width} ${moduleBtn?.getBoundingClientRect().width}`);
      pushBtn()!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 61 }));
      check("a tap switches the push off in the scene (a toggle there)", api.scenes().scenes[0].values[pushKey] === 0, String(api.scenes().scenes[0].values[pushKey]));
      const kb = (): HTMLElement | null => scEl().querySelector<HTMLElement>('.w-cell.knobbtn[data-knob="k1"]');
      check("a knob drawn as a button is the square of its module there", !!kb() && kb()!.classList.contains("full") && !kb()!.classList.contains("lit"), kb()?.className ?? "none");
      kb()!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 62 }));
      check("a tap switches it on in the scene", api.scenes().scenes[0].values[kbKey] === 127, String(api.scenes().scenes[0].values[kbKey]));
      api.setScenes(savedScenes);
      first().view.setChain(saved);
    }

    {
      // a tap on a slot waits for a second one before it starts connect mode; a double tap makes the slot auto and connect mode never begins (the collapsed modules on the left do not open)
      const saved = first().view.chain();
      let dc = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "compare", 1), "fence", 2);
      dc = setConn(setCollapsed(dc, dc.modules[1].id, true), dc.modules[2].id, { slot: "pitch" }, "none");
      first().view.setChain({ ...dc, track: saved.track });
      slotTapDelay.ms = 450;
      const fsock = () => first().el.querySelector<HTMLElement>('.mod[data-type="fence"] .ins .sock[data-slot="pitch"]')!;
      fsock().click();
      check("a tap on a slot does not start connect mode at once", first().el.querySelector(".strip.connecting") === null);
      fsock().click();
      const fconn = first().view.chain().modules[2].inputs.find((x) => x.name === "pitch")?.conn;
      check("a second tap makes it auto, and connect mode never began", fconn === "auto" && first().el.querySelector(".strip.connecting") === null, JSON.stringify(fconn));
      slotTapDelay.ms = 0;
      first().view.setChain(saved);
    }

    {
      // Bass: the pairs pitch and gate, no widgets
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "bass", 0), track: saved.track });
      const bm = first().el.querySelector<HTMLElement>('.mod[data-type="bass"]');
      const ins = bm ? Array.from(bm.querySelectorAll<HTMLElement>(".ins .sock")).map((e) => e.dataset.slot).join(",") : "";
      check("Bass: the inputs pitch, gate and velocity, no knobs", ins === "pitch,gate,velocity" && bm!.querySelectorAll(".knob").length === 0, ins);
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      let c = addModule(addModule({ ...emptyChain(), track: saved.track }, "div", 0), "delay", 1);
      c = setConn(c, "delay", { slot: "in 1" }, { module: "div", out: "clk" });
      first().view.setChain(c);
      const menu = () => card("Delay").querySelector(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const toggle = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((item) => itemLine(item).startsWith("hide input slots"))!;
      menu();
      toggle().click();
      const hidden = first().view.chain();
      check("hide input slots removes the column and plus button while keeping the cable", !card("Delay").querySelector(".ins") && resolve(hidden, 1, "in 1", hidden.modules[1].inputs[0].conn)?.module === "div");
      check("the hidden input setting survives a project upgrade", upgradeChain(JSON.parse(JSON.stringify(hidden))).modules[1].hideIns === true);
      const header = card("Delay").querySelector<HTMLElement>(".mhead")!;
      header.style.minWidth = "calc(var(--u) * 16)";
      first().view.refit();
      const body = card("Delay").querySelector(".mbody")!.getBoundingClientRect();
      const mid = card("Delay").querySelector(".mid")!.getBoundingClientRect();
      check("one column of controls is centered in a wider module", body.width > mid.width + 1 && Math.abs((body.left + body.right) - (mid.left + mid.right)) < 2);
      menu();
      toggle().click();
      check("turning hide input slots off shows the original input column again", !!card("Delay").querySelector('.ins [data-slot="in 1"]'));
      first().view.setChain(saved);
    }

    {
      // the output slots of a module as a column: the switch in the module menu; each slot has its menu: its names, and what it feeds, each with disconnect
      const saved = first().view.chain();
      const labels = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
      const pitem = (t: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => itemLine(b).startsWith(t));
      const closeMenu = () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      let c = addModule(addModule({ ...emptyChain(), track: saved.track }, "compare", 0), "midi-out", 1);
      c = setConn(c, "midi-out", { slot: "gate" }, { module: "compare", out: "a>b" });
      first().view.setChain(c);
      const cm = () => first().el.querySelector<HTMLElement>('.mod[data-type="compare"]')!;
      cm().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("the module menu has the switch show output slots, off", labels().includes("show output slots (off)"), labels().join("|"));
      // the lines of a long menu do not shrink to nothing
      const lineHeights = Array.from(document.querySelectorAll<HTMLElement>(".popup .psep")).map((e) => e.getBoundingClientRect().height);
      check("the lines of the module menu are seen (1 px, also in a long menu)", lineHeights.length > 3 && lineHeights.every((x) => x >= 0.9), lineHeights.join(" "));
      // what the module feeds: connections ▸, each output that feeds something, what reads it, disconnect
      pitem("connections")!.click();
      check("the module menu: connections lists the outputs that feed something", labels().join("|") === "a>b ▸", labels().join("|"));
      pitem("a>b")!.click();
      check("and an output what reads it", labels().join("|") === "MIDI out › gate ▸", labels().join("|"));
      closeMenu();
      cm().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      pitem("show output slots")!.click();
      const socks = () => Array.from(cm().querySelectorAll<HTMLElement>(".outscol .sock.out"));
      check("switched on: the outputs are a column of slots, saved with the module", socks().map((e) => e.dataset.out).join(" ") === "a<b a<=b a==b a>=b a>b" && first().view.chain().modules[0].showOuts === true, socks().map((e) => e.dataset.out).join(" "));
      {
        // (no line on its left: it was taken for the border of the module)
        const col = cm().querySelector<HTMLElement>(".outscol");
        check("the column of output slots has no line on its left", !!col && getComputedStyle(col).borderLeftWidth === "0px", col ? getComputedStyle(col).borderLeftWidth : "none");
      }
      check("an output that feeds something is lit, one that feeds nothing is grey", socks()[4].classList.contains("linked") && !socks()[0].classList.contains("linked"));
      const startConnect = () => {
        card("MIDI out").querySelector<HTMLElement>('.sock[data-slot="gate"]')!
          .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        pitem("connect")!.click();
      };
      const stillWired = (slots: HTMLElement[]) => slots[4]?.classList.contains("linked") &&
        !slots[0]?.classList.contains("linked") && slots[0]?.classList.contains("cand");
      startConnect();
      check("connect mode keeps used outputs coloured and unused candidates grey in the output column", stillWired(socks()));
      first().view.endConnect();
      first().view.setChain(setShowOuts(first().view.chain(), "compare", false));
      startConnect();
      check("the temporary output panel uses the same colouring as the output column", stillWired(Array.from(cm().querySelectorAll<HTMLElement>(".outs .sock.out"))));
      first().view.endConnect();
      first().view.setChain(setShowOuts(first().view.chain(), "compare", true));
      socks()[4].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("the menu of an output lists what it feeds, then the module", labels()[0] === "MIDI out › gate ▸" && labels().some((l) => l.startsWith("Module: Compare")), labels().join("|"));
      pitem("MIDI out › gate")!.click();
      check("each opens a submenu with disconnect", labels().join("|") === "disconnect", labels().join("|"));
      pitem("disconnect")!.click();
      check("disconnect takes the cable away", first().view.chain().modules[1].inputs.find((x) => x.name === "gate")?.conn === "none" && !socks()[4].classList.contains("linked"));
      socks()[0].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("an output that feeds nothing says so", labels()[0] === "(not connected)", labels().join("|"));
      {
        // every output has a name field in its menu (not only the modules of pairs); an auto input on the right finds it by that name
        const nameField = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "name")?.querySelector<HTMLInputElement>("input");
        check("the menu of an output of a Compare has a field name", !!nameField && nameField.value === "a<b", nameField?.value ?? "none");
        if (nameField) {
          nameField.value = "gate";
          nameField.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const named = setConn(first().view.chain(), "midi-out", { slot: "gate" }, "auto");
        check("named gate: the gate of a MIDI out on the right finds it by auto", JSON.stringify(resolve(named, 1, "gate", "auto")) === JSON.stringify({ module: "compare", out: "a<b" }), JSON.stringify(resolve(named, 1, "gate", "auto")));
        // (the MIDI out stays unconnected for what follows)
        first().view.setChain(setConn(first().view.chain(), "midi-out", { slot: "gate" }, "none"));
      }
      closeMenu();
      cm().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("a module that feeds nothing: connections dimmed", labels().includes("connections (none)") && (pitem("connections (none)") as HTMLButtonElement).disabled, labels().join("|"));
      closeMenu();
      // a Fence: the pitch output has the names of the input menu, mirrored: name, bus; bus off brings the field in
      first().view.setChain(setShowOuts({ ...addModule(emptyChain(), "fence", 0), track: saved.track }, "fence", true));
      const fout = () => first().el.querySelector<HTMLElement>('.mod[data-type="fence"] .outscol .sock[data-out="pitch"]')!;
      fout().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const fields = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label > span")).map((e) => e.textContent).join("|");
      check("the menu of the pitch output of a Fence: name and bus (on)", fields() === "name" && !!pitem("bus")?.querySelector(".pvalue.pcheck.on"), fields());
      pitem("bus")!.click();
      check("bus off: the field in, for the name of the input", fields() === "name|in", fields());
      const inField = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "in")!.querySelector("input")!;
      inField.value = "notes";
      inField.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const fm = first().view.chain().modules[0];
      check("in names the input alone", fm.inputs.find((x) => x.name === "pitch")?.alias === "notes" && fm.outAlias?.pitch === undefined, `${fm.inputs.find((x) => x.name === "pitch")?.alias} ${JSON.stringify(fm.outAlias)}`);
      closeMenu();
      first().view.setChain(saved);
    }

    {
      // the Fence: slim, three knobs; everything else in the menu of the module, each setting a field to pick from; link center makes low the spread and high the center
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "fence", 0), track: saved.track });
      const fc = (): HTMLElement => card("Fence");
      const knobLabels = () => [...["high", "low"].map((id) => fc().querySelector(`.knob[data-knob="${id}"] text:last-of-type`)?.textContent ?? ""), fc().querySelector('.w-cell.vfield[data-field="step"] .vf-name')?.textContent ?? ""];
      const linkBtn = () => fc().querySelector<HTMLElement>('.w-cell.button[data-slot="link"]');
      // under the two knobs the fallback as a number field and the link as a button that steps through none, range and center
      check("a Fence has two knobs in one column (high, low), under them the fallback as a field and the link as a button",
        knobLabels().join(",") === "high,low,fallback" && fc().querySelectorAll(".knob").length === 2 && linkBtn()?.querySelector(".b-label")?.textContent === "range", `${knobLabels().join(",")} ${fc().querySelectorAll(".knob").length} ${linkBtn()?.textContent}`);
      {
        // a click on the link button: center (the knobs become spread and center, as from the menu), then none, then range again
        const fid = first().view.chain().modules[0].id;
        const linkOf = () => first().view.chain().modules[0].choices?.find((x) => x.id === "link")?.value;
        linkBtn()!.click();
        const center = [linkOf(), knobLabels().join(",")];
        linkBtn()!.click();
        const none = linkOf();
        linkBtn()!.click();
        check("the Fence's link button steps range, center (spread and center), none, range", center[0] === 2 && center[1] === "center,spread,fallback" && none === 0 && linkOf() === 1,
          `${center.join(" ")} ${none} ${linkOf()} ${fid}`);
      }
      fc().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const fields = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).map((e) => e.querySelector(".plabel")?.textContent ?? "");
      check("its menu has mode, values, link and changed as fields to pick from", ["mode", "values", "link", "changed"].every((f) => fields.includes(f)), fields.join(","));
      const linkSel = Array.from(document.querySelectorAll<HTMLElement>(".popup .pchoice")).find((e) => e.querySelector(".plabel")?.textContent === "link")!.querySelector<HTMLSelectElement>("select")!;
      linkSel.value = "2";
      linkSel.dispatchEvent(new Event("change"));
      check("link center: high is the center, low the spread", knobLabels().join(",") === "center,spread,fallback", knobLabels().join(","));
      {
        // the menu of the pitch input: its name, the switch bus (on: in and out are pitch), no field of the output; bus off brings the field `out` in the open menu, in line with name
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        fc().querySelector<HTMLElement>('.ins .sock[data-slot="pitch"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const flds = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label"));
        const busItem = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".popup button.pitem")).find((b) => b.querySelector(".plabel")?.textContent === "bus");
        // the groups of the menu of a slot: the names; connect, connect to, auto, disconnect; watch values; the module
        const shape = Array.from(document.querySelector(".popup")!.children).map((e) => e.classList.contains("psep") ? "—" : e.querySelector(".pinput-label > span")?.textContent ?? e.querySelector(".plabel")?.textContent ?? "").filter((t) => t !== "" && t !== "Fence");
        check("the menu of a numeric slot groups names, scale, connections, watch values, and module actions", shape.join(" / ") === "name / bus / input scale / — / connect / connect to / auto / disconnect / — / watch values / — / Help / — / Module: Fence / Track: Track 1 / Project", shape.join(" / "));
        {
          // the lines of a menu: none at the top or bottom, never two in a row, one above the way up; connect, connect to and disconnect a group of their own, also on a knob
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          fc().querySelector<HTMLElement>('.knob[data-knob="high"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const kids = Array.from(document.querySelector(".popup")!.children).filter((e) => !e.classList.contains("ptitle"));
          const kshape = kids.map((e) => (e.classList.contains("psep") ? "—" : e.querySelector(".plabel")?.textContent ?? e.querySelector(".pinput-label > span")?.textContent ?? ""));
          const at = (t: string) => kshape.indexOf(t);
          const tidy = kshape[0] !== "—" && kshape.at(-1) !== "—" && !kshape.some((t, i) => t === "—" && kshape[i + 1] === "—") && kshape.at(-4) === "—" && (kshape.at(-3) ?? "").startsWith("Module:") && (kshape.at(-2) ?? "").startsWith("Track:") && (kshape.at(-1) ?? "").startsWith("Project");
          const connGroup = kshape[at("connect") - 1] === "—" && at("connect to") === at("connect") + 1 && at("disconnect") === at("connect to") + 1 && kshape[at("disconnect") + 1] === "—";
          check("the menu of a knob: tidy lines, a line above Module:, connect / connect to / disconnect a group of their own", tidy && connGroup, kshape.join(" / "));
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          fc().querySelector<HTMLElement>('.ins .sock[data-slot="pitch"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        }
        check("the menu of the pitch input: its name pitch, bus on, no field of the output", flds().map((l) => l.querySelector("span")?.textContent).join("|") === "name|input scale" && flds()[0].querySelector("input")!.value === "pitch" && !!busItem()?.querySelector(".pvalue.pcheck.on"), flds().map((l) => l.textContent).join("|"));
        busItem()!.click();
        const open = !!document.querySelector(".popup");
        const fl = flds();
        const [a, b] = fl.map((l) => l.querySelector("input")!.getBoundingClientRect());
        check("bus off: the menu stays open with the field out, in line with name and as long", open && fl.map((l) => l.querySelector("span")?.textContent).join("|") === "name|out|input scale" && !!a && !!b && Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1, `${open} ${fl.map((l) => l.querySelector("span")?.textContent).join("|")} ${a?.left},${a?.width} ${b?.left},${b?.width}`);
        busItem()!.click();
        const nameIn = flds()[0].querySelector("input")!;
        nameIn.value = "velocity";
        nameIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        const fm = first().view.chain().modules[0];
        check("bus on: a name names the input and the output", fm.inputs.find((x) => x.name === "pitch")?.alias === "velocity" && fm.outAlias?.pitch === "velocity", `${fm.inputs.find((x) => x.name === "pitch")?.alias} ${JSON.stringify(fm.outAlias)}`);
      }
      {
        // random octave is dimmed while the range is one octave or less (C4 .. B4 to begin with), and offered in a wider one
        const randomItem = (): HTMLButtonElement | undefined => Array.from(document.querySelectorAll<HTMLButtonElement>(".popup button.pitem")).find((b) => b.querySelector(".plabel")?.textContent === "random octave");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain({ ...addModule(emptyChain(), "fence", 0), track: saved.track });
        fc().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const narrow = randomItem()?.disabled;
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(setKnob(first().view.chain(), first().view.chain().modules[0].id, "low", 36));
        fc().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const wide = randomItem()?.disabled;
        check("random octave is dimmed in a range of one octave or less, offered in a wider one", narrow === true && wide === false, `${narrow} ${wide}`);
      }
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }

    {
      // the Repeat: a pair to begin with, the + slot adds pairs before the fixed slots, the menu of a pair takes it away; the button is in the parameter area; the
      // fixed slots keep their names; the time is in ms without a cable
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "repeat", 0), track: saved.track });
      const rp = (): HTMLElement => card("Repeat");
      const repeatButton = () => rp().querySelector<HTMLElement>('.w-cell.button[data-slot="repeat"]')!;
      check("an unconnected Repeat button shows its usage hint", repeatButton().title.includes("hold it"), repeatButton().title);
      let connected = addModule(addModule(first().view.chain(), "midi-in", 0), "knobs", 1);
      connected = setKnobWidget(connected, "knobs", "k1", "button");
      connected = setConn(connected, "knobs", { knob: "k1" }, { module: "midi-in", out: "gate" });
      connected = setConn(connected, "repeat", { slot: "repeat" }, { module: "midi-in", out: "gate" });
      const plainRepeat = first().view.chain();
      first().view.setChain(connected);
      check("a connected Repeat button shows its source in place of the usage hint", repeatButton().title === "repeat: MIDI in › gate", repeatButton().title);
      const knobButton = card("Knobs").querySelector<HTMLElement>('.w-cell.knobbtn[data-knob="k1"]')!;
      check("a knob rendered as a button still shows its source", knobButton.title.includes("MIDI in › gate") && !knobButton.title.includes("push button"), knobButton.title);
      first().view.setChain(plainRepeat);
      const pairs = () => rp().querySelectorAll('.ins .sock[data-slot^="in "]').length;
      const menuItems = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((b) => b.textContent ?? "");
      check("a Repeat has one pair, the slots trigger and bpm, the button repeat in its parameter area and the time in ms", pairs() === 1 && !!rp().querySelector('.ins .sock[data-slot="trigger"]') && !!rp().querySelector('.ins .sock[data-slot="bpm"]') && !rp().querySelector('.ins .sock[data-slot="repeat"]') && !!rp().querySelector('.w-cell.button[data-slot="repeat"]') && !!rp().querySelector('.knob[data-knob="ms"]') && !rp().querySelector('.knob[data-knob="steps"]'), `${pairs()}`);
      rp().querySelector<HTMLElement>(".sock.add")!.click();
      rp().querySelector<HTMLElement>(".sock.add")!.click();
      const order = first().view.chain().modules[0].inputs.map((s) => s.name).join(",");
      check("the + slot adds pairs, before the fixed slots (and their outputs before the passed-on trigger and bpm)", pairs() === 3 && order === "in 1,in 2,in 3,trigger,bpm,repeat" && first().view.chain().modules[0].outputs.join(",") === "out 1,out 2,out 3,trigger,bpm", order);
      rp().querySelector<HTMLElement>('.ins .sock[data-slot="in 2"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      // the name and the bus are typed in the menu itself: text fields, not items that open another popup
      const fields = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label span")).map((e) => e.textContent ?? "");
      // (in 2 and out 2 have names of their own, so the bus is off and the output has its field `out`)
      check("the menu of a pair has a field for its name, the switch bus (off) and a field for its output", fields().join("|") === "name|out|input scale" && menuItems().some((t) => t.startsWith("bus")), `${fields().join("|")} / ${menuItems().join("|")}`);
      {
        const nameField = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label")).find((l) => l.querySelector("span")?.textContent === "name")!.querySelector<HTMLInputElement>("input")!;
        nameField.value = "gate";
        nameField.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        check("Enter in the field names the slot and closes the menu", first().view.chain().modules[0].inputs.find((x) => x.name === "in 2")?.alias === "gate" && !document.querySelector(".popup"), `${first().view.chain().modules[0].inputs.find((x) => x.name === "in 2")?.alias}`);
        rp().querySelector<HTMLElement>('.ins .sock[data-slot="in 2"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      }
      Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith("remove this pair"))!.click();
      check("removing a Repeat pair keeps the surviving slot names", pairs() === 2 && first().view.chain().modules[0].outputs.join(",") === "out 1,out 3,trigger,bpm", `${pairs()}`);
      rp().querySelector<HTMLElement>(".ins .w-cell.add")!.click();
      check("adding a Repeat pair reuses the removed pair's number", first().view.chain().modules[0].outputs.join(",") === "out 1,out 3,out 2,trigger,bpm");
      rp().querySelector<HTMLElement>('.ins .sock[data-slot="trigger"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      // (every slot can be named, the trigger too; it has no bus: its output at the same place passes it on)
      check("the trigger can be named, without a bus or input scale", fields().join("|") === "name" && !menuItems().some((t) => /^(bus|input scale)/.test(t)) && !fields().includes("input scale"), `${fields().join("|")} / ${menuItems().join("|")}`);
      {
        // a Turing has follow and freeze on its face, where the Sequencer has them (not in the edit group); delay, length and div are half-high fields
        const keep = first().view.chain();
        first().view.setChain({ ...addModule(emptyChain(), "turing", 0), track: keep.track });
        const tm = (): HTMLElement => first().el.querySelector<HTMLElement>('.mod[data-type="turing"]')!;
        const tb = (t: string): HTMLElement => tm().querySelector<HTMLElement>(`.w-cell.button[data-slot="${t}"]`)!;
        const choice = (id: string): number | undefined => first().view.chain().modules[0].choices?.find((x) => x.id === id)?.value;
        const inEdit = Array.from(tm().querySelectorAll<HTMLElement>(".tu-editgroup .tu-btn")).map((b) => b.textContent);
        check("Turing: follow and freeze on the face, follow lit (on by default), none in the edit group", !!tb("follow") && !!tb("freeze") && tb("follow").classList.contains("lit") && !tb("freeze").classList.contains("lit") && !inEdit.includes("follow") && !inEdit.includes("freeze"), `${tb("follow")?.className} ${tb("freeze")?.className} / ${inEdit.join(" ")}`);
        const fieldRows = ["delay", "length", "div"].map((id) => tm().querySelector<HTMLElement>(`[data-knob="${id}"]`));
        const unit = tb("follow")?.getBoundingClientRect().height ?? 0;
        check("Turing: delay, length and div are fields as high as a button, no knob dials", fieldRows.every((f) => f && Math.abs(f.getBoundingClientRect().height - unit) <= 2) && !tm().querySelector('.knob[data-knob="delay"], .knob[data-knob="length"], .knob[data-knob="div"]'), fieldRows.map((f) => f?.getBoundingClientRect().height).join(" ") + ` / ${unit}`);
        // the slots marked as on the Sequencer: the one the editor works on (the selection) has the frame, no other
        tm().querySelector<HTMLElement>('.tu-slot[data-slot="3"]')!.click();
        const marks = Array.from(tm().querySelectorAll<HTMLElement>(".tu-slot")).map((b, k) => (b.classList.contains("active") ? `a${k}` : "") + (b.classList.contains("sel") ? `s${k}` : "")).filter((x) => x).join(" ");
        check("Turing: a clicked slot is the one marked slot (as the Sequencer's)", marks === "a3s3", marks);
        // slot change on the face, where the Sequencer has it; its longest option fits
        first().view.setChain(setChoice(first().view.chain(), first().view.chain().modules[0].id, "memchange", 3));
        check("Turing: slot change is a button on the face, cue restart fits", !!tb("memchange") && /cue restart/.test(tb("memchange").textContent ?? "") && tb("memchange").scrollWidth <= tb("memchange").clientWidth + 1, `${tb("memchange")?.textContent} ${tb("memchange")?.scrollWidth}/${tb("memchange")?.clientWidth}`);
        tb("follow").click();
        tb("freeze").click();
        check("Turing: a tap switches follow off and freeze on", choice("follow") === 0 && choice("freeze") === 1, `${choice("follow")} ${choice("freeze")}`);
        // the cue: on slot change offers cue restart and cue legato, the menu has cue at
        first().el.querySelector<HTMLElement>('.mod[data-type="turing"] .mhead')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const turingMenu = menuItems();
        check("Turing: the menu has on slot change and cue at", turingMenu.some((t) => t.startsWith("on slot change")) && turingMenu.some((t) => t.startsWith("cue at")), turingMenu.join("|"));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(keep);
      }
      {
        // a slot of any module can be named; a lane's input has its lane's output as partner (Turing: in 1 and cv 1), so its menu offers the bus
        const keep = first().view.chain();
        first().view.setChain({ ...addModule(emptyChain(), "turing", 0), track: keep.track });
        const tu = (): HTMLElement => first().el.querySelector<HTMLElement>('.mod[data-type="turing"]')!;
        tu().querySelector<HTMLElement>('.ins .sock[data-slot="in 1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        check("any module: an input slot can be named, and a lane's input has the bus with its output (Turing: in 1 and cv 1)", fields()[0] === "name" && menuItems().some((t) => t.startsWith("bus")), `${fields().join("|")} / ${menuItems().join("|")}`);
        const openLaneInput = () => tu().querySelector<HTMLElement>('.ins .sock[data-slot="in 1"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const scaleEntry = menuField("input scale");
        check("a numeric input offers Scale with identity settings by default", scaleEntry?.value === "127 0");
        if (scaleEntry) {
          scaleEntry.value = "63 64";
          scaleEntry.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const scaling = first().view.chain().modules[0].inputs.find((s) => s.name === "in 1")?.scaling;
        check("Scale takes both numbers and saves them on the receiving input", scaling?.scale === 63 && scaling.offset === 64);
        if (!document.querySelector(".popup")) openLaneInput();
        // a name typed and not taken with Enter is not lost when another item of the menu is used (bus), and it is taken when the menu is closed by a press elsewhere
        const nameField = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>(".popup .pinput");
        const nf = nameField();
        if (nf) {
          nf.value = "lead";
          nf.dispatchEvent(new Event("input", { bubbles: true }));
          Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").trim().startsWith("bus"))?.click();
        }
        check("a name typed into the menu stays in its field when bus is clicked", nameField()?.value === "lead", nameField()?.value ?? "no field");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        const named = first().view.chain().modules.find((m) => m.type === "turing")?.inputs.find((x) => x.name === "in 1")?.alias;
        check("and it is taken when the menu is closed by a press elsewhere", named === "lead", String(named));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        first().view.setChain(keep);
      }
      {
        // the step locks of a Sequence lane: the lane menu switches them on, the master cell stands right of `edit`, a step's menu locks or unlocks it, an unlocked step
        // is not edited with auto lock off, the unlocked steps are drawn at the master; a Turing lane has none of it
        const keep = first().view.chain();
        const closeMenus = (): void => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); };
        // the step menu (on the steps) and the lane menu (on the name of the lane)
        const stepMenu = (type: string, x = 0.1): string[] => {
          const cv = first().el.querySelector<HTMLCanvasElement>(`.mod[data-type="${type}"] canvas.tu-loop`)!;
          const r = cv.getBoundingClientRect();
          cv.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width * x, clientY: r.top + r.height / 2 }));
          return menuItems().map((t) => t.trim());
        };
        const laneMenu = (type: string): string[] => {
          const hd = first().el.querySelector<HTMLElement>(`.mod[data-type="${type}"] .tu-lane[data-lane="0"] .tu-hd`)!;
          const r = hd.getBoundingClientRect();
          hd.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 3, clientY: r.top + 3 }));
          return menuItems().map((t) => t.trim());
        };
        const pick = (label: string): void => { Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").trim().startsWith(label))?.click(); };
        first().view.setChain({ ...addModule(emptyChain(), "turing", 0), track: keep.track });
        const turingItems = laneMenu("turing");
        const turingHasM = !!first().el.querySelector('.mod[data-type="turing"] .tu-m');
        closeMenus();
        check("a Turing lane has no step locks", !turingItems.some((t) => t.startsWith("enable step locks")) && !first().el.querySelector(".tu-master"), turingItems.join("|"));
        let c = { ...addModule(emptyChain(), "sequence", 0), track: keep.track };
        c = setKnob(c, "sequence", "length", 4);
        first().view.setChain(c);
        const seqOf = () => first().view.chain().modules.find((m) => m.type === "sequence")!;
        check("a Sequence has no momentary button (M) in its edit group; a Turing has it", !first().el.querySelector('.mod[data-type="sequence"] .tu-m') && turingHasM, String(turingHasM));
        const beforeSteps = stepMenu("sequence");
        closeMenus();
        const before = laneMenu("sequence");
        check("a Sequence lane's menu has enable step locks, and no lock items while it is off (in the lane menu nor the step menu)", before.some((t) => t.startsWith("enable step locks")) && !before.some((t) => t.startsWith("auto lock")) && !beforeSteps.some((t) => t.startsWith("lock step")), `${before.join("|")} ## ${beforeSteps.join("|")}`);
        pick("enable step locks");
        closeMenus();
        check("enable step locks switches them on for the lane", seqOf().tables?.steplocks?.[0] === 1, JSON.stringify(seqOf().tables?.steplocks?.slice(0, 2)));
        const lane0 = first().el.querySelector<HTMLElement>('.mod[data-type="sequence"] .tu-lane[data-lane="0"]')!;
        const master = lane0.querySelector<HTMLElement>(".tu-master");
        const kids = Array.from(lane0.children);
        const edit = kids.find((e) => e.textContent === "edit");
        check("the master cell stands right of the lane's edit button", !!master && !!edit && kids.indexOf(master) === kids.indexOf(edit) + 1, kids.map((e) => e.className).join(" "));
        check("a lane without step locks has no master cell", !first().el.querySelector('.mod[data-type="sequence"] .tu-lane[data-lane="1"] .tu-master'), "");
        {
          // the master is a knob: its menu is the knob menu, and it ends with the lane, the module, the Track and the Project
          closeMenus();
          const mr = master!.getBoundingClientRect();
          master!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: mr.left + 3, clientY: mr.top + 3 }));
          const km = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")).map((e) => itemLine(e).trim());
          check("the master's menu is the knob menu and ends with Lane, Module, Track, Project", km.includes("connect") && (km.at(-4) ?? "").startsWith("Lane: ") && (km.at(-3) ?? "").startsWith("Module:") && (km.at(-2) ?? "").startsWith("Track:") && (km.at(-1) ?? "").startsWith("Project"), km.join(" | "));
          Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .psubwrap > .pitem, .popup:not(.flyout) > .pitem")).find((e) => itemLine(e).trim().startsWith("Lane: "))?.click();
          const inLane = Array.from(document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pinput-row")).map((e) => e.querySelector(".pinput-label span")?.textContent?.trim());
          check("and Lane: opens the lane menu (its name first, then its length)", inLane[0] === "name" && inLane[1] === "length", inLane.join(" | "));
          closeMenus();
        }
        const onLane = laneMenu("sequence");
        closeMenus();
        const on = [...onLane, ...stepMenu("sequence")];
        closeMenus();
        check("with step locks on the lane menu has auto lock and clear all locks, and the step menu one of lock step and unlock step", on.some((t) => t.startsWith("auto lock")) && on.some((t) => t.startsWith("clear all locks")) && on.filter((t) => t === "lock step" || t === "unlock step").length === 1 && on.includes("lock step"), on.join("|"));
        // a drag on an unlocked step with auto lock off sends nothing to the engine
        const sent: string[] = [];
        const bridge = turingBridge.current;
        const real = bridge?.command;
        if (bridge && real) bridge.command = (t, id, cmd) => { sent.push(cmd.op); real.call(bridge, t, id, cmd); };
        const cv = lane0.querySelector<HTMLCanvasElement>("canvas.tu-loop")!;
        const r = cv.getBoundingClientRect();
        const at = { bubbles: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: r.left + r.width * 0.1, clientY: r.top + r.height * 0.3 };
        cv.dispatchEvent(new PointerEvent("pointerdown", at));
        cv.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
        check("with auto lock off a drag on an unlocked step changes nothing", !sent.includes("set"), sent.join(","));
        if (bridge && real) bridge.command = real;
        // the master cell: a drag sets the knob; the unlocked steps are drawn at its value (the cell and the lane as they are now: the page may have drawn the module again)
        const laneNow = first().el.querySelector<HTMLElement>('.mod[data-type="sequence"] .tu-lane[data-lane="0"]')!;
        const masterNow = laneNow.querySelector<HTMLElement>(".tu-master");
        if (masterNow) {
          const master = masterNow;
          const lane0 = laneNow;
          const mr = master.getBoundingClientRect();
          const down = { bubbles: true, pointerId: 2, pointerType: "mouse", button: 0, buttons: 1, clientX: mr.left + mr.width / 2, clientY: mr.top + mr.height * 0.9 };
          master.dispatchEvent(new PointerEvent("pointerdown", down));
          document.dispatchEvent(new PointerEvent("pointermove", { ...down, clientY: mr.top + mr.height * 0.25 }));
          // (while it is dragged: the lane is drawn again with the master as it moves; the release draws the module anew, on the next frame)
          const loop = lane0.querySelector<HTMLCanvasElement>("canvas.tu-loop")!;
          const g = loop.getContext("2d");
          const px = (y: number): number => g?.getImageData(Math.round(loop.width * 0.4), Math.round(loop.height * y), 1, 1).data[3] ?? 0;
          check("the unlocked steps are drawn at the master's value while it moves, dimmed", px(0.35) > 0 && px(0.35) < 128 && px(0.15) === 0, `${px(0.35)} ${px(0.15)}`);
          document.dispatchEvent(new PointerEvent("pointerup", { ...down, clientY: mr.top + mr.height * 0.25, buttons: 0 }));
          const value = seqOf().knobs.find((k) => k.id === "master 1")!.value;
          check("a drag on the master cell sets the master knob (one step of the history)", value > 10000 && value < 14000, String(value));
          master.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const kmenu = menuItems().map((t) => t.trim());
          closeMenus();
          check("the right mouse button on the master cell opens the knob's menu", kmenu.some((t) => t.startsWith("connect")), kmenu.join("|"));
        }
        // the master is a joker step: its tooltip in the lane's format, drawn as the lane says (here: 7 bit, a stepped line)
        {
          let c2 = setTuringTable(setTuringTable(first().view.chain(), seqOf().id, "fmt", 0, 1), seqOf().id, "style", 0, 1);
          c2 = setKnob(c2, seqOf().id, "master 1", 64 << 7);
          first().view.setChain(c2);
          const cell = first().el.querySelector<HTMLElement>('.mod[data-type="sequence"] .tu-lane[data-lane="0"] .tu-master')!;
          const cr = cell.getBoundingClientRect();
          cell.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true, clientX: cr.left + 2, clientY: cr.top + 2 }));
          cell.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: cr.left + 2, clientY: cr.top + 2 }));
          const tipText = document.querySelector<HTMLElement>(".tu-tip")?.textContent ?? "";
          cell.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
          check("hovering the master shows its value as the lane writes values (7 bit: 64)", tipText === "64", tipText);
          // (drawn while it is dragged: the canvas has its size then)
          const down = { bubbles: true, pointerId: 3, pointerType: "mouse", button: 0, buttons: 1, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height * 0.5 };
          cell.dispatchEvent(new PointerEvent("pointerdown", down));
          document.dispatchEvent(new PointerEvent("pointermove", { ...down, clientY: cr.top + cr.height * 0.45 }));
          const mcv = cell.querySelector<HTMLCanvasElement>("canvas.tu-mcv")!;
          const mg = mcv.getContext("2d");
          const alphaAt = (y: number): number => mg?.getImageData(Math.round(mcv.width / 2), Math.round(mcv.height * y), 1, 1).data[3] ?? 0;
          check("the master is drawn as its lane draws steps (a stepped line: nothing below the line)", alphaAt(0.45) > 0 && alphaAt(0.9) === 0, `${alphaAt(0.45)} ${alphaAt(0.9)}`);
          document.dispatchEvent(new PointerEvent("pointerup", { ...down, clientY: cr.top + cr.height * 0.45, buttons: 0 }));
        }
        // the master of a drum hits lane is edited as the lane's steps: a click on its hit button makes no hit a fixed hit at 100, another makes it random; a press above it keeps the kind
        // and sets the velocity of that height; its tooltip says what a press there gives, the master below in brackets
        {
          let c3 = setTuringTable(setTuringTable(first().view.chain(), seqOf().id, "fmt", 0, DRUM_HITS_FORMAT), seqOf().id, "style", 0, 0);
          c3 = setKnob(c3, seqOf().id, "master 1", 0);
          first().view.setChain(c3);
          const cellOf = (): HTMLElement => first().el.querySelector<HTMLElement>('.mod[data-type="sequence"] .tu-lane[data-lane="0"] .tu-master')!;
          const masterNow = (): number => seqOf().knobs.find((k) => k.id === "master 1")!.value;
          const click = async (y: number): Promise<void> => {
            const cr = cellOf().getBoundingClientRect();
            const at = { bubbles: true, pointerId: 4, pointerType: "mouse", button: 0, buttons: 1, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height * y };
            cellOf().dispatchEvent(new PointerEvent("pointerdown", at));
            document.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
            // (not the second press of a double click)
            await new Promise((r) => setTimeout(r, 450));
          };
          await click(0.98);
          const a = hitOf(masterNow());
          await click(0.98);
          const b = hitOf(masterNow());
          await click(0.1);
          const c = hitOf(masterNow());
          check("the master of a drum hits lane: its button gives a fixed hit at 100, then a random one, a press high above it a loud hit of the same kind",
            a.kind === "fixed" && Math.abs(a.vel - 100) <= 1 && b.kind === "random" && b.vel === a.vel && c.kind === "random" && c.vel > 100, `${JSON.stringify(a)} ${JSON.stringify(b)} ${JSON.stringify(c)}`);
          const cr = cellOf().getBoundingClientRect();
          cellOf().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height * 0.98 }));
          const tipText = document.querySelector<HTMLElement>(".tu-tip")?.textContent ?? "";
          cellOf().dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
          check("the master of a drum hits lane: hovering its button says what a click gives, the master below in brackets", tipText === `${c.vel} fixed\n(${c.vel} random)`, JSON.stringify(tipText));
        }
        // a value a cable makes past the range a widget shows is drawn at that end, in red (a knob, a number field, a fader); inside it, as before
        {
          const out = (v: number, n: number): number => v + n * 380;
          const host = document.createElement("div");
          document.body.append(host);
          const kw = knobWidget({ id: "t", label: "t", min: 20, max: 400, def: 20, value: 300, out, showResult: true, colour: "#88f", scale: 1, locks: 0, lockedNow: false, selected: false, active: true },
            { change: () => undefined, changeScale: () => undefined, release: () => undefined, reset: () => undefined, resetScale: () => undefined, open: () => undefined });
          host.append(kw.el);
          kw.setInput(0.1);
          const inside = kw.el.classList.contains("past");
          kw.setInput(1);
          check("a knob whose cable takes it past its range is drawn red at the end", !inside && kw.el.classList.contains("past"), kw.el.className);
          // a centred dial: its value arc grows from the middle of the sweep, to the right above the middle, to the left below it (nothing at the middle)
          const arcOf = (style: "dial" | "dial centered", value: number): number => {
            const w = knobWidget({ id: "c", label: "c", min: 0, max: 100, def: 50, value, style, colour: null, scale: 0, locks: 0, lockedNow: false, selected: false, active: true },
              { change: () => undefined, changeScale: () => undefined, release: () => undefined, reset: () => undefined, resetScale: () => undefined, open: () => undefined });
            host.append(w.el);
            const len = w.el.querySelector<SVGPathElement>("path.k-val")?.getTotalLength() ?? -1;
            w.el.remove();
            return len;
          };
          const [lo, mid, hi, plain] = [arcOf("dial centered", 0), arcOf("dial centered", 50), arcOf("dial centered", 100), arcOf("dial", 100)];
          check("a centred dial: nothing at the middle, the same arc to either end, half the arc of a plain dial at the top", mid < 1 && lo > 3 && Math.abs(lo - hi) < 0.5 && Math.abs(hi * 2 - plain) < 1, `${lo} ${mid} ${hi} ${plain}`);
          const vf = valueFieldWidget({ id: "t", value: 300, min: 20, max: 400, title: "t", out, showResult: true, colour: "#88f", scale: 1 }, { change: () => undefined, release: () => undefined, commit: () => undefined });
          host.append(vf.el);
          vf.setInput(1);
          check("a number field whose cable takes it past its range is red", vf.el.classList.contains("past"), vf.el.className);
          const fw = faderWidget({ id: "t", min: 0, max: 127, value: 64 }, { drag: () => undefined, menu: () => undefined });
          host.append(fw.el);
          fw.set(60);
          const fin = fw.el.classList.contains("past");
          fw.set(200);
          check("a fader set past its range is drawn at the end, red", !fin && fw.el.classList.contains("past"), fw.el.className);
          // a fader that is given what it shows already draws nothing (the page gives every rail its state 30 times a second)
          {
            // (the rail is an SVG: a draw changes its attributes)
            const rail = fw.el.querySelector<SVGSVGElement>("svg.fd-canvas")!;
            let draws = 0;
            const watch = new MutationObserver((list) => { draws += list.length > 0 ? 1 : 0; });
            const flush = (): void => { if (watch.takeRecords().length > 0) draws++; };
            watch.observe(rail, { attributes: true, subtree: true });
            fw.set(50);
            fw.setMarker(70);
            fw.setFilled(true);
            flush();
            draws = 0;
            fw.set(50);
            fw.setMarker(70);
            fw.setFilled(true);
            flush();
            const same = draws;
            fw.set(51);
            flush();
            watch.disconnect();
            check("a fader given the value, the ghost and the fill it shows already draws nothing; a new value draws", same === 0 && draws >= 1, `${same} ${draws}`);
          }
          host.remove();
        }
        // locking a step is one step of the undo history (as an edit of the tape)
        {
          const sid = seqOf().id;
          const lockOf = (): number => tapesOf(api.project().strips[0])?.[sid]?.locks?.[0]?.[0] ?? 0;
          api.flushHistory();
          turingBridge.current?.command(keep.track, sid, { op: "lock", lane: 0, at: 0, on: true });
          api.flushHistory();
          const locked = lockOf();
          const masterBefore = seqOf().knobs.find((k) => k.id === "master 1")!.value;
          press("z", { ctrlKey: true });
          const masterAfter = first().view.chain().modules.find((m) => m.type === "sequence")?.knobs.find((k) => k.id === "master 1")?.value;
          check("locking a step is a step of the undo history of its own: Ctrl+Z takes back the lock and nothing before it", locked === 1 && lockOf() === 0 && masterAfter === masterBefore, `${locked} ${lockOf()} ${masterBefore} ${masterAfter}`);
        }
        {
          const sid = seqOf().id;
          first().view.setChain(c);
          const command = turingBridge.current;
          command?.command(keep.track, sid, { op: "tape", lane: 0, steps: [10, 20, 30, 40], locks: null });
          const tape = (length: number): string => tapesOf(api.project().strips[0])?.[sid]?.lanes[0].slice(0, length).join(",") ?? "";
          closeMenus();
          stepMenu("sequence", 1.5 / 4);
          pick("insert before");
          check("fixed insert: a copy of the clicked step, the last one drops out", tape(4) === "10,20,20,30", tape(4));
          closeMenus();
          stepMenu("sequence", 1.5 / 4);
          pick("delete");
          check("fixed delete rotates the suffix left", tape(4) === "10,20,30,20", tape(4));
          command?.command(keep.track, sid, { op: "tape", lane: 0, steps: [10, 20, 30, 40], locks: null });

          // a main lane has no length mode of its own: the module's `length` button sets it; dynamic moves the `length` knob
          laneMenu("sequence");
          check("a main lane's length mode is the module's, dimmed", !!document.querySelector<HTMLSelectElement>('select.pselect[title^="length mode"]')?.disabled);
          closeMenus();
          first().view.setChain(setChoice(first().view.chain(), sid, "lengthmode", 1));
          api.flushHistory();
          const laneLength = (): number => seqOf().knobs.find((k) => k.id === "length")?.value ?? 0;
          stepMenu("sequence", 1.5 / 4);
          pick("insert before");
          api.flushHistory();
          check("dynamic insert copies the clicked step and makes the module one step longer", laneLength() === 5 && tape(5) === "10,20,20,30,40" && !(seqOf().tables?.length?.[0]), `${laneLength()} ${tape(5)}`);
          press("z", { ctrlKey: true });
          check("one Undo restores both the length and tape after dynamic insert", laneLength() === 4 && tape(4) === "10,20,30,40", `${laneLength()} ${tape(4)}`);
          closeMenus();
          api.tick(performance.now());
          stepMenu("sequence", 1.5 / 4);
          pick("delete");
          api.flushHistory();
          check("dynamic delete removes the current step and makes the module one step shorter", laneLength() === 3 && tape(3) === "10,30,40", `${laneLength()} ${tape(3)}`);
          // insert after the last step appends a copy of it
          closeMenus();
          api.tick(performance.now());
          // (every lane is the module's three steps long now: the third is at 2.5 / 3 of the width)
          stepMenu("sequence", 2.5 / 3);
          pick("insert after");
          api.flushHistory();
          check("insert after on the last step of a lane that grows appends a copy of it", laneLength() === 4 && tape(4) === "10,30,40,40", `${laneLength()} ${tape(4)}`);
        }
        {
          // insert and delete act on every lane whose edit is on, without a column selected first; with the clicked lane's edit off on that lane alone
          closeMenus();
          // (a Turing of an id of its own: the step selections are kept by module across the page)
          let tc = { ...addModule(addModule(emptyChain(), "turing", 0), "turing", 0), track: keep.track };
          tc = { ...tc, modules: tc.modules.slice(0, 1) };
          const tid = tc.modules[0].id;
          first().view.setChain(tc);
          const command = turingBridge.current;
          const tapes = (): void => {
            command?.command(keep.track, tid, { op: "tape", lane: 0, steps: [10, 20, 30, 40], locks: null });
            command?.command(keep.track, tid, { op: "tape", lane: 1, steps: [50, 60, 70, 80], locks: null });
          };
          tapes();
          const tapeOf = (lane: number): number[] => tapesOf(api.project().strips[0])?.[tid]?.lanes[lane] ?? [];
          const len = (): number => first().view.chain().modules[0].knobs.find((k) => k.id === "length")?.value ?? 16;
          check("a second Turing has an id of its own", tid !== "turing", tid);
          // main lanes: insert on one goes into every main lane, their edit off
          api.tick(performance.now());
          stepMenu("turing", 1.5 / len());
          pick("insert before");
          check("main lanes: insert goes into every main lane, whatever their edit", tapeOf(0).slice(0, 4).join(",") === "10,20,20,30" && tapeOf(1).slice(0, 4).join(",") === "50,60,60,70", `${tapeOf(0).slice(0, 4)} / ${tapeOf(1).slice(0, 4)}`);
          closeMenus();
          tapes();
          // copy and paste in the step menu: on a main lane copy takes the clicked step of every main lane; paste writes on the main lanes whose edit is on,
          // each its own lane's copy
          first().view.setChain(setTuringTable(setTuringTable(first().view.chain(), tid, "edit", 0, 0), tid, "edit", 1, 1));
          api.tick(performance.now());
          const copyOffered = stepMenu("turing", 0.5 / len()).includes("copy");
          pick("copy");
          closeMenus();
          stepMenu("turing", 2.5 / len());
          pick("paste");
          check("main lanes: copy without a selection takes the step of every main lane; paste writes on the main lanes whose edit is on",
            copyOffered && tapeOf(0).slice(0, 4).join(",") === "10,20,30,40" && tapeOf(1).slice(0, 4).join(",") === "50,60,50,80", `${copyOffered} ${tapeOf(0).slice(0, 4)} / ${tapeOf(1).slice(0, 4)}`);
          closeMenus();
          first().el.querySelector<HTMLButtonElement>('.mod[data-type="turing"] .tu-clrsel')?.click();
          tapes();
          // a single value (copied from one lane: here a third lane, of a length of its own) pasted on a main lane goes onto that lane alone, not onto the other main lanes whose edit is on
          const twoLanes = first().view.chain();
          first().view.setChain(setTuringTable(setTuringTable(setTuringTable(addLane(twoLanes, tid), tid, "length", 2, len()), tid, "edit", 0, 1), tid, "edit", 1, 1));
          command?.command(keep.track, tid, { op: "tape", lane: 2, steps: [90, 91, 92, 93], locks: null });
          api.tick(performance.now());
          {
            const cv2 = first().el.querySelector<HTMLCanvasElement>('.mod[data-type="turing"] .tu-lane[data-lane="2"] canvas.tu-loop')!;
            const r2 = cv2.getBoundingClientRect();
            cv2.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r2.left + r2.width * 0.5 / len(), clientY: r2.top + r2.height / 2 }));
          }
          pick("copy");
          closeMenus();
          stepMenu("turing", 2.5 / len());
          pick("paste");
          check("a single value pasted on a main lane goes onto that lane alone", tapeOf(0).slice(0, 4).join(",") === "10,20,90,40" && tapeOf(1).slice(0, 4).join(",") === "50,60,70,80", `${tapeOf(0).slice(0, 4)} / ${tapeOf(1).slice(0, 4)}`);
          closeMenus();
          first().el.querySelector<HTMLButtonElement>('.mod[data-type="turing"] .tu-clrsel')?.click();
          first().view.setChain(twoLanes);
          tapes();
          // lanes of their own length (16, as the main length: not main lanes):
          first().view.setChain(setTuringTable(setTuringTable(setTuringTable(setTuringTable(first().view.chain(), tid, "edit", 0, 1), tid, "edit", 1, 1), tid, "length", 0, len()), tid, "length", 1, len()));
          api.tick(performance.now());
          stepMenu("turing", 1.5 / len());
          pick("insert before");
          const [a, b] = [tapeOf(0), tapeOf(1)];
          check("edit on: insert goes into both lanes without a selection (the clicked step moves on in each)", a[2] === 20 && a[3] === 30 && b[2] === 60 && b[3] === 70, `${a.slice(0, 4)} / ${b.slice(0, 4)}`);
          closeMenus();
          stepMenu("turing", 1.5 / len());
          pick("delete");
          check("and delete from both", tapeOf(0).slice(0, 4).join(",") === "10,20,30,40" && tapeOf(1).slice(0, 4).join(",") === "50,60,70,80", `${tapeOf(0).slice(0, 4)} / ${tapeOf(1).slice(0, 4)}`);
          closeMenus();
          first().view.setChain(setTuringTable(first().view.chain(), tid, "edit", 0, 0));
          api.tick(performance.now());
          stepMenu("turing", 1.5 / len());
          pick("insert before");
          check("the clicked lane's edit off: that lane alone", tapeOf(0)[2] === 20 && tapeOf(1).slice(0, 4).join(",") === "50,60,70,80", `${tapeOf(0).slice(0, 4)} / ${tapeOf(1).slice(0, 4)}`);
        }
        closeMenus();
        first().view.setChain(keep);
      }
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(saved);
    }

    {
      // the Echo is as high as every module (a hard rule), its knobs are on the grid, and the space to the border is that of the Turing module
      const saved = first().view.chain();
      let mc = addModule(addModule(emptyChain(), "turing", 0), "echo", 1);
      mc = { ...mc, track: saved.track };
      first().view.setChain(mc);
      const t = card("Turing");
      const e = card("Echo");
      const box = (el: Element | null): DOMRect => (el ?? e).getBoundingClientRect();
      const bodyOf = (m: HTMLElement): DOMRect => box(m.querySelector(".mbody"));
      check("the Echo is as high as the Turing module and its content stays inside", Math.abs(box(e).height - box(t).height) < 0.5 && Math.abs(bodyOf(e).height - bodyOf(t).height) < 0.5 && box(e.querySelector(".knobs.grid")).bottom <= box(e).bottom, `${box(e).height} ${box(t).height} ${bodyOf(e).height} ${bodyOf(t).height}`);
      const frame = box(e.querySelector(".ec-frame"));
      // the knobs are on the standard grid: the same left in a column and the same top in a row, and the same distance from row to row (no frames, no shifts)
      const kb = (id: string): DOMRect => e.querySelector<HTMLElement>(`.w-cell.knob[data-knob="${id}"]`)!.getBoundingClientRect();
      const col0 = ["count", "falloff", "pan"].map(kb);
      const col1 = ["ms", "fallcurve", "pancurve"].map(kb);
      const row0 = ["count", "ms", "accel"].map(kb);
      const row1 = ["falloff", "fallcurve"].map(kb);
      const same = (rs: DOMRect[], f: (r: DOMRect) => number): boolean => rs.every((r) => Math.abs(f(r) - f(rs[0])) < 1);
      check("the knobs of the Echo are on the standard grid: columns have the same left, rows the same top", same(col0, (r) => r.left) && same(col1, (r) => r.left) && same(row0, (r) => r.top) && same(row1, (r) => r.top), `${col0.map((r) => r.left).join(" ")} | ${row0.map((r) => r.top).join(" ")}`);
      check("and the rows are one knob high apart", Math.abs(col0[1].top - col0[0].top - (col0[2].top - col0[1].top)) < 1 && col0[1].top - col0[0].top > col0[0].height * 0.9, `${col0.map((r) => r.top).join(" ")}`);
      const u = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      // the curve of the falloff is a square frame as high as the dial, with a curve of 2 pixels inside
      const curveKnob = e.querySelector<HTMLElement>('.w-cell.knob[data-knob="fallcurve"]');
      const faceRect = curveKnob?.querySelector("svg rect")?.getBoundingClientRect();
      const facePath = curveKnob?.querySelector("svg path");
      check("the curve knob is a square frame with a curve inside", !!faceRect && Math.abs(faceRect.width - faceRect.height) < 1.5 && faceRect.width > 3 * u && !!facePath && (facePath.getAttribute("d") ?? "").length > 20 && facePath.getAttribute("stroke-width") === "2", `${faceRect?.width} ${faceRect?.height} ${facePath?.getAttribute("stroke-width")}`);
      // the buttons of the pan: the shape is a line drawing about a third of the button wide, 
      const shapeBtn = e.querySelector<HTMLElement>('.w-cell.button[data-slot="panshape"]');
      const icon = shapeBtn?.querySelector("svg.b-icon");
      const iconBox = icon?.getBoundingClientRect();
      const btnBox = shapeBtn?.querySelector(".b-box")?.getBoundingClientRect();
      check("the shape button shows a line drawing about a third of its width", !!icon && !!iconBox && !!btnBox && icon.querySelectorAll("polyline").length === 1 && iconBox.width > btnBox.width * 0.25 && iconBox.width < btnBox.width * 0.45, `${iconBox?.width} ${btnBox?.width}`);
      const tSide = box(t.querySelector(".tu-side"));
      // (a module is as wide as a whole number of 4 unit steps, so the slack at the right edge can differ by a few pixels when the slots at the left change: the Turing module has three slots more since an earlier version)
      check("the display of the Echo is as far from the border of the module as the memory column of the Turing module", Math.abs(box(e).right - frame.right - (box(t).right - tSide.right)) < 5, `${box(e).right - frame.right} ${box(t).right - tSide.right}`);
      // the curve in the frame of a knob has no vertical line at its ends: at +100 % it is one flat line along the top and at -100 % one along the bottom (the shape
      // keeps 1 at the note itself and 0 at the last echo, and those ends are not drawn: the line stops a hair inside the frame, its round caps touching it)
      const echoId = (): string => first().view.chain().modules.find((x) => x.type === "echo")!.id;
      const faceYs = (k: string): number[] => Array.from((card("Echo").querySelector(`.w-cell.knob[data-knob="${k}"] svg path`)?.getAttribute("d") ?? "").matchAll(/[ML][\d.-]+ ([\d.-]+)/g)).map((mm) => parseFloat(mm[1]));
      const faceAt = (k: string, v: number): number[] => {
        first().view.setChain(setKnob(first().view.chain(), echoId(), k, v));
        return faceYs(k);
      };
      const flatLine = (ys: number[]): boolean => ys.length > 20 && ys.every((y) => y === ys[0]);
      check("the curve of a knob is one flat line along the top at +100 % and along the bottom at -100 %, with no vertical line at an edge", flatLine(faceAt("fallcurve", 100)) && flatLine(faceAt("fallcurve", -100)) && flatLine(faceAt("pancurve", 100)) && flatLine(faceAt("pancurve", -100)), `${faceYs("pancurve").length}`);
      {
        const ys = faceAt("fallcurve", 0);
        check("at 0 % it is the falling line from the upper left to the lower right", ys.length > 20 && ys[0] < ys[ys.length - 1], `${ys[0]} ${ys[ys.length - 1]}`);
      }
      first().view.setChain(saved);
    }

    // without a device (the default) a MIDI in takes nothing in
    first().view.setChain({ ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "" } : m)) });
    api.midi([0x90, 64, 100], "KEYS");
    api.midi([0xb0, 7, 7], "KEYS");
    check("a MIDI in without a device (the default) takes nothing in", api.sent().length === 2, JSON.stringify(api.sent()));
    first().view.setChain(c);
    api.midi([0xb0, 1, 10], "KEYS");
    check("controllers pass through", api.sent().length === 3 && api.sent()[2].bytes.join() === "176,1,10");
    check("the name column's tooltip tells what the route did last", (first().el.querySelector<HTMLElement>(".namecol")?.title ?? "").includes("cc 1"), first().el.querySelector<HTMLElement>(".namecol")?.title ?? "");
    api.midi([0x90, 60, 100], "KEYS");
    const n0 = api.sent().length;
    // taking the modules out changes the route: the sounding note is released first, on the port it went to
    first().view.setChain({ ...first().view.chain(), modules: first().view.chain().modules.filter((m) => m.type !== "quantizer" && m.type !== "transposer") });
    api.midi([0xb0, 1, 11], "KEYS");
    check("changing the route releases the sounding note first", api.sent().slice(n0).some((m) => m.bytes[0] === 0x80 && m.port === "SYNTH"), JSON.stringify(api.sent().slice(n0)));
    { // the full example again, on the devices, for what follows
      const q = exampleChain("Track 1");
      first().view.setChain({ ...q, modules: q.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) });
    }
    api.sent().length = 0;
    press(".", { ctrlKey: true });
    check("Ctrl+. is panic: all notes off and all sound off on the output of every MIDI out", api.sent().some((m) => m.port === "SYNTH" && m.bytes.join() === "176,123,0") && api.sent().some((m) => m.port === "SYNTH" && m.bytes.join() === "176,120,0"), JSON.stringify(api.sent()));

    // --- the fields: device and channel ---
    {
      const mi = () => card("MIDI in");
      const field = (id: string) => mi().querySelector<HTMLElement>(`.w-cell.field[data-field="${id}"]`)!;
      const input = (id: string) => field(id).querySelector<HTMLInputElement>("input.f-input")!;
      const unit = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      check("a field looks like an entry field: a black box with a label above it", getComputedStyle(field("device").querySelector(".f-box")!).backgroundColor === "rgb(0, 0, 0)" && field("device").querySelector(".f-label")?.textContent === "device" && field("ch").querySelector(".f-label")?.textContent === "channel");
      check("the device field offers its list only, the channel field can be typed in", input("device").readOnly && !input("ch").readOnly);
      check("the fields are in the parameter area right of the slots: the device field takes its whole width, the channel and voices fields share that width equally", (() => {
        const area = mi().querySelector<HTMLElement>(".mid")!;
        return field("device").offsetWidth === area.clientWidth && Math.abs(field("ch").offsetWidth - area.clientWidth / 2) < 1 && Math.abs(field("voices").offsetWidth - area.clientWidth / 2) < 1 && field("voices").getBoundingClientRect().right - field("device").getBoundingClientRect().right < 1 && area.getBoundingClientRect().left > mi().getBoundingClientRect().left - 1;
      })(), `${field("device").offsetWidth} ${mi().querySelector<HTMLElement>(".mid")!.clientWidth} ${field("ch").offsetWidth} ${unit}`);
      const outMod = () => card("MIDI out");
      check("on MIDI out the slots are a column at the left and the fields start right of them", (() => {
        const slots = outMod().querySelector<HTMLElement>(".ins")!.getBoundingClientRect();
        const f = outMod().querySelector<HTMLElement>(".w-cell.field")!.getBoundingClientRect();
        return f.left >= slots.right - 1 && Math.abs(slots.top - outMod().querySelector<HTMLElement>(".mid")!.getBoundingClientRect().top) < 1;
      })());
      check("a remembered device whose port is away shows its name in brackets as not connected (the default, no device, is covered by the unit tests)", input("device").value === "(KEYS — not connected)" && (outMod().querySelector<HTMLInputElement>('.w-cell.field[data-field="device"] input')?.value ?? "") === "(SYNTH — not connected)", `${input("device").value} | ${outMod().querySelector<HTMLInputElement>('.w-cell.field[data-field="device"] input')?.value}`);
      check("the box keeps its distance to the border of the module (the padding of the cell)", field("device").querySelector<HTMLElement>(".f-box")!.getBoundingClientRect().left - mi().getBoundingClientRect().left >= 0.75 * unit - 1);
      // the grid: every widget cell is a whole number of units (4 x 5 u)
      const onGrid = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return Math.abs((r.width / unit) % 4) < 0.05 || Math.abs((r.width / unit) % 4 - 4) < 0.05
          ? Math.abs((r.height / unit) % 5) < 0.05 || Math.abs((r.height / unit) % 5 - 5) < 0.05
          : false;
      };
      const cells = Array.from(document.querySelectorAll<HTMLElement>(".striprow .w-cell:not(.wide):not(.key):not(.vfield):not(.sock):not(.band-row > .field)"));
      const off = cells.filter((e) => !onGrid(e));
      check("every widget cell is a whole number of grid units, 4 x 5 u", cells.length > 2 && off.length === 0, off.slice(0, 3).map((e) => `${e.className} ${e.getBoundingClientRect().width / unit}x${e.getBoundingClientRect().height / unit}`).join(" | "));
      // typing
      const chValue = () => first().view.chain().modules.find((m) => m.type === "midi-in")!.knobs.find((k) => k.id === "ch")!.value;
      input("ch").focus();
      input("ch").value = "5";
      input("ch").blur();
      check("typing a number in the channel field sets the channel", chValue() === 5, String(chValue()));
      input("ch").focus();
      input("ch").value = "99";
      input("ch").blur();
      check("a number out of range is refused and the field shows the channel again", chValue() === 5 && input("ch").value === "5");
      input("ch").focus();
      input("ch").value = "abc";
      input("ch").blur();
      check("so is text", chValue() === 5 && input("ch").value === "5");
      // the list: the arrow, a click on a field that cannot be typed in, a tap on a touch screen
      field("ch").querySelector<HTMLElement>(".f-arrow")!.click();
      const listed = () => Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => itemLine(e).trim());
      check("the arrow opens the list of channels 1 to 16 with the current one ticked, and at its end the menu of the module", listed().length === 20 && listed()[4].startsWith("✓") && listed()[0] === "1" && listed()[16] === "Help" && listed()[17].startsWith("Module:") && listed()[18].startsWith("Track:") && listed()[19].startsWith("Project"), listed().join("|"));
      Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pitem"))[6].click();
      check("picking a channel from the list sets it", chValue() === 7, String(chValue()));
      field("device").querySelector<HTMLElement>(".f-box")!.click();
      check("a click on the device field opens its list (no typing there)", listed().some((t) => t.endsWith("(no input)")) && document.activeElement !== input("device"), listed().join("|"));
      // a press outside closes the list (and the strip is drawn again)
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      const box = () => field("ch").querySelector<HTMLElement>(".f-box")!;
      box().dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", pointerId: 7, bubbles: true }));
      box().click();
      box().dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch", pointerId: 7, bubbles: true }));
      check("a tap on a touch screen opens the list of a field that can be typed in, the keyboard stays away", listed().length === 20 && document.activeElement !== input("ch"), listed().join("|"));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      first().view.setChain(setKnob(first().view.chain(), "midi-in", "ch", 1));
    }

    {
      const saved = first().view.chain();
      first().view.setChain({ ...addModule(emptyChain(), "osc", 0), track: saved.track });
      const scope = () => card("Osc");
      const open = (selector: string) => scope().querySelector(selector)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const field = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label"))
        .find((item) => item.querySelector("span")?.textContent === label)?.querySelector<HTMLInputElement>("input");
      const enter = (label: string, value: string): boolean => {
        const input = field(label);
        if (!input) return false;
        input.value = value;
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        return true;
      };
      const scopeModel = () => first().view.chain().modules[0];
      const canvas = scope().querySelector<HTMLCanvasElement>("canvas.osc-roll");
      check("Osc has a canvas and a resize handle", !!canvas && !!scope().querySelector(".mresize"), "");
      if (canvas?.parentElement) {
        const frame = getComputedStyle(canvas.parentElement);
        const grid = canvas.closest<HTMLElement>(".knobs.grid");
        // (two wider than before)
        check("Osc starts three rack columns wide with a grey display frame",
          !!grid && getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length === 3 &&
          frame.borderTopWidth === "1px" && frame.borderTopColor === "rgb(52, 58, 66)" &&
          canvas.getBoundingClientRect().width >= 2, grid ? getComputedStyle(grid).gridTemplateColumns : "no grid");
      }
      // the speed: a right click on the display picks 1, 2, 4 or 8 px per 10 ms (1 to begin with); the module menu has them too
      const items = () => [...document.querySelectorAll<HTMLElement>(".popup:not(.flyout) > .pitem, .popup:not(.flyout) > .psubwrap > .pitem")].map((e) => itemLine(e).trim());
      open("canvas.osc-roll");
      const speeds = items();
      check("a right click on the Osc display offers the speeds 1, 2, 4 and 8 px, 1 ticked", speeds.slice(0, 4).join("|") === "✓ 1 px|2 px|4 px|8 px", speeds.join("|"));
      [...document.querySelectorAll<HTMLElement>(".popup .pitem")].find((e) => itemLine(e).trim() === "4 px")?.click();
      check("and a speed is taken", scopeModel().tables?.scroll?.[0] === 4, String(scopeModel().tables?.scroll?.[0]));
      open(".mhead");
      check("the module menu has the speed too", items().some((t) => t.startsWith("speed")), items().join("|"));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // a press on the display freezes it until the button is let go
      {
        const cv = scope().querySelector<HTMLCanvasElement>("canvas.osc-roll")!;
        cv.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 51, pointerType: "mouse" }));
        const frozen = cv.dataset.frozen === "1";
        window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 51, pointerType: "mouse" }));
        check("a press on the Osc display freezes it, letting go runs it on", frozen && cv.dataset.frozen !== "1", `${frozen} ${cv.dataset.frozen}`);
      }
      open('.ins .sock[data-slot="in 1"]');
      check("an Osc input offers colour swatches and display offset and scale", !!document.querySelector(".popup .pswatch") &&
        field("offset")?.value === "0" && field("scale")?.value === "100", "");
      enter("offset", "-15");
      open('.ins .sock[data-slot="in 1"]');
      enter("scale", "200");
      check("Osc saves the offset and scale on its own input", scopeModel().tables?.offset?.[0] === -15 &&
        scopeModel().tables?.scale?.[0] === 200, "");
      open(".mhead");
      const menuButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(".popup .pitem")]
        .find((button) => itemLine(button).trim().startsWith(label));
      menuButton("hide input slots")?.click();
      open(".mhead");
      menuButton("add input")?.click();
      check("Osc adds an input from its module menu with the slots hidden", !scope().querySelector(".ins") &&
        scopeModel().inputs.map((slot) => slot.name).join(",") === "in 1,in 2", "");
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // an input without a colour of its own takes its source's: here the Random's (the display tells the hues of its traces)
      {
        let rc = addModule(addModule({ ...emptyChain(), track: saved.track }, "random", 0), "osc", 1);
        rc = setConn(rc, rc.modules[1].id, { slot: "in 1" }, { module: rc.modules[0].id, out: rc.modules[0].outputs[0] });
        first().view.setChain(rc);
        const hues = scope().querySelector<HTMLCanvasElement>("canvas.osc-roll")?.dataset.hues ?? "";
        check("an Osc input takes the colour of its source", hues === String(rc.modules[0].hue), `${hues} ${rc.modules[0].hue}`);
      }
      first().view.setChain(saved);
    }

    // --- MIDI in and MIDI out: the pass-through and the CC rows ---
    let pt = addModule(addModule(emptyChain(), "midi-in", 0), "midi-out", 1);
    pt = { ...pt, modules: pt.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : { ...m, device: "SYNTH" })) };
    first().view.setChain(pt);
    const midiOutSlots = Array.from(card("MIDI out").querySelectorAll<HTMLElement>(".ins .w-cell.sock:not(.add)"), (el) => el.dataset.slot);
    check("MIDI out shows its preset and SysEx inputs alongside its other controls",
      midiOutSlots.join("|") === "gate|pitch|velocity|pitchbend|aftertouch|modwheel|controllers|pan|program|bank msb|bank lsb|program change|sysex|system|clock|start|stop|continue|sync" &&
      card("MIDI out").querySelector(".ins .w-cell.add") !== null, midiOutSlots.join("|"));
    const wire = () => api.sent().map((m) => `${m.port}:${m.bytes.join()}`).join("|");
    api.sent().length = 0;
    api.midi([0x90, 60, 100], "KEYS");
    api.midi([0xb0, 7, 90], "KEYS");
    api.midi([0xe0, 0, 64], "KEYS");
    api.midi([0xd0, 40], "KEYS");
    check("MIDI in directly followed by MIDI out passes notes, controllers, pitch bend and aftertouch through", wire() === "SYNTH:144,60,100|SYNTH:176,7,90|SYNTH:224,0,64|SYNTH:208,40", wire());
    api.midi([0x80, 60, 0], "KEYS");
    card("MIDI out").querySelector<HTMLElement>(".ins .w-cell.add")!.click();
    check("the + slot of MIDI out adds a CC row and asks for its controller in a small popup at the slot, the lowest free number selected", first().view.chain().modules[1].inputs.some((x) => x.cc === 0) && entry() !== null && entry()!.value === "0" && entry()!.hasAttribute("inputmode"));
    check("the row is just a slot labelled with its controller: no entry field of its own, no extra row element", card("MIDI out").querySelector(".ccinrow, input.ccnum") === null && (card("MIDI out").querySelector('.w-cell.sock[data-slot="cc0"]')?.textContent ?? "").includes("cc0"));
    typeEntry("7");
    check("typing the number and Enter sets it, the row is named after it and the popup closes", first().view.chain().modules[1].inputs.some((x) => x.cc === 7 && x.name === "cc7") && entry() === null);
    // the same popup from the menu of the row; a controller that has a row is refused
    card("MIDI out").querySelector<HTMLElement>(".ins .w-cell.add")!.click();
    typeEntry("7");
    check("a controller number that has a row already is refused", entry() !== null && entryHint().includes("row already"), entryHint());
    typeEntry("9");
    card("MIDI out").querySelector<HTMLElement>('.w-cell.sock[data-slot="cc9"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    menuField("controller it sends");
    check("the menu of a row has the field of the controller it sends", entry()?.value === "9");
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    first().view.setChain({ ...first().view.chain(), modules: first().view.chain().modules.map((m) => (m.type === "midi-out" ? { ...m, inputs: m.inputs.filter((x) => x.cc !== 9) } : m)) });
    api.sent().length = 0;
    api.midi([0xb0, 7, 91], "KEYS");
    api.midi([0xb0, 8, 91], "KEYS");
    check("a controller with a row no longer passes through, every other one does", wire() === "SYNTH:176,8,91", wire());
    // MIDI in has no rows to declare: a device, a channel and its outputs; the row finds the output cc of MIDI in by itself
    check("MIDI in has no slots area on the left; a device field, a channel field and a voices field, and at the right end a column of rows with a + slot", card("MIDI in").querySelector(".ins:not(.rowscol)") === null && card("MIDI in").querySelector(".rowscol .sock.add") !== null && card("MIDI in").querySelectorAll(".w-cell.field").length === 3 && card("MIDI in").querySelectorAll(".knob, .sock:not(.rowscol .sock)").length === 0 && card("MIDI in").querySelectorAll(".w-cell.choice, .w-cell.button").length === 0);
    check("a new CC row of MIDI out is not connected", card("MIDI out").querySelector('.ins .w-cell.sock[data-slot="cc7"]')?.classList.contains("linked") === false);
    // connect it to the cc output of MIDI in with controller 7: the row now sends what arrives
    first().view.setChain(setConn(addMidiInRow(first().view.chain(), "midi-in", "cc", 7), "midi-out", { slot: "cc7" }, { module: "midi-in", out: "cc 7" }));
    check("connected to the cc output of MIDI in, it shows the link", card("MIDI out").querySelector('.ins .w-cell.sock[data-slot="cc7"]')?.classList.contains("linked") === true);
    api.sent().length = 0;
    api.midi([0xb0, 7, 92], "KEYS");
    check("the row sends the value of its source", wire() === "SYNTH:176,7,92", wire());
    api.midi([0xb0, 7, 92], "KEYS");
    check("and not twice in a row", wire() === "SYNTH:176,7,92");
    // the row reads another controller of the input: it sends 7 with the value of 21 (controller 21 itself has no row and passes through)
    first().view.setChain(setConn(addMidiInRow(first().view.chain(), "midi-in", "cc", 21), "midi-out", { slot: "cc7" }, { module: "midi-in", out: "cc 21" }));
    api.sent().length = 0;
    api.midi([0xb0, 21, 44], "KEYS");
    check("a row connected to the row of another controller sends its own controller with that value", wire() === "SYNTH:176,21,44|SYNTH:176,7,44", wire());
    // a message type passes while its input on MIDI out is connected
    first().view.setChain(setConn(first().view.chain(), "midi-out", { slot: "aftertouch" }, "none"));
    api.sent().length = 0;
    api.midi([0xd0, 41], "KEYS");
    check("a disconnected aftertouch input stops aftertouch", wire() === "");
    first().view.setChain(setConn(first().view.chain(), "midi-out", { slot: "velocity" }, "none"));
    api.midi([0x90, 61, 30], "KEYS");
    check("a disconnected velocity input sends a fixed velocity", wire() === "SYNTH:144,61,100", wire());
    first().view.setChain(setConn(first().view.chain(), "midi-out", { slot: "gate" }, "none"));
    api.sent().length = 0;
    api.midi([0x90, 62, 100], "KEYS");
    check("a disconnected gate input stops the notes (a CC row sends its value again after a route change, that is no note)", api.sent().every((m) => (m.bytes[0] & 0xf0) !== 0x90), wire());

    // --- a second Track: its own MIDI in lists the ports, and its popup opens in its own row ---
    {
      api.setPorts(["KEYS", "PADS"], ["SYNTH"]);
      // the third Track of the project is empty: put the modules in through the picker, as a user does
      const row = 2;
      const rowEl = () => api.rows()[row].el;
      rowEl().scrollIntoView({ block: "nearest" });
      rowEl().querySelector<HTMLElement>("button.addmod")!.click();
      Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith("MIDI in"))!.click();
      const field = () => rowEl().querySelector<HTMLElement>('.w-cell.field[data-field="device"]')!;
      check("a MIDI in added to another Track knows the ports that exist", field() !== null && api.rows()[row].view.chain().modules[0].choices!.find((x) => x.id === "device")!.options.join() === "(no input),KEYS,PADS", api.rows()[row].view.chain().modules[0].choices?.[0].options.join());
      field().querySelector<HTMLElement>(".f-box")!.click();
      const pop = rowEl().querySelector<HTMLElement>(".popup");
      const pr = pop?.getBoundingClientRect();
      const rr = rowEl().getBoundingClientRect();
      check("its device list offers them", Array.from(rowEl().querySelectorAll(".popup .pitem")).map((e) => itemLine(e).trim()).join("|") === "✓ (no input)|KEYS|PADS|Help|Module: MIDI in ▸|Track: Bass ▸|Project ▸", Array.from(rowEl().querySelectorAll(".popup .pitem")).map(itemLine).join("|"));
      check("and it opens in the Track that was clicked, not in the one with the same module id above", !!pr && pr.top >= rr.top - 2 && pr.top < rr.bottom && api.rows()[0].el.querySelector(".popup") === null, `${pr?.top} ${rr.top} ${rr.bottom}`);
      Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").trim() === "PADS")!.click();
      check("choosing a port sets it for that Track only", api.rows()[row].view.chain().modules[0].device === "PADS" && api.rows()[0].view.chain().modules.find((m) => m.type === "midi-in")?.device !== "PADS");
      // the same for MIDI out
      rowEl().querySelector<HTMLElement>("button.addmod")!.click();
      Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith("MIDI out"))!.click();
      check("a MIDI out added later knows the output ports", api.rows()[row].view.chain().modules.find((m) => m.type === "midi-out")!.choices![0].options.join() === "(no output),SYNTH");
      api.setPorts([], []);
      api.rows()[row].view.setChain({ ...api.rows()[row].view.chain(), modules: [] });
    }

    // --- a Knobs module with three knobs (it starts with one; two are added) for a Track that only sends controllers ---
    {
      const row = 2;
      const rowEl = () => api.rows()[row].el;
      api.setPorts(["KEYS"], ["SYNTH"]);
      rowEl().scrollIntoView({ block: "nearest" });
      for (const title of ["Knobs", "MIDI out"]) {
        rowEl().querySelector<HTMLElement>("button.addmod")!.click();
        Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith(title))!.click();
      }
      api.rows()[row].view.setChain(addKnob(addKnob(api.rows()[row].view.chain(), "knobs"), "knobs"));
      const kn = () => rowEl().querySelector<HTMLElement>(".mod:first-child");
      {
        const unitPx = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
        const knobsMod = rowEl().querySelectorAll<HTMLElement>(".mod")[0];
        const roleOf = (m: HTMLElement) => getComputedStyle(m.querySelector(".mrole")!).visibility;
        check("a slim module is slim: the Knobs module is one knob column wide, 12 u at most, and the role does not widen it", knobsMod.offsetWidth <= 12 * unitPx + 2, `${knobsMod.offsetWidth} ${unitPx}`);
        check("its role (MODULATOR) is hidden because it does not fit", roleOf(knobsMod) === "hidden");
        const gaps = (m: HTMLElement) => {
          const mr = m.getBoundingClientRect();
          const cr = m.querySelector<HTMLElement>(".mbody > .cols")!.getBoundingClientRect();
          return [cr.left - mr.left, mr.right - 1 - cr.right];
        };
        const [gl, gr] = gaps(knobsMod);
        check("widgets that are narrower than their module are centred horizontally", gl > 4 && Math.abs(gl - gr) <= 1.5, `${gl} ${gr}`);
        const [ql, qr] = gaps(card("MIDI out"));
        check("widgets that fill their module are not moved", ql <= 1 && qr <= 1.5, `${ql} ${qr}`);
        check("a module with room shows its role", roleOf(card("MIDI in")) === "visible" || roleOf(card("MIDI out")) === "visible");
        const mods = Array.from(document.querySelectorAll<HTMLElement>(".striprow .mod:not(.collapsed)"));
        // (a module is as wide as what it holds; no rounding to whole units, no leftover put anywhere)
        const offGrid = mods.filter((m) => m.style.minWidth !== "" || m.style.getPropertyValue("--fit") !== "");
        check("no module is widened to whole units: it is as wide as what it holds", mods.length > 3 && offGrid.length === 0, offGrid.map((m) => `${m.querySelector(".mtitle")?.textContent} ${(m.getBoundingClientRect().width - 1) / unitPx}`).join(" | "));
      }
      check("the Knobs module has three knobs and no slots", rowEl().querySelectorAll(".mod")[0].querySelectorAll(".knob").length === 3 && rowEl().querySelectorAll(".mod")[0].querySelector(".ins") === null && kn() !== null);
      // MIDI out: the device, a CC row for controller 74, connected to knob 2
      const midiOut = () => rowEl().querySelectorAll<HTMLElement>(".mod")[1];
      api.rows()[row].view.setChain({ ...api.rows()[row].view.chain(), modules: api.rows()[row].view.chain().modules.map((m) => (m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) });
      midiOut().querySelector<HTMLElement>(".ins .w-cell.add")!.click();
      typeEntry("74");
      midiOut().querySelector<HTMLElement>('.ins .w-cell.sock[data-slot="cc74"]')!.click();
      const pick = rowEl().querySelector<HTMLElement>('.outs .sock.out.cand[data-slot="knob 2"]');
      check("in connect mode the knobs of the Knobs module are offered as outputs", pick !== null);
      pick?.click();
      check("the CC row is connected to knob 2", JSON.stringify(api.rows()[row].view.chain().modules[1].inputs.find((x) => x.name === "cc74")?.conn) === '{"module":"knobs","out":"knob 2"}');
      api.sent().length = 0;
      api.rows()[row].view.setChain(setKnob(api.rows()[row].view.chain(), "knobs", "k2", 90));
      check("turning the knob sends the controller at once, on the channel and device of MIDI out, without any incoming message", api.sent().some((m) => m.port === "SYNTH" && m.bytes.join() === "176,74,90"), JSON.stringify(api.sent()));
      check("the activity light in the header of MIDI out lights up, left of the module name, and tells what was sent", (() => {
        const led = midiOut().querySelector<HTMLElement>(".mhead > .led.out");
        const title = midiOut().querySelector<HTMLElement>(".mhead > .mtitle");
        return !!led && !!title && led.classList.contains("on") && led.title.includes("74") && led.getBoundingClientRect().right <= title.getBoundingClientRect().left + 1;
      })());
      check("a Track has no activity light in its name column", rowEl().querySelector(".namecol .led") === null);
      // send the value again: the menu of the row (a controller must be sent to be learned by a device)
      const nSame = api.sent().length;
      midiOut().querySelector<HTMLElement>('.ins .w-cell.sock[data-slot="cc74"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => b.textContent === "send the value now")!.click();
      check("the menu of a CC row sends its value again, although it did not change", api.sent().length === nSame + 1 && api.sent().at(-1)!.bytes.join() === "176,74,90", JSON.stringify(api.sent().slice(nSame)));
      const n = api.sent().length;
      api.rows()[row].view.setChain(setKnob(api.rows()[row].view.chain(), "knobs", "k1", 20));
      check("another knob sends nothing (it has no row), and the same value is not sent twice", api.sent().length === n, JSON.stringify(api.sent().slice(n)));
      // a real drag on the knob
      const knob = () => rowEl().querySelector<HTMLElement>('.knob[data-knob="k2"]')!;
      knob().querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 50, clientY: 100 }));
      knob().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 50, clientY: 70 }));
      knob().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 70 }));
      check("dragging the knob sends the new value", api.sent().length > n && api.sent().at(-1)!.bytes[0] === 0xb0 && api.sent().at(-1)!.bytes[1] === 74 && api.sent().at(-1)!.bytes[2] !== 90, JSON.stringify(api.sent().slice(n)));
      // continuously, while the knob is still held: every movement sends
      const down = rowEl().querySelector<HTMLElement>('.knob[data-knob="k2"]')!;
      const m0 = api.sent().length;
      down.querySelector(".knob-dial")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 2, clientX: 50, clientY: 200 }));
      down.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 50, clientY: 210 }));
      const m1 = api.sent().length;
      down.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 50, clientY: 230 }));
      const m2 = api.sent().length;
      down.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 50, clientY: 260 }));
      const m3 = api.sent().length;
      check("a knob that is dragged sends continuously, with every movement, while the button is still down", m1 > m0 && m2 > m1 && m3 > m2, `${m0} ${m1} ${m2} ${m3}`);
      down.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 2, clientX: 50, clientY: 260 }));
      const values = api.sent().slice(m0).filter((m) => m.bytes[1] === 74).map((m) => m.bytes[2]);
      check("the values follow the knob step by step, no value is sent twice in a row", values.length >= 3 && values.every((v, i) => i === 0 || v !== values[i - 1]), values.join());
      api.setPorts([], []);
      api.rows()[row].view.setChain({ ...api.rows()[row].view.chain(), modules: [] });
    }

    // --- a Range module between MIDI in and MIDI out ---
    {
      const row = 2;
      const rowEl = () => api.rows()[row].el;
      const view = () => api.rows()[row].view;
      api.setPorts(["KEYS"], ["SYNTH"]);
      rowEl().scrollIntoView({ block: "nearest" });
      let r = addModule(addModule(addModule(view().chain(), "midi-in", 0), "range", 1), "midi-out", 2);
      r = { ...r, modules: r.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      view().setChain(r);
      const rangeMod = () => rowEl().querySelectorAll<HTMLElement>(".mod")[1];
      const unitPx = parseFloat(getComputedStyle(document.querySelector("main.rack")!).getPropertyValue("--u"));
      check("the Range module is called Range, has two knobs and the three note slots, and is slim", rangeMod().querySelector(".mtitle")?.textContent === "Range" && rangeMod().querySelectorAll(".knob").length === 2 && rangeMod().querySelectorAll(".ins .sock").length === 3 && rangeMod().offsetWidth <= 20 * unitPx + 2, `${rangeMod().offsetWidth}`);
      const texts = () => Array.from(rangeMod().querySelectorAll(".knob .w-num")).map((e) => e.textContent).join();
      check("its knobs show note names", texts() === "C3,G9", texts());
      const wire = () => api.sent().map((m) => `${m.port}:${m.bytes.join()}`).join("|");
      api.sent().length = 0;
      api.midi([0x90, 40, 100], "KEYS");
      check("a key below the range does not sound", wire() === "", wire());
      api.midi([0x90, 60, 100], "KEYS");
      check("a key in the range does", wire() === "SYNTH:144,60,100", wire());
      api.midi([0x90, 36, 100], "KEYS");
      check("with one voice the last key is the voice: a key below the range takes it away (note-off), there is no falling back", wire() === "SYNTH:144,60,100|SYNTH:128,60,0", wire());
      api.midi([0x80, 60, 0], "KEYS");
      check("the key that was let go while another is down changes nothing", wire() === "SYNTH:144,60,100|SYNTH:128,60,0", wire());
      api.midi([0x80, 36, 0], "KEYS");
      api.midi([0x80, 40, 0], "KEYS");
      // a held key falls out of the range when a knob is turned: its note ends at once
      api.sent().length = 0;
      api.midi([0x90, 60, 100], "KEYS");
      view().setChain(setKnob(view().chain(), "range", "lo", 70));
      check("a key that falls out of the range ends with a note-off when the knob is turned", wire() === "SYNTH:144,60,100|SYNTH:128,60,0", wire());
      view().setChain(setKnob(view().chain(), "range", "lo", 50));
      check("and sounds again when it comes back into the range (it is still held)", wire() === "SYNTH:144,60,100|SYNTH:128,60,0|SYNTH:144,60,100", wire());
      api.midi([0x80, 60, 0], "KEYS");
      // typing a note name into the knob
      rangeMod().querySelector<HTMLElement>('.knob[data-knob="lo"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      menuField("value");
      check("the value field of a note knob asks for a note name", entryHint().includes("note name") && entry()?.value === "D3", `${entryHint()} ${entry()?.value}`);
      typeEntry("C4");
      check("a note name can be typed: C4 is 60", view().chain().modules[1].knobs.find((k) => k.id === "lo")!.value === 60 && texts().startsWith("C4"), texts());
      api.setPorts([], []);
      view().setChain({ ...view().chain(), modules: [] });
    }

    // --- a Fader module: a key fades a volume controller in and out ---
    {
      const row = 2;
      const rowEl = () => api.rows()[row].el;
      const view = () => api.rows()[row].view;
      api.setPorts(["KEYS"], ["SYNTH"]);
      rowEl().scrollIntoView({ block: "nearest" });
      let f = addModule(addModule(addModule(view().chain(), "midi-in", 0), "fader", 1), "midi-out", 2);
      f = { ...f, modules: f.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      f = setConn(addMidiInRow(f, "midi-in", "key", 36), "fader", { slot: "toggle" }, { module: "midi-in", out: "key 36" });
      // (no clock: the fade runs in ms at 120 bpm; on auto it would count the ticks of the MIDI in, which sends none here)
      f = setConn(f, "fader", { slot: "clock" }, "none");
      f = addCcIn(f, "midi-out");
      f = setCcInNumber(f, "midi-out", "cc0", 7);
      f = setConn(f, "midi-out", { slot: "cc7" }, { module: "fader", out: "level" });
      view().setChain(f);
      const faderMod = () => rowEl().querySelectorAll<HTMLElement>(".mod")[1];
      check("the Fader module has a toggle slot showing its key and a button showing its key, four knobs (fade in, fade out in quarter notes, max, min) and a display", faderMod().querySelector(".mtitle")?.textContent === "Fader" && (faderMod().querySelector('.w-cell.button[data-slot="toggle"]')?.textContent ?? "").includes("C2") && faderMod().querySelectorAll(".knob").length === 4 && faderMod().querySelector(".d-box .d-line") !== null && (faderMod().querySelector('.knob[data-knob="in"] .w-num')?.textContent ?? "") === "4 ♩", faderMod().textContent ?? "");
      const cc7 = () => api.sent().filter((m) => m.port === "SYNTH" && m.bytes[0] === 0xb0 && m.bytes[1] === 7).map((m) => m.bytes[2]);
      check("a Fader starts faded out: the row sends 0", cc7().at(-1) === 0, cc7().join());
      const T = 1e9;
      api.tick(T); // the first step of this series only sets the time
      api.sent().length = 0;
      api.midi([0x90, 36, 100], "KEYS");
      // (a rest counts one step at most, PASSES step 5, stage 3: the step after the key starts the fade)
      api.tick(T + 10);
      api.tick(T + 1000);
      check("the key of the toggle slot starts the fade in: a second of the two it lasts at 120 bpm (4 quarters) is half of the maximum", cc7().at(-1) === 50, cc7().join());
      api.tick(T + 2000);
      check("and it arrives at the maximum", cc7().at(-1) === 100, cc7().join());
      api.midi([0x80, 36, 0], "KEYS"); // the key goes up: the gate of the key row falls, so the next press is a rise again
      api.tick(T + 2100);
      api.midi([0x90, 40, 100], "KEYS");
      api.tick(T + 2500);
      check("another key does nothing to the fade", cc7().at(-1) === 100);
      api.midi([0x90, 36, 100], "KEYS");
      api.tick(T + 2500 + 10);
      api.tick(T + 2500 + 500);
      check("the key again fades out (4 quarters as well here): a quarter of the time is a quarter less", cc7().at(-1) === 75, cc7().join());
      // the button: pressed by hand it fades the other way, the display and the light follow
      const btn = () => faderMod().querySelector<HTMLElement>(".w-cell.button")!;
      // the toggle acts when the mouse goes down, not when it comes up
      btn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      btn().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
      api.tick(T + 3000 + 500);
      check("pressing the button by hand fades back in", cc7().at(-1)! > 75, cc7().join());
      check("the button is lit while the fader goes up and the display bar stands at the value", btn().classList.contains("lit") && parseFloat(faderMod().querySelector<HTMLElement>(".d-bar")!.style.width) > 50, faderMod().querySelector<HTMLElement>(".d-bar")?.style.width ?? "");
      // the gate button: held by hand it opens the fader, and a key on the gate output of MIDI in does the same
      const gbtn = () => faderMod().querySelector<HTMLElement>('.w-cell.button[data-slot="gate"]')!;
      check("the Fader has a second button for the gate", gbtn() !== null);
      view().setChain(setConn(view().chain(), "fader", { slot: "toggle" }, "none"));
      gbtn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      api.tick(T + 4000);
      check("the gate button held by hand lights and the fader goes up", gbtn().classList.contains("lit") && cc7().at(-1)! > 75, cc7().join());
      gbtn().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
      api.tick(T + 4100);
      check("letting go ends the gate", !gbtn().classList.contains("lit"));
      // held buttons: a long press of a finger on the button opens no menu (it is held as long as the finger likes), on its name it does; the name is not held
      const heldMenuG = (btnEl: HTMLElement, box: string, name: string): string => {
        const lp = (el: Element): void => {
          const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
          longPressed.add(ev);
          el.dispatchEvent(ev);
        };
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        lp(btnEl.querySelector(box)!);
        const onBox = document.querySelector(".popup") !== null;
        lp(btnEl.querySelector(name)!);
        const onName = document.querySelector(".popup") !== null;
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        btnEl.querySelector(name)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 43 }));
        const held = btnEl.classList.contains("pressed");
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 43 }));
        return `menu on the box ${onBox}, on the name ${onName}, held from the name ${held}`;
      };
      check("a gate button: a long press opens its menu on its name only, and the name is not held", heldMenuG(gbtn(), ".b-box", ".b-name") === "menu on the box false, on the name true, held from the name false", heldMenuG(gbtn(), ".b-box", ".b-name"));
      // a push in a scene: a Crossfader whose leading scene has the gate pushed holds it; the hand is a source of its own
      {
        const scenesBefore = api.scenes();
        const pushKey = widgetKey(api.rows()[row].id, "fader", "push", "gate");
        api.setScenes(storeValue(addScene(addScene(newScenes())), 1, pushKey, 1));
        const withCross = addModule(view().chain(), "crossfader", 3);
        const crossId = withCross.modules[3].id;
        const at = (pos: number) => view().setChain(setKnob(setKnob(setKnob(view().chain(), crossId, "a", 1), crossId, "b", 2), crossId, "position", pos));
        view().setChain(withCross);
        at(0);
        api.tick(T + 4150);
        check("a Crossfader at a scene without the push does not hold the gate", !gbtn().classList.contains("lit"));
        at(16383);
        api.tick(T + 4200);
        check("at the scene with the gate pushed it holds it", gbtn().classList.contains("lit"));
        // (the Crossfader lets go by its scene: the push is taken off B; a change of the chain would draw the Track again under the hand that holds the button)
        gbtn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        const pushed = api.scenes();
        api.setScenes(storeValue(pushed, 1, pushKey, 0));
        api.tick(T + 4250);
        check("the Crossfader lets go, the hand still holds it", gbtn().classList.contains("lit"));
        gbtn().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
        api.tick(T + 4300);
        check("no source holds it: the gate falls", !gbtn().classList.contains("lit"));
        api.setScenes(pushed);
        // the Track is drawn again while the button is held by hand: the release still reaches the button that was pressed
        at(0);
        api.tick(T + 4320);
        gbtn().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        view().setChain(setKnob(view().chain(), "fader", "max", 99));
        api.tick(T + 4330);
        check("held by hand while the Track is drawn again: still held", gbtn().classList.contains("lit"));
        gbtn().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
        api.tick(T + 4340);
        check("and the release reaches it", !gbtn().classList.contains("lit"));
        at(16383);
        const menuTexts = (): string[] => Array.from(rowEl().querySelectorAll<HTMLElement>(".popup .pitem")).map(itemLine);
        gbtn().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        rowEl().querySelectorAll<HTMLElement>(".popup .pitem").forEach((b) => { if ((b.textContent ?? "").startsWith("scenes")) b.click(); });
        check("the menu of the gate button says in which scenes it is pushed", menuTexts().includes("pushed in Scene 2 (on)") && menuTexts().includes("pushed in Scene 1 (off)"), menuTexts().join("|"));
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        view().setChain({ ...view().chain(), modules: view().chain().modules.filter((m) => m.id !== crossId) });
        api.tick(T + 4350);
        api.setScenes(scenesBefore);
      }
      view().setChain(setConn(addMidiInRow(view().chain(), "midi-in", "key", 38), "fader", { slot: "gate" }, { module: "midi-in", out: "key 38" }));
      check("the gate shows the pitch it is connected to", (gbtn().textContent ?? "").includes("D2"), gbtn().textContent ?? "");
      api.midi([0x90, 38, 100], "KEYS");
      api.tick(T + 4200);
      check("the key of its row opens the fader while it is held", gbtn().classList.contains("lit"));
      api.midi([0x80, 38, 0], "KEYS");
      api.tick(T + 4300);
      check("and its release closes it", !gbtn().classList.contains("lit"));
      // the max knob: a controller on the way in sets it
      view().setChain(setConn(addMidiInRow(view().chain(), "midi-in", "cc", 7), "fader", { knob: "max" }, { module: "midi-in", out: "cc 7" }));
      view().setChain({ ...view().chain(), modules: view().chain().modules.map((m) => (m.type === "fader" ? { ...m, knobs: m.knobs.map((k) => (k.id === "max" ? { ...k, scale: 1 } : k)) } : m)) });
      api.midi([0xb0, 7, 127], "KEYS");
      check("the max knob follows an incoming volume controller connected to it", cc7().length > 0);
      api.setPorts([], []);
      view().setChain({ ...view().chain(), modules: [] });
    }

    // --- the rows of a MIDI in: add a key row with the + slot, connect to it, the slot shows the pitch ---
    {
      const row = 2;
      const rowEl = () => api.rows()[row].el;
      const view = () => api.rows()[row].view;
      api.setPorts(["KEYS"], ["SYNTH"]);
      rowEl().scrollIntoView({ block: "nearest" });
      let f = addModule(addModule(addModule(view().chain(), "midi-in", 0), "fader", 1), "midi-out", 2);
      f = { ...f, modules: f.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      view().setChain(f);
      const toggle = () => rowEl().querySelector<HTMLElement>('.w-cell.button[data-slot="toggle"]')!;
      const conn = () => JSON.stringify(view().chain().modules[1].inputs[0].conn);
      const menuItem = (start: string) => [...document.querySelectorAll<HTMLElement>(".popup .pitem")].find((b) => (b.textContent ?? "").startsWith(start));
      rowEl().querySelector<HTMLElement>(".rowscol .sock.add")!.click();
      check("the + of a MIDI in offers a controller row or a key row, by learning or by typing", menuItem("controller: learn") !== undefined && menuField("controller") !== null && menuItem("key: learn") !== undefined && menuField("key") !== null);
      menuField("key");
      check("a key row asks for the note in a field of the menu", entry() !== null);
      typeEntry("D2");
      check("the row is there: an output of MIDI in and a slot in its column", view().chain().modules[0].outputs.includes("key 38") && rowEl().querySelector('.rowscol .sock[data-slot="key 38"]') !== null);
      // a tap on the toggle opens its menu: connect, and pick the row (the rows are outputs to pick like the others)
      toggle().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      menuItem("connect")!.click();
      check("in connect mode the row is an output to pick, and no generic event or cc output is offered", rowEl().querySelector('.rowscol .sock.out.cand[data-slot="key 38"]') !== null && rowEl().querySelector('.outs .sock[data-slot="event"], .outs .sock[data-slot="cc"]') === null);
      rowEl().querySelector<HTMLElement>('.rowscol .sock.out.cand[data-slot="key 38"]')!.click();
      check("tapping the row connects the slot to it and asks for nothing", conn() === '{"module":"midi-in","out":"key 38"}' && entry() === null, conn());
      check("the slot shows the pitch of the key", (toggle().textContent ?? "").includes("D2"), toggle().textContent ?? "");
      api.sent().length = 0;
      api.midi([0x90, 50, 100], "KEYS");
      check("a key that is not the row is played as usual", api.sent().some((m) => m.bytes.join() === "144,50,100"), JSON.stringify(api.sent()));
      // the right mouse button on a row removes it, and what was connected to it is disconnected
      rowEl().querySelector<HTMLElement>('.rowscol .sock[data-slot="key 38"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      menuItem("remove the row")!.click();
      check("the row is removed and the slot is no longer connected to it", !view().chain().modules[0].outputs.includes("key 38") && conn() !== '{"module":"midi-in","out":"key 38"}', conn());
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      api.setPorts([], []);
      view().setChain({ ...view().chain(), modules: [] });
    }

    // --- the clock: a Clock module takes the clock and the transport of its device ---
    {
      const f = first();
      const before = f.view.chain();
      const withClock = addModule(before, "clock", 0);
      f.view.setChain({ ...withClock, modules: withClock.modules.map((m) => (m.type === "clock" ? { ...m, device: "Synth" } : m)) });
      api.midi([0xfa], "Synth");
      for (let i = 0; i < 30; i++) api.midi([0xf8], "Synth");
      check("MIDI clock and start from the device of a Clock module show in the header", !!document.querySelector(".clockstat.running") && (document.querySelector(".clockstat")?.textContent ?? "").startsWith("▶"), document.querySelector(".clockstat")?.className ?? "");
      api.midi([0xfc], "Synth");
      check("and stop", !!document.querySelector(".clockstat.stopped") && (document.querySelector(".clockstat")?.textContent ?? "").startsWith("■"));
      api.midi([0xfa], "OTHER");
      check("clock messages of another port are ignored", api.clockStatus()?.running === false);
      {
        const runBtn = () => f.el.querySelector('.w-cell.button[data-slot="play"]:not(.w-hidden)');
        check("a Clock module with a device has no run button", runBtn() === null);
        check("and no tempo knob, but a status field with the tempo and the state", f.el.querySelector('.knob[data-knob="tempo"]:not(.w-hidden)') === null && f.el.querySelector('.w-cell.field[data-field="status"]') !== null);
        const c1 = f.view.chain();
        f.view.setChain({ ...c1, modules: c1.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) });
        check("and an internal one has it", runBtn() !== null);
        check("and its tempo knob, no status field", f.el.querySelector('.knob[data-knob="tempo"]') !== null && f.el.querySelector('.w-cell.field[data-field="status"]') === null);
      }
      f.view.setChain(before);
      check("without a Clock module the status is its absence", api.clockStatus() === null);
    }

    // --- zoom: pinch and Ctrl+wheel scale the strips area only, never taller than the area ---
    const rackEl = document.querySelector<HTMLElement>("main.rack")!;
    const unit = (el: Element) => parseFloat(getComputedStyle(el).getPropertyValue("--u"));
    api.setZoom(5);
    check("zoom sets the unit of the strips area and leaves the header alone", Math.abs(unit(rackEl) - api.zoom()) < 0.01 && Math.abs(api.zoom() - 5) < 0.01 && unit(document.querySelector(".rackhead")!) === 8, `${unit(rackEl)} ${api.zoom()} ${unit(document.querySelector(".rackhead")!)}`);
    rackEl.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }));
    const zoomedIn = api.zoom();
    check("Ctrl + the wheel (a trackpad pinch) zooms in", zoomedIn > 5, String(zoomedIn));
    rackEl.dispatchEvent(new WheelEvent("wheel", { deltaY: 240, ctrlKey: true, bubbles: true, cancelable: true }));
    check("and out", api.zoom() < zoomedIn);
    {
      // a zoom draws the displays again at their new size, also with no state coming (stopped): no scaled, blurred pixels
      api.setZoom(9);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      const dpr = window.devicePixelRatio || 1;
      const blurred = [...rackEl.querySelectorAll<HTMLCanvasElement>("canvas.tu-loop, canvas.hd-tape, canvas.ar-roll, canvas.osc-roll, canvas.tu-mcv")].filter((cv) => {
        const r = cv.getBoundingClientRect();
        return r.width >= 2 && r.height >= 2 && Math.abs(cv.width - Math.round(r.width * dpr)) > 1;
      }).map((cv) => `${cv.className} ${cv.width}/${Math.round(cv.getBoundingClientRect().width * dpr)}`);
      check("a zoom draws the displays again at their new size", blurred.length === 0, blurred.join(", "));
    }
    api.setZoom(500);
    const tallest = Math.max(...api.rows().map((r) => r.el.offsetHeight));
    check("zooming in stops where the tallest strip fills the area: no scrolling inside a strip", api.zoom() < 500 && tallest <= rackEl.clientHeight, `${api.zoom()} ${tallest} ${rackEl.clientHeight}`);
    api.setZoom(0.5);
    check("zooming out stops where the strips are still readable", api.zoom() === 4, String(api.zoom()));
    api.setZoom(5);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "0", ctrlKey: true, bubbles: true, cancelable: true }));
    const rowH = Math.max(...api.rows().map((r) => r.el.offsetHeight));
    // (in a window too small for three rows even at the smallest unit the zoom stops there)
    check("Ctrl+0 zooms to 1:1: three full Track rows fill the strips area", Math.abs(3 * rowH - (rackEl.clientHeight - 2)) <= 6 || (api.zoom() <= 4.01 && 3 * rowH >= rackEl.clientHeight - 2), `${rowH} x 3 against ${rackEl.clientHeight}`);
    api.setZoom(5);
    const touch = (type: string, id: number, x: number, y: number) => rackEl.dispatchEvent(new PointerEvent(type, { pointerType: "touch", pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 }));
    touch("pointerdown", 1, 100, 300);
    touch("pointerdown", 2, 200, 300);
    touch("pointermove", 2, 300, 300); // twice as far apart
    check("a pinch with two fingers zooms the strips", api.zoom() > 5, String(api.zoom()));
    touch("pointerup", 2, 300, 300);
    touch("pointerup", 1, 100, 300);
    {
      // the point under the mouse (or between the fingers) stays where it is: the zoom centres on it
      let wide = emptyChain();
      for (let i = 0; i < 14; i++) wide = addModule(wide, "attenuator", i);
      // the second Track: room above it and below it, so no scroll stops at an edge
      const second = api.rows()[1];
      const kept = second.view.chain();
      second.view.setChain({ ...wide, track: kept.track });
      api.setZoom(500);
      api.setZoom(api.zoom() * 0.7);
      const rb = rackEl.getBoundingClientRect();
      const px = rb.left + rb.width * 0.6;
      const py = rb.top + rb.height * 0.5;
      /** where the point is: the Track under it, how far down in it, and how far along in its strip */
      const spot = (): { row: number; fy: number; fx: number } => {
        const rs = api.rows();
        const row = rs.findIndex((r) => {
          const b = r.el.getBoundingClientRect();
          return py >= b.top && py < b.bottom;
        });
        if (row < 0) return { row, fy: 0, fx: 0 };
        const b = rs[row].el.getBoundingClientRect();
        const ch = rs[row].el.querySelector<HTMLElement>(".chain")!;
        const cb = ch.getBoundingClientRect();
        return { row, fy: (py - b.top) / b.height, fx: (ch.scrollLeft + px - cb.left) / ch.scrollWidth };
      };
      const place = (): void => {
        rackEl.scrollTop = 0;
        const r0 = second.el.getBoundingClientRect();
        // the second Track a little above the middle, its strip scrolled to the middle
        rackEl.scrollTop = Math.max(0, r0.top + r0.height * 0.4 - py);
        const ch = second.el.querySelector<HTMLElement>(".chain")!;
        ch.scrollLeft = (ch.scrollWidth - ch.clientWidth) / 2;
      };
      const near = (a: ReturnType<typeof spot>, b: ReturnType<typeof spot>): boolean => a.row === b.row && Math.abs(a.fy - b.fy) < 0.03 && Math.abs(a.fx - b.fx) < 0.02;
      const show = (a: ReturnType<typeof spot>): string => `${a.row} ${a.fy.toFixed(3)} ${a.fx.toFixed(3)}`;
      place();
      const s0 = spot();
      rackEl.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, ctrlKey: true, clientX: px, clientY: py, bubbles: true, cancelable: true }));
      api.zoom();
      const s1 = spot();
      check("Ctrl + the wheel zooms out around the mouse: the place under it stays (Track, height, along the strip)", s0.row === 1 && near(s0, s1), `${show(s0)} -> ${show(s1)}`);
      rackEl.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, ctrlKey: true, clientX: px, clientY: py, bubbles: true, cancelable: true }));
      api.zoom();
      const s2 = spot();
      check("and in again around it", near(s0, s2), `${show(s0)} -> ${show(s2)}`);
      // a pinch: the point between the fingers stays
      place();
      const s3 = spot();
      touch("pointerdown", 1, px - 50, py);
      touch("pointerdown", 2, px + 50, py);
      touch("pointermove", 2, px + 40, py);
      touch("pointermove", 1, px - 40, py);
      api.zoom();
      const s4 = spot();
      touch("pointerup", 2, px + 40, py);
      touch("pointerup", 1, px - 40, py);
      check("a pinch zooms around the point between the fingers", near(s3, s4), `${show(s3)} -> ${show(s4)}`);
      second.view.setChain(kept);
    }
    api.setZoom(8);

    first().view.setChain(exampleChain("Track 1"));
    // --- the colour of a module: swatches in its menu ---
    {
      const q = () => card("Quantizer");
      q().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const sw = () => Array.from(first().el.querySelectorAll<HTMLElement>(".popup .pswatch"));
      check("the menu of a module has a row of colour swatches", sw().length === 12 && first().el.querySelectorAll(".popup .pswatches").length === 1 && sw().filter((b) => b.classList.contains("on")).length <= 1, String(sw().length));
      const before = getComputedStyle(q()).borderTopColor;
      const curveBefore = getComputedStyle(q().querySelector("path.plot-line")!).stroke;
      const pick = sw().find((b) => !b.classList.contains("on"))!;
      const hue = Number(pick.style.getPropertyValue("--sw"));
      pick.click();
      const mod = first().view.chain().modules.find((x) => x.type === "quantizer")!;
      check("a swatch colours the module: its hue changes, the bar on top and the curve follow, and it is saved with the project", mod.hue === hue && getComputedStyle(q()).borderTopColor !== before && getComputedStyle(q().querySelector("path.plot-line")!).stroke !== curveBefore && api.project().strips[0].chain.modules.find((x) => x.type === "quantizer")!.hue === hue, `${mod.hue} ${hue}`);
      check("the menu closes after the pick", first().el.querySelector(".popup") === null);
      q().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check("the swatch of the colour the module has is marked", sw().filter((b) => b.classList.contains("on")).length === 1 && Number(sw().find((b) => b.classList.contains("on"))!.style.getPropertyValue("--sw")) === hue);
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    }

    // --- the MIDI monitor (timing tests) ---
    {
      const monitorBtn = Array.from(document.querySelectorAll<HTMLButtonElement>(".rackhead button")).find((b) => b.textContent === "Monitor")!;
      const docs = Array.from(document.querySelectorAll<HTMLAnchorElement>(".rackhead a")).find((x) => x.textContent === "Docs");
      check("the header has a Docs button that opens the docs in a new tab", !!docs && docs.getAttribute("href") === "docs/index.html" && docs.target === "_blank", docs?.outerHTML ?? "none");
      api.midi([0xf8], "CLOCKPORT");
      api.midi([0x91, 66, 100], "KEYS");
      check("the Tracks area has no scrollbar: it is scrolled by panning", getComputedStyle(document.querySelector("main.rack")!).scrollbarWidth === "none");
      check("the monitor is closed to begin with", document.querySelector(".monitor")?.hasAttribute("hidden") === true);
      monitorBtn.click();
      const lines = () => Array.from(document.querySelectorAll<HTMLElement>(".monitor .mrow"));
      check("the Monitor button is lit while the monitor is open", monitorBtn.classList.contains("toggled") && monitorBtn.getAttribute("aria-pressed") === "true");
      check("the Monitor button opens the list: it shows what came in with the port", !document.querySelector(".monitor")!.hasAttribute("hidden") && lines().some((l) => l.textContent?.includes("note on 66") && l.textContent?.includes("KEYS")), lines().map((l) => l.textContent).join("|").slice(0, 200));
      check("the clock is not shown by default", !lines().some((l) => l.classList.contains("kind-clock")));
      const box = document.querySelector<HTMLInputElement>('.monitor input[type="checkbox"]')!;
      box.checked = true;
      box.dispatchEvent(new Event("change"));
      check("and is shown when asked for", lines().some((l) => l.classList.contains("kind-clock")));
      box.checked = false;
      box.dispatchEvent(new Event("change"));
      // the separator at its top edge changes its height (up is taller)
      const mon = document.querySelector<HTMLElement>(".monitor")!;
      const h0 = mon.getBoundingClientRect().height;
      const grip = mon.querySelector<HTMLElement>(".monsplit")!;
      grip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 21, pointerType: "mouse", clientY: 500 }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 21, clientY: 470 }));
      const taller = mon.getBoundingClientRect().height;
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 21, clientY: 530 }));
      const shorter = mon.getBoundingClientRect().height;
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 21 }));
      check("dragging the separator up makes the monitor taller, down makes it shorter", Math.abs(taller - (h0 + 30)) < 1.5 && Math.abs(shorter - (h0 - 30)) < 1.5, `${h0} ${taller} ${shorter}`);
      mon.style.height = "";
      Array.from(document.querySelectorAll<HTMLButtonElement>(".monitor .monhead button")).find((b) => b.textContent === "Clear")!.click();
      check("the notes about the chord of a Scale Track are off to begin with: a switch for them stands by the clock", Array.from(document.querySelectorAll<HTMLInputElement>(".monhead input[type=checkbox]")).length === 2 && Array.from(document.querySelectorAll<HTMLInputElement>(".monhead input[type=checkbox]")).every((c) => !c.checked));
      check("Clear empties the list", lines().length === 0);
      monitorBtn.click();
      check("the Monitor button closes it again, and its background is lit only while it is open", document.querySelector(".monitor")!.hasAttribute("hidden") && !monitorBtn.classList.contains("toggled") && monitorBtn.getAttribute("aria-pressed") === "false");
    }

    // --- the project ---
    // selecting, copying, cutting and pasting modules: between Tracks, the connections between the copied modules survive
    {
      let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "random", 1), "random", 2), "midi-out", 3);
      const rid = c.modules.filter((m) => m.type === "random").map((m) => m.id);
      c = setConn(c, rid[1], { knob: "seed" }, { module: rid[0], out: "value" });
      const a = api.rows()[0];
      const b = api.rows()[1];
      const modsOf = (r: ReturnType<typeof api.rows>[number]) => r.view.chain().modules.map((m) => m.type).join(",");
      a.view.setChain(c);
      const headOf = (r: ReturnType<typeof api.rows>[number], id: string) => r.el.querySelector<HTMLElement>(`.mod[data-id="${id}"] .mhead`)!;
      // Ctrl and a click on a header select, again unselect
      headOf(a, rid[0]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      headOf(a, rid[1]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      check("Ctrl and a click on the header of a module selects it", a.el.querySelectorAll(".mod.selected").length === 2 && a.view.hasSelection());
      headOf(a, rid[1]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      check("and again takes it out of the selection", a.el.querySelectorAll(".mod.selected").length === 1);
      a.view.selectAll();
      check("select all selects every module of the Track", a.el.querySelectorAll(".mod.selected").length === 4);
      a.view.clearSelection();
      headOf(a, rid[0]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      headOf(a, rid[1]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      check("a copy keeps the Track as it is", a.view.copySelection() && modsOf(a) === "midi-in,random,random,midi-out");
      const before = modsOf(b);
      check("a paste in another Track brings the modules together", b.view.pasteClipboard() && modsOf(b).split(",").filter((t) => t === "random").length === 2 && modsOf(b).length > before.length);
      const pasted = b.view.chain();
      const bi = pasted.modules.findIndex((m) => m.type === "random" && m.knobs.find((k) => k.id === "seed")!.conn !== "none");
      check("the connection between the pasted modules survived", bi >= 0 && (pasted.modules[bi].knobs.find((k) => k.id === "seed")!.conn as { module: string }).module === pasted.modules[bi - 1].id, JSON.stringify(pasted.modules.map((m) => [m.id, m.type])));
      check("nothing is selected after a paste: not the pasted modules, and not the copied ones in the first Track", b.el.querySelectorAll(".mod.selected").length === 0 && a.el.querySelectorAll(".mod.selected").length === 0, `${b.el.querySelectorAll(".mod.selected").length} / ${a.el.querySelectorAll(".mod.selected").length}`);
      // working in another Track drops the selection of the first one
      b.el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
      a.el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
      check("a selection belongs to one Track: working in another Track drops it", !b.view.hasSelection());
      // cut: the modules leave the Track
      a.view.selectAll();
      a.view.clearSelection();
      headOf(a, rid[0]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      headOf(a, rid[1]).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      check("cut takes the selected modules out of the Track", a.view.cutSelection() && modsOf(a) === "midi-in,midi-out");
      // an empty Track has a menu of its own (right mouse button on its empty area) with the paste
      b.view.setChain(upgradeChain(emptyChain()));
      b.el.querySelector<HTMLElement>(".chain")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
      // (the menu of the Track is the page's, the same from the empty strip as from the name column)
      const stripItems = Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem"));
      check("the right mouse button on an empty Track opens a menu of the Track with paste and add a module", stripItems.some((e) => itemLine(e).startsWith("paste at the end (2 modules)")) && stripItems.some((e) => itemLine(e).startsWith("add a module")), stripItems.map((e) => e.textContent).join("|"));
      stripItems.find((e) => itemLine(e).startsWith("paste at the end"))!.click();
      check("the paste of that menu puts the copied modules into the empty Track", modsOf(b).split(",").filter((t) => t === "random").length === 2, modsOf(b));
      // leave the Tracks as they were
      b.view.setChain(upgradeChain(b.view.chain()));
      a.view.setChain(c);
    }
    // --- menu order snapshot: the rows of a fixed set of menus, as they are; the menu builder must keep them ---
    {
      const row = api.rows()[0];
      const saved = row.view.chain();
      const nameA = api.project().strips[0].name;
      let c = ["knobs", "turing", "sequencer", "drums", "random", "transposer"].reduce((ch, t, k) => addModule(ch, t as never, k), { ...emptyChain(), track: nameA });
      c = setEdgeLength(c, "sequencer", 0, "lead", 2);
      c = setConn(c, "transposer", { slot: "pitch" }, { module: "random", out: "value" });
      c = setShowOuts(c, "random", true);
      row.view.setChain(c);
      await new Promise((r) => setTimeout(r, 50));
      const close = (): void => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      // (while set, an opener of the snapshot leaves its menu open: to click in it)
      let keepOpen = false;
      /** the rows of the open menu in order: a line is `---`, a field its label, swatches `swatches`, an item its line (`label ▸`, `✓ label`, `label (value)`) */
      const menuShape = (): string[] => {
        const menu = document.querySelector<HTMLElement>(".popup:not(.flyout)") ?? document.querySelector<HTMLElement>(".rackmenu");
        if (!menu) return ["(no menu)"];
        return Array.from(menu.children).flatMap((e): string[] => {
          if (e.classList.contains("ptitle")) return [];
          if (e.classList.contains("psep")) return ["---"];
          const field = e.querySelector(".pinput-label span, .pinput-label");
          if (e.classList.contains("pinput-row") || e.querySelector(":scope > .pinput-label")) return [`[${(field?.textContent ?? "").trim()}]`];
          if (e.classList.contains("swatches") || e.querySelector(".pswatch, .swatch")) return ["swatches"];
          const item = e.classList.contains("pitem") ? e : e.querySelector(".pitem");
          return item ? [itemLine(item).trim().replace(/ \([^)]*\)$/, "")] : [];
        });
      };
      const rmenu = (el: Element | null, x = 0.1, y = 0.3): string[] => {
        close();
        if (!el) return ["(no target)"];
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width * x, clientY: r.top + r.height * y }));
        const shape = menuShape();
        if (!keepOpen) close();
        return shape;
      };
      const mod = (id: string): HTMLElement => row.el.querySelector<HTMLElement>(`.mod[data-id="${id}"]`)!;
      const snapshot: [string, () => string[], string[]][] = [
        ["Turing step", () => rmenu(mod("turing").querySelector("canvas.tu-loop"), 0.05, 0.5), ["[value]", "---", "mode", "---", "set default", "---", "lock step", "insert before", "insert after", "delete", "move here", "copy", "cut", "paste", "paste insert", "select all steps", "fill ▸", "---", "Help", "---", "Lane: 1 ▸", "Module: Turing ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["Turing lane", () => rmenu(mod("turing").querySelector(".tu-hd"), 0.05, 0.5), ["[name]", "[length]", "length mode", "[range]", "[display range]", "[defaults]", "---", "voice 1 ▸", "swatches", "the colour of the module", "gated", "---", "snap", "mode", "step display", "draw as", "show values", "show as", "[x-grid]", "[y-grid]", "column lock", "scale the bars to the range", "bars from", "lanes in view", "show hidden lanes", "---", "hide this lane", "export lane…", "import lane…", "duplicate lane", "export sequence…", "import sequence…", "---", "remove this lane", "---", "Help", "---", "Module: Turing ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["Sequencer lead cell", () => rmenu(mod("sequencer").querySelector("canvas.tu-lead"), 0.2, 0.5), ["[value]", "---", "Help", "---", "Lane: 1 ▸", "Module: Sequencer ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["Sequencer module", () => rmenu(mod("sequencer").querySelector(".mhead"), 0.02, 0.5), ["[name]", "[salt]", "---", "hide input slots", "show output slots", "swatches", "---", "[x-grid]", "[y-grid]", "write through", "lanes in view", "show hidden lanes", "common voice order", "---", "add group", "copy lanes", "paste lanes", "---", "add lane", "---", "connections ▸", "---", "save preset…", "load preset…", "initialize", "save as template", "---", "select this module", "select all modules", "unselect all", "copy", "cut", "paste after this module", "export selection…", "import before this module…", "import after this module…", "---", "add a module before ▸", "add a module after ▸", "move left", "move right", "collapse this module", "collapse all modules", "---", "remove this module", "---", "Help", "---", "Track: Track 1 ▸", "Project ▸"]],
        ["Drums module", () => rmenu(mod("drums").querySelector(".mhead"), 0.02, 0.5), ["[name]", "[salt]", "---", "hide input slots", "show output slots", "swatches", "---", "connections ▸", "---", "save preset…", "load preset…", "initialize", "save as template", "---", "select this module", "select all modules", "unselect all", "copy", "cut", "paste after this module", "export selection…", "import before this module…", "import after this module…", "---", "add a module before ▸", "add a module after ▸", "move left", "move right", "collapse this module", "collapse all modules", "---", "remove this module", "---", "Help", "---", "Track: Track 1 ▸", "Project ▸"]],
        ["Knobs knob", () => rmenu(mod("knobs").querySelector("[data-knob]"), 0.5, 0.5), ["[value]", "[name]", "[unit]", "[display unit]", "[range]", "[display range]", "[defaults]", "---", "14 bit", "render as ▸", "---", "lock", "display", "---", "reset to default", "set default", "---", "remove this knob", "---", "scenes ▸", "---", "connect", "connect to ▸", "disconnect", "---", "Help", "---", "Module: Knobs ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["input slot", () => rmenu(mod("transposer").querySelector('.sock[data-slot="pitch"]'), 0.5, 0.5), ["[name]", "[input scale]", "---", "connect", "connect to ▸", "auto", "disconnect", "---", "watch values", "---", "Help", "---", "Module: Transposer ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["output", () => rmenu(mod("random").querySelector('.outscol .sock[data-out="value"]'), 0.5, 0.5), ["[name]", "---", "Transposer › pitch ▸", "---", "Help", "---", "Module: Random ▸", "Track: Track 1 ▸", "Project ▸"]],
        ["Random module", () => rmenu(mod("random").querySelector(".mhead"), 0.02, 0.5), ["[name]", "[salt]", "---", "hide input slots", "show output slots", "swatches", "---", "connections ▸", "---", "save preset…", "load preset…", "initialize", "save as template", "---", "select this module", "select all modules", "unselect all", "copy", "cut", "paste after this module", "export selection…", "import before this module…", "import after this module…", "---", "add a module before ▸", "add a module after ▸", "move left", "move right", "collapse this module", "collapse all modules", "---", "remove this module", "---", "Help", "---", "Track: Track 1 ▸", "Project ▸"]],
        ["Track", () => rmenu(row.el.querySelector(".namecol"), 0.5, 0.3), ["[name]", "---", "swatches", "---", "paste at the end", "add a module ▸", "select all modules", "unselect all", "---", "Export this Track…", "Import into this Track…", "Import replacing this Track…", "Import as a new Track…", "Example strip: keys into a scale", "---", "Collapse this Track", "Collapse all Tracks", "Move up", "Move down", "Duplicate", "---", "Remove this Track", "---", "Help", "---", "Project: Untitled ▸", "Application ▸"]],
        ["Project", () => {
          close();
          const col = row.el.querySelector<HTMLElement>(".namecol")!;
          const r = col.getBoundingClientRect();
          col.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.3 }));
          Array.from(document.querySelectorAll<HTMLElement>(".rackmenu .pitem")).find((b) => (b.textContent ?? "").startsWith("Project:"))?.click();
          const shape = menuShape();
          if (!keepOpen) close();
          return shape;
        }, ["◂ back", "New", "Open…", "Save", "Save as…", "---", "Help", "---", "Application ▸"]],
      ];
      for (const [name, open, want] of snapshot) {
        const got = open();
        check(`snapshot: ${name}`, got.join("\n") === want.join("\n"), JSON.stringify(got));
        // one list, one place per key: no menu shows a label twice
        const labels = got.filter((x) => x !== "---" && x !== "swatches");
        check(`no label twice: ${name}`, new Set(labels).size === labels.length, JSON.stringify(labels));
      }
      // copy lanes / paste lanes: all lanes of a Turing into a Sequencer, with their names
      {
        const tid = "turing";
        row.view.setChain(setTuringName(addLane(row.view.chain(), tid), tid, 2, "hat"));
        await new Promise((r) => setTimeout(r, 50));
        const pick = (el: Element | null, label: string): boolean => {
          keepOpen = true;
          rmenu(el, 0.02, 0.5);
          keepOpen = false;
          const b = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === label);
          const on = !!b && !b.classList.contains("disabled") && !(b as HTMLButtonElement).disabled;
          b?.click();
          close();
          return on;
        };
        keepOpen = true;
        rmenu(mod("turing").querySelector(".mhead"), 0.02, 0.5);
        keepOpen = false;
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((x) => itemLine(x).trim() === "copy lanes")?.click();
        check("copy lanes closes the menu", !document.querySelector(".popup"), "");
        close();
        const copied = pick(mod("turing").querySelector(".mhead"), "copy lanes");
        await new Promise((r) => setTimeout(r, 50));
        const pasted = pick(mod("sequencer").querySelector(".mhead"), "paste lanes");
        await new Promise((r) => setTimeout(r, 50));
        const sq = row.view.chain().modules.find((x) => x.id === "sequencer")!;
        check("copy lanes on a Turing and paste lanes on a Sequencer: the Sequencer has its three lanes and their names", copied && pasted && laneCountOf(sq) === 3 && sq.names?.[2] === "hat", `${copied} ${pasted} ${laneCountOf(sq)} ${sq.names?.slice(0, 3)}`);
        row.view.setChain(c);
        await new Promise((r) => setTimeout(r, 50));
      }
      // values, names and units are fields at the top of a menu (39): no item opens an entry window any more
      {
        const knobEl = mod("knobs").querySelector<HTMLElement>("[data-knob]")!;
        const top = rmenu(knobEl, 0.5, 0.5);
        const fields = top.slice(0, top.indexOf("---"));
        check("a knob's menu begins with the value field, then the name field, then the unit field", JSON.stringify(fields.slice(0, 4)) === JSON.stringify(["[value]", "[name]", "[unit]", "[display unit]"]) && fields.every((x) => x.startsWith("[")), JSON.stringify(top));
        check("the Knobs module's knob menu has no default…", !top.some((x) => x.startsWith("default…")), JSON.stringify(top));
        // (the items that open a file or a dialog of their own are not entry windows)
        const files = /^(save preset|load preset|export|import|Export|Import|Open|Save as|Example)/;
        const opened: string[] = [];
        for (const [name, open] of snapshot) {
          for (const label of open().filter((x) => /…( ▸)?$/.test(x) && !files.test(x))) {
            keepOpen = true;
            open();
            keepOpen = false;
            Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem, .rackmenu .pitem")).find((b) => itemLine(b).trim().replace(/ \([^)]*\)$/, "") === label)?.click();
            if (document.querySelector(".popup.entry")) opened.push(`${name}: ${label}`);
            close();
          }
        }
        check("no menu item opens an entry window", opened.length === 0, opened.join("; "));
        // a value field at the top still takes Enter: the knob has the value and the menu closes; Escape closes the menu
        close();
        const r = knobEl.getBoundingClientRect();
        knobEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
        const valueField = Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-row")).find((e) => (e.querySelector(".pinput-label span")?.textContent ?? "") === "value")?.querySelector<HTMLInputElement>("input");
        const widths = new Set(Array.from(document.querySelectorAll<HTMLElement>(".popup .pinput-label span")).map((e) => e.style.minWidth));
        check("the labels of the fields of a menu begin in one line", widths.size === 1, [...widths].join(","));
        const kid = knobEl.dataset.knob!;
        if (valueField) {
          valueField.value = "5";
          valueField.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const knobNow = row.view.chain().modules.find((x) => x.id === "knobs")?.knobs.find((k) => k.id === kid)?.value;
        check("a value field moved to the top still takes Enter: the knob has it and the menu is closed", !!valueField && knobNow === 5 && !document.querySelector(".popup"), `${knobNow} ${!!valueField}`);
        knobEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
        document.querySelector<HTMLInputElement>(".popup .pinput-row input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        check("Escape in a field closes the menu", !document.querySelector(".popup"), "still open");
        close();
      }
      // the module's name field is called name, as everywhere
      {
        const drums = snapshot.find((x) => x[0] === "Drums module")![1]();
        check("the module menu's name field is called name", drums[0] === "[name]" && !drums.includes("[label]"), JSON.stringify(drums.slice(0, 3)));
      }
      // a submenu that opens on hover goes through the builder too: the voice of a lane, `swap voices`, the line of the list after it, then the free numbers
      {
        close();
        const hd = mod("turing").querySelector(".tu-hd")!;
        const r = hd.getBoundingClientRect();
        hd.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width * 0.05, clientY: r.top + r.height / 2 }));
        const wrap = Array.from(document.querySelectorAll<HTMLElement>(".popup .psubwrap")).find((w) => (w.querySelector(".pitem")?.textContent ?? "").startsWith("voice"));
        const fly = wrap ? Array.from(wrap.querySelector(".popup.flyout")?.children ?? []) : [];
        const rows = fly.map((e) => (e.classList.contains("psep") ? "---" : (e.querySelector(".plabel")?.textContent ?? e.textContent ?? "").trim()));
        check("a hover submenu is ordered by the list (a lane's voice: swap voices, a line, the numbers)", rows[0]?.startsWith("swap voices") && rows[1] === "---" && rows.length > 3 && rows.slice(2).every((x) => /^\d+$/.test(x)), JSON.stringify(rows));
        close();
      }
      // the connect to submenu keeps its own order: the modules (a run), then (after a line of the list) the published names
      {
        close();
        const slot = mod("transposer").querySelector('.sock[data-slot="pitch"]')!;
        const r = slot.getBoundingClientRect();
        slot.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => (b.textContent ?? "").startsWith("connect to"))?.click();
        const shape = menuShape();
        if (!keepOpen) close();
        // (the modules in the order of its list: a run, the builder keeps it)
        check("connect to keeps its own order: the modules as its list gives them", JSON.stringify(shape) === JSON.stringify(["Drums ▸", "Random ▸", "Sequencer ▸", "Turing ▸", "Knobs ▸"]), JSON.stringify(shape));
      }
      row.view.setChain(saved);
    }
    // the final review of the menu builder: a Progress step menu keeps the lines of its runs, `clear` first, its methods under a line; a connected choice keeps its cable modes apart
    {
      const row = api.rows()[0];
      const saved = row.view.chain();
      row.view.setChain({ ...addModule(emptyChain(), "progress", 0), track: api.project().strips[0].name });
      await new Promise((r) => setTimeout(r, 50));
      const step = row.el.querySelector<HTMLElement>(".pg-row > *");
      step?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      for (let i = 0; i < 40 && !document.querySelector(".popup"); i++) await new Promise((r) => setTimeout(r, 50));
      const rows = Array.from(document.querySelector(".popup")?.children ?? []).filter((e) => !e.classList.contains("ptitle"))
        .map((e) => (e.classList.contains("psep") ? "---" : (e.querySelector(".plabel")?.textContent ?? e.textContent ?? "").trim()));
      const meth = rows.findIndex((x) => x.startsWith("chords of the home"));
      check("a Progress step menu: clear first, the tonic under it and a line, its methods under a line", rows[0]?.startsWith("clear") && rows[1]?.includes("the tonic") && rows[2] === "---" && meth > 3 && rows[meth - 1] === "---", JSON.stringify(rows));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      row.view.setChain(saved);
    }
    // a copy of a Sequencer takes its lanes along: the pasted one plays the same steps (in the same Track and in another)
    {
      const a = api.rows()[0];
      const b = api.rows()[1];
      const savedA = a.view.chain();
      const savedB = b.view.chain();
      // (the Tracks by their names: a test before may have left another name in a chain)
      const [nameA, nameB] = api.project().strips.map((x) => x.name);
      a.view.setChain(addModule({ ...emptyChain(), track: nameA }, "sequencer", 0));
      b.view.setChain(upgradeChain({ ...emptyChain(), track: nameB }));
      const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 50));
      await settle();
      turingBridge.current?.command(nameA, "sequencer", { op: "tape", lane: 0, steps: [60, 62, 64, 65] });
      await settle();
      const lanesOf = (track: number, id: string): string => tapesOf(api.project().strips[track])?.[id]?.lanes[0]?.slice(0, 4).join(",") ?? "none";
      check("the copied Sequencer has its steps", lanesOf(0, "sequencer") === "60,62,64,65", lanesOf(0, "sequencer"));
      a.el.querySelector<HTMLElement>('.mod[data-id="sequencer"] .mhead')!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true, pointerId: 1 }));
      a.view.copySelection();
      a.view.pasteClipboard();
      await settle();
      check("a Sequencer pasted in the same Track has the lanes of the copied one", lanesOf(0, "sequencer2") === "60,62,64,65", lanesOf(0, "sequencer2"));
      b.view.pasteClipboard();
      await settle();
      check("a Sequencer pasted in another Track has the lanes of the copied one", lanesOf(1, "sequencer") === "60,62,64,65", lanesOf(1, "sequencer"));
      a.view.setChain(savedA);
      b.view.setChain(savedB);
    }
    {
      const saved = first().view.chain();
      first().view.setChain(addModule({ ...emptyChain(), track: saved.track }, "humanizer", 0));
      const humanizer = card("Humanizer");
      check("Humanizer exposes the voice and groove inputs and both controls",
        ["gate", "pitch", "velocity", "delay"].every((name) => humanizer.querySelector(`.ins [data-slot="${name}"]`)) &&
        ["timing", "velocity"].every((name) => humanizer.querySelector(`[data-knob="${name}"]`)));
      first().view.setChain(saved);
    }

    {
      const saved = first().view.chain();
      first().view.setChain(addModule({ ...emptyChain(), track: saved.track }, "mix-connect", 0));
      const connect = card("Mix Connect");
      check("Mix Connect exposes three mixer inputs and one channel selector",
        ["gates", "volumes", "pans"].every((name) => connect.querySelector(`.ins [data-slot="${name}"]`)) &&
        connect.querySelector<HTMLInputElement>('[data-field="channel"] input')?.value === "0");
      first().view.setChain(saved);
    }

    // the Drums module in the real path: MIDI in -> Drums -> MIDI out, a random hit (velocity below 64) follows the Heat knob
    {
      let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "drums", 1), "midi-out", 2);
      c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      const a = api.rows()[0];
      const hits = (heat: number): number => {
        a.view.setChain(setKnob(c, "drums", "heat", heat));
        api.sent().length = 0;
        for (let i = 0; i < 12; i++) {
          api.midi([0x90, 36, 40], "KEYS");
          api.midi([0x80, 36, 0], "KEYS");
        }
        return api.sent().filter((m) => m.port === "SYNTH" && (m.bytes[0] & 0xf0) === 0x90).length;
      };
      const upN = hits(127);
      api.tick(performance.now());
      const flashUp = a.el.querySelector<HTMLElement>('.dr-cell[data-channel="0"]')?.classList.contains("hit-played") === true;
      const downN = hits(0);
      api.tick(performance.now());
      const cellDown = a.el.querySelector<HTMLElement>('.dr-cell[data-channel="0"]');
      check("a random hit (velocity below 64) plays when the Heat knob is up and does not when it is at 0", upN === 12 && downN === 0, `${upN} ${downN}`);
      check("the channel is lit for a 32nd after a hit that plays; a dropped hit lights nothing, and the tooltip says why", flashUp && cellDown?.classList.contains("hit-played") === false && /not below the heat/.test(cellDown.title), `${flashUp} ${cellDown?.className} ${cellDown?.title}`);
      const mid = hits(64);
      check("and about half of them at half heat", mid > 0 && mid < 12, String(mid));
      // a note that is not in the map passes and is announced in the header of the module
      a.view.setChain(setKnob(c, "drums", "heat", 127));
      api.sent().length = 0;
      api.midi([0x90, 99, 40], "KEYS");
      api.midi([0x80, 99, 0], "KEYS");
      api.tick(performance.now());
      check("a pitch that is not in the map passes unchanged and the header of the module says so", api.sent().some((m) => m.port === "SYNTH" && m.bytes.join() === "144,99,40") && (a.el.querySelector(".dr-unmapped")?.textContent ?? "").startsWith("not in the map"), `${api.sent().map((m) => m.bytes.join()).join("|")} / ${a.el.querySelector(".dr-unmapped")?.textContent}`);
      a.view.setChain(upgradeChain(emptyChain()));
    }
    // the pages of the Drums module: tabs, a slider is dragged, the pitches are typed
    {
      const a = api.rows()[0];
      a.view.setChain(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "drums", 1), "midi-out", 2));
      const drumTable = (t: string) => a.view.chain().modules.find((m) => m.type === "drums")!.tables![t];
      check("the Drums module has a page map: 4 x 4 cells with the pitch in and the pitch out, a name and a colour", a.el.querySelectorAll(".dr-cell").length === 16 && a.el.querySelectorAll(".dr-cell .vfield").length === 32);
      a.el.querySelectorAll<HTMLElement>(".dr-tab")[1].click();
      check("a tab shows the page of the gate: 16 sliders", a.el.querySelectorAll(".dr-col").length === 16 && a.el.querySelectorAll(".dr-tab.on").length === 1 && a.el.querySelector(".dr-tab.on")!.textContent === "gate length");
      const sl = a.el.querySelector<HTMLElement>(".dr-sliders")!;
      const r = sl.getBoundingClientRect();
      const at = (i: number, f: number) => ({ clientX: r.left + ((i + 0.5) / 16) * r.width, clientY: r.top + (1 - f) * r.height });
      sl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, ...at(2, 0.5) }));
      sl.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
      check("a click on a slider sets its value (the gate of channel 3: half of 127 = 64)", drumTable("gate")[2] === 64, String(drumTable("gate")[2]));
      for (const [tab, table, expected] of [[2, "vcurve", 50], [3, "heat", 125], [1, "gate", 95]] as const) {
        a.el.querySelectorAll<HTMLElement>(".dr-tab")[tab].click();
        const sliders = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const rect = sliders.getBoundingClientRect();
        const point = (i: number, f: number) => ({ clientX: rect.left + ((i + 0.5) / 16) * rect.width, clientY: rect.top + (1 - f) * rect.height });
        const before = drumTable(table).slice();
        sliders.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1, pointerId: 1, ...point(4, 0.25) }));
        sliders.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 1, pointerId: 1, ...point(5, 0.5) }));
        sliders.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 1, pointerId: 1, ...point(3, 0.75) }));
        sliders.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
        check(`a sideways drag on the Drums ${table} page edits only the starting column`, drumTable(table).every((v, i) => v === (i === 4 ? expected : before[i])), drumTable(table).join());
        // Clear hover on the redrawn view before switching tabs.
        a.el.querySelector(".dr-sliders")!.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1 }));
      }
      const sl3 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
      sl3.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, ...at(2, 0.9) }));
      sl3.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
      a.el.querySelector<HTMLElement>(".dr-sliders")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, ...at(2, 0.9) }));
      // the Track must not take the drag for panning, and a slider must not go on editing after the button is up
      {
        const row = a.el.querySelector<HTMLElement>(".chain")!;
        const left = row.scrollLeft;
        const s4 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const rr = s4.getBoundingClientRect();
        const pt = (i: number, f: number) => ({ clientX: rr.left + ((i + 0.5) / 16) * rr.width, clientY: rr.top + (1 - f) * rr.height });
        s4.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, ...pt(8, 0.5) }));
        s4.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, ...pt(8, 0.75) }));
        s4.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
        const after = drumTable("gate")[8];
        const s5 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        s5.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, ...pt(8, 0.1) }));
        // (the Track as it is on the page now: the drag drew it again)
        const rowNow = a.el.querySelector<HTMLElement>(".chain")!;
        check("a drag on a slider does not pan the Track, and hovering afterwards changes nothing", rowNow.scrollLeft === left && drumTable("gate")[8] === after && s5.closest(INTERACTIVE) !== null, `${rowNow.scrollLeft} ${left} ${drumTable("gate")[8]} ${after}`);
      }
      // the right mouse button on a slider: its menu has the value field
      {
        const sv2 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const r2 = sv2.getBoundingClientRect();
        sv2.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r2.left + (5.5 / 16) * r2.width, clientY: r2.top + 20 }));
        const field = menuField("value");
        check("the right mouse button on a slider has the value field", field !== null, Array.from(document.querySelectorAll(".popup .pitem")).map((e) => e.textContent).join("|"));
        if (field) {
          field.value = "17";
          field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        check("the menu closes after the number was taken", document.querySelector(".popup") === null, document.querySelector(".popup")?.outerHTML.slice(0, 120) ?? "");
        check("the number that was typed is the value of that channel (channel 6, gate 17)", drumTable("gate")[5] === 17, String(drumTable("gate")[5]));
      }
      check("a double tap on a slider puts it to its default value (the next of its defaults)", drumTable("gate")[2] === 0);
      // the velocity curve of the channel under the pointer is shown at the lower left of the module, only on the page of the velocity curve
      a.el.querySelectorAll<HTMLElement>(".dr-tab")[2].click();
      {
        const sv = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const rv = sv.getBoundingClientRect();
        const curveBox = () => a.el.querySelector<HTMLElement>(".mod .dr-curvebox");
        check("the curve of a channel is not shown while the pointer is elsewhere", curveBox() === null || curveBox()!.hidden === true);
        sv.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: rv.left + (3.5 / 16) * rv.width, clientY: rv.top + 10 }));
        check("the pointer over a slider of the velocity curve shows its curve (a line from the lower left)", curveBox() !== null && !curveBox()!.hidden && (curveBox()!.querySelector(".dr-curveline")!.getAttribute("d") ?? "").startsWith("M 0 127 L 1 "));
        {
          const bb = curveBox()!.getBoundingClientRect();
          const zz = a.el.querySelector<HTMLElement>(".dr-zero")!.getBoundingClientRect();
          check("the upper border of the curve display is on the centre line of the sliders, and it is square", Math.abs(bb.top - (zz.top + zz.height / 2)) < 1 && Math.abs(bb.width - bb.height) < 1, `${bb.top} ${zz.top + zz.height / 2} ${bb.width}x${bb.height}`);
        }
        // at the ends the curve is one flat line, as the curve module's: along the top at +100 % (no step up at its left edge), along the bottom at -100 %
        const drumsId = (): string => a.view.chain().modules.find((x) => x.type === "drums")!.id;
        const hoverCurve = (v: number): number[] => {
          a.view.setChain(setDrumTable(a.view.chain(), drumsId(), "vcurve", 3, v));
          const sv2 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
          const r2 = sv2.getBoundingClientRect();
          sv2.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: r2.left + (3.5 / 16) * r2.width, clientY: r2.top + 10 }));
          return Array.from((curveBox()!.querySelector(".dr-curveline")!.getAttribute("d") ?? "").matchAll(/[ML] \d+ ([\d.]+)/g)).map((mm) => parseFloat(mm[1]));
        };
        const curveTop = hoverCurve(100);
        const curveBottom = hoverCurve(-100);
        check("at +100 % the curve is one flat line along the top and at -100 % one along the bottom, with no step at an edge", curveTop.length === 128 && curveTop.every((y) => y === 0) && curveBottom.length === 128 && curveBottom.every((y) => y === 127), `${curveTop[0]} ${curveBottom[0]}`);
        a.view.setChain(setDrumTable(a.view.chain(), drumsId(), "vcurve", 3, 0));
        // (the module view was built anew, so the sliders are new elements: hover and leave on those, and the box comes back at 0 %)
        const sv3 = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const r3 = sv3.getBoundingClientRect();
        sv3.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: r3.left + (3.5 / 16) * r3.width, clientY: r3.top + 10 }));
        check("back at 0 % it is the straight line again", (curveBox()!.querySelector(".dr-curveline")!.getAttribute("d") ?? "").startsWith("M 0 127 L 1 126"), (curveBox()!.querySelector(".dr-curveline")!.getAttribute("d") ?? "").slice(0, 40));
        sv3.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true, pointerId: 1 }));
        check("it goes when the pointer leaves", curveBox() !== null && curveBox()!.hidden === true);
      }
      a.el.querySelectorAll<HTMLElement>(".dr-tab")[3].click();
      const zeroLine = a.el.querySelector<HTMLElement>(".dr-zero");
      check("the Heat Attenuation zero line is a third of the way up", !!zeroLine && Math.abs(parseFloat(zeroLine.style.bottom) - 100 / 3) < .01);
      const heatTap = (channel: number, fraction: number, drag = false): void => {
        const slider = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const rect = slider.getBoundingClientRect();
        const point = { clientX: rect.left + ((channel + .5) / 16) * rect.width, clientY: rect.top + (1 - fraction) * rect.height };
        slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1, pointerId: 1, ...point }));
        if (drag) slider.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, buttons: 1, pointerId: 1, ...point }));
        slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
      };
      heatTap(0, 1, true);
      check("Heat Attenuation reaches +200 % at the top of the fader", drumTable("heat")[0] === 200);
      heatTap(0, 0, true);
      check("Heat Attenuation reaches -100 % at the bottom of the fader", drumTable("heat")[0] === -100);
      heatTap(0, .75);
      heatTap(0, .75);
      const firstHeatDefault = drumTable("heat")[0];
      heatTap(0, .75);
      heatTap(0, .75);
      check("Heat Attenuation double clicks snap to +100 % and then 0 %", firstHeatDefault === 100 && drumTable("heat")[0] === 0);
      {
        const slider = a.el.querySelector<HTMLElement>(".dr-sliders")!;
        const box = slider.getBoundingClientRect();
        slider.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
          clientX: box.left + box.width / 32, clientY: box.top + box.height / 2 }));
        const defaults = Array.from(document.querySelectorAll<HTMLLabelElement>(".popup .pinput-label"))
          .find((item) => item.querySelector("span")?.textContent === "defaults")?.querySelector("input");
        if (defaults) {
          defaults.value = "50 150";
          defaults.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        const cycle = Array.from({ length: 4 }, () => {
          heatTap(0, .75);
          heatTap(0, .75);
          return drumTable("heat")[0];
        });
        check("Heat Attenuation cycles through user defaults before the factory defaults", cycle.join() === "50,150,100,0", cycle.join());
      }
      a.el.querySelectorAll<HTMLElement>(".dr-tab")[0].click();
      const inField = a.el.querySelector<HTMLElement>('.dr-cell[data-channel="0"] .vfield input')!;
      inField.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }));
      const typing = a.el.querySelector<HTMLInputElement>('.dr-cell[data-channel="0"] .vfield input')!;
      typing.value = "D3";
      typing.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      check("a note name typed in a pitch cell sets the pitch in (D3 is 50)", drumTable("in")[0] === 50, String(drumTable("in")[0]));
      // the right mouse button on the map: fill it from the first channel
      inField.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
      const mapItem = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((e) => (e.textContent ?? "").startsWith("init from first"));
      check("the right mouse button on the map offers to init it from the first channel", mapItem !== undefined, Array.from(document.querySelectorAll(".popup .pitem")).map((e) => e.textContent).join("|"));
      mapItem?.click();
      check("init from first fills in and out with a semitone more for each channel, from the first one (D3 = 50)", drumTable("in")[0] === 50 && drumTable("in")[15] === 65 && drumTable("out").every((v, i) => v === drumTable("out")[0] + i), `${drumTable("in")} / ${drumTable("out")}`);
      // the second row of a cell: a name for under the sliders and a colour for the channel
      const nameIn = a.el.querySelector<HTMLInputElement>('.dr-cell[data-channel="1"] .dr-nameinput')!;
      nameIn.value = "SNARE";
      nameIn.dispatchEvent(new Event("change", { bubbles: true }));
      check("a name typed in a cell is kept (up to 5 characters)", a.view.chain().modules.find((m) => m.type === "drums")!.names![1] === "SNARE");
      a.el.querySelector<HTMLElement>('.dr-cell[data-channel="1"] .dr-dot')!.click();
      check("a click on the colour of a channel opens a row of colours to pick from", document.querySelectorAll(".popup .pswatch").length > 0);
      document.querySelectorAll<HTMLElement>(".popup .pswatch")[0].click();
      check("the colour that was picked is the colour of the channel (the first of the row: hue 10)", drumTable("hue")[1] === 10, String(drumTable("hue")[1]));
      a.el.querySelectorAll<HTMLElement>(".dr-tab")[1].click();
      check("the name stands under the slider of its channel and the slider wears the colour of the channel", a.el.querySelectorAll(".dr-name")[1].textContent === "SNARE" && (a.el.querySelectorAll<HTMLElement>(".dr-fill")[1].style.background ?? "") !== "" && !(a.el.querySelectorAll<HTMLElement>(".dr-fill")[1].style.background ?? "").includes("--c"));
      a.view.setChain(upgradeChain(emptyChain()));
    }
    // the seed field of a Random: locked and showing the number that comes in while it is connected, free again (and staying as typed) after it is disconnected
    {
      let c = addModule(addModule(addModule(addModule(emptyChain(), "midi-in", 0), "random", 1), "random", 2), "midi-out", 3);
      c = { ...c, modules: c.modules.map((m) => (m.type === "midi-in" ? { ...m, device: "KEYS" } : m.type === "midi-out" ? { ...m, device: "SYNTH" } : m)) };
      const ids = c.modules.filter((m) => m.type === "random").map((m) => m.id);
      c = setKnob(setKnob(c, ids[0], "seed", 7), ids[0], "cycle", 1);
      c = setConn(c, ids[1], { knob: "seed" }, { module: ids[0], out: "value" });
      first().view.setChain(c);
      api.tick(performance.now());
      const seedField = () => first().el.querySelectorAll<HTMLElement>('.w-cell.vfield[data-field="seed"]')[1];
      const text = () => seedField().querySelector("input")!.value;
      check("the seed field of a Random that is connected shows the number that comes in, bright in the colour of its source", !seedField().classList.contains("off") && seedField().classList.contains("linked") && /^\d+$/.test(text()), `${seedField().className} ${text()}`);
      check("the number that comes in has the colour of the module it comes from, an own number has the normal text colour", (() => { const src = first().el.querySelector<HTMLElement>(".mhead")!; void src; return getComputedStyle(seedField().querySelector("input")!).color !== getComputedStyle(first().el.querySelectorAll<HTMLElement>('.w-cell.vfield[data-field="seed"]')[0].querySelector("input")!).color; })());
      first().view.setChain(setConn(first().view.chain(), ids[1], { knob: "seed" }, "none"));
      api.tick(performance.now());
      check("after it is disconnected the field is free again", !seedField().classList.contains("locked"), seedField().className);
      check("a seed of 0 shows the seed that was drawn in italics: it was not typed in", seedField().classList.contains("drawn") && /^\d+$/.test(text()), `${seedField().className} ${text()}`);
      // typed in by hand: a tap opens the field, the number and Enter commit it
      {
        const input = seedField().querySelector("input")!;
        input.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 50, clientY: 50 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 50 }));
        const typing = seedField().querySelector("input")!;
        typing.value = "777";
        typing.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      api.tick(performance.now() + 200);
      api.tick(performance.now() + 400);
      check("a value that was typed in stays: the field is not updated any more", text() === "777" && !seedField().classList.contains("live"), `${text()} ${seedField().className}`);
    }
    // --- Mix: the columns, a press that is armed and landed by Sync, the memory and its ghost ---
    {
      // (a Track's chain says which Track it is — the page keeps the two in step, and a Mix command finds its Track by that name)
      first().view.setChain({ ...first().view.chain(), track: first().name });
      first().view.setChain(addModule(first().view.chain(), "mix", 99));
      const id = first().view.chain().modules.at(-1)!.id;
      const mixCard = () => card("Mix");
      const slot = (name: string) => mixCard().querySelector<HTMLElement>(`.w-cell.button[data-slot="${name}"]`);
      const click = (el: HTMLElement) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 3 }));
      const side = () => mixCard().querySelector<HTMLElement>(".mix-side")!;
      const groupBtn = (text: string) => Array.from(side().querySelectorAll<HTMLElement>(".tu-btn")).find((b) => b.textContent === text)!;
      api.tick(performance.now());
      check("Mix: a column for its first channel, the six shortcuts and the Sync button", mixCard().querySelectorAll(".mix-head").length === 1 && mixCard().querySelectorAll(".mix-syncgrid .sel-btn").length === 6 && slot("sync") !== null, String(mixCard().querySelectorAll(".mix-head").length));
      // the Sync button fills the last row of its column (its box is taller than the box of a plain button)
      const boxH = (sel: string) => mixCard().querySelector<HTMLElement>(sel)!.getBoundingClientRect().height;
      check("Mix: the Sync button fills the room of its row", boxH(".w-cell.button[data-slot=\"sync\"] .b-box") > boxH(".w-cell.button[data-slot=\"mute 1\"] .b-box"), `${boxH(".w-cell.button[data-slot=\"sync\"] .b-box")} ${boxH(".w-cell.button[data-slot=\"mute 1\"] .b-box")}`);
      check("Mix: the head shows the voice index and the two rails of the channel are there", mixCard().querySelector(".mix-head .mix-num")?.textContent === "1"
        && mixCard().querySelector('.w-cell.display[data-display="level 0"] .fd-canvas') !== null && mixCard().querySelector('.w-cell.display[data-display="pan 0"] .fd-canvas') !== null);
      // the name: a double click asks for it, it sits under the number in the size of a chord name of a Progress step
      answers.push("Kick");
      mixCard().querySelector<HTMLElement>(".mix-head")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      api.tick(performance.now() + 10);
      {
        const numEl = mixCard().querySelector<HTMLElement>(".mix-head .mix-num")!;
        const nameEl = mixCard().querySelector<HTMLElement>(".mix-head .mix-name");
        const numBox = numEl.getBoundingClientRect();
        const nameBox = nameEl?.getBoundingClientRect() ?? null;
        const uPx = parseFloat(getComputedStyle(mixCard()).getPropertyValue("--u"));
        const cs = nameEl ? getComputedStyle(nameEl) : null;
        check("Mix: the name of a channel sits under its voice index, centred, in the size of a chord name of a Progress step",
          nameEl?.textContent === "Kick" && nameBox !== null && nameBox.top >= numBox.bottom - 1 && Math.abs((nameBox.left + nameBox.right) / 2 - (numBox.left + numBox.right) / 2) < 1
            && cs !== null && Math.abs(parseFloat(cs.fontSize) - 1.6 * uPx) < 0.1 && cs.fontWeight === "600",
          `${nameEl?.textContent} ${nameBox?.top}/${numBox.bottom} ${cs?.fontSize} ${cs?.fontWeight}`);
      }
      const groups = Array.from(side().querySelectorAll(".tu-slot")).length === 16 ? Array.from(side().querySelectorAll(".tu-btn")).map((b) => b.textContent) : [];
      check("Mix: the side has the memory actions and the channel edit actions", ["arm", "store", "volume", "clear", "add voice", "mute all", "unmute all", "clear solo"].every((t) => groups.includes(t)), groups.join(" "));
      // a state that changes nothing changes nothing in the memory (every channel's displays get each state; the slots are painted once, when the bank or the slot changed)
      {
        let toggles = 0;
        for (const el of Array.from(side().querySelectorAll<HTMLElement>(".tu-slot"))) {
          const list = el.classList;
          const toggle = list.toggle.bind(list);
          list.toggle = (token: string, force?: boolean) => {
            toggles++;
            return toggle(token, force);
          };
        }
        api.tick(performance.now() + 12);
        toggles = 0;
        api.tick(performance.now() + 14);
        check("Mix: a state that changes nothing does not paint the memory slots again", toggles === 0, String(toggles));
      }
      // hold left the side for a plain button of the grid, under the sync knob
      const holdBtn = () => Array.from(mixCard().querySelectorAll<HTMLElement>(".knobs.grid .w-cell.button")).find((b) => b.dataset.slot === "hold") ?? null;
      check("Mix: hold is a normal button of the grid (the side has none)", holdBtn() !== null && side().querySelector("[data-slot=\"hold\"]") === null, `${holdBtn()?.className ?? "missing"}`);
      holdBtn()!.click();
      api.tick(performance.now() + 20);
      check("Mix: hold on is lit and the choice says so", holdBtn()!.classList.contains("lit") && first().view.chain().modules.find((m) => m.id === id)!.choices!.find((c) => c.id === "hold")!.value === 1, holdBtn()!.className);
      holdBtn()!.click();
      api.tick(performance.now() + 30);
      check("Mix: a second press lets it go again", !holdBtn()!.classList.contains("lit") && first().view.chain().modules.find((m) => m.id === id)!.choices!.find((c) => c.id === "hold")!.value === 0, holdBtn()!.className);
      click(slot("mute 1")!);
      click(slot("solo 1")!);
      api.tick(performance.now() + 40);
      check("Mix: a press is armed: the button keeps the state it stands at and shows the one to come in red (no change of state before the sync)",
        slot("mute 1")!.classList.contains("mix-armed") && slot("mute 1")!.classList.contains("mix-to-on") && !slot("mute 1")!.classList.contains("lit"), slot("mute 1")!.className);
      check("Mix: the buttons that wait for their sync blink in step (one clock for all of them)",
        slot("mute 1")!.classList.contains("mix-target") === slot("solo 1")!.classList.contains("mix-target"),
        `${slot("mute 1")!.className} / ${slot("solo 1")!.className}`);
      // the two halves of the blink (the clock is run by hand, as a long press runs the timer): the own state, and the red state to come
      {
        const realNow = performance.now.bind(performance);
        const half = MIX_BLINK_MS / 2;
        const set = (t: number): void => {
          (performance as unknown as { now: () => number }).now = () => t;
          api.tick(t);
        };
        const base = Math.ceil(realNow() / half) * half;
        set(base + half * 0.5);
        const first = slot("mute 1")!.classList.contains("mix-target");
        set(base + half * 1.5);
        const second = slot("mute 1")!.classList.contains("mix-target");
        (performance as unknown as { now: () => number }).now = realNow;
        check("Mix: an armed button blinks between the state it stands at and the red one to come", first !== second, `${first} ${second}`);
      }
      click(slot("solo 1")!);
      api.tick(performance.now() + 60);
      check("Mix: a second press puts the pending state back (the button is where it was and nothing blinks)", !slot("solo 1")!.classList.contains("mix-armed") && !slot("solo 1")!.classList.contains("mix-target"),
        slot("solo 1")!.className);
      click(slot("sync")!);
      api.tick(performance.now() + 80);
      check("Mix: Sync lands it: the button is lit and the blink is over", slot("mute 1")!.classList.contains("lit") && !slot("mute 1")!.classList.contains("mix-armed") && !slot("mute 1")!.classList.contains("mix-target"),
        slot("mute 1")!.className);
      // a second channel: the Add Voice button of the edit group
      groupBtn("add voice").click();
      api.tick(performance.now() + 120);
      check("Mix: Add Voice adds a column at the end; the numbers of the heads are the voice indices", Array.from(mixCard().querySelectorAll(".mix-head .mix-num")).map((e) => e.textContent).join(" ") === "1 2");
      check("Mix: a channel without a name shows the number alone (no dash under it)", mixCard().querySelector('.mix-head[data-voice="1"] .mix-num')?.textContent === "2" && mixCard().querySelector('.mix-head[data-voice="1"] .mix-name') === null,
        `${mixCard().querySelector('.mix-head[data-voice="1"]')?.textContent}`);
      // the head's menu sets the voice index of the channel, as a Sequencer lane's
      {
        const head = mixCard().querySelector<HTMLElement>('.mix-head[data-voice="1"]')!;
        const r = head.getBoundingClientRect();
        head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 2, clientY: r.top + 2 }));
        const items = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((e) => itemLine(e).trim());
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        check("Mix: the head's menu has the channel's voice", items.some((x) => x.startsWith("voice 2")), items.join(" | "));
      }
      // the widgets of a channel line up on the width of the rail's frame (and nothing frames the column as a whole)
      const rect = (sel: string) => mixCard().querySelector<HTMLElement>(sel)!.getBoundingClientRect();
      const rail = rect(".fd-frame");
      const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.75;
      check("Mix: the head, the two buttons and the rail have the width of the rail's frame and the same edges", near(rect(".mix-headrow").left, rail.left) && near(rect(".mix-headrow").right, rail.right)
        && near(rect(".w-cell.button[data-slot=\"solo 1\"] .b-box").left, rail.left) && near(rect(".w-cell.button[data-slot=\"mute 1\"] .b-box").right, rail.right)
        && mixCard().querySelectorAll(".knobs.grid > .lgroup").length === 0,
      `${JSON.stringify([rect(".mix-headrow").left, rect(".mix-headrow").right, rail.left, rail.right])} frames=${mixCard().querySelectorAll(".knobs.grid > .lgroup").length}`);
      // the room between the slots and the grid is 2 u, as in every module
      const unitPx = parseFloat(getComputedStyle(mixCard()).getPropertyValue("--u"));
      check("Mix: the room between the slots and the grid is 2 u", near(rect(".knobs.grid").left - rect(".ins").right, 2 * unitPx), `${rect(".knobs.grid").left - rect(".ins").right} of ${2 * unitPx}`);
      // the column is packed: the name, the buttons, the ghost strips, the pan and the fader stand 0.4 u apart (the gap the two buttons have), and the fader takes the height left over
      {
        const parts = [".mix-headrow", '.w-cell.button[data-slot^="solo"] .b-box', ".w-cell.display.mix-ghostrow", '.w-cell.display[data-display^="pan"] .fd-frame', '.w-cell.display[data-display^="level"] .fd-frame']
          .map((sel) => mixCard().querySelector<HTMLElement>(sel)!.getBoundingClientRect());
        const gaps = parts.slice(1).map((r, i) => r.top - parts[i].bottom);
        check("Mix: the five parts of a column (name, buttons, ghost strips, pan, fader) stand 0.4 u apart, the gap the two buttons have", gaps.every((g) => near(g, 0.4 * unitPx)), gaps.map((g) => g.toFixed(1)).join(" "));
        // the strips are elements of the row of their own: they have 0.4 u above and below them
        const bar = mixCard().querySelector<HTMLElement>(".mix-ghostbar")!.getBoundingClientRect();
        check("Mix: the ghost strips have room above and below them in the row of their own", near(bar.top - parts[2].top, 0.4 * unitPx) && near(parts[2].bottom - bar.bottom, 0.4 * unitPx) && near(bar.height, 0.6 * unitPx),
          `${(bar.top - parts[2].top).toFixed(1)} ${(parts[2].bottom - bar.bottom).toFixed(1)} h=${bar.height.toFixed(1)}`);
        check("Mix: the fader ends 0.75 u above the bottom of the grid (where it always ended)", near(rect(".knobs.grid").bottom - parts[4].bottom, 0.75 * unitPx), `${rect(".knobs.grid").bottom - parts[4].bottom}`);
        check("Mix: the fader of a channel is taller than the pan's rail and the name", parts[4].height > 3 * parts[3].height, `${parts[4].height} ${parts[3].height}`);
      }
      // the memory: store the bank into slot 1, change it, load it back
      groupBtn("store").click();
      api.flushHistory();
      api.tick(performance.now() + 140);
      const stored = first().view.chain().modules.find((m) => m.id === id)!;
      check("Mix: the store fills the selected slot (it is shown as a ghost on the channels)", side().querySelector(".tu-slot.filled") !== null && !mixCard().querySelector(".mix-ghostbars")!.classList.contains("none"),
        `${JSON.stringify(stored.memory?.[0] ?? null).slice(0, 60)} slot0=${side().querySelector(".tu-slot")?.className} ghost=${mixCard().querySelector(".mix-ghostbars")?.className}`);
      // the strips of the ghost lie under the boxes of their buttons, as wide as they are (a strip for the solo, one for the mute)
      {
        const boxes = ["solo 1", "mute 1"].map((s) => mixCard().querySelector<HTMLElement>(`.w-cell.button[data-slot="${s}"] .b-box`)!.getBoundingClientRect());
        const row = mixCard().querySelector<HTMLElement>('.w-cell.display[data-display="ghost 0"]')!;
        const bars = Array.from(row.querySelectorAll<HTMLElement>(".mix-ghostbar")).map((b) => b.getBoundingClientRect());
        check("Mix: the ghost strips are under the boxes of solo and mute, as wide as they are", bars.length === 2
          && bars.every((b, i) => near(b.width, boxes[i].width) && near(b.left, boxes[i].left)),
          bars.map((b, i) => `${b.width}/${boxes[i]?.width} ${b.left}/${boxes[i]?.left}`).join(" "));
        const stored = first().view.chain().modules.find((m) => m.id === id)!;
        const holder = stored.memory?.[0]?.tables ?? null;
        const shown = Array.from(row.querySelectorAll<HTMLElement>(".mix-ghostbar"));
        check("Mix: a strip is bright where the slot holds that button on", bars.length === 2
          && shown[0].classList.contains("on") === !!holder?.solo?.[0] && shown[1].classList.contains("on") === !!holder?.mute?.[0],
          `${shown.map((b) => b.className).join(" / ")} ${JSON.stringify(holder)}`);
      }
      click(slot("mute 2")!);
      click(slot("sync")!);
      api.tick(performance.now() + 160);
      check("Mix: the second mute landed", slot("mute 2")!.classList.contains("lit"), slot("mute 2")!.className);
      groupBtn("arm").click();
      api.tick(performance.now() + 200);
      check("Mix: a load arms the bank of the slot (nothing has landed yet)", slot("mute 2")!.classList.contains("mix-armed") && slot("mute 2")!.classList.contains("mix-to-off") && slot("mute 2")!.classList.contains("lit"),
        `${slot("mute 1")!.className} / ${slot("mute 2")!.className}`);
      click(slot("sync")!);
      api.tick(performance.now() + 201);
      check("Mix: the sync lands the bank of the loaded slot", slot("mute 1")!.classList.contains("lit") && !slot("mute 2")!.classList.contains("lit"), `${slot("mute 1")!.className} / ${slot("mute 2")!.className}`);
      const realTimeout = window.setTimeout;
      const timer: { fire?: () => void; delay?: number } = {};
      const queueTap = (callback: () => void): void => {
        window.setTimeout = ((fire: () => void, delay: number) => {
          timer.fire = fire;
          timer.delay = delay;
          return 0;
        }) as typeof window.setTimeout;
        try { callback(); } finally { window.setTimeout = realTimeout; }
      };
      const savedLevel = first().view.chain().modules.find((m) => m.id === id)!.knobs.find((k) => k.id === "level 1")!.value;
      // the fader: a click on the standing rail sets the level of the channel (one step of the history); the rail that lies down is the pan's
      const cv = mixCard().querySelector<HTMLElement>('.w-cell.display[data-display="level 0"] .fd-canvas')!;
      const r = cv.getBoundingClientRect();
      queueTap(() => {
        cv.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 4, clientX: r.left + r.width / 2, clientY: r.top + 4 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 4 }));
      });
      check("Mix: a single click waits before changing the fader", timer.delay === 450 && first().view.chain().modules.find((m) => m.id === id)!.knobs.find((k) => k.id === "level 1")!.value === savedLevel);
      timer.fire?.();
      const level = first().view.chain().modules.find((m) => m.id === id)!.knobs.find((k) => k.id === "level 1")!.value;
      check("Mix: a click sets the fader after the double-click interval (near the top here)", level > 100, String(level));
      // the pan lies down: a click near the left end puts the pan of the channel there and leaves the level alone
      const panCv = mixCard().querySelector<HTMLElement>('.w-cell.display[data-display="pan 0"] .fd-canvas')!;
      const pr = panCv.getBoundingClientRect();
      queueTap(() => {
        panCv.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 5, clientX: pr.left + 6, clientY: pr.top + pr.height / 2 }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 5 }));
      });
      timer.fire?.();
      const after = first().view.chain().modules.find((m) => m.id === id)!;
      const pan = after.knobs.find((k) => k.id === "pan 1")!.value;
      check("Mix: a drag on the lying rail sets the pan of the channel alone", pan < 20 && after.knobs.find((k) => k.id === "level 1")!.value === level, `pan=${pan} level=${after.knobs.find((k) => k.id === "level 1")!.value}`);
      // the value of a rail while it is dragged: a tip beside the pointer (the number of a fader, the sides of a pan), and it is gone when the rail is let go
      const railSel = (which: string) => `.w-cell.display[data-display="${which} 0"] .fd-canvas`;
      const dragTip = (sel: string, from: [number, number], to: [number, number]): string => {
        const el = mixCard().querySelector<HTMLElement>(sel)!;
        const rr = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 6, clientX: rr.left + rr.width * from[0], clientY: rr.top + rr.height * from[1] }));
        document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 6, clientX: rr.left + rr.width * to[0], clientY: rr.top + rr.height * to[1] }));
        const text = document.querySelector<HTMLElement>(".fd-tip")?.textContent ?? "";
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 6 }));
        return text;
      };
      const levelTip = dragTip(railSel("level"), [0.5, 0.2], [0.5, 0.4]);
      const panTipText = dragTip(railSel("pan"), [0.5, 0.5], [0.8, 0.5]);
      check("Mix: a drag on a rail says its value in a tip beside the pointer (a number, and the sides of a pan), and the tip is gone when it is let go",
        /^\d+$/.test(levelTip) && /^\d{1,3}:\d{1,3}$/.test(panTipText) && document.querySelector(".fd-tip") === null, `"${levelTip}" "${panTipText}"`);
      // a rail is a knob: a double click gives it its default back (the tap has to stay on the spot, as a double click does)
      const tapRail = (sel: string, x = 0.5, y = 0.5): void => {
        const el = mixCard().querySelector<HTMLElement>(sel)!;
        const rr = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 8, clientX: rr.left + rr.width * x, clientY: rr.top + rr.height * y }));
        document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 8 }));
      };
      const valueOf = (k: string) => first().view.chain().modules.find((m) => m.id === id)!.knobs.find((x) => x.id === k)!.value;
      const beforeDouble = valueOf("level 1");
      tapRail(railSel("level"), 0.5, 0.3);
      check("Mix: the first tap of a double click leaves the value alone", valueOf("level 1") === beforeDouble);
      tapRail(railSel("level"), 0.5, 0.3);
      tapRail(railSel("pan"), 0.2, 0.5);
      tapRail(railSel("pan"), 0.2, 0.5);
      check("Mix: a double click on a rail gives it its default back (unity 100 for a fader, the centre 64 for a pan)", valueOf("level 1") === 100 && valueOf("pan 1") === 64,
        `level ${valueOf("level 1")} pan ${valueOf("pan 1")}`);
      // a snapshot is what the memory reads of a channel: its mute, its solo and — while the `volume` toggle is on — its fader and its pan; the slot that was picked stays picked
      {
        const mixOf = () => first().view.chain().modules.find((m) => m.id === id)!;
        const knobOf = (k: string) => mixOf().knobs.find((x) => x.id === k)!.value;
        const slotAt = (s: number) => Array.from(side().querySelectorAll<HTMLElement>(".tu-slot"))[s];
        const ghostLine = () => mixCard().querySelector<HTMLElement>('.w-cell.display[data-display="level 0"] .fd-ghost')!;
        const volumeBtn = () => groupBtn("volume");
        slotAt(2).click();
        api.tick(performance.now() + 202);
        check("Mix: a click on a memory slot selects it", slotAt(2).classList.contains("sel"), Array.from(side().querySelectorAll<HTMLElement>(".tu-slot")).map((b) => b.className).join("|"));
        // volume off (a new module's): a store keeps the buttons of the slot, and the rails draw no ghost of the faders
        check("Mix: the `volume` toggle of the memory is there and off", volumeBtn() !== null && !volumeBtn().classList.contains("on"), volumeBtn()?.className ?? "missing");
        groupBtn("store").click();
        api.tick(performance.now() + 204);
        const off = mixOf().memory?.[2] ?? null;
        check("Mix: the store keeps the slot that was picked (the slots stay selectable)", slotAt(2).classList.contains("sel") && off !== null,
          `${Array.from(side().querySelectorAll<HTMLElement>(".tu-slot")).map((b) => b.className).join("|")} memory=${mixOf().memory?.filter(Boolean).length}`);
        check("Mix: volume off: a snapshot keeps the buttons of the slot and leaves its faders alone", off?.tables?.mute !== undefined && off?.tables?.levels === undefined,
          JSON.stringify(off?.tables ?? null));
        check("Mix: volume off: the rails draw no ghost of the slot's faders", ghostLine().style.display === "none", ghostLine().style.display);
        // volume on: the toggle is lit, the ghost line of the rails comes back, and a store keeps the fader and the pan
        volumeBtn().click();
        api.tick(performance.now() + 206);
        check("Mix: the volume button turns the memory on (lit, and the choice says on)", volumeBtn().classList.contains("on") && mixOf().choices!.find((c) => c.id === "volume")!.value === 1, volumeBtn().className);
        check("Mix: volume on: the rails draw the ghost of the selected slot", ghostLine().style.display !== "none", ghostLine().style.display);
        // the hand goes to values of its own, and the store keeps them
        first().view.setChain(setKnob(setKnob(first().view.chain(), id, "level 1", 40), id, "pan 1", 20));
        api.tick(performance.now() + 207);
        const storedLevel = knobOf("level 1");
        const storedPan = knobOf("pan 1");
        groupBtn("store").click();
        api.tick(performance.now() + 208);
        const memory = mixOf().memory?.[2] ?? null;
        check("Mix: volume on: a snapshot holds the fader and the pan of each channel", memory?.tables?.levels?.[0] === storedLevel && memory?.tables?.pans?.[0] === storedPan,
          `${JSON.stringify(memory?.tables ?? null)}`);
        // a rail that is a knob: a double click takes the value of the selected slot first (while `volume` is on) and its own default second (the chain of the double clicks is
        // run by hand here: a pause starts it again)
        const realDate = Date.now;
        const atTime = (offset: number): void => { (Date as unknown as { now: () => number }).now = () => realDate() + offset; };
        atTime(5000);
        tapRail(railSel("level"), 0.5, 0.9);
        tapRail(railSel("level"), 0.5, 0.9);
        const firstDefault = knobOf("level 1");
        atTime(5200);
        tapRail(railSel("level"), 0.5, 0.9);
        tapRail(railSel("level"), 0.5, 0.9);
        const secondDefault = knobOf("level 1");
        atTime(7000);
        tapRail(railSel("pan"), 0.8, 0.5);
        tapRail(railSel("pan"), 0.8, 0.5);
        const firstPan = knobOf("pan 1");
        atTime(7200);
        tapRail(railSel("pan"), 0.8, 0.5);
        tapRail(railSel("pan"), 0.8, 0.5);
        const secondPan = knobOf("pan 1");
        (Date as unknown as { now: () => number }).now = realDate;
        check("Mix: a double click on a fader takes the level of the selected slot first and its own unity second", firstDefault === storedLevel && secondDefault === 100,
          `${firstDefault} ${secondDefault} (slot ${storedLevel})`);
        check("Mix: …and a double click on a pan the pan of the slot first and the centre second", firstPan === storedPan && secondPan === 64,
          `${firstPan} ${secondPan} (slot ${storedPan})`);
        // the hand moves the fader and the pan away; a load arms the slot, as a press arms a button: nothing moves before the sync lands it
        first().view.setChain(setKnob(setKnob(first().view.chain(), id, "level 1", 10), id, "pan 1", 127));
        api.tick(performance.now() + 210);
        groupBtn("arm").click();
        api.tick(performance.now() + 212);
        check("Mix: a load only arms: the fader and the pan stay where the hand left them until the sync", knobOf("level 1") === 10 && knobOf("pan 1") === 127,
          `level ${knobOf("level 1")} pan ${knobOf("pan 1")}`);
        click(slot("sync")!);
        api.tick(performance.now() + 214);
        check("Mix: the sync lands the fader and the pan of the loaded slot (the page writes them into the chain)", knobOf("level 1") === storedLevel && knobOf("pan 1") === storedPan,
          `level ${knobOf("level 1")}/${storedLevel} pan ${knobOf("pan 1")}/${storedPan}`);
      }
      // the colour of a channel: the menu of its head carries the page's own row of colours (the swatches of a module's menu, in the menu itself, no submenu of their
      // own), it stays with the voice (`tables.hue`) and shows in the cells of its column; its last line gives the channel the colour of the module back
      {
        const mixOf = () => first().view.chain().modules.find((m) => m.id === id)!;
        const headAt = (v: number) => mixCard().querySelector<HTMLElement>(`.mix-head[data-voice="${v}"]`)!;
        const openHead = (v: number) => headAt(v).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const item = (start: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"))
          .find((b) => (b.querySelector(".plabel")?.textContent ?? b.textContent ?? "").trim().startsWith(start));
        const labels = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).map((b) => (b.querySelector(".plabel")?.textContent ?? b.textContent ?? "").trim()).join("|");
        const swatches = () => Array.from(document.querySelectorAll<HTMLElement>(".popup .pswatch"));
        openHead(0);
        check("Mix: the row of colours of the page is in the menu of a head (no submenu of its own), with the line under it that gives the colour of the module back",
          swatches().length === STRIP_HUES.length && item("the colour of the module") !== undefined && document.querySelector(".popup .pinput-row .pinput-label span")?.textContent === "name", `${swatches().length} ${labels()}`);
        swatches()[0].click();
        api.tick(performance.now() + 210);
        check("Mix: the colour that was picked is kept with the voice and shows in the cells of its column",
          mixOf().tables?.hue?.[0] === STRIP_HUES[0] && headAt(0).style.getPropertyValue("--c").trim() !== "", `${mixOf().tables?.hue?.[0]} ${headAt(0).style.getPropertyValue("--c")}`);
        openHead(0);
        check("Mix: the colour the channel wears is the one that is ticked in the row", swatches().some((b) => b.classList.contains("on") && b.title === `colour ${STRIP_HUES[0]}`), labels() + ` ${swatches().filter((b) => b.classList.contains("on")).length}`);
        item("the colour of the module")?.click();
        api.tick(performance.now() + 216);
        check("Mix: \"the colour of the module\" gives the channel no colour of its own", (mixOf().tables?.hue?.[0] ?? -1) < 0 && headAt(0).style.getPropertyValue("--c").trim() === "",
          `${mixOf().tables?.hue?.[0]} ${headAt(0).style.getPropertyValue("--c")}`);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      // the menu of the module: `Load on slot change` is a switch with the check mark of the other menus (a tick in the right column), not a word between two
      {
        const mixOf = () => first().view.chain().modules.find((m) => m.id === id)!;
        const rowOf = (label: string) => Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"))
          .find((b) => (b.querySelector(".plabel")?.textContent ?? "").trim() === label);
        mixCard().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        api.tick(performance.now() + 218);
        const row = rowOf("Load on slot change");
        const mark = row?.querySelector<HTMLElement>(".pcheck") ?? null;
        check("Mix: the menu of the module has `Load on slot change` as a switch (the check mark of the other menus, nothing to read when it is off)",
          !!row && mark !== null && mark.textContent === "" && mark.getAttribute("role") === "checkbox" && mark.getAttribute("aria-checked") === "false",
          `${row?.textContent ?? "missing"} ${mark?.getAttribute("aria-checked") ?? ""}`);
        row?.click();
        api.tick(performance.now() + 220);
        check("Mix: the switch turns the loading on a slot change on (a tick in the menu, and the choice says so)", mixOf().choices!.find((c) => c.id === "memchange")!.value === 1,
          String(mixOf().choices!.find((c) => c.id === "memchange")!.value));
        mixCard().querySelector<HTMLElement>(".mhead")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        api.tick(performance.now() + 222);
        const ticked = rowOf("Load on slot change")?.querySelector<HTMLElement>(".pcheck");
        check("Mix: …and it shows the tick while it is on", ticked?.textContent === "✓" && ticked?.getAttribute("aria-checked") === "true", `${ticked?.textContent ?? "missing"}`);
        // a click on a memory slot is the load too while the switch is on ("mem input change and slot select by clicking a mem
        // button should do an implicit load so there is no need to click the load button"): the `load` button is not needed for it
        const slotAt = (s: number) => Array.from(side().querySelectorAll<HTMLElement>(".tu-slot"))[s];
        const mute2 = () => slot("mute 2")!;
        const before = mute2().classList.contains("lit");
        slotAt(9).click();
        api.tick(performance.now() + 226);
        groupBtn("store").click();
        api.tick(performance.now() + 228);
        // (the hand moves the bank away from the slot: the click below has something to land)
        click(mute2());
        click(slot("sync")!);
        api.tick(performance.now() + 230);
        check("Mix: …the press moved the bank of the channel away from the slot it was stored in", mute2().classList.contains("lit") !== before, mute2().className);
        slotAt(9).click();
        api.tick(performance.now() + 232);
        check("Mix: with `Load on slot change` on a click on a memory slot arms it as `load` does (no `load` press, no `load` cable)",
          mute2().classList.contains("mix-armed"), `${slotAt(9).className} ${mute2().className}`);
        click(slot("sync")!);
        api.tick(performance.now() + 234);
        check("Mix: …and the next sync lands the slot the click loaded", mute2().classList.contains("lit") === before, mute2().className);
        rowOf("Load on slot change")?.click();
        api.tick(performance.now() + 224);
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      }
      // a drag of the head moves the whole column (head, solo, mute and both rails) while the column it passes makes room; the drop changes the order only
      {
        const colOf = (v: number) => [
          mixCard().querySelector<HTMLElement>(`.mix-head[data-voice="${v}"]`),
          mixCard().querySelector<HTMLElement>(`.w-cell.button[data-slot="solo ${v + 1}"]`),
          mixCard().querySelector<HTMLElement>(`.w-cell.button[data-slot="mute ${v + 1}"]`),
          mixCard().querySelector<HTMLElement>(`.w-cell.display[data-display="ghost ${v}"]`),
          mixCard().querySelector<HTMLElement>(`.w-cell.display[data-display="pan ${v}"]`),
          mixCard().querySelector<HTMLElement>(`.w-cell.display[data-display="level ${v}"]`),
        ];
        const heads = Array.from(mixCard().querySelectorAll<HTMLElement>(".mix-head"));
        const r0 = heads[0].getBoundingClientRect();
        const pitch = heads[1].getBoundingClientRect().left - r0.left;
        const x = r0.left + r0.width / 2;
        const y = r0.top + r0.height / 2;
        const at = (type: string, cx: number) => document.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 41, pointerType: "mouse", clientX: cx, clientY: y }));
        heads[0].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 41, pointerType: "mouse", clientX: x, clientY: y }));
        at("pointermove", x + pitch * 0.6);
        const dragged = colOf(0).map((el) => el?.style.transform ?? "missing");
        const room = colOf(1).map((el) => el?.style.transform ?? "missing");
        const lit = mixCard().querySelectorAll(".w-cell.mix-col-drag").length;
        check("Mix: a drag of the head moves the whole column (head, solo, mute, the ghost strips and both rails) and the column it passes makes room",
          dragged.every((t) => t.startsWith("translateX(")) && room.every((t) => t === `translateX(${-pitch}px)`) && lit === 6,
          `${dragged.join("|")} / ${room.join("|")} lit=${lit}`);
        at("pointermove", x + pitch * 0.9);
        at("pointerup", x + pitch * 0.9);
        api.tick(performance.now() + 220);
        const order = first().view.chain().modules.find((m) => m.id === id)!.tables?.order ?? [];
        check("Mix: the drop puts the column at its new place, the voices keep their lists and the columns are back in the grid",
          Array.from(mixCard().querySelectorAll<HTMLElement>(".mix-head")).map((h) => h.dataset.voice).join(" ") === "1 0" && order.join(" ") === "1 0"
            && Array.from(mixCard().querySelectorAll<HTMLElement>(".w-cell")).every((el) => el.style.transform === "" && !el.classList.contains("mix-col-drag")),
          `${Array.from(mixCard().querySelectorAll<HTMLElement>(".mix-head")).map((h) => h.dataset.voice).join(" ")} order=${order.join(" ")}`);
      }
      // a store and a load keep the fader of each voice, also when its column stands somewhere else ("loading and storing does not seem to
      // work properly every time" — the faders of a store were read in the order of the display, which a drag changes, so a stored fader came back on
      // the wrong voice; the buttons were right, which is why it looked like it worked now and then)
      {
        const mixOf = () => first().view.chain().modules.find((m) => m.id === id)!;
        const knobOf = (k: string) => mixOf().knobs.find((x) => x.id === k)!.value;
        const slotAt = (s: number) => Array.from(side().querySelectorAll<HTMLElement>(".tu-slot"))[s];
        const order = mixOf().tables?.order ?? [];
        // the columns read 2 1 now: the place of a fader is not the voice of a fader any more
        slotAt(4).click();
        api.tick(performance.now() + 240);
        first().view.setChain(setKnob(setKnob(first().view.chain(), id, "level 1", 20), id, "level 2", 90));
        api.tick(performance.now() + 242);
        groupBtn("store").click();
        api.tick(performance.now() + 244);
        const stored = mixOf().memory?.[4] ?? null;
        check("Mix: a store keeps the fader of each voice, also when its column stands somewhere else",
          order.join(" ") === "1 0" && stored?.tables?.levels?.[0] === 20 && stored?.tables?.levels?.[1] === 90,
          `${order.join(" ")} ${JSON.stringify(stored?.tables?.levels ?? null)}`);
        // and a load brings them back to the voices they were stored from, the columns still reading 2 1
        first().view.setChain(setKnob(setKnob(first().view.chain(), id, "level 1", 60), id, "level 2", 30));
        api.tick(performance.now() + 246);
        groupBtn("arm").click();
        click(slot("sync")!);
        api.tick(performance.now() + 248);
        check("Mix: a load lands the fader of each voice, not the place of its column", knobOf("level 1") === 20 && knobOf("level 2") === 90,
          `level 1 ${knobOf("level 1")}/20 level 2 ${knobOf("level 2")}/90`);
        // (the slot the memory showed before goes back to being the selected one: the checks below read it)
        slotAt(2).click();
        api.tick(performance.now() + 250);
      }
      // a Mix of another Track keeps its own memory and its own selected slot: a module id is unique in a chain, not in a project (every Track that has a Mix calls it `mix`)
      {
        const tracks = api.rows().length;
        api.addStrip("Mix 2");
        api.flushHistory();
        const other = api.rows()[tracks];
        other.view.setChain(setKnob(setChoice(addModule(other.view.chain(), "mix", 0), "mix", "volume", 1), "mix", "level 1", 55));
        api.tick(performance.now() + 230);
        const otherCard = () => other.el.querySelector<HTMLElement>('.mod[data-type="mix"]')!;
        const otherSlot = (s: number) => Array.from(otherCard().querySelectorAll<HTMLElement>(".tu-slot"))[s];
        const otherButton = (label: string) => Array.from(otherCard().querySelectorAll<HTMLElement>(".tu-btn")).find((b) => b.textContent === label)!;
        const firstSel = () => Array.from(side().querySelectorAll<HTMLElement>(".tu-slot")).findIndex((b) => b.classList.contains("sel"));
        otherSlot(5).click();
        api.tick(performance.now() + 232);
        otherButton("store").click();
        api.tick(performance.now() + 234);
        const otherMix = other.view.chain().modules.find((m) => m.type === "mix")!;
        const mine = first().view.chain().modules.find((m) => m.id === id)!;
        check("Mix: a Mix of another Track keeps its own memory and its own selected slot (a store lands on that Track alone)",
          (otherMix.memory?.[5] ?? null) !== null && (mine.memory?.[5] ?? null) === null && otherSlot(5).classList.contains("sel") && firstSel() === 2,
          `other=${otherMix.memory?.filter(Boolean).length} mine=${mine.memory?.filter(Boolean).length} sel=${firstSel()} otherSel=${otherSlot(5).className}`);
        // and after that store the slots of that Track can be picked again
        otherSlot(7).click();
        api.tick(performance.now() + 236);
        check("Mix: the slots of that Track stay selectable after a store", otherSlot(7).classList.contains("sel"), Array.from(otherCard().querySelectorAll<HTMLElement>(".tu-slot")).map((b) => b.className).join("|"));
        otherButton("arm").click();
        click(otherCard().querySelector<HTMLElement>('[data-slot="sync"]')!);
        api.tick(performance.now() + 238);
        check("Mix: the arm button can apply a never-stored slot on sync", other.view.chain().modules[0].knobs.find((k) => k.id === "level 1")?.value === 100 && !otherSlot(7).classList.contains("filled"));
        otherSlot(5).click();
        api.tick(performance.now() + 240);
        otherButton("store").click();
        api.tick(performance.now() + 242);
        check("Mix: storing the initialized bank clears a previously filled slot", !otherSlot(5).classList.contains("filled") && other.view.chain().modules[0].memory?.[5] === null);
        const buttonRows = Array.from(otherCard().querySelectorAll(".tu-memgroup > .tu-row")).map((row) => Array.from(row.children).map((button) => button.textContent).join(" "));
        check("Mix: the memory buttons are Arm and Store, then Volume and Clear", buttonRows.join(" / ") === "arm store / volume clear");
        other.view.setChain(setKnob(other.view.chain(), "mix", "level 1", 70));
        api.tick(performance.now() + 244);
        otherButton("store").click();
        api.tick(performance.now() + 246);
        otherButton("clear").click();
        api.tick(performance.now() + 248);
        check("Mix: Clear empties the selected slot and leaves the playing level alone", other.view.chain().modules[0].memory?.[5] === null
          && !otherSlot(5).classList.contains("filled") && other.view.chain().modules[0].knobs.find((k) => k.id === "level 1")?.value === 70);
        let wired = addModule(other.view.chain(), "knobs", 0);
        wired = setConn(wired, "mix", { knob: "level 1" }, { module: "knobs", out: "knob 1" });
        other.view.setChain(setScale(wired, "mix", "level 1", 0));
        api.tick(performance.now() + 250);
        const canvas = otherCard().querySelector<HTMLCanvasElement>('[data-display="level 0"] .fd-canvas')!;
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS" }));
        canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 21, clientX: 50, clientY: 90 }));
        document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 21, clientX: 50, clientY: 119 }));
        document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 21, clientX: 50, clientY: 119 }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyS" }));
        const scaled = other.view.chain().modules.find((m) => m.id === "mix")!.knobs.find((k) => k.id === "level 1")!;
        const scaleFill = otherCard().querySelector<HTMLElement>('[data-display="level 0"] .input-scale-fill');
        check("Mix: S-drag changes input scale without moving the stored fader value", scaled.value === 70 && (scaled.scale ?? 0) < 0);
        check("Mix: negative input scale is drawn to the left of center", scaleFill !== null && parseFloat(scaleFill.style.left) < 50 && parseFloat(scaleFill.style.width) > 0);



      }
    }

    {
      const row = first();
      const saved = row.view.chain();
      let c = addModule(addModule(addModule({ ...emptyChain(), track: saved.track }, "midi-in", 0), "integra", 1), "midi-out", 2);
      c = { ...c, modules: c.modules.map((m) => m.type === "midi-out" ? { ...m, device: "SYNTH" } : m.type === "midi-in" ? { ...m, device: "KEYS" } : m) };
      row.view.setChain(c);
      const panel = () => row.el.querySelector<HTMLElement>(".integra-body")!;
      const button = (label: string) => Array.from(panel().querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === label)!;
      button("Browse…").click();
      for (let i = 0; i < 80 && !panel().querySelector(".integra-list"); i++) await new Promise((r) => setTimeout(r, 25));
      const selectors = Array.from(panel().querySelectorAll('select[aria-label^="Expansion "]'));
      const edge = panel().getBoundingClientRect().right;
      const selectorEdge = Math.max(...selectors.map((el) => el.getBoundingClientRect().right));
      check("Integra fits all four expansion selectors at its minimum width",
        selectors.length === 4 && selectorEdge <= edge + 1, `selector edge ${selectorEdge}, panel edge ${edge}`);
      const bankFilter = panel().querySelector<HTMLSelectElement>('select[aria-label="Banks"]')!;
      bankFilter.value = "SRX-04";
      bankFilter.dispatchEvent(new Event("change", { bubbles: true }));
      const expansionRows = Array.from(panel().querySelectorAll(".integra-result"));
      check("Integra dims unloaded banks and their selectable tones",
        bankFilter.classList.contains("integra-bank-unavailable") &&
        bankFilter.selectedOptions[0]?.classList.contains("integra-bank-unavailable") &&
        expansionRows.length === 128 && expansionRows.every((row) =>
          row.children[3]?.textContent === "SRX-04" && row.classList.contains("unavailable") && row.children.length === 7));
      bankFilter.value = "";
      bankFilter.dispatchEvent(new Event("change", { bubbles: true }));
      const search = panel().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.value = "pa Percussion ti Preset";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      const preset = Array.from(panel().querySelectorAll<HTMLButtonElement>(".integra-result"))
        .find((b) => Array.from(b.children, (el) => el.textContent).slice(0, 7).join("|") === "Timpani|SN Acoustic|Percussion|Preset|53|89|65");
      const toneList = panel().querySelector<HTMLElement>(".integra-list")!;
      const programHeading = toneList.querySelector<HTMLElement>(".integra-result-columns > :nth-child(5)")!;
      const rowHeight = toneList.querySelector<HTMLElement>(".integra-result")?.getBoundingClientRect().height ?? 0;
      const visibleRows = toneList.getBoundingClientRect().height / rowHeight;
      check("Integra browser fits whole rows and shows the full Program heading",
        rowHeight > 0 && Math.abs(visibleRows - Math.round(visibleRows)) < .05
        && Math.abs(toneList.getBoundingClientRect().height - toneList.parentElement!.getBoundingClientRect().height) < 1
        && programHeading.scrollWidth <= programHeading.clientWidth);
      check("Integra browses the offline catalog and finds the factory Timpani", !!preset);
      const sent = api.sent().length;
      preset?.click();
      check("browsing an Integra tone sends no Program Change by default", !api.sent().slice(sent).some((m) => (m.bytes[0] & 0xf0) === 0xc0));
      button("Done").click();
      check("the selected tone appears in the Integra header", panel().querySelector(".integra-title")?.textContent === "Timpani");
      const frame = panel().querySelector<HTMLElement>(".integra-tone-header .integra-tone-frame")!;
      const headerFields = Array.from(frame.querySelectorAll<HTMLElement>(".integra-field"));
      const browse = button("Browse…");
      check("Integra groups tone values in one transparent frame before Browse",
        frame.nextElementSibling === browse && Math.abs(frame.getBoundingClientRect().height - browse.getBoundingClientRect().height) <= 1
        && getComputedStyle(frame).backgroundColor === "rgba(0, 0, 0, 0)"
        && headerFields.every((field) => getComputedStyle(field).borderInlineStartWidth === "1px")
        && headerFields.map((field) => field.title).join("|") === "Type|Category|Bank|Program|Bank MSB|Bank LSB"
        && headerFields.map((field) => field.textContent).join("|") === "SN Acoustic|Percussion|Preset|53|89|65");
      button("Send").click();
      const presetMessages = api.sent().slice(sent).map((m) => m.bytes.join());
      check("Integra sends the selected bank and program through MIDI Out", presetMessages.slice(0, 3).join("|") === "176,0,89|176,32,65|192,52", presetMessages.join("|"));
      button("Add control…").click();
      const roll = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((b) => b.textContent?.startsWith("Roll Speed"));
      roll?.click();
      check("Integra creates a connectable Roll Speed widget and a dedicated output",
        panel().querySelector(".integra-controls [data-knob='cc17-roll-speed']") !== null &&
        row.view.chain().modules.find((m) => m.id === "integra")?.outputs.includes("cc17-roll-speed") === true);
      button("Add control…").click();
      const ccItems = Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem"));
      check("Integra’s standalone control picker covers all CC numbers with Roland labels",
        ccItems.filter((item) => item.textContent?.includes("CC ")).length >= 128 &&
        ccItems.some((item) => item.textContent === "PolyCC 127") &&
        !ccItems.some((item) => /^(Module:|Track:|Project|◂ back)/.test(item.textContent ?? "")));
      ccItems.find((item) => item.textContent === "CutoffCC 74")?.click();
      check("Integra can add a general Cutoff CC knob",
        panel().querySelector(".integra-controls [data-knob='raw-cc74']") !== null &&
        row.view.chain().modules.find((m) => m.id === "integra")?.outputs.includes("raw-cc74") === true);

      const svg = panel().querySelector<SVGSVGElement>(".integra-controls .knob .w-svg");
      const unit = parseFloat(getComputedStyle(panel()).getPropertyValue("--u"));
      check("Integra controls use the normal knob drawing scale",
        !!svg && Math.abs((svg.getScreenCTM()?.a ?? 0) - unit) <= 0.25, `${svg?.getScreenCTM()?.a} / ${unit}`);

      let wired = addCcIn(row.view.chain(), "midi-out");
      wired = setCcInNumber(wired, "midi-out", "cc0", 17);
      wired = setConn(wired, "midi-out", { slot: "cc17" }, { module: "integra", out: "cc17-roll-speed" });
      row.view.setChain(setKnob(wired, "integra", "cc17-roll-speed", 99));
      button("New").click();
      check("Integra creates the next local preset and switches New to Save", !!button("Save") &&
        row.view.chain().modules.find((m) => m.id === "integra")?.integraPresets?.[0]?.trigger.join() === "127,0,1");
      button("Browse…").click();
      const localBankFirst = panel().querySelector<HTMLSelectElement>('select[aria-label="Banks"]')!;
      const firstSearch = panel().querySelector<HTMLInputElement>('input[type="search"]')!;
      firstSearch.value = "";
      firstSearch.dispatchEvent(new Event("input", { bubbles: true }));
      localBankFirst.value = "Local Preset";
      localBankFirst.dispatchEvent(new Event("change", { bubbles: true }));
      const editPreset = (label: string, value: string): void => {
        panel().querySelector<HTMLButtonElement>(`button[title="Edit ${label}"]`)!.click();
        const edit = panel().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        edit.value = value;
        edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      };
      editPreset("Name", "Roll");
      editPreset("Program", "3");
      button("Done").click();
      check("Integra edits the preset name and trigger address in the browser",
        row.view.chain().modules.find((m) => m.id === "integra")?.integraPresets?.[0]?.name === "Roll" && !!button("Save"));
      row.view.setChain(setKnob(row.view.chain(), "integra", "cc17-roll-speed", 20));
      const beforeRecall = api.sent().length;
      api.midi([0xb0, 0, 127], "KEYS");
      api.midi([0xb0, 32, 0], "KEYS");
      api.midi([0xc0, 2], "KEYS");
      api.tick(performance.now());
      const recallMessages = api.sent().slice(beforeRecall).map((m) => m.bytes.join());
      check("Integra recalls the target tone, then the stored CC value", recallMessages.join("|") === "176,0,89|176,32,65|192,52|176,17,99", recallMessages.join("|"));
      check("Integra reflects the recalled control value in the module",
        row.view.chain().modules.find((m) => m.id === "integra")?.knobs.find((k) => k.id === "cc17-roll-speed")?.value === 99);
      row.view.setChain(setKnob(row.view.chain(), "integra", "cc17-roll-speed", 20));
      button("Browse…").click();
      const localBank = panel().querySelector<HTMLSelectElement>('select[aria-label="Banks"]')!;
      const localSearch = panel().querySelector<HTMLInputElement>('input[type="search"]')!;
      localSearch.value = "";
      localSearch.dispatchEvent(new Event("input", { bubbles: true }));
      localBank.value = "Local Preset";
      localBank.dispatchEvent(new Event("change", { bubbles: true }));
      const localRow = panel().querySelector<HTMLButtonElement>(".integra-result");
      check("Integra lists saved presets under Local Preset with their trigger addresses",
        Array.from(localRow?.children ?? [], (cell) => cell.textContent).slice(0, 7).join("|") === "Roll|SN Acoustic|Percussion|Local Preset|3|127|0");
      const localStart = api.sent().length;
      localRow?.click();
      check("Selecting a local preset restores its controls without a Program Change by default",
        row.view.chain().modules.find((m) => m.id === "integra")?.knobs.find((k) => k.id === "cc17-roll-speed")?.value === 99 &&
        !api.sent().slice(localStart).some((message) => (message.bytes[0] & 0xf0) === 0xc0));
      panel().querySelector<HTMLButtonElement>('button[title="Duplicate preset"]')!.click();
      await Promise.resolve();
      const copyName = panel().querySelector<HTMLInputElement>('input[aria-label="Name"]');
      check("Duplicate selects an independent copy and opens its name editor", !!copyName &&
        row.view.chain().modules.find((m) => m.id === "integra")?.tables?.activeLocalPreset?.join() === "127,0,1");
      if (copyName) {
        copyName.value = "Copy";
        copyName.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
      const classify = (label: string, choice: string): void => {
        panel().querySelector<HTMLButtonElement>(`[aria-selected="true"] button[title="Choose ${label}"]`)!.click();
        Array.from(document.querySelectorAll<HTMLElement>(".popup .pitem")).find((item) => item.textContent === choice)!.click();
      };
      classify("Category", "Brass");
      const classified = row.view.chain().modules.find((m) => m.id === "integra")?.integraPresets?.find((p) => p.name === "Copy");
      check("Local preset Category is editable and Type shows the underlying tone engine",
        classified?.browserCategory === "Brass" &&
        panel().querySelector('[aria-selected="true"] > :nth-child(2)')?.tagName === "SPAN" &&
        panel().querySelector('[aria-selected="true"] > :nth-child(2)')?.textContent === "SN Acoustic" &&
        classified.toneNames[1] === "SN Acoustic" && classified.category === "Percussion");
      button("Done").click();
      row.view.setChain(setKnob(row.view.chain(), "integra", "cc17-roll-speed", 55));
      button("Save").click();
      const presets = () => row.view.chain().modules.find((m) => m.id === "integra")?.integraPresets;
      check("Save updates the selected copy while preserving the original",
        presets()?.find((p) => p.name === "Copy")?.values["cc17-roll-speed"] === 55 &&
        presets()?.find((p) => p.name === "Copy")?.browserCategory === "Brass" &&
        presets()?.find((p) => p.name === "Roll")?.values["cc17-roll-speed"] === 99);
      button("Browse…").click();
      const editCopyAddress = (label: string, value: string): void => {
        panel().querySelector<HTMLButtonElement>(`[aria-selected="true"] button[title="Edit ${label}"]`)!.click();
        const field = panel().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      };
      editCopyAddress("Program", "3");
      check("A duplicate trigger turns all three fields red and leaves the saved address alone",
        panel().querySelectorAll('[aria-selected="true"] .integra-address-invalid').length === 3 &&
        presets()?.find((p) => p.name === "Copy")?.trigger.join() === "127,0,1");
      editCopyAddress("Bank LSB", "1");
      check("Editing another field commits the now unique draft address together",
        panel().querySelectorAll('[aria-selected="true"] .integra-address-invalid').length === 0 &&
        presets()?.find((p) => p.name === "Copy")?.trigger.join() === "127,1,3");
      panel().querySelector<HTMLButtonElement>('[aria-selected="true"] button[title="Delete preset"]')!.click();
      check("Delete removes the selected copy", presets()?.length === 1 && presets()?.[0].name === "Roll");
      button("Done").click();
      let sysexChain = setConn(row.view.chain(), "integra", { slot: "sysex" }, { module: "midi-in", out: "sysex" });
      sysexChain = setConn(sysexChain, "midi-out", { slot: "sysex" }, { module: "integra", out: "sysex" });
      row.view.setChain(sysexChain);
      const previewStart = api.sent().length;
      button("Preview").click();
      for (let i = 0; i < 50 && !panel().textContent?.includes("Stop preview"); i++) {
        api.tick(performance.now());
        await new Promise((r) => setTimeout(r, 20));
      }
      const previewBytes = api.sent().slice(previewStart).map((m) => m.bytes);
      check("Integra sends Stop, the tone selection, and Start Preview in that order",
        previewBytes[0]?.[0] === 0xf0 && previewBytes[0][11] === 0 &&
        previewBytes.some((b) => (b[0] & 0xf0) === 0xc0) && previewBytes.at(-1)?.[11] === 1);
      button("Stop preview").click();
      for (let i = 0; i < 50 && !panel().textContent?.includes("Part edit"); i++) {
        api.tick(performance.now());
        await new Promise((r) => setTimeout(r, 20));
      }
      api.setPorts(["KEYS"], ["SYNTH"]);
      button("Part edit…").click();
      const readStart = api.sent().length;
      button("Read").click();
      for (let i = 0; i < 50 && api.sent().length === readStart; i++) {
        api.tick(performance.now());
        await new Promise((r) => setTimeout(r, 20));
      }
      const part = Array(0x4d).fill(0);
      part[9] = 73;
      api.midi(dataSet(17, [0x18, 0, 0x20, 0], part), "KEYS");
      for (let i = 0; i < 50 && !panel().querySelector('input[aria-label="Level"]'); i++) {
        api.tick(performance.now());
        await new Promise((r) => setTimeout(r, 20));
      }
      const level = panel().querySelector<HTMLInputElement>('input[aria-label="Level"]');
      check("Integra reads a temporary part through its SysEx input cable", level?.value === "73", panel().textContent ?? "");
      const writeStart = api.sent().length;
      if (level) {
        level.value = "88";
        level.dispatchEvent(new Event("change", { bubbles: true }));
      }
      for (let i = 0; i < 50 && api.sent().length === writeStart; i++) {
        api.tick(performance.now());
        await new Promise((r) => setTimeout(r, 20));
      }
      check("Integra writes the edited temporary part parameter with a valid DT1",
        api.sent().at(writeStart)?.bytes.join() === dataSet(17, [0x18, 0, 0x20, 9], [88]).join());

      panel().querySelector<HTMLButtonElement>('button[title="Pin Level to the control grid"]')?.click();
      button("Done").click();
      const pin = row.view.chain().modules.find((m) => m.id === "integra")?.integraPins?.[0];
      const pinStart = api.sent().length;
      api.tick(performance.now());
      check("Integra pins the read parameter without writing it again",
        !!pin && api.sent().slice(pinStart).every((m) => m.bytes[0] !== 0xf0));
      if (pin) row.view.setChain(setKnob(row.view.chain(), "integra", pin.id, 89));
      api.tick(performance.now() + 25);
      check("A pinned Integra control sends an addressed DT1 through MIDI Out",
        api.sent().slice(pinStart).some((m) => m.bytes.join() === dataSet(17, [0x18, 0, 0x20, 9], [89]).join()));

      api.setPorts([], []);
      row.view.setChain(saved);
    }

    // --- undo and redo, one history; a snapshot to go back to ---
    {
      const btn = (t: string) => Array.from(document.querySelectorAll<HTMLButtonElement>(".rackhead button")).find((b) => b.textContent === t)!;
      check("the header has Undo, Redo, Snapshot and Recall", ["Undo", "Redo", "Snapshot", "Recall"].every((t) => btn(t) !== undefined));
      const chainText = () => JSON.stringify(first().view.chain().modules.map((m) => m.type));
      api.flushHistory(); // the page does this a moment after a change
      const before = chainText();
      first().view.setChain(addModule(first().view.chain(), "range", 1));
      api.flushHistory();
      const added = chainText();
      check("a change is there", added !== before);
      press("z", { ctrlKey: true });
      check("Ctrl+Z undoes it", chainText() === before, chainText());
      check("and Redo is possible now", !btn("Redo").disabled);
      press("Z", { ctrlKey: true, shiftKey: true });
      check("Ctrl+Shift+Z redoes it", chainText() === added, chainText());
      // the snapshot: change a lot, then recall
      btn("Snapshot").click();
      check("a snapshot makes Recall possible", !btn("Recall").disabled);
      first().view.setChain(addModule(addModule(first().view.chain(), "transposer", 1), "transposer", 1));
      api.flushHistory();
      first().view.setChain(addModule(first().view.chain(), "math", 1));
      api.flushHistory();
      check("more changes", chainText() !== added);
      btn("Recall").click();
      check("Recall goes back to the snapshot", chainText() === added, chainText());
      btn("Undo").click();
      check("and an undo after it goes back to where the recall was made", chainText() !== added, chainText());
      // a Track that is added is taken away again by an undo (the Tracks are built again), and comes back by a redo
      const tracks = api.rows().length;
      api.addStrip("History");
      api.flushHistory();
      check("a Track was added", api.rows().length === tracks + 1);
      btn("Undo").click();
      check("undo takes the added Track away", api.rows().length === tracks && api.rows().every((r) => r.name !== "History"), String(api.rows().length));
      btn("Redo").click();
      check("redo brings it back", api.rows().length === tracks + 1 && api.rows().at(-1)!.name === "History");
      btn("Undo").click();
      // enough undos lead back to the state the page started with
      // Allow up to the editor’s full history capacity.
      for (let i = 0; i < 200 && !btn("Undo").disabled; i++) btn("Undo").click();
      check("enough undos lead back to the state the page was loaded in (an empty Track) and then Undo is off", chainText() === "[]" && btn("Undo").disabled, chainText());
    }
    // --- sparse redraws: a change redraws what it changes, a value in place, one module alone, the Track for structure ---
    {
      api.addStrip("Redraws");
      const row = api.rows().at(-1)!;
      let all = row.view.chain();
      for (const k of MODULE_KINDS) if (!k.single || !all.modules.some((m) => m.type === k.type)) all = addModule(all, k.type, all.modules.length);
      row.view.setChain(all);
      const wrap = row.el.querySelector<HTMLElement>(".stripwrap")!;
      const seen = { strips: 0, mods: 0 };
      const mo = new MutationObserver(() => undefined);
      mo.observe(wrap, { childList: true, subtree: true });
      const tally = (): void => {
        for (const r of mo.takeRecords()) for (const n of r.addedNodes) if (n instanceof HTMLElement) {
          if (n.classList.contains("strip")) seen.strips++;
          else if (n.classList.contains("mod")) seen.mods++;
        }
      };
      /** what one change redrew: Tracks (a `.strip` put in) and modules (a `.mod` put into the Track) */
      const redrawsOf = (f: () => void): { strips: number; mods: number } => {
        tally();
        seen.strips = seen.mods = 0;
        f();
        tally();
        return { ...seen };
      };
      // (the Crossfader numbers its scene buttons for its menus: a new number at every drawing, no difference to see)
      // (a field shows its value, not the attribute it was made with)
      const html = (): string => {
        for (const i of wrap.querySelectorAll<HTMLInputElement>(".chain input")) i.setAttribute("value", i.value);
        // (and a canvas is sized when it is drawn: one drawn in place at once, a new one at the next frame)
        return (wrap.querySelector(".chain")?.innerHTML ?? "").replace(/data-cf="cf\d+/g, 'data-cf="cf').replace(/(<canvas[^>]*?) width="\d+" height="\d+"/g, "$1");
      };
      const trackRedraw = (): void => { const c = row.view.chain(); row.view.setChain({ ...c, published: [...c.published] }); };
      const base = row.view.chain();
      const q = base.modules.find((m) => m.type === "quantizer")!;
      const k0 = q.knobs[0];
      const knobDone = redrawsOf(() => row.view.setChain(setKnob(base, q.id, k0.id, k0.value === k0.min ? k0.max : k0.min)));
      check("redraws: a knob value set by setChain is drawn in place (no Track, no module redraw)", knobDone.strips === 0 && knobDone.mods === 0, JSON.stringify(knobDone));
      row.view.setChain(base);
      const grab = q.choices!.find((x) => x.id === "grab")!;
      const choiceDone = redrawsOf(() => row.view.setChain(setChoice(base, q.id, "grab", grab.value === 0 ? 1 : 0)));
      check("redraws: a choice of one module redraws that module alone", choiceDone.strips === 0 && choiceDone.mods === 1, JSON.stringify(choiceDone));
      row.view.setChain(base);
      // every small redraw looks as the Track redraw would: the first knobs and the choices of every kind of module (the clock's run and the devices left alone)
      const wrong: string[] = [];
      let small = 0;
      trackRedraw();
      row.view.setChain(base);
      for (const m of base.modules) {
        const edits: [string, (c: Chain) => Chain][] = [
          ...m.knobs.filter((k) => !k.field).slice(0, 3).map((k): [string, (c: Chain) => Chain] => [`${m.type}.${k.id}`, (c) => setKnob(c, m.id, k.id, k.value === k.min ? k.max : k.min)]),
          ...(m.choices ?? []).filter((x) => x.id !== "play" && x.id !== "device" && x.options.length > 1).map((x): [string, (c: Chain) => Chain] => [`${m.type}.${x.id}`, (c) => setChoice(c, m.id, x.id, (x.value + 1) % x.options.length)]),
        ];
        for (const [what, edit] of edits) {
          // (the Track was drawn anew by the last `setChain(base)`: its published list differs from the drawing before)
          const done = redrawsOf(() => row.view.setChain(edit(row.view.chain())));
          if (done.strips === 0) {
            small++;
            const drawnSmall = html();
            trackRedraw();
            const full = html();
            if (full !== drawnSmall) {
              let at = 0;
              while (at < full.length && full[at] === drawnSmall[at]) at++;
              wrong.push(`${what} [${drawnSmall.slice(Math.max(0, at - 120), at + 60)}] vs [${full.slice(Math.max(0, at - 120), at + 60)}]`);
            }
          }
          row.view.setChain(base);
        }
      }
      check("redraws: a small redraw looks as the Track redraw would (every kind of module)", small > 100 && wrong.length === 0, `${small} small; ${wrong.join(", ")}`);
      const qi = base.modules.indexOf(q);
      const cableDone = redrawsOf(() => row.view.setChain(setConn(base, q.id, { slot: q.inputs[0].name }, { module: base.modules[qi - 1].id, out: base.modules[qi - 1].outputs[0] })));
      check("redraws: a new cable redraws the Track", cableDone.strips === 1, JSON.stringify(cableDone));
      row.view.setChain(base);
      // a tap on a knob and a knob dragged and let go: the knob is drawn, nothing else
      const dial = (): HTMLElement => Array.from(wrap.querySelectorAll<HTMLElement>(".chain > .mod")).find((e) => e.dataset.id === q.id)!.querySelector<HTMLElement>(".knob .knob-dial")!;
      const press = (dy: number): void => {
        const d = dial();
        d.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 50, clientY: 100 }));
        if (dy) d.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 50, clientY: 100 + dy }));
        d.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 50, clientY: 100 + dy }));
      };
      const tapDone = redrawsOf(() => press(0));
      check("redraws: a tap on a knob redraws nothing", tapDone.strips === 0 && tapDone.mods === 0, JSON.stringify(tapDone));
      const dragged = row.view.chain().modules.find((m) => m.id === q.id)!.knobs[0].value;
      const dragDone = redrawsOf(() => press(-30));
      check("redraws: a knob dragged and let go is drawn in place", dragDone.strips === 0 && dragDone.mods === 0 && row.view.chain().modules.find((m) => m.id === q.id)!.knobs[0].value !== dragged, `${JSON.stringify(dragDone)} ${dragged}`);
      row.view.setChain(base);
      // the selection is a class on the modules; a click in a Track that changes nothing draws nothing
      const qCard = (): HTMLElement => Array.from(wrap.querySelectorAll<HTMLElement>(".chain > .mod")).find((e) => e.dataset.id === q.id)!;
      const ctrlHead = (): void => {
        const head = qCard().querySelector<HTMLElement>(".mhead")!;
        head.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true, pointerId: 6, clientX: 10 }));
        head.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, ctrlKey: true, pointerId: 6, clientX: 10 }));
      };
      const selDone = redrawsOf(ctrlHead);
      check("redraws: a Ctrl+click selects with a class, no redraw", selDone.strips === 0 && selDone.mods === 0 && qCard().classList.contains("selected"), `${JSON.stringify(selDone)} ${qCard().className}`);
      const unselDone = redrawsOf(ctrlHead);
      check("redraws: a Ctrl+click again unselects, no redraw", unselDone.strips === 0 && !qCard().classList.contains("selected"), JSON.stringify(unselDone));
      const clickDone = redrawsOf(() => {
        const body = qCard().querySelector<HTMLElement>(".mbody")!;
        body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, clientX: 30, clientY: 30 }));
        body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 7, clientX: 30, clientY: 30 }));
      });
      check("redraws: a click on a module redraws nothing", clickDone.strips === 0 && clickDone.mods === 0, JSON.stringify(clickDone));
      // a menu is drawn alone: opened and dismissed, the Track stays
      const menuDone = redrawsOf(() => qCard().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })));
      check("redraws: opening a module menu redraws only the menu", menuDone.strips === 0 && menuDone.mods === 0 && wrap.querySelector(".popup") !== null, `${JSON.stringify(menuDone)} ${wrap.querySelector(".popup") !== null}`);
      const closeDone = redrawsOf(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
      check("redraws: a menu dismissed by a click outside redraws nothing else", closeDone.strips === 0 && closeDone.mods === 0 && wrap.querySelector(".popup") === null, `${JSON.stringify(closeDone)} ${wrap.querySelector(".popup") !== null}`);
      mo.disconnect();
    }
  } catch (e) {
    out.push(`FAIL exception ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  }
  window.removeEventListener("error", onError);
  check("no menu gave an unlisted or a repeated key (src/ui/menuorder.ts)", menuWarnings.length === 0, menuWarnings.join("; "));
  check("no error in a handler of the page during the test", pageErrors.length === 0, pageErrors.join("\n"));
  const pre = document.createElement("pre");
  pre.id = "selftest";
  pre.textContent = out.join("\n");
  document.body.append(pre);
  if (seedMenus.size > 0) {
    const mp = document.createElement("pre");
    mp.id = "menus";
    mp.textContent = `[${[...seedMenus].join(",\n")}]`;
    document.body.append(mp);
  }
}
