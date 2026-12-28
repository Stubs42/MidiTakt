// The app: one page, a fixed header and the rack of Track strips below it. The external
// sequencer plays; this app listens on the MIDI inputs, processes the notes in each strip and sends them on.

import "./storagemove.ts";
import { APP_KEY, APP_NAME, OLD_KEY, storageKey } from "../brand.ts";
import type { KnobsView } from "../modules/knobs/live.ts";
import { keepView, viewMemory, withMemory, type ViewMemory } from "../ui/ownview.ts";
import { keepScreenId, leftMessage, tabScreenId } from "./screenid.ts";
import { DEFAULT_LATENCY, RemoteMidi, WebLocalMidi } from "./remotemidi.ts";
import { addRemote, removeRemote, renameRemote } from "../ui/remotes.ts";
import { remoteNameProblem } from "../engine/remotes.ts";
import { helpUrl } from "../ui/help.ts";
import { OutLight } from "./outlight.ts";
import { DeviceSysEx } from "./device-sysex.ts";
import type { EngineLoad } from "../engine/load.ts";
import { numberedSlotIds } from "../modules/slots.ts";
import { theme } from "./widgets/theme.ts";
import { Commands, keyString } from "../ui/commands.ts";
import { hotkeyButtons, hotkeyOf } from "../ui/hotkeys.ts";
import { describeMessage } from "../platform/live.ts";
import type { NodeCommand } from "../platform/live.ts";
import { turingBridge } from "./turingbridge.ts";
import { mixBridge } from "./mixbridge.ts";
import { MidiMonitor } from "../platform/monitor.ts";
import { createMonitorView } from "./monitorview.ts";
import { chooseProjectsFolder, dialogId, hasFolderPicker, projectsFolderName, startFolder } from "./folders.ts";
import type { FileKind } from "./folders.ts";
import { PC_NAMES } from "../modules/harmony/core.ts";
import { freeHue, freeStripName, newProject, newStrip, newTrackId, orderProblem, STRIP_HUES, parseProject, parseStrip, serializeProject, serializeStrip } from "../ui/project.ts";
import type { Project, StripData, TuringSaved, MixSaved } from "../ui/project.ts";
import { groupSaves } from "../ui/saves.ts";
import { copyModules, pasteModules } from "../ui/clipboard.ts";
import { Engine, scheduleDeadline } from "../engine/engine.ts";
import type { EngineEvents } from "../engine/engine.ts";
import type { ClockView } from "../modules/clock/runtime.ts";
import { clockBadge, loadLabel, midiLabel } from "../ui/header.ts";
import type { FaderState } from "../modules/fader/runtime.ts";
import { EngineProxy } from "./engineproxy.ts";
import { FrameLink, SocketLink } from "./enginelink.ts";
import type { EngineLink } from "./enginelink.ts";
import type { EngineApi, MidiPorts } from "./engineproxy.ts";
import { type LaneFile, laneLabel, laneLength, parseLane, repeatSteps, parseSequence, serializeLane, serializeSequence } from "../modules/turing/files.ts";
import { type CopiedLanes, applyLaneFile, copyLanes, duplicateLane, laneFileOf, pasteLanes, copySlot, pasteSlot, clearSlot, type CopiedSlot } from "../modules/turing/transfer.ts";
import { clipboardEditChain, setTuringTable } from "../modules/turing/ops.ts";
import { LANES_MAX } from "../modules/turing/core.ts";
import { applySequenceEdges, laneEdges, sequenceEdges } from "../modules/sequencer/edges.ts";
import { applyPreset, initializeModule, parsePreset, serializePreset } from "../ui/preset.ts";
import type { Preset } from "../ui/preset.ts";
import { templates } from "./templates.ts";
import { colourOf, knobSource, liveChoice, liveKnob, morphOf, renameBusRefs, setChoice, setKnob } from "../ui/chain.ts";
import { addScene, allKeys, morph, newScenes, parseKey, prune, pushesOn, removeValue, sceneMode, scenesOf, setSceneMode, storeValue, widgetKey } from "../ui/scenes.ts";
import type { Scenes, WidgetKind, WidgetRef } from "../ui/scenes.ts";
import type { SceneEditorHost } from "./scenepanel.ts";
import { scenesChanged } from "./scenebus.ts";
import { MODULE_VIEWS } from "./moduleviews.ts";
import { readersAcross } from "../ui/readers.ts";
import type { ProjectReader } from "../ui/readers.ts";
import type { PopupItem } from "./moduleviews.ts";
import { publishedRows } from "../modules/publish/ops.ts";
import { addModule, exampleChain, liveRouteOf, liveRouteProblem, syncDevices, wiringOf } from "../ui/strip.ts";
import { twinOf } from "../modules/publish/ops.ts";
import { derivedOf, withoutPortLists } from "../ui/publishing.ts";
import { applyEach, diffProject } from "../engine/units.ts";
import type { ProjectCore, Unit } from "../engine/units.ts";
import type { FromEngine } from "../engine/protocol.ts";
import type { Chain, Choice, InSlot, Knob, Module, SlotType } from "../ui/strip.ts";
import type { LayoutItem } from "../modules/types.ts";
import { Session } from "../ui/session.ts";
import { h } from "./dom.ts";
import { onSettings, setSetting, settings } from "./settings.ts";
import { createStripView, fieldLabelWidth, INTERACTIVE, menuValueEl, orderMenu, setStripAsk } from "./stripview.ts";
import { installGestures } from "./gesture.ts";
import { installLongPress } from "./longpress.ts";
import { installTouchShift } from "./touchshift.ts";
import { installTouchLog } from "./touchlog.ts";
import { letGoAll } from "./keyholds.ts";
import type { StripView } from "./stripview.ts";
import { WebMidiIO } from "./webmidi.ts";
import { applyTheme } from "./widgets/base.ts";
import { mountGallery } from "./widgets/gallery.ts";
import type { MixViewState } from "../modules/mix/live.ts";
import { edition } from "./edition.ts";

const PROJECT_KEY = storageKey("project");

/** The MIDI ports: the page's own, or (with the engine in its frame) the ports the frame has, which the page only shows. */
const deviceSysEx = new DeviceSysEx();
const sysexModuleKey = (track: string, module: string): string => JSON.stringify([track, module]);
let io: MidiPorts = new WebMidiIO();
const commands = new Commands();
/** The Track the user worked in last: what the keys for copy, cut and paste of modules act on. */
let activeRow: Row | null = null;

let project: Project = loadAutosave() ?? newProject();
/** the project has changes that are not in a file */
let dirty = false;
/** how many screens are connected to the engine's server (0: no server) */
let screens = 0;
/** what another screen changed is being shown: it is no change of this screen (not saved, not sent, no step of the history) */
let applyingRemote = false;
/** where Save writes to, if the browser gave us a file (File System Access API) */
let fileHandle: FileHandleLike | null = null;
let message = "";

interface Row {
  data: StripData;
  view: StripView;
  el: HTMLElement;
  /** the name column: the Track's colour and its name, nothing else */
  col: HTMLElement;
  nameEl: HTMLElement;
  /** the last chord of this Track's MIDI in, with velocities: what the Track publishes as `pitch` and `velocity` lists */
  /** the device and channel of the MIDI in the chord came from: another one means another chord */
  /** why this Track has no live route (told once) */
  noRoute: string | null;
  /** the triangle that collapses the Track to one line */
  fold: HTMLElement;
  /** where the Faders were when the project was last saved by the page (to see that they moved) */
  faderKey?: string;
  /** what the modules keep, as the engine counted it at the last look (the history of the banks of the Mixes follows it) */
  keptRev?: number;
  /** the names the Publish rows of this Track published at the last look, by row (to see a row that was renamed) */
  pubRows?: Map<string, string>;
  /** its out light by the sent count, where this screen was not told the messages */
  out?: OutLight;
}
let rows: Row[] = [];

/** What came in and went out, with the time of each message (the MIDI monitor, for timing tests). */
const monitor = new MidiMonitor();
const monitorView = createMonitorView(monitor);

/** The row of a Track by its id. */
const rowOf = (id: string): Row | undefined => rows.find((r) => r.data.id === id);

/**
 * The engine: the live paths of all Tracks, the evaluation, what comes in and what goes out. The page tells it every change of a chain (`syncChains` before every
 * call: a chain may change quietly, a drag, a morph) and shows what it reports.
 */
const engineEvents: EngineEvents = {
  sysexInput: (track, module, bytes) => deviceSysEx.receive(bytes, sysexModuleKey(track, module)),
  sent: (track, port, bytes, ok, why, quiet) => {
    monitor.record("out", performance.now(), ok ? port : quiet ? `${port || "(no output)"} (${why})` : `${port || "(no output)"} (not sent)`, bytes);
    monitorView.changed();
    if (quiet) return;
    const r = rowOf(track);
    if (!r) return;
    r.view.ping("out", ok ? "on" : "bad", why);
    (r.out ??= new OutLight()).heard();
  },
  received: (track, bytes, outs) => {
    const r = rowOf(track);
    if (!r) return;
    r.view.ping("in", "on", describeMessage(bytes));
    // what came in last, where the Track sends and how much (what a message causes goes out with the evaluation, not with the message)
    if (bytes[0] !== 0xf0) {
      const dev = liveRouteOf(r.view.chain())?.outDevice ?? "";
      r.col.title = `live: ${describeMessage(bytes)} → ${dev || "no output device"} · ${engine.sentCount(track)} sent`;
    }
  },
  learned: (n) => {
    const want = learnPending;
    learnPending = null;
    want?.done(n);
  },
  error: (track, text) => {
    console.error("timer", track, text);
    say(`timer error in ${text}`);
  },
  clock: (bytes) => {
    const st = clockStatus();
    if (bytes[0] !== 0xf8 || (st && st.ticks % 6 === 0)) showClock();
  },
  evaluated: (track) => {
    const r = rowOf(track);
    if (r) tickRow(r);
  },
};

/** The engine in the page (the self test, and `#engine=page`): it sends through the ports of the page. */
const pageEngine = (): Engine => new Engine({ sendTo: (port, bytes) => io.sendTo(port, bytes) }, engineEvents, undefined, scheduleDeadline);

/** The engine the page talks to: in its frame (on a thread of its own), or in the page. */
let engine: EngineApi = pageEngine();
/** the self test's watch on the playback commands (`RackApi.watchNodeCommands`) */
let nodeCommandWatch: ((cmd: NodeCommand) => void) | null = null;
/** The engine in its frame, while it is the one (null: the engine is in the page, or there is none). */
let framed: EngineProxy | null = null;
/** the engine runs in this page (asked for: the self test, `#engine=page`, or a page that is not served over http): the MIDI ports are the page's */
let engineInPage = false;
/** no engine at all: the frame did not come up, or this host has no origin for one (the header says so; nothing pretends to be an engine) */
let noEngine = false;

/** Where the engine of this page runs (see `enginePlan`). */
type EnginePlan =
  | { kind: "frame"; url: string; direct: boolean }
  | { kind: "page" }
  | { kind: "none"; why: string };

/**
 * Where the engine of this page runs. `frame`: in a document of its own, on an origin of its own, so the browser runs MIDI and time on a thread of their own — the origin comes
 * from the deployment (`?engine=…`, else the meta tag `miditakt-engine` of the page, so no URL has to be edited): a host[:port] takes the frame from the same folder as the page, a URL that ends
 * in "/" from that folder (e.g. `https://engine.example.com/` or `https://someone.github.io/MidiTakt/`); else the other name of this machine (localhost for 127.0.0.1 and the other way round:
 * what the dev server has). `page`: only when asked (`#engine=page`, the self test) or when the page is not served over http and no frame can exist. `none`: this host has no name for a frame
 * of its own and none was given — then nothing is started, because an engine that quietly runs in the page would put MIDI on the thread that draws, the very thing the frame is for, and it
 * would hide why the frame did not come up.
 */
function enginePlan(): EnginePlan {
  if (location.hash.includes("selftest") || location.hash.includes("docpictures") || location.hash.includes("engine=page")) return { kind: "page" };
  if (!location.protocol.startsWith("http")) return { kind: "page" };
  const given =
    (new URLSearchParams(location.search).get("engine") ?? "").trim() ||
    (document.querySelector<HTMLMetaElement>(`meta[name="${APP_KEY}-engine"], meta[name="${OLD_KEY}-engine"]`)?.content ?? "").trim();
  let base: URL | null = null;
  if (given) {
    try {
      base = new URL(given.includes("//") ? given : `${location.protocol}//${given}`);
    } catch {
      base = null;
    }
    if (base && base.protocol !== "http:" && base.protocol !== "https:") base = null;
    if (!base || !base.host) return { kind: "none", why: `the engine origin "${given}" is not an address the page can use` };
    if (location.protocol === "https:" && base.protocol !== "https:") {
      return { kind: "none", why: `the engine origin "${given}" is not https and this page is: the browser blocks such a frame (mixed content)` };
    }
    if (base.host === location.host) {
      return { kind: "none", why: `the engine origin "${given}" is this page's own: the browser would load the frame, but in the process and on the thread of the page, which is what the frame is for (name the other name of this server)` };
    }
  }
  const dev = location.hostname === "localhost" ? "127.0.0.1" : location.hostname === "127.0.0.1" ? "localhost" : "";
  if (!base && !dev) {
    return { kind: "none", why: `no origin for the engine frame on ${location.hostname || "this host"}: name one in the page (<meta name="miditakt-engine" content="…">) or in the URL (?engine=…)` };
  }
  // a host: the frame lies next to the page; a URL that ends in "/": the frame lies in that folder
  const url = base && given.endsWith("/") ? new URL("engine.html", base) : new URL("engine.html", location.href);
  url.search = "";
  url.hash = "";
  if (base) url.host = base.host;
  else url.hostname = dev;
  return { kind: "frame", url: url.href, direct: Boolean(base) || location.hash.includes("engine=frame") };
}

/** How long the frame may take to say it is there before the page uses an engine of its own (ms). */
const FRAME_WAIT_MS = 5000;
/** How long the engine in the server may take to answer before the page starts the frame (ms): a server started without it has no `/engine` and answers at once with an error. */
const SERVER_WAIT_MS = 1500;

/**
 * The engine, where `enginePlan` says: in its frame, in the server when it has one (`ENGINE=server`; the page then needs no MIDI of its own, and no frame
 * origin either), or in this page when asked. There is no engine of its own taking the place of a frame that does not come up: that would run MIDI on the thread that draws, and it would hide
 * the reason.
 */
function startEngine(plan: EnginePlan): void {
  if (plan.kind === "page") {
    engineInPage = true;
    return;
  }
  if (plan.kind === "frame" && plan.direct) {
    startFrameEngine(plan.url);
    return;
  }
  const ws = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/engine`;
  const link = new SocketLink(ws);
  startProxy(link, SERVER_WAIT_MS, (dead) => {
    // no engine in the server: the frame, with the Tracks and what they hold (or, without an origin for a frame, no engine)
    if (plan.kind === "none") {
      refuseEngine(plan.why);
      return;
    }
    const proxy = startFrameEngine(plan.url);
    hookPorts();
    // (what the modules kept: as the page last heard it, the loops and banks as the dead link last showed them)
    proxy.setTracks(rows.map((r) => ({ id: r.data.id, chain: r.view.chain(), saves: { ...(keptSaves.get(r.data.id) ?? r.data.saves ?? {}), ...dead.saved(r.data.id).turings, ...dead.saved(r.data.id).mixes } })));
  }, () => {
    serverLink = link;
    renderHeader();
    say("the engine runs in the server: MIDI is the server's");
  });
}

/** From these on (ms) the longest pass or the latest run of the engine is worth a look, and bad. */
const LOAD_WARN_MS = 8;
const LOAD_BAD_MS = 20;
/** What the engine told last about how busy it is, and the worst since the page was loaded (or the field was clicked). */
let engineLoad: EngineLoad | null = null;
let worstLoad = { load: 0, peak: 0, late: 0 };

function loadHeard(load: EngineLoad): void {
  engineLoad = load;
  worstLoad = { load: Math.max(worstLoad.load, load.load), peak: Math.max(worstLoad.peak, load.peak), late: Math.max(worstLoad.late, load.late) };
  showLoad();
}

/** The field of the header that says how busy the engine is, and the text of its tip (made also without the field: the self test reads it). */
function showLoad(): void {
  const el = headEls.load;
  const l = engineLoad;
  if (!l) return;
  const where = serverLink ? "server" : "frame";
  // (not the tooltip of the browser: that one closes and opens again each time its text changes, which is every second)
  loadText = [
    `the engine runs in the ${where}; 100 % is its one thread busy all the time (one core)`,
    "peak: the longest single piece of work of the last second; late: how much later than planned its timer or a wake-up ran",
    `worst so far: ${Math.round(worstLoad.load)} % · peak ${worstLoad.peak.toFixed(1)} ms · late ${worstLoad.late.toFixed(1)} ms (click: start over)`,
    `late > 4 ms: ${l.over4 ?? 0} times · MIDI in→out ${(l.inOut ?? 0).toFixed(1)} ms (${l.midiIn ?? 0} in)`,
    // (the engine counts by the Track's id: shown by its name; a Track removed since is left out)
    ...l.tracks.flatMap(([id, share]) => { const r = rowOf(id); return r ? [`${r.data.name}: ${share.toFixed(1)} %`] : []; }),
    ...(l.process ? [`the server process, of one core: ${l.process.cpu.toFixed(1)} % · ${l.process.memory} MB`] : []),
  ].join("\n");
  if (!el) return;
  el.textContent = loadLabel(l, headCollapsed);
  const worst = Math.max(l.peak, l.late);
  el.className = `engineload${worst >= LOAD_BAD_MS ? " bad" : worst >= LOAD_WARN_MS ? " warn" : ""}`;
  showLoadTip(el.matches(":hover"));
}


/** What the panel under the field of the load says, and the panel while the pointer is on the field: it is changed in place. */
let loadText = "";
let loadTip: HTMLElement | null = null;
function showLoadTip(on: boolean): void {
  const el = headEls.load;
  if (!on || !el || !loadText) {
    loadTip?.remove();
    loadTip = null;
    return;
  }
  if (!loadTip) document.body.append((loadTip = h("div", { class: "engineload-tip" })));
  loadTip.textContent = loadText;
  const r = el.getBoundingClientRect();
  loadTip.style.top = `${r.bottom + 4}px`;
  loadTip.style.left = `${Math.max(4, Math.min(window.innerWidth - loadTip.offsetWidth - 4, r.right - loadTip.offsetWidth))}px`;
}

/** The link to the engine in the server while that one runs the page (null: another engine). */
let serverLink: SocketLink | null = null;

/** Restart the server and load the page again once it answers: for a MIDI that the running server does not get back (the MIDI service of Windows was restarted). */
async function restartServer(): Promise<void> {
  if (!serverLink || !window.confirm("Restart the server?\n\nWhat plays stops, the server starts again and the page is loaded anew.")) return;
  // (the server writes its project before it ends)
  serverLink?.send({ t: "restart" });
  say("restarting the server …");
  const started = performance.now();
  const wait = (): void => {
    void fetch(location.pathname, { cache: "no-store" }).then((r) => (r.ok ? location.reload() : Promise.reject(new Error(String(r.status))))).catch(() => {
      if (performance.now() - started > 30000) say("the server did not come back: look at its terminal");
      else setTimeout(wait, 500);
    });
  };
  setTimeout(wait, 1500);
}

/** No engine: the header says so and the status line says why, until another message comes. */
function refuseEngine(why: string): void {
  noEngine = true;
  console.error("engine:", why);
  saySticky(why);
  renderHeader();
}

/**
 * Start the engine in its frame. If it does not come up in time the page says so and goes on without an engine — no engine of its own takes its place: MIDI would then run on the thread that
 * draws (what the frame exists to avoid), and the reason the frame did not answer (an origin that is not this app, a page served from a folder the frame is not in) would be hidden. `#engine=page`
 * is how an engine in this page is asked for.
 */
function startFrameEngine(url: string): EngineProxy {
  return startProxy(new FrameLink(url), FRAME_WAIT_MS, () => {
    console.error("engine: the frame did not come up:", url);
    refuseEngine(`the engine frame at ${url} did not come up: no MIDI. Give the frame its origin (the meta tag "miditakt-engine" or ?engine=…) and see that engine.html is served there.`);
  });
}

/** This tab's session storage, or null where it is blocked. */
function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
/** This tab's screen id, kept across reloads in its session storage; put back when the page goes (`pageGoes`), so a duplicated tab is another screen. */
let screenId = "";
function tabScreen(): string {
  screenId = tabScreenId(sessionStore());
  return screenId;
}

/** An engine elsewhere, over a link: it is the page's engine from now on; if it does not say it is ready in time, it is let go of and `failed` takes over. */
function startProxy(link: EngineLink, waitMs: number, failed: (proxy: EngineProxy) => void, came?: () => void): EngineProxy {
  const proxy = new EngineProxy(link, {
    ...engineEvents,
    // the engine confirmed every command on the loops: the step of the history takes the loops after them now
    settled: () => session.settle(["tapes"]),
    // with the engine in the frame the displays follow its state, not the steps of its timer
    evaluated: undefined,
    incoming: (bytes, at, port) => {
      monitor.record("in", at, port, Uint8Array.from(bytes));
      monitorView.changed();
    },
    shown: () => {
      for (const r of rows) {
        try {
          tickRow(r);
        } catch (e) {
          console.error("display", r.data.name, e);
        }
      }
    },
    ready: () => {
      renderHeader();
      came?.();
      // (the link is there, or back: the clocks are compared again and the server told what this screen plays)
      remoteMidi?.hello();
    },
    remoteMidi: (m) => remoteMidi?.heard(m),
    // the engine's host keeps the project (V1.3): the page shows the one that plays and gives the engine nothing of its own
    project: (text, opened) => {
      // (the project as it plays: a Clock that runs is shown running)
      const parsed = parseProject(text, { playing: true });
      if (typeof parsed === "string") {
        say(`the server's project could not be read: ${parsed}`);
        return;
      }
      // (again: after a gap, a refusal, another screen's open, a lost connection) shown over what the page has, nothing given to the engine (it plays it already); this screen keeps
      // its own view, unless another project was opened (every screen starts with the file's)
      if (proxy.ready || proxy.wasReady) {
        proxy.quietly(() => applyRemote(parsed, !opened));
        if (opened) rememberView();
        return;
      }
      // (the page's first project: with the view this screen had of it)
      const p = proxy.viewIsLocal ? { ...parsed, strips: parsed.strips.map((x) => ({ ...x, ...withMemory(readViewMemory(), parsed.name, x.id, x.chain, x.collapsed) })) } : parsed;
      proxy.quietly(() => loadProject(p));
      say("the project that plays on the server");
    },
    // what another screen changed: applied to what this screen shows, nothing given to the engine (it plays it already)
    remote: (units) => applyRemoteUnits(units),
    refused: (why) => say(`another screen changed this first: ${why}`),
    load: loadHeard,
    screens: (n) => {
      screens = n;
      renderHeader();
    },
    history: (h) => historyHeard(h),
    connection: (up) => connectionHeard(up),
  }, tabScreen());
  framed = proxy;
  // (with the engine in the server each screen keeps its own view: folds, slots hidden or shown)
  proxy.setServer(link instanceof SocketLink);
  serverMode = link instanceof SocketLink;
  if (serverMode) startRemotes(proxy);
  // (a Monitor that is open already: the engine is told)
  if (monitorView.isOpen()) proxy.watch(true);
  proxy.stepMode(!scenesSilent);
  proxy.setSource(projectCore);
  if (engine instanceof Engine) engine.stopDeadlineWakeups();
  engine = proxy;
  io = proxy.ports;
  window.setTimeout(() => {
    if (proxy.ready || framed !== proxy) return;
    proxy.dispose();
    framed = null;
    failed(proxy);
  }, waitMs);
  return proxy;
}

/** The page listens to its ports (with the engine in the page; the frame has its own). */
function hookPorts(): void {
  io.onPorts = () => {
    renderHeader();
    syncAll();
  };
  io.onMessage = onMidi;
}

/** The chains the engine was given last, by Track. */
const engineChains = new Map<string, Chain>();
/** Give the engine every chain that changed since (by reference: cheap); `evaluate`: the Track of `row` is evaluated at once (a CC row sends when its source changes). */
function syncChains(row?: Row, evaluate = false): void {
  for (const r of rows) {
    const c = r.view.chain();
    const now = r === row && evaluate;
    if (engineChains.get(r.data.id) !== c || now) {
      engineChains.set(r.data.id, c);
      engine.setChain(r.data.id, c, now);
    }
  }
}
/** The engine has the Tracks in the order of the rows. */
const syncOrder = (): void => engine.setOrder(rows.map((r) => r.data.id));

const els = {
  head: h("header", { class: "topbar rackhead" }),
  rack: h("main", { class: "rack" }),
  status: h("div", { class: "status" }),
};

// --- the file API of the browser ---------------------------------------------------------------------

interface FileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
interface FsWindow {
  showSaveFilePicker?(opts: unknown): Promise<FileHandleLike>;
  showOpenFilePicker?(opts: unknown): Promise<FileHandleLike[]>;
}
const fsWindow = (): FsWindow => window as unknown as FsWindow;
const JSON_TYPES = [{ description: "JSON", accept: { "application/json": [".json"] } }];

function download(name: string, text: string): void {
  const a = h("a", { attrs: { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name } });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * A browser without a save dialog (the iPad): the file goes to the share sheet, where "Save to Files" lets the user pick the folder;
 * without a share sheet for files it is downloaded. Null: the user closed the share sheet.
 */
async function shareOrDownload(name: string, text: string): Promise<"shared" | "download" | null> {
  const nav = navigator as Navigator & { canShare?(data: { files: File[] }): boolean; share?(data: { files: File[] }): Promise<void> };
  const file = new File([text], name, { type: "application/json" });
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      return "shared";
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return null;
      // (not allowed, the tap too long ago: downloaded as before)
    }
  }
  download(name, text);
  return "download";
}

/** Pick a file to read: the browser's picker where there is one, else an input element. */
async function pickFile(kind: FileKind): Promise<{ text: string; handle: FileHandleLike | null } | null> {
  const w = fsWindow();
  try {
    if (w.showOpenFilePicker) {
      // the dialog starts in the folder of its kind below the Projects folder (when the user has given one), else where this kind of dialog was last used
      const startIn = await startFolder(kind, false);
      const [handle] = await w.showOpenFilePicker({ types: JSON_TYPES, id: dialogId(kind), ...(startIn ? { startIn } : {}) });
      return { text: await (await handle.getFile()).text(), handle };
    }
  } catch {
    return null; // cancelled
  }
  return new Promise((resolve) => {
    const input = h("input", { attrs: { type: "file", accept: ".json,application/json" } });
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      void (f ? f.text().then((text) => resolve({ text, handle: null })) : Promise.resolve(resolve(null)));
    });
    input.click();
  });
}

/** Write text to a file the user picks (or to the handle we have). */
async function saveFile(name: string, text: string, handle: FileHandleLike | null, kind: FileKind): Promise<FileHandleLike | null | "shared" | "download"> {
  const w = fsWindow();
  try {
    const startIn = handle || !w.showSaveFilePicker ? undefined : await startFolder(kind, true);
    const h2 = handle ?? (w.showSaveFilePicker ? await w.showSaveFilePicker({ suggestedName: name, types: JSON_TYPES, id: dialogId(kind), ...(startIn ? { startIn } : {}) }) : null);
    if (!h2) return await shareOrDownload(name, text);
    const out = await h2.createWritable();
    await out.write(text);
    await out.close();
    return h2;
  } catch {
    return null; // cancelled
  }
}

// --- the project ----------------------------------------------------------------------------------------

function loadAutosave(): Project | null {
  try {
    const text = localStorage.getItem(PROJECT_KEY);
    const p = text ? parseProject(text) : null;
    return p && typeof p !== "string" ? p : null;
  } catch {
    return null;
  }
}

/** How many modules a saved project holds (0 when it cannot be read). */
function moduleCount(text: string | null): number {
  try {
    const p = JSON.parse(text ?? "") as { strips?: { chain?: { modules?: unknown[] } }[] };
    return (p.strips ?? []).reduce((n, s) => n + (s.chain?.modules?.length ?? 0), 0);
  } catch {
    return 0;
  }
}

/**
 * Write the autosave. When the new project has fewer modules than the one it replaces, the old one is kept under another name
 * (`miditakt.project.before`), so a project that shrank by accident can be got back (the browser console: localStorage["miditakt.project.before"]).
 */
function writeAutosave(): void {
  // (the engine in the server: it alone keeps the project and writes it; the screens keep no copy of their own)
  if (serverLink) return;
  const text = serializeProject(snapshot());
  const old = localStorage.getItem(PROJECT_KEY);
  if (old && moduleCount(text) < moduleCount(old)) localStorage.setItem(storageKey("project.before"), old);
  localStorage.setItem(PROJECT_KEY, text);
}

let saveTimer: number | undefined;
function autosave(): void {
  window.clearTimeout(saveTimer);
  if (serverLink) return;
  saveTimer = window.setTimeout(() => {
    void askSaves().then(() => {
      try {
        writeAutosave();
      } catch {
        // storage may be blocked: the project then lives in this page only
      }
    });
  }, 300);
}

turingBridge.current = {
  command(track, id, cmd) {
    const r = rows.find((x) => x.data.id === track);
    if (!r) return;
    // what the user does to the loops is a transaction (a burst of edits is one step of the history); what the sequencer does to them is not
    syncChains();
    const chain = r.view.chain();
    let next = chain;
    if (cmd.op === "editClipboard") {
      // (the lanes' new lengths, and with dynamic main lanes the `length` knob and the loop markers, go with the edit)
      const m = chain.modules.find((module) => module.id === id);
      const resized = m ? clipboardEditChain(chain, id, cmd.lanes, cmd.length, cmd.fixed) : null;
      if (!m || !resized) return;
      next = resized;
      cmd = { ...cmd, lanes: cmd.lanes.map((entry) => ({ ...entry, low: laneLow(m, entry.lane) })) };
    }
    const edit = USER_TAPE_OPS.has(cmd.op) && !session.restoring;
    const scopes = next === chain ? ["tapes"] : ["project", "tapes"];
    if (edit) steps.begin(scopes);
    if (framed && edit) framed.editCommand(track, id, { op: "own", cmd });
    else engine.nodeCommand(track, id, { op: "own", cmd });
    if (next !== chain) r.view.setChain(next);
    if (edit) markChanged(scopes);
  },
  hold(track, id, action, on) {
    engine.nodeCommand(track, id, { op: "own", cmd: { op: "hold", action, on } });
  },
  exportLane: (track, id, lane) => void exportTuringLane(track, id, lane),
  importLane: (track, id, lane) => void importTuringLane(track, id, lane),
  duplicateLane: (track, id, lane) => duplicateTuringLane(track, id, lane),
  exportSequence: (track, id, lane, slot) => void exportTuringSequence(track, id, lane, slot),
  importSequence: (track, id, lane, slot) => void importTuringSequence(track, id, lane, slot),
  copyLanes: (track, id) => copyTuringLanes(track, id),
  pasteLanes: (track, id) => pasteTuringLanes(track, id),
  copiedLanes: () => copiedLanes?.lanes.length ?? 0,
  copySlot: (track, id, slot) => copyTuringSlot(track, id, slot),
  pasteSlot: (track, id, slot) => pasteTuringSlot(track, id, slot),
  clearSlot: (track, id, slot) => clearTuringSlot(track, id, slot),
  copiedSlot: () => copiedSlot !== null,
};

mixBridge.current = {
  command(track, id, cmd) {
    // (a module id is unique in a chain, not in a project: the Track comes from the page, so a Mix of one Track never answers for the Mix of another)
    const r = rows.find((x) => x.data.id === track);
    if (!r) return;
    syncChains();
    const m = r.view.chain().modules.find((x) => x.id === id);
    if (!m || m.type !== "mix") return;
    engine.nodeCommand(track, id, { op: "own", cmd });
    // (a press and a load only arm; the bank and the hand change when a sync event lands them, which is the engine's: the history follows the engine)
    if (!session.restoring) steps.rebase(["mixes"]);
  },
};



/** The Track, the module and the state of the loops of a Turing module (what the live path holds now). */
function turingOf(track: string, id: string): { r: Row; m: Module; saved: TuringSaved } | null {
  const r = rows.find((x) => x.data.id === track);
  const m = r?.view.chain().modules.find((x) => x.id === id);
  if (!r || !m) return null;
  syncChains();
  const saved = loopsOf(r)[id];
  return saved ? { r, m, saved } : null;
}

/** The low value of a lane: what a memory slot nobody stored into holds. */
const laneLow = (m: Module, lane: number): number => m.tables?.low?.[lane] ?? 0;

/** Export a lane: its settings, its tape and its loop in every memory slot. */
async function exportTuringLane(track: string, id: string, lane: number): Promise<void> {
  const t = turingOf(track, id);
  if (!t || !t.saved.lanes[lane]) return;
  const text = serializeLane(laneFileOf(t.m, t.saved, lane));
  const res = await saveFile(`${laneLabel(t.m, lane)}.lane.json`, text, null, { kind: "lane" });
  if (res !== null) say(`exported ${laneLabel(t.m, lane)}`);
}

/** Export a sequence: the tape of a lane, or (with `slot`) its loop in that memory slot. */
async function exportTuringSequence(track: string, id: string, lane: number, slot: number | null): Promise<void> {
  const t = turingOf(track, id);
  if (!t || !t.saved.lanes[lane]) return;
  // the loop as long as the lane plays it (its length, or the length of the module): the length of the sequence
  const all = slot === null ? t.saved.lanes[lane] : t.saved.memory[slot]?.[lane] ?? new Array<number>(t.saved.lanes[lane].length).fill(laneLow(t.m, lane));
  const steps = all.slice(0, laneLength(t.m, lane));
  const what = `${laneLabel(t.m, lane)}${slot === null ? "" : ` slot ${slot + 1}`}`;
  // (a Sequencer's lead and tail live in its slots: the tape's are those of the slot the editor shows)
  const res = await saveFile(`${what}.seq.json`, serializeSequence({ name: what, steps, ...sequenceEdges(t.m, lane, slot ?? t.saved.active) }), null, { kind: "sequence" });
  if (res !== null) say(`exported the sequence of ${what}`);
}

/** Import a lane file into a lane: its settings (one step of the history) and its tape and memory (another one: the loops). */
async function importTuringLane(track: string, id: string, lane: number): Promise<void> {
  const f = await pickFile({ kind: "lane" });
  if (!f) return;
  const l = parseLane(f.text);
  if (typeof l === "string") {
    say(`not imported: ${l}`);
    return;
  }
  const r = rows.find((x) => x.data.id === track);
  if (!r) return;
  r.view.setChain(applyLaneFile(r.view.chain(), id, lane, l), `imported the lane ${l.name || "(no name)"} into lane ${lane + 1}`);
  sendLaneTapes(track, id, lane, l);
}

/** `duplicate lane`: a lane at the end with the settings of lane `lane`, then its tape and memory (to the engine). */
function duplicateTuringLane(track: string, id: string, lane: number): void {
  const t = turingOf(track, id);
  if (!t || !t.saved.lanes[lane]) return;
  const file = laneFileOf(t.m, t.saved, lane);
  const { chain, lane: added } = duplicateLane(t.r.view.chain(), id, file);
  if (added < 0) {
    say(`a module has at most ${LANES_MAX} lanes`);
    return;
  }
  t.r.view.setChain(chain, `duplicated ${laneLabel(t.m, lane)} as lane ${added + 1}`);
  sendLaneTapes(track, id, added, file);
}

/** The tape and memory of a lane file into lane `lane`: to the engine. */
function sendLaneTapes(track: string, id: string, lane: number, l: LaneFile): void {
  const bridge = turingBridge.current;
  bridge?.command(track, id, { op: "tape", lane, steps: l.tape, locks: l.locks ?? null });
  l.memory.forEach((steps, slot) => bridge?.command(track, id, { op: "slotLane", slot, lane, steps, locks: l.memoryLocks?.[slot] ?? null, ...(typeof l.memoryMasters?.[slot] === "number" ? { master: l.memoryMasters[slot]! } : {}) }));
}

/** The lanes copied with `copy lanes`: kept by the page until the next copy. */
let copiedLanes: CopiedLanes | null = null;

/** `copy lanes`: all lanes of a lane module, as lane files would carry them. */
function copyTuringLanes(track: string, id: string): void {
  const t = turingOf(track, id);
  if (!t) return;
  copiedLanes = copyLanes(t.m, t.saved);
  const n = copiedLanes.lanes.length;
  say(`copied ${n} lane${n === 1 ? "" : "s"}${copiedLanes.groups ? ` and ${copiedLanes.groups} group${copiedLanes.groups === 1 ? "" : "s"}` : ""}`);
}

/** `paste lanes`: the copied lanes into a lane module of any kind; it gets as many lanes, each lane its settings, tape and memory. */
function pasteTuringLanes(track: string, id: string): void {
  const r = rows.find((x) => x.data.id === track);
  if (!r || !copiedLanes || copiedLanes.lanes.length === 0) return;
  const { chain, removed, tapes } = pasteLanes(r.view.chain(), id, copiedLanes);
  // the engine drops the removed lanes' tapes and memory before the new chain (as `remove this lane` does)
  for (const lane of removed) turingBridge.current?.command(track, id, { op: "removeLane", lane });
  r.view.setChain(chain, `pasted ${tapes.length} lane${tapes.length === 1 ? "" : "s"}`);
  tapes.forEach((l, lane) => sendLaneTapes(track, id, lane, l));
}

/** The slot copied with `copy slot` (a Sequencer's memory button): kept by the page until the next copy. */
let copiedSlot: CopiedSlot | null = null;

/** `copy slot`: a memory slot as a whole (its lanes, locks, masters, lead and tail). */
function copyTuringSlot(track: string, id: string, slot: number): void {
  const t = turingOf(track, id);
  if (!t) return;
  copiedSlot = copySlot(t.m, t.saved, slot);
  say(`copied slot ${slot + 1}`);
}

/** `paste slot`: the copied slot into a memory slot (its cells into the module, its lanes to the engine). */
function pasteTuringSlot(track: string, id: string, slot: number): void {
  const r = rows.find((x) => x.data.id === track);
  if (!r || !copiedSlot) return;
  const { chain, tapes } = pasteSlot(r.view.chain(), id, slot, copiedSlot);
  if (chain !== r.view.chain()) r.view.setChain(chain, `pasted into slot ${slot + 1}`);
  for (const cmd of tapes) turingBridge.current?.command(track, id, cmd);
}

/** `clear slot`: a memory slot as nobody stored into it (its cells out of the module, empty lanes and no loop settings to the engine). */
function clearTuringSlot(track: string, id: string, slot: number): void {
  const r = rows.find((x) => x.data.id === track);
  if (!r) return;
  const { chain, tapes } = clearSlot(r.view.chain(), id, slot);
  if (chain !== r.view.chain()) r.view.setChain(chain, `slot ${slot + 1} cleared`);
  for (const cmd of tapes) turingBridge.current?.command(track, id, cmd);
}

/** Import a sequence file into the tape of a lane, or (with `slot`) into its loop in that memory slot. */
async function importTuringSequence(track: string, id: string, lane: number, slot: number | null): Promise<void> {
  const f = await pickFile({ kind: "sequence" });
  if (!f) return;
  const s = parseSequence(f.text);
  if (typeof s === "string") {
    say(`not imported: ${s}`);
    return;
  }
  const r = rows.find((x) => x.data.id === track);
  const m = r?.view.chain().modules.find((x) => x.id === id);
  if (!r || !m) return;
  // a sequence of another length than the loop of the lane: the lane may take its length (that changes the loop of the tape and of every memory slot), or the sequence is repeated or cut
  const n = s.steps.length;
  const now = laneLength(m, lane);
  let fit = n === now ? "" : `, repeated to ${now} steps`;
  if (n > now) fit = `, cut to ${now} steps`;
  if (n !== now && window.confirm(`The sequence has ${n} steps, ${laneLabel(m, lane)} plays ${now}.\n\nSet the length of ${laneLabel(m, lane)} to ${n} steps?\nThis changes the loop of the lane everywhere: its tape and all 16 memory slots.\n\nOK: set the length to ${n}. Cancel: keep ${now} steps and ${n > now ? "cut" : "repeat"} the sequence.`)) {
    r.view.setChain(setTuringTable(r.view.chain(), id, "length", lane, n), `the length of ${laneLabel(m, lane)} is ${n}`);
    fit = `, the lane is ${n} steps long now`;
  }
  const steps = repeatSteps(s.steps);
  // (a Sequencer's lead and tail live in its slots: into the tape means into the slot the editor shows)
  const edged = applySequenceEdges(r.view.chain(), id, lane, slot ?? turingOf(track, id)?.saved.active ?? 0, s);
  if (edged !== r.view.chain()) r.view.setChain(edged, `the lead and tail of ${laneLabel(m, lane)}${slot === null ? "" : ` in slot ${slot + 1}`}`);
  turingBridge.current?.command(track, id, slot === null ? { op: "tape", lane, steps } : { op: "slotLane", slot, lane, steps });
  say(`imported the sequence ${s.name || "(no name)"} into ${laneLabel(m, lane)}${slot === null ? "" : ` of slot ${slot + 1}`}${fit}`);
}

/** The loops and memory of the Turing modules of a Track: remembered with the project. */
function turingPart(r: Row): { turings?: Record<string, TuringSaved> } {
  syncChains();
  const turings = loopsOf(r);
  return Object.keys(turings).length > 0 ? { turings } : {};
}

/** The banks of the Mixes of a Track as the page knows them: the host's copy when the engine is elsewhere, else grouped from what the modules of the engine in the page keep (it answers at once). */
function banksOf(r: Row): Record<string, MixSaved> {
  return engine.saved?.(r.data.id).mixes ?? groupSaves(r.view.chain(), engine.saves(r.data.id) as Record<string, unknown>).mixes;
}

/** The loops of the Turing, Sequence and Sequencer modules of a Track as the page knows them: the proxy's copy when the engine is elsewhere, else grouped from what the modules of the
 * engine in the page keep (it answers at once). */
function loopsOf(r: Row): Record<string, TuringSaved> {
  return engine.saved?.(r.data.id).turings ?? groupSaves(r.view.chain(), engine.saves(r.data.id) as Record<string, unknown>).turings;
}

/** The banks of the Mix modules of a Track: remembered with the project (their memory slots are in the chain). */
function mixPart(r: Row): { mixes?: Record<string, MixSaved> } {
  syncChains();
  const mixes = banksOf(r);
  return Object.keys(mixes).length > 0 ? { mixes } : {};
}

/** What the modules of a Track keep, asked of the engine (`ids`: only these modules); without an answer what the page last heard, and it says so. */
async function savesPart(r: Row, ids?: readonly string[]): Promise<{ saves?: Record<string, unknown> }> {
  syncChains();
  let saves: Record<string, unknown>;
  try {
    saves = await engine.saves(r.data.id, ids);
  } catch {
    say("the engine did not answer: what the modules keep is as the page last heard it");
    const known = savesNow(r).saves ?? {};
    saves = ids ? Object.fromEntries(Object.entries(known).filter(([id]) => ids.includes(id))) : known;
  }
  return Object.keys(saves).length > 0 ? { saves } : {};
}

/**
 * What the modules of each Track kept when the engine was last asked: the project that is written down takes it from here. It is asked anew before every save, autosave
 * and share; where nothing can wait for an answer (the page closes) the last answer is written.
 */
const keptSaves = new Map<string, Record<string, unknown>>();

async function askSaves(): Promise<void> {
  syncChains();
  // (a Track the engine does not answer for keeps what the page last heard: no answer is not "nothing kept")
  const all = await Promise.all(rows.map(async (r) => [r.data.id, await Promise.resolve(engine.saves(r.data.id)).catch(() => keptSaves.get(r.data.id))] as const));
  const names = new Set(rows.map((r) => r.data.id));
  for (const name of [...keptSaves.keys()]) if (!names.has(name)) keptSaves.delete(name);
  for (const [name, saves] of all) if (saves) keptSaves.set(name, saves);
}

/** What the modules of a Track keep as far as the page knows now: the engine's last answer, with the loops and banks as the latest state showed them. */
function savesNow(r: Row): { saves?: Record<string, unknown> } {
  syncChains();
  const saves = { ...(keptSaves.get(r.data.id) ?? {}), ...loopsOf(r), ...banksOf(r) };
  return Object.keys(saves).length > 0 ? { saves } : {};
}

/** The project as it is now (the strips hold their own chains). */
/**
 * Show what another screen changed: its units applied to what this screen shows, nothing given to the engine (it plays it already). Values inside modules are drawn in
 * place where they are knobs (a redraw would end a drag on this screen), else only the Tracks they touch are drawn again; a Track, a module or the order changed: as `applyRemote`.
 */
function applyRemoteUnits(units: readonly Unit[]): void {
  const before = projectCore();
  const next = applyEach(before, units);
  const quiet = (fn: () => void): void => (framed ? framed.quietly(fn) : fn());
  // (a path into a module: tracks › id › chain › modules › id › …)
  const inModule = (u: Unit): boolean => u.at.length >= 6 && u.at[0] === "tracks" && u.at[2] === "chain" && u.at[3] === "modules";
  if (!units.every(inModule)) {
    const strips = next.tracks.map((t, i) => (before.tracks[i]?.id === t.id && before.tracks[i].chain === t.chain ? t : { ...t, chain: syncDevices(t.chain, inputNames(), outputNames()) }));
    quiet(() => {
      applyRemote({ name: next.name, settings: next.settings, ...(next.scenes ? { scenes: next.scenes } : {}), strips });
      syncPublished();
    });
    return;
  }
  applyingRemote = true;
  try {
    quiet(() => {
      for (const id of new Set(units.map((u) => (u.at[1] as { k: string }).k))) {
        const row = rows.find((r) => r.data.id === id);
        const came = next.tracks.find((t) => t.id === id)?.chain;
        const chain = came && row && framed?.viewIsLocal ? keepView(came, row.view.chain()) : came;
        if (!row || !chain || chain === row.view.chain()) continue;
        const mine = units.filter((u) => (u.at[1] as { k: string }).k === id);
        // (knob values only: drawn in place)
        const knobs = mine.every((u) => u.at.length === 8 && u.at[5] === "knobs" && u.at[7] === "value") ? mine.map((u) => ({ moduleId: (u.at[4] as { k: string }).k, knobId: (u.at[6] as { k: string }).k })) : null;
        if (knobs && row.view.showKnobs(chain, knobs)) continue;
        row.view.setChain(chain);
      }
    });
  } finally {
    applyingRemote = false;
  }
}

/** The project as it is compared for the engine's host: the Tracks without what their modules keep. */
function projectCore(): ProjectCore {
  return { name: project.name, settings: project.settings, ...(project.scenes ? { scenes: project.scenes } : {}), tracks: rows.map((r) => ({ id: r.data.id, name: r.data.name, chain: r.view.chain(), ...(r.data.color !== undefined ? { color: r.data.color } : {}), ...(r.data.collapsed ? { collapsed: true } : {}) })) };
}

function snapshot(): Project {
  return { ...project, strips: rows.map((r) => ({ id: r.data.id, name: r.data.name, chain: r.view.chain(), ...(r.data.color !== undefined ? { color: r.data.color } : {}), ...(r.data.collapsed ? { collapsed: true } : {}), ...savesNow(r) })) };
}

/** The user changed the project (the scopes that were changed: the Tracks, unless the loops of a Turing module): it is saved, and a step of the undo history is closed after a moment. */
function markChanged(scopes: readonly string[] = ["project"]): void {
  // (what another screen changed is shown, not changed here)
  if (applyingRemote) return;
  dirty = true;
  autosave();
  if (framed?.viewIsLocal) rememberViewSoon();
  // (to the engine's host as an edit, within a tick)
  framed?.changed();
  // (what a Crossfader makes from a cable is no transaction of the user)
  if (scenesSilent) return;
  // (with the engine elsewhere its host keeps the one history: the edit is a step by the mode)
  if (!framed) session.changed(scopes);
}

// --- undo and redo: the session (src/ui/session.ts) ---------------------------------------------------------------
//
// Every change of the project that the user makes is a transaction of the session. The state is in two scopes: `project` (the Tracks: names, colours, folds, chains, and the settings) and
// `tapes` (the loops and the memory of the Turing modules, which change by themselves all the time: what the sequencer does is no transaction and never comes into the history). The Faders are
// not in the history. An undo puts back only the scopes that its step touched.

/** The commands of the page that change the loops of a Turing module (the others only look, or record over time). */
// (`lock` and `clearLocks`: the step locks of a Sequence lane)
const USER_TAPE_OPS = new Set(["set", "setSteps", "moveSteps", "editClipboard", "shift", "randomize", "clear", "reverse", "shuffle", "euclid", "ramp", "load", "show", "store", "recall", "removeLane", "moveLane", "tape", "slotLane", "slotSettings", "lock", "clearLocks"]);

const histEls: { undo: HTMLButtonElement | null; redo: HTMLButtonElement | null; snap: HTMLButtonElement | null; recall: HTMLButtonElement | null } = { undo: null, redo: null, snap: null, recall: null };

function updateHistoryButtons(): void {
  const can = framed ? hostHistory : { canUndo: session.canUndo, canRedo: session.canRedo, canRecall: session.hasSnapshot };
  if (histEls.undo) histEls.undo.disabled = !can.canUndo;
  if (histEls.redo) histEls.redo.disabled = !can.canRedo;
  if (histEls.recall) histEls.recall.disabled = !can.canRecall;
}

const session = new Session({ limit: 200, delay: 350, onChange: updateHistoryButtons });

/**
 * The page's side of the history: with the engine in the page its Session; with the engine elsewhere the host keeps one history for every screen and the page only
 * ends its steps (what is a step is the proxy's mode, see `setSilent`).
 */
const steps = {
  begin(scopes: readonly string[]): void {
    if (!framed) session.begin(scopes);
  },
  flush(): void {
    if (framed) framed.endStep();
    else session.flush();
  },
  rebase(scopes: readonly string[]): void {
    if (!framed) session.rebase(scopes);
  },
};
/** what the host's history can do, as it said last */
let hostHistory: { canUndo: boolean; canRedo: boolean; canRecall: boolean } = { canUndo: false, canRedo: false, canRecall: false };
function historyHeard(h: Extract<FromEngine, { t: "history" }>): void {
  // (what this screen can do with its own steps)
  const mine = framed ? h.screens[framed.screen] : undefined;
  hostHistory = { canUndo: mine?.canUndo ?? false, canRedo: mine?.canRedo ?? false, canRecall: h.canRecall };
  updateHistoryButtons();
  if (!h.done) return;
  if (h.done === "snapshot") {
    say("snapshot stored");
    return;
  }
  renderHeader();
  resyncMorphs();
  refreshScenes();
  dirty = true;
  autosave();
  // (what was left as it was because it changed since on another screen)
  if ((h.done === "undone" || h.done === "redone") && h.left) say(leftMessage(h.done, h.left));
  else say(h.done === "undone" ? "undone" : h.done === "redone" ? "redone" : "snapshot recalled");
}

/** A palette choice is a discrete edit even when another change happened just before it. */
function colourEdit(run: () => void): void {
  steps.flush();
  run();
  steps.flush();
}

/** A chain without the lists of the ports that exist (they change when a device is plugged in, which is no step of the history). */
type StripText = { id: string; name: string; color?: number; collapsed?: boolean; chain: Chain };

session.add("project", {
  capture: () => JSON.stringify({
    settings: project.settings,
    scenes: project.scenes ?? null,
    strips: rows.map((r): StripText => ({ id: r.data.id, name: r.data.name, ...(r.data.color !== undefined ? { color: r.data.color } : {}), ...(r.data.collapsed ? { collapsed: true } : {}), chain: withoutPortLists(r.view.chain()) })),
  }),
  // the Tracks that are still there are changed in place, else the Tracks are built again (what runs is kept where the Track is still there)
  restore: (text) => {
    const s = JSON.parse(text) as { settings: Project["settings"]; scenes?: Scenes | null; strips: StripText[] };
    const same = s.strips.length === rows.length && s.strips.every((x, i) => x.id === rows[i].data.id);
    if (same) {
      project = { ...project, settings: s.settings, scenes: s.scenes ?? undefined };
      s.strips.forEach((x, i) => {
        const row = rows[i];
        if (x.name !== row.data.name) showName(row, x.name);
        if (x.color !== row.data.color) setColor(row, x.color);
        setTrackCollapsed(row, !!x.collapsed);
        if (JSON.stringify(withoutPortLists(row.view.chain())) !== JSON.stringify(x.chain)) row.view.setChain(x.chain);
      });
    } else {
      for (const row of rows) row.view.dispose();
      // (what the modules keep stays with the engine: a Track built again under its name keeps it)
      project = { ...project, settings: s.settings, scenes: s.scenes ?? undefined, strips: s.strips };
      buildRows(true);
    }
  },
});

session.add("tapes", {
  volatile: true,
  // with the engine elsewhere its answer to a command is on its way: the state after a change waits for it
  settled: () => engine.tapesSettled(),
  capture: () => JSON.stringify(Object.fromEntries(rows.map((r) => [r.data.id, turingPart(r).turings]).filter((e) => e[1] !== undefined))),
  restore: (text) => {
    const tapes = JSON.parse(text) as Record<string, Record<string, TuringSaved>>;
    syncChains();
    for (const r of rows) if (tapes[r.data.id]) engine.load(r.data.id, tapes[r.data.id]);
  },
});

// The banks of the Mix modules: what sounds (the mutes and solos) and the slot that is selected. A press lands from the engine (a cable, a sync event) without a transaction, so
// the scope is volatile: a step takes the bank as it was when the change began, and the history follows the engine (`rebase`) for what the cables do.
session.add("mixes", {
  volatile: true,
  capture: () => JSON.stringify(Object.fromEntries(rows.map((r) => [r.data.id, mixPart(r).mixes]).filter((e) => e[1] !== undefined))),
  restore: (text) => {
    const banks = JSON.parse(text) as Record<string, Record<string, MixSaved>>;
    syncChains();
    for (const r of rows) if (banks[r.data.id]) engine.load(r.data.id, banks[r.data.id]);
  },
});

function stepHistory(kind: "undo" | "redo" | "recall"): void {
  if (offline()) return;
  // (the host's history: its answer, `history`, says what was done; what changed comes as an edit to every screen)
  if (framed) {
    framed.history(kind);
    return;
  }
  const done = kind === "undo" ? session.undo() : kind === "redo" ? session.redo() : session.recall();
  if (!done) return;
  renderHeader();
  syncAll();
  resyncMorphs();
  refreshScenes();
  dirty = true;
  autosave();
  say(kind === "undo" ? "undone" : kind === "redo" ? "redone" : "snapshot recalled");
}

function takeSnapshot(): void {
  if (offline()) return;
  if (framed) {
    framed.history("snapshot");
    return;
  }
  session.snapshot();
  say("snapshot stored");
}

function loadProject(p: Project, handle: FileHandleLike | null = null): void {
  for (const r of rows) r.view.dispose();
  project = p;
  fileHandle = handle;
  dirty = false;
  buildRows();
  renderHeader();
  syncAll();
  resyncMorphs();
  refreshScenes();
  autosave();
  // the history starts with the state the project was loaded in (and the snapshot is dropped)
  session.reset();
  updateHistoryButtons();
}

/**
 * The connection to the engine in the server went away or came back: while it is away the page says so, the rack takes no input and nothing that changes the project
 * is done; Save and Export work from what the page last had. When it is back the page shows the project that plays (it came first).
 */
function connectionHeard(up: boolean): void {
  document.body.classList.toggle("offline", !up);
  // (no link: what this screen played on its own outputs ends, nothing more comes for it)
  if (!up) remoteMidi?.release();
  if (up) say("connected again: the project that plays");
  else saySticky("the connection to the engine is lost: trying again …");
}

/** No connection to the engine: what changes the project is not done (it says so). */
function offline(): boolean {
  if (!framed || framed.connected) return false;
  say("no connection to the engine");
  return true;
}

/** With the engine in the server an open replaces the project for every screen: asked first; the host keeps the project before as the snapshot. */
function askReplace(what: string): boolean {
  return window.confirm(`${what} replaces the project that plays for every screen.\n\nRecall brings this one back.`);
}

async function openProject(): Promise<void> {
  if (offline()) return;
  if (serverLink ? !askReplace("Opening a project") : dirty && !window.confirm("Discard the changes of this project?")) return;
  const f = await pickFile({ kind: "project" });
  if (!f) return;
  const p = parseProject(f.text);
  if (typeof p === "string") {
    say(`not opened: ${p}`);
    return;
  }
  loadProject(p, f.handle);
  say(`opened ${p.name}`);
}

async function saveProject(asNew: boolean): Promise<void> {
  await askSaves();
  const text = serializeProject(snapshot());
  const r = await saveFile(`${project.name}.json`, text, asNew ? null : fileHandle, { kind: "project" });
  if (r === null) return;
  if (typeof r !== "string") {
    fileHandle = r;
    project = { ...project, name: r.name.replace(/\.json$/i, "") || project.name };
  }
  dirty = false;
  // a save ends the history and drops the snapshot: there is nothing to go back to before it
  session.reset();
  updateHistoryButtons();
  renderHeader();
  say(r === "download" ? "saved as a download" : r === "shared" ? `saved ${project.name}.json` : `saved ${r.name}`);
}

function newProjectAsk(): void {
  if (offline()) return;
  if (serverLink ? !askReplace("A new project") : dirty && !window.confirm("Discard the changes of this project?")) return;
  loadProject(newProject());
  say("new project");
}

/** Export a Track to a file: its modules and connections, its colour, where its Faders are and what its Turing modules hold. */
async function exportTrack(r: Row): Promise<void> {
  const text = serializeStrip({ id: r.data.id, name: r.data.name, chain: r.view.chain(), ...(r.data.color !== undefined ? { color: r.data.color } : {}), ...(await savesPart(r)) });
  const res = await saveFile(`${r.data.name}.json`, text, null, { kind: "track" });
  if (res !== null) say(`exported the Track ${r.data.name}`);
}

/**
 * Export some modules of a Track to a Track file: as if the other modules were taken out of the Track and the Track exported. A cable to a module that is not in it is
 * dropped (as in a copy); the Faders and Turing modules that are in it take their state along, and the controllers that came in go along with a MIDI in.
 */
async function exportModules(r: Row, ids: string[]): Promise<void> {
  const clip = copyModules(r.view.chain(), ids);
  if (!clip) return;
  const mods = clip.modules;
  const text = serializeStrip({
    id: r.data.id,
    name: r.data.name,
    chain: { ...r.view.chain(), modules: mods },
    ...(r.data.color !== undefined ? { color: r.data.color } : {}),
    ...(await savesPart(r, mods.map((m) => m.id))),
  });
  const res = await saveFile(`${r.data.name}.selection.json`, text, null, { kind: "track" });
  if (res !== null) say(`exported ${mods.length === 1 ? "1 module" : `${mods.length} modules`} of ${r.data.name}`);
}

/** Save the state of one module as a preset file: its settings and, for a Turing module, its loops and memory, for a Fader where it is (no cables, no id, no width, no place). */
async function savePreset(r: Row, moduleId: string): Promise<void> {
  const chain = r.view.chain();
  const m = chain.modules.find((x) => x.id === moduleId);
  if (!m) return;
  syncChains();
  const part = await savesPart(r, [moduleId]);
  const res = await saveFile(`${m.title}.json`, serializePreset(m, part.saves?.[moduleId]), null, { kind: "preset", module: m.title });
  if (res !== null) say(`saved the preset of ${m.title}`);
}

/** Load a preset file into a module of the same kind: it is overwritten, its cables stay (a slot the preset adds has none, a slot it takes away is cut). Undo brings the old state back. */
async function loadPreset(r: Row, moduleId: string): Promise<void> {
  const chain = r.view.chain();
  const m = chain.modules.find((x) => x.id === moduleId);
  if (!m) return;
  const f = await pickFile({ kind: "preset", module: m.title });
  if (!f) return;
  const p = parsePreset(f.text);
  if (typeof p === "string") {
    say(`not loaded: ${p}`);
    return;
  }
  if (p.type !== m.type) {
    say(`not loaded: that preset is for a ${p.type} module, this one is a ${m.type}`);
    return;
  }
  putPreset(r, chain, moduleId, p, `loaded the preset ${p.name} into ${m.title}`);
}

/** Put a preset into a module of the chain `chain` (which the row shows or is to show): the settings by `applyPreset`, what it keeps (a Turing's loops) to the live path, as one change. */
function putPreset(r: Row, chain: Chain, moduleId: string, p: Preset, message: string, ports = false): void {
  const next = applyPreset(chain, moduleId, p.module, { ports });
  // what the live path keeps of the module is put back first (the route of the new chain says how many lanes it has)
  engine.forgetModule(r.data.id, moduleId);
  engine.setChain(r.data.id, next);
  engineChains.set(r.data.id, next);
  if (p.saved !== undefined) engine.load(r.data.id, { [moduleId]: p.saved });
  r.view.setChain(next, message);
}

/** Start a module over: as the template of its kind on this screen, else the state it had when it was made; its cables kept (and what the live path
 * kept of it, the loops of a Turing module, forgotten). */
async function initializeModuleOf(r: Row, moduleId: string): Promise<void> {
  const m = r.view.chain().modules.find((x) => x.id === moduleId);
  if (!m) return;
  await templates.read();
  const t = templates.of(m.type);
  const chain = r.view.chain();
  if (!chain.modules.some((x) => x.id === moduleId)) return;
  if (t) {
    putPreset(r, chain, moduleId, t, `initialized ${m.title} (template)`, true);
    return;
  }
  engine.forgetModule(r.data.id, moduleId);
  r.view.setChain(initializeModule(chain, moduleId), `initialized ${m.title}`);
}

/** A module added (the + frame, add before / after; `next` holds it): as the template of its kind on this screen when there is one. The first add of a
 * session reads the templates (the browser may ask for the folder). */
async function addWithTemplate(r: Row, next: Chain, moduleId: string, title: string): Promise<void> {
  const m = next.modules.find((x) => x.id === moduleId);
  // (read already: at once, as an add without templates; the first add of a session that has to ask for the folder waits for it)
  if (!templates.ready()) {
    await templates.read();
    // what changed while it waited stays (another screen, a knob turned): the new module goes into the Track as it is now, at its place
    if (!m) return;
    const now = r.view.chain();
    if (now.modules.some((x) => x.id === moduleId)) {
      const again = addModule(now, m.type, next.modules.indexOf(m));
      moduleId = again.modules.find((x) => !now.modules.some((y) => y.id === x.id))?.id ?? moduleId;
      next = again;
    } else {
      const modules = [...now.modules];
      modules.splice(Math.min(next.modules.indexOf(m), modules.length), 0, m);
      next = { ...now, modules };
    }
  }
  const t = m && templates.of(m.type);
  if (t) putPreset(r, next, moduleId, t, `added ${title} (template)`, true);
  else r.view.setChain(next, `added ${title}`);
}

/** Keep a module as the template of its kind on this screen: Templates/<type>.json in the Projects folder (asked for when there is none). */
async function saveTemplate(r: Row, moduleId: string): Promise<void> {
  const m = r.view.chain().modules.find((x) => x.id === moduleId);
  if (!m) return;
  syncChains();
  const part = await savesPart(r, [moduleId]);
  const why = await templates.save(m.type, serializePreset(m, part.saves?.[moduleId]));
  say(why === null ? `saved the template of ${m.title}: every ${m.title} added on this screen starts as it` : `no template: ${why}`);
}

/** Remove the template of a module's kind on this screen: a module of the kind is added as new again. */
async function removeTemplate(r: Row, moduleId: string): Promise<void> {
  const m = r.view.chain().modules.find((x) => x.id === moduleId);
  if (!m) return;
  await templates.remove(m.type);
  say(`removed the template of ${m.title}`);
}

/** Read a Track file the user picks (null: cancelled or not a Track, the reason is said). */
async function pickTrack(): Promise<StripData | null> {
  const f = await pickFile({ kind: "track" });
  if (!f) return null;
  const s = parseStrip(f.text);
  if (typeof s === "string") {
    say(`not imported: ${s}`);
    return null;
  }
  return s;
}

/** Import a Track file as a new Track at the bottom. */
async function importAsNewTrack(): Promise<void> {
  const s = await pickTrack();
  if (s) importStrip(s);
}

/** A Track read from a file as a new Track at the bottom, under a free name and with an id of its own. */
function importStrip(s: StripData): void {
  addStrip({ ...s, name: uniqueName(s.name), chain: { ...s.chain } }, rows.length);
  say(`imported the Track ${s.name} as a new Track`);
}

/**
 * Import the modules of a Track file (an exported Track or selection) into this Track at place `at` (before the module there; the length of the chain: at the end). They go in like
 * a paste: ids that are taken here get new ones, a kind that may be once per Track and is here already is left out, the cables between them follow; their Faders, Turing loops
 * (and with a MIDI in the controllers that came in) are where the file has them. One step of the undo history.
 */
async function importModulesAt(row: Row, at: number): Promise<void> {
  const s = await pickTrack();
  if (!s) return;
  const r = pasteModules(row.view.chain(), { modules: s.chain.modules, move: true }, at);
  if (r.ids.length === 0) {
    say(`nothing imported: ${s.chain.modules.length === 0 ? "the file has no modules" : "its modules may be in a Track only once and are here already"}`);
    return;
  }
  // what the file's modules kept goes to the modules under the ids they have here
  const kept = s.saves ?? {};
  const saves: Record<string, unknown> = {};
  for (const [old, now] of r.renamed) if (kept[old] !== undefined) saves[now] = kept[old];
  engine.setChain(row.data.id, r.chain);
  engineChains.set(row.data.id, r.chain);
  engine.load(row.data.id, saves);
  const left = s.chain.modules.length - r.ids.length;
  row.view.setChain(r.chain, `imported ${r.ids.length === 1 ? "1 module" : `${r.ids.length} modules`} of ${s.name}${left > 0 ? ` (${left} left out: only once per Track)` : ""}`);
}

/** Import a Track file replacing this Track: its modules replace the ones here (the name, the colour and the place stay; Undo brings the old ones back). */
async function importIntoTrack(row: Row): Promise<void> {
  const s = await pickTrack();
  if (!s) return;
  // what the old modules were doing is forgotten: the live path starts new, with the Faders and the Turing loops of the file
  const chain = { ...s.chain, track: row.data.name };
  engine.resetTrack({ id: row.data.id, chain, saves: s.saves ?? {} });
  engineChains.set(row.data.id, chain);
  row.view.setChain(chain, `imported ${s.name} into this Track`);
}

// --- zoom --------------------------------------------------------------------------------------------------

const ZOOM_KEY = storageKey("zoom");
/** the smallest unit that is still readable, in pixels */
const MIN_U = 4;
const DEFAULT_U = 8;
/** what 1:1 is: this many full Track rows fit the strips area (later a setting of the app) */
const ZOOM_ROWS = 3;
/** Ctrl+ and Ctrl- change the number of Track rows in view between these */
const ZOOM_MIN_ROWS = 1;
const ZOOM_MAX_ROWS = 6;
let zoomU = loadZoom();

function loadZoom(): number {
  try {
    const v = Number(localStorage.getItem(ZOOM_KEY));
    return Number.isFinite(v) && v >= MIN_U ? v : DEFAULT_U;
  } catch {
    return DEFAULT_U;
  }
}

/**
 * Zoom the strips area (not the header): all sizes of a strip follow the unit `--u`, so the strips only
 * get bigger or smaller as a whole. A strip is never taller than the area (it would need a scroll bar
 * of its own), so the zoom stops where the tallest one fills it.
 */
/** The zoom that waits for the next frame (null: none). */
let zoomWanted: number | null = null;
/** the point (client pixels) the waiting zoom centres on (undefined: none, as a resize) */
let zoomAt: { x: number; y: number } | undefined;
function requestZoom(want: number, at?: { x: number; y: number }): void {
  const first = zoomWanted === null;
  zoomWanted = want;
  zoomAt = at;
  if (first) requestAnimationFrame(flushZoom);
}
/** Do the zoom that waits now (the next frame, or a test that reads the zoom). */
function flushZoom(): void {
  const u = zoomWanted;
  const at = zoomAt;
  zoomWanted = null;
  zoomAt = undefined;
  if (u !== null) applyZoom(u, at);
}

/**
 * What lies under the point `at` (client pixels), to put back under it after a zoom: the Track under it and how far down in it, and for each strip how far along
 * its content the point's x is. A scroll that would go past an edge stops there (the browser clamps it), so at an edge the point moves.
 */
function zoomAnchor(at: { x: number; y: number }): () => void {
  const rack = els.rack;
  const rb = rack.getBoundingClientRect();
  const y = Math.max(rb.top, Math.min(rb.bottom, at.y));
  const row = rows.find((r) => {
    const b = r.el.getBoundingClientRect();
    return y >= b.top && y < b.bottom;
  });
  const b0 = row?.el.getBoundingClientRect();
  const fy = row && b0 && b0.height > 0 ? (y - b0.top) / b0.height : (rack.scrollTop + y - rb.top) / Math.max(1, rack.scrollHeight);
  const strips = rows.map((r) => {
    const ch = r.el.querySelector<HTMLElement>(".chain");
    if (!ch) return null;
    const cb = ch.getBoundingClientRect();
    const x = Math.max(0, Math.min(ch.clientWidth, at.x - cb.left));
    return { ch, x, fx: (ch.scrollLeft + x) / Math.max(1, ch.scrollWidth) };
  });
  return () => {
    if (row) {
      const b = row.el.getBoundingClientRect();
      rack.scrollTop += b.top + fy * b.height - y;
    } else rack.scrollTop = fy * rack.scrollHeight - (y - rb.top);
    for (const s of strips) if (s) s.ch.scrollLeft = s.fx * s.ch.scrollWidth - s.x;
  };
}

function applyZoom(want: number, at?: { x: number; y: number }): void {
  const rack = els.rack;
  const restore = at ? zoomAnchor(at) : null;
  let u = Math.max(MIN_U, want);
  const set = (v: number) => {
    rack.style.setProperty("--u", `${v}px`);
    // the sizes derived from the unit are resolved where they are defined: define them on the rack as well
    applyTheme(rack);
  };
  set(u);
  // the height is not exactly proportional to the unit (paddings and the name field keep their pixels): a few passes settle it
  for (let pass = 0; pass < 10; pass++) {
    const tallest = Math.max(0, ...rows.map((r) => r.el.offsetHeight));
    const room = rack.clientHeight - 2;
    if (tallest <= room || room <= 0 || u <= MIN_U) break;
    u = Math.max(MIN_U, u * (room / tallest));
    set(u);
  }
  zoomU = u;
  for (const r of rows) r.view.refit();
  restore?.();
  try {
    localStorage.setItem(ZOOM_KEY, String(u));
  } catch {
    // storage may be blocked: the zoom then lasts for this page
  }
}

/** The top of a Track row in the scrolled area. */
const rowTop = (r: Row): number => r.el.getBoundingClientRect().top - els.rack.getBoundingClientRect().top + els.rack.scrollTop;

/** The first Track whose header is in view (its top is not above the top of the area). */
function firstVisibleRow(): number {
  const at = els.rack.scrollTop;
  const i = rows.findIndex((r) => rowTop(r) >= at - 2);
  return i < 0 ? Math.max(0, rows.length - 1) : i;
}

/** Page up and page down: the area scrolls to the top of the previous or the next Track (from a position between two Tracks, to the one in that direction). */
function scrollTrack(dir: 1 | -1): void {
  if (rows.length === 0) return;
  const at = els.rack.scrollTop;
  let i = 0;
  rows.forEach((r, k) => { if (rowTop(r) <= at + 2) i = k; });
  const aligned = Math.abs(rowTop(rows[i]) - at) <= 2;
  const target = Math.max(0, Math.min(rows.length - 1, aligned ? i + dir : dir > 0 ? i + 1 : i));
  els.rack.scrollTop = rowTop(rows[target]);
}

/** Home and End: the strip of the Track under the mouse (else the first in view) scrolls to its start or its end. */
function scrollTrackEdge(end: boolean): void {
  const strip = trackAtPointer()?.el.querySelector<HTMLElement>(".chain");
  if (strip) strip.scrollLeft = end ? strip.scrollWidth : 0;
}

/** The Track under the mouse (the last place it was seen over the strips area), else the first one in view. */
let pointerY = -1;
function trackAtPointer(): Row | undefined {
  const hit = rows.find((r) => {
    const b = r.el.getBoundingClientRect();
    return pointerY >= b.top && pointerY < b.bottom;
  });
  return hit ?? rows[firstVisibleRow()];
}

/** How many full Track rows fill the strips area now (rounded). */
function rowsInView(): number {
  const rowH = Math.max(0, ...rows.map((r) => r.el.offsetHeight));
  return rowH <= 0 ? ZOOM_ROWS : Math.max(1, Math.round((els.rack.clientHeight - 2) / rowH));
}

/** Ctrl+ and Ctrl-: one Track row fewer or more in view (1..6), the Track under the mouse at the top. */
function zoomRows(delta: 1 | -1): void {
  const n = Math.max(ZOOM_MIN_ROWS, Math.min(ZOOM_MAX_ROWS, rowsInView() + delta));
  zoomOneToOne(n, trackAtPointer());
  say(`zoom: ${n} Track row${n > 1 ? "s" : ""}`);
}

/** 1:1: the unit is the one at which `count` full Track rows (the module height each) fill the strips area. The area then starts at the top of the Track `keep` (default: the first one that was in view). */
function zoomOneToOne(count = ZOOM_ROWS, top?: Row): void {
  const rack = els.rack;
  const keep = top ?? rows[firstVisibleRow()];
  let u = DEFAULT_U;
  // the height is not exactly proportional to the unit: a few passes settle it
  for (let pass = 0; pass < 8; pass++) {
    rack.style.setProperty("--u", `${u}px`);
    applyTheme(rack);
    const rowH = Math.max(0, ...rows.map((r) => r.el.offsetHeight));
    const want = (rack.clientHeight - 2) / count;
    if (rowH <= 0 || want <= 0 || Math.abs(rowH - want) < 0.5) break;
    u = Math.max(MIN_U, u * (want / rowH));
  }
  applyZoom(u);
  if (keep) rack.scrollTop = rowTop(keep);
}

// --- strips ---------------------------------------------------------------------------------------------

const names = (): string[] => rows.map((r) => r.data.name);
function uniqueName(want: string): string {
  const used = new Set(names());
  if (!used.has(want)) return want;
  for (let n = 2; ; n++) if (!used.has(`${want} ${n}`)) return `${want} ${n}`;
}

/** The ports as the strips' device choices list them. */
/** the ports the self test pretends to have (the headless browser has none) */
let fakePorts: { inputs: string[]; outputs: string[] } | null = null;
const inputNames = (): string[] => fakePorts?.inputs ?? io.inputs().map((p) => p.name);
const outputNames = (): string[] => fakePorts?.outputs ?? io.outputs().map((p) => p.name);

/** The controllers that moved lately on any input, newest first */
/** What waits for a key or a controller: whose it must be (the Track's own MIDI in). */
let learnPending: { kind: "cc" | "pitch"; done: (n: number) => void; source: "own"; row: Row } | null = null;


/** true for the moment after a Track was dragged: the click that ends the drag (a real one) is swallowed */
let afterDrag = false;
document.addEventListener("click", (ev) => {
  if (afterDrag && ev.isTrusted) {
    ev.stopPropagation();
    ev.preventDefault();
  }
}, true);

/**
 * Shift + drag anywhere on a Track moves it (the rack listens before the strip does), except where a drag
 * starts on an interactive part of a widget: the same rule as for panning (INTERACTIVE).
 */
els.rack.addEventListener("pointerdown", (ev) => {
  if (!ev.shiftKey || (ev.pointerType === "mouse" && ev.button !== 0)) return;
  const t = ev.target as HTMLElement;
  // (a place that moves its own thing with Shift + drag keeps it: the name of a Turing lane moves the lane)
  if (t.closest(INTERACTIVE) || t.closest(".shift-own")) return;
  const el = t.closest(".striprow");
  const row = rows.find((r) => r.el === el);
  if (!row) return;
  ev.stopPropagation();
  beginTrackDrag(row, ev);
}, true);

function makeRow(data: StripData): Row {
  const nameEl = h("div", { class: "stripname", text: data.name, title: "tap to rename; Shift + drag anywhere on the Track moves it; right click or long press for the menu" });
  const fold = h("button", { class: "trackfold", on: { click: () => setTrackCollapsed(row, !row.data.collapsed) } });
  const col = h("div", { class: "namecol" }, nameEl, fold);
  // the hue is on the whole row: the name column paints it, the strip behind the modules paints it dark
  const el = h("section", { class: "striprow", style: `--sh:${data.color ?? STRIP_HUES[0]}`, data: { strip: data.name } });
  const row: Row = { data, view: undefined as unknown as StripView, fold: undefined as unknown as HTMLElement, noRoute: null, el, col, nameEl };
  row.fold = fold;
  // the Track the pointer was in last is the one the keys for modules act on
  el.addEventListener("pointerdown", () => {
    // a selection belongs to one Track: working in another one drops the selection of the first (and a click in another Track ends connect mode of the Track that was in it)
    for (const r of rows) if (r !== row) r.view.endConnect();
    if (activeRow !== row) for (const r of rows) if (r !== row) r.view.clearSelection();
    activeRow = row;
  }, true);
  row.view = createStripView({
    chain: syncDevices(data.chain, inputNames(), outputNames()),
    trackId: () => row.data.id,
    colourEdit,
    // what every Track publishes and the source each name reads (a paste connects to the name of the source a copied input read)
    publishedSources: () => rows.flatMap((r) => wiringOf(r.view.chain()).publishes().map((p) => ({ ...p, track: r.data.name }))),
    // a copy takes along what the engine keeps of the modules (the lanes and memory of a Sequencer, Turing or Sequence, a Mix's bank, a Fader's level); a paste puts it back
    moduleState: (ids) => {
      syncChains();
      return engine.saves(row.data.id, ids);
    },
    restoreState: (state) => {
      syncChains();
      engine.load(row.data.id, state);
    },
    // the menu of the Track is the page's: one for the name column and the empty strip
    trackMenu: (x, y) => openStripMenu(row, x, y),
    projectMenu: (x, y) => openProjectMenu({ x, y }),
    remoteDeviceItem: (moduleId) => remoteDeviceItem(row, moduleId),
    changed: (quiet) => {
      // (which view of a Turing is shown is kept with the project but is no step of the history)
      if (quiet) {
        steps.flush();
        const was = scenesSilent;
        setSilent(true);
        try {
          stripChanged(row);
        } finally {
          setSilent(was);
        }
        steps.rebase(["project"]);
        return;
      }
      stripChanged(row);
      // a Track that was drawn again has lost the frames of its widgets that are in a scene: they are put back at once
      refreshSceneFrames();
    },
    message: (text) => say(text),
    // the gate button of a Fader is held
    hold: (moduleId, on) => {
      syncChains();
      engine.hold(row.data.id, moduleId, on);
    },
    // the button of a Fader: it fades the other way
    press: (moduleId) => {
      syncChains();
      engine.press(row.data.id, moduleId);
    },
    // a playback command of a module (goto, queue): to its runtime, never a step of the history
    nodeCommand: (moduleId, cmd) => {
      syncChains();
      nodeCommandWatch?.(cmd);
      engine.nodeCommand(row.data.id, moduleId, cmd);
    },
    deviceSysEx: (module, messages, reply) => deviceSysEx.run(sysexModuleKey(row.data.id, module), async () => {
      syncChains();
      if (engine instanceof EngineProxy) return engine.queueModuleSysEx(row.data.id, module, messages);
      const permission = await io.enableSysEx?.();
      if (permission) return permission;
      return engine.queueModuleSysEx(row.data.id, module, messages);
    }, reply),
    scenes: { items: (moduleId, kind, id, current) => sceneItems(row, moduleId, kind, id, current), list: () => scenes().scenes.map((x) => ({ name: x.name, ...(x.color !== undefined ? { hue: x.color } : {}), ...(Object.keys(x.values).length === 0 ? { empty: true } : {}) })), editor: () => scenePanelHost },
    // modules were pasted: no Track keeps a selection (the copied modules would otherwise stay selected)
    pasted: () => {
      for (const r of rows) r.view.clearSelection();
    },
    // a knob that is being dragged: the CC rows read it and send at once, no redraw needed
    moved: () => {
      // a widget of a scene that is moved by hand is not driven by a Crossfader any more: its frame is grey again
      refreshSceneFrames();
      // a Scale module's weights that are being dragged are published as they are
      syncChains(row, true);
    },
    resend: (cc) => {
      // send the value of a CC row again, even if it did not change (a device learns a controller from a message)
      syncChains();
      engine.resend(row.data.id, cc);
    },
    learn: (kind, done, _source, module) => {
      learnPending = kind && done ? { kind, done, source: "own", row } : null;
      // the engine answers it: the key or the controller is then not played
      syncChains();
      engine.learn(learnPending ? row.data.id : null, learnPending ? learnPending.kind : null, learnPending ? module : null);
    },
    presets: {
      save: (id) => void savePreset(row, id),
      load: (id) => void loadPreset(row, id),
      initialize: (id) => void initializeModuleOf(row, id),
      saveTemplate: (id) => void saveTemplate(row, id),
      removeTemplate: (id) => void removeTemplate(row, id),
      hasTemplate: (type) => templates.has(type),
      add: (next, id, title) => void addWithTemplate(row, next, id, title),
    },
    exportModules: (ids) => void exportModules(row, ids),
    importModules: (at) => void importModulesAt(row, at),
  });
  // a click renames (not with Shift: Shift + drag moves the Track, see the rack)
  nameEl.addEventListener("click", (ev) => { if (!ev.shiftKey) beginRename(row); });
  // the menu of the Track: right mouse button, or a long press on a touch screen
  col.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    openStripMenu(row, ev.clientX, ev.clientY);
  });
  el.append(col, row.view.el);
  showCollapsed(row);
  // the engine gets the Track with what it was doing: the Faders where they were, the loops of the Turing modules, the controllers that came in last (a reload, a project that is opened)
  // (the rows of a whole project go to the engine at once: buildRows)
  if (!buildingRows) {
    engine.addTrack({ id: data.id, chain: row.view.chain(), ...(data.saves ? { saves: data.saves } : {}) }, Number.MAX_SAFE_INTEGER);
    engineChains.set(data.id, row.view.chain());
  }
  return row;
}

/** One line in the Track's colour without the modules (the strip keeps running), or the whole strip. */
function showCollapsed(row: Row): void {
  const c = !!row.data.collapsed;
  row.el.classList.toggle("collapsed", c);
  // the triangle points up while the Track is open (it folds up to its name) and down when it is folded (it opens downwards)
  row.fold.textContent = c ? "▾" : "▴";
  row.fold.title = c ? "expand this Track" : "collapse this Track to one line";
}

/** A Track that came from elsewhere, with this screen's view if it has the Track (folded or not, its modules' folds and slots). */
function ownViewOf<T extends { id: string; chain: Chain; collapsed?: boolean }>(x: T): T {
  const row = rows.find((r) => r.data.id === x.id);
  if (!row) return x;
  const { collapsed: _c, ...rest } = x;
  return { ...rest, ...(row.data.collapsed ? { collapsed: true } : {}), chain: keepView(x.chain, row.view.chain()) } as T;
}

/** This screen's view, remembered in the browser by the project's name (with the engine in the server: a reload keeps it). */
const VIEW_KEY = storageKey("view");
function readViewMemory(): ViewMemory | null {
  try {
    const text = localStorage.getItem(VIEW_KEY);
    return text ? (JSON.parse(text) as ViewMemory) : null;
  } catch {
    return null;
  }
}
function rememberView(): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(viewMemory(project.name, rows.map((r) => ({ id: r.data.id, collapsed: r.data.collapsed, chain: r.view.chain() })))));
  } catch {
    // storage may be blocked: the view lasts as long as the page
  }
}
let viewTimer: number | undefined;
function rememberViewSoon(): void {
  window.clearTimeout(viewTimer);
  viewTimer = window.setTimeout(rememberView, 500);
}

/**
 * Show what another screen changed: the Tracks that are still there are changed in place (only what differs is drawn again), else the Tracks are built again; the name, the
 * scenes and the settings are taken. Nothing goes to the engine (the caller mutes it) and nothing comes back: it is no change of this screen.
 */
function applyRemote(incoming: Project, keep = true): void {
  // (with the engine in the server this screen keeps its own view of the Tracks and modules it has)
  const p = keep && framed?.viewIsLocal ? { ...incoming, strips: incoming.strips.map((x) => ownViewOf(x)) } : incoming;
  applyingRemote = true;
  try {
    const same = p.strips.length === rows.length && p.strips.every((x, i) => x.id === rows[i].data.id);
    if (same) {
      project = { ...project, name: p.name, settings: p.settings, scenes: p.scenes };
      p.strips.forEach((x, i) => {
        const row = rows[i];
        if (x.name !== row.data.name) showName(row, x.name);
        if (x.color !== row.data.color) setColor(row, x.color);
        if (!!x.collapsed !== !!row.data.collapsed) setTrackCollapsed(row, !!x.collapsed);
        // (a chain that is the one shown did not change: no compare)
        if (x.chain !== row.view.chain() && JSON.stringify(withoutPortLists(row.view.chain()).modules) !== JSON.stringify(withoutPortLists(x.chain).modules)) row.view.setChain(x.chain);
      });
    } else {
      for (const r of rows) r.view.dispose();
      project = p;
      buildRows(true);
    }
    renderHeader();
    refreshScenes();
  } finally {
    applyingRemote = false;
  }
}

function setTrackCollapsed(row: Row, collapsed: boolean): void {
  if (!!row.data.collapsed === collapsed) return;
  if (collapsed) row.data.collapsed = true;
  else delete row.data.collapsed;
  showCollapsed(row);
  markChanged();
}

/** Edit the name in place: the name column turns into an entry field (on a touch screen the keyboard comes up). */
function beginRename(row: Row): void {
  if (row.col.querySelector("input")) return;
  const input = h("input", { class: "stripname edit", attrs: { type: "text", value: row.data.name, spellcheck: "false", enterkeyhint: "done" } });
  row.nameEl.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const done = (commit: boolean) => {
    if (finished) return;
    finished = true;
    const text = input.value;
    input.replaceWith(row.nameEl);
    if (commit) renameStrip(row, text);
  };
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") done(true);
    else if (ev.key === "Escape") done(false);
  });
  input.addEventListener("blur", () => done(true));
}

function setColor(row: Row, hue: number | undefined): void {
  row.data.color = hue;
  row.el.style.setProperty("--sh", String(hue ?? STRIP_HUES[0]));
  markChanged();
}

/**
 * The rows of the project's Tracks, and the engine gets them all at once (what sounds is ended). `keep`: a Track the engine has keeps what its modules have now (an undo
 * that builds the Tracks again, the project of the engine's server adopted, the page loaded again while the engine plays); a file that is opened starts with its own data.
 */
function buildRows(keep = false): void {
  // (the Tracks stand one after the other: what is not there yet is no widget that is gone)
  buildingRows = true;
  engineChains.clear();
  try {
    rows = project.strips.map(makeRow);
  } finally {
    buildingRows = false;
  }
  engine.setTracks(rows.map((r) => ({ id: r.data.id, chain: r.view.chain(), saves: r.data.saves ?? {}, ...(keep ? { keep: true } : {}) })));
  for (const r of rows) engineChains.set(r.data.id, r.view.chain());
  keptSaves.clear();
  for (const r of rows) if (r.data.saves) keptSaves.set(r.data.id, r.data.saves);
  els.rack.replaceChildren(...rows.map((r) => r.el), addRow());
  applyZoom(zoomU);
}

function addEmptyTrack(): void {
  addStrip(newStrip(freeStripName(snapshot().strips), freeHue(snapshot().strips)), rows.length);
}

function addRow(): HTMLElement {
  // the right mouse button (a long press on a touch screen) offers a new Track or a Track from a file. The + is in the column of the names of the Tracks, as wide as it: a click elsewhere
  // under the Tracks does nothing (a click there to bring the window to the front made Tracks by accident), and the column does not scroll sideways, as the names do not
  return h("div", { class: "addrow" }, h("button", {
    class: "addstrip",
    title: "add a Track (Alt+T); right click or long press: add a Track or import one",
    on: {
      click: addEmptyTrack,
      contextmenu: (ev: Event) => {
        ev.preventDefault();
        const m = ev as MouseEvent;
        openMenu({ x: m.clientX, y: m.clientY }, [
          { label: "Add a Track", key: "Add a Track", run: addEmptyTrack },
          { label: "Import a Track…", key: "Import a Track…", run: () => void importAsNewTrack() },
        ]);
      },
    },
  }, "+"));
}

/** A new Track at place `at`: it gets an id of its own (a new Track, a copy, an import). */
function addStrip(data: Omit<StripData, "id">, at: number): Row {
  const row = makeRow({ ...data, id: newTrackId(rows.map((r) => r.data.id)), chain: { ...data.chain, track: data.name } });
  rows.splice(at, 0, row);
  syncOrder();
  els.rack.replaceChildren(...rows.map((r) => r.el), addRow());
  applyZoom(zoomU);
  syncAll();
  markChanged();
  row.el.scrollIntoView({ block: "nearest" });
  return row;
}

function removeStrip(row: Row): void {
  const i = rows.indexOf(row);
  if (i < 0) return;
  engine.removeTrack(row.data.id);
  engineChains.delete(row.data.id);
  row.view.dispose();
  rows.splice(i, 1);
  els.rack.replaceChildren(...rows.map((r) => r.el), addRow());
  syncAll();
  pruneScenes();
  markChanged();
  say(`removed ${row.data.name}`);
}

function moveStrip(row: Row, d: number): void {
  moveStripTo(row, rows.indexOf(row) + d);
}

/** The Tracks in the order they would have if `row` stood at index `to`. */
function orderWith(row: Row, to: number): Row[] {
  const list = rows.filter((r) => r !== row);
  list.splice(to, 0, row);
  return list;
}

/** What is wrong with `row` standing at `to` (a Track must stay below the Tracks whose names it uses), or null. */
function moveProblem(row: Row, to: number): string | null {
  return orderProblem(orderWith(row, to).map((r) => ({ name: r.data.name, chain: r.view.chain() })));
}

function moveStripTo(row: Row, to: number): void {
  const i = rows.indexOf(row);
  if (i < 0 || to < 0 || to >= rows.length || to === i) return;
  const problem = moveProblem(row, to);
  if (problem) {
    say(problem);
    return;
  }
  rows = orderWith(row, to);
  syncOrder();
  els.rack.replaceChildren(...rows.map((r) => r.el), addRow());
  syncAll();
  markChanged();
}

/**
 * Shift + drag anywhere on a Track moves it like a module is moved: the Track follows the pointer, the
 * others make room, and it can only go where the order rule allows (a Track stays below the Tracks whose
 * names it uses). Near the top or bottom of the rack the rack scrolls by itself.
 */
function beginTrackDrag(row: Row, ev: PointerEvent): void {
  if (ev.pointerType === "mouse" && ev.button !== 0) return;
  ev.preventDefault();
  const rack = els.rack;
  const from = rows.indexOf(row);
  // the places the order rule allows are the ones next to each other around the present one
  let lo = from;
  let hi = from;
  while (lo > 0 && !moveProblem(row, lo - 1)) lo--;
  while (hi < rows.length - 1 && !moveProblem(row, hi + 1)) hi++;
  const scroll0 = rack.scrollTop;
  // positions in the content of the rack, so scrolling while dragging does not disturb them
  const rects = rows.map((r) => r.el.getBoundingClientRect());
  const centres = rects.map((r) => r.top + r.height / 2 + scroll0);
  const h0 = rects[from].height;
  const y0 = ev.clientY;
  const minDy = rects[lo].top - rects[from].top;
  const maxDy = rects[hi].bottom - h0 - rects[from].top;
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  let pointerY = y0;
  let target = from;
  let moved = false;
  let frame = 0;
  const place = () => {
    row.el.classList.add("dragging");
    row.el.style.transform = `translateY(${clamp(pointerY - y0 + rack.scrollTop - scroll0, minDy, maxDy)}px)`;
    const py = pointerY + rack.scrollTop;
    target = clamp(centres.filter((c, i) => i !== from && c < py).length, lo, hi);
    rows.forEach((r, i) => {
      if (i === from) return;
      const d = target > from && i > from && i <= target ? -h0 : target < from && i >= target && i < from ? h0 : 0;
      r.el.style.transform = d === 0 ? "" : `translateY(${d}px)`;
    });
  };
  const tick = () => {
    const r = rack.getBoundingClientRect();
    const zone = 60;
    let v = 0;
    if (pointerY < r.top + zone) v = -Math.min(1, (r.top + zone - pointerY) / zone) * 20;
    else if (pointerY > r.bottom - zone) v = Math.min(1, (pointerY - (r.bottom - zone)) / zone) * 20;
    if (v !== 0) {
      rack.scrollTop += v;
      place();
    }
    frame = requestAnimationFrame(tick);
  };
  const move = (e: PointerEvent) => {
    pointerY = e.clientY;
    if (!moved && Math.abs(e.clientY - y0) < 4) return;
    if (!moved) {
      moved = true;
      frame = requestAnimationFrame(tick);
    }
    place();
  };
  const finish = (commit: boolean) => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", cancel);
    document.removeEventListener("keydown", key, true);
    cancelAnimationFrame(frame);
    // no sliding back: the Tracks are put in their new order at once
    for (const r of rows) {
      r.el.style.transition = "none";
      r.el.style.transform = "";
      r.el.classList.remove("dragging");
    }
    if (moved && commit) moveStripTo(row, target);
    requestAnimationFrame(() => { for (const r of rows) r.el.style.transition = ""; });
    // the click that ends the drag must not rename the Track
    if (moved) {
      afterDrag = true;
      setTimeout(() => { afterDrag = false; }, 0);
    }
  };
  const up = () => finish(true);
  const cancel = () => finish(false);
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") finish(false); };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", cancel);
  document.addEventListener("keydown", key, true);
}

function duplicateStrip(row: Row): void {
  const copy = JSON.parse(JSON.stringify({ modules: row.view.chain().modules })) as { modules: StripData["chain"]["modules"] };
  // the copy gets what the modules of the original keep (the modules have the same ids): asked before the copy is made, handed over when the engine says
  const asked = savesPart(row);
  const name = uniqueName(`${row.data.name} copy`);
  const added = addStrip({ name, color: freeHue(snapshot().strips), chain: { ...row.view.chain(), modules: copy.modules, track: name } }, rows.indexOf(row) + 1);
  void asked.then(({ saves }) => {
    if (saves && rows.includes(added)) engine.load(added.data.id, saves);
  });
}

function renameStrip(row: Row, want: string): void {
  const name = want.trim();
  if (name === row.data.name) return;
  if (name === "" || names().includes(name)) {
    say(name === "" ? "a Track needs a name" : `there is a Track named ${name} already`);
    return;
  }
  // (the Track keeps its id: the engine, the scenes and the other screens know it by that; its chain publishes under the new name)
  showName(row, name);
  row.view.setChain({ ...row.view.chain(), track: name }, `renamed to ${name}`);
}

/** The Track is called `name` now (a rename here, an undo, another screen): its row shows it; the chain is set by the caller. */
function showName(row: Row, name: string): void {
  row.data.name = name;
  row.nameEl.textContent = name;
  row.el.dataset.strip = name;
}

/** What a strip says when it changed: its name list below it, the autosave, the status line. */
let propagating = false;

// --- the timer: the Faders move with time -----------------------------------------------------------------------------

/** The view of the first Clock module of the rack (the Tracks from the top, the modules from the left) that has one: its clock and transport, for the header. */
function firstClockView(list: readonly Row[]): ClockView | null {
  for (const r of list) {
    for (const m of r.view.chain().modules) {
      if (m.type !== "clock") continue;
      const v = engine.stageView(r.data.id, m.id) as ClockView | undefined;
      if (v !== undefined) return v;
    }
  }
  return null;
}
const clockStatus = (): ClockView | null => firstClockView(rows);

/** The modules that play the outputs of a module (a Sequence's Heads), across the Tracks, found by the engine's rule (`readersAcross`); kept while no Track changed. */
let readerCache: { chains: Chain[]; found: Map<string, (ProjectReader & { out: string })[]> } = { chains: [], found: new Map() };
function readersOfModule(r: Row, m: Module): (ProjectReader & { out: string })[] {
  const chains = rows.map((x) => x.view.chain());
  if (chains.length !== readerCache.chains.length || chains.some((c, i) => c !== readerCache.chains[i])) readerCache = { chains, found: new Map() };
  const track = rows.indexOf(r);
  const key = `${track}|${m.id}`;
  let list = readerCache.found.get(key);
  if (!list) {
    list = m.outputs.filter((o) => /^(tape|group) \d+$/.test(o)).flatMap((out) => readersAcross(chains, track, m.id, out).map((x) => ({ ...x, out })));
    readerCache.found.set(key, list);
  }
  return list;
}
/** A module that shows the modules that play its outputs: its state with where each of them plays now and its colour. */
function withReaders(r: Row, id: string, v: unknown): unknown {
  const m = r.view.chain().modules.find((x) => x.id === id);
  if (!m || !MODULE_VIEWS[m.type]?.showsReaders || typeof v !== "object" || v === null) return v;
  const readers = readersOfModule(r, m).flatMap((x) => {
    const row = rows[x.track];
    const rm = row?.view.chain().modules.find((y) => y.id === x.module);
    const playsAt = rm ? MODULE_VIEWS[rm.type]?.playsAt : undefined;
    const pos = playsAt ? playsAt(engine.stageView(row.data.id, x.module), x.slot) : null;
    return pos === null || pos === undefined || !rm ? [] : [{ out: x.out, pos, hue: rm.hue }];
  });
  return { ...v, readers };
}
/** One step of the timer for one Track: its Faders move, a CC row whose value was held back by the rate limit goes out, the displays follow. */
/** The displays of a Track after a step of the timer: what its modules are doing, its Faders, its probes, the knobs that are connected. */
function tickRow(r: Row): void {
  const name = r.data.id;
  const route = liveRouteOf(r.view.chain());
  // the display and the button of each Fader show where it is (its view)
  for (const m of r.view.chain().modules) if (m.type === "fader") { const fs = engine.stageView(name, m.id) as FaderState | undefined; if (fs) r.view.setLive(m.id, fs); }
  // the modules with a state over time show what they are working on (the notes the Quantizer holds)
  const show = (id: string): void => {
    const v = engine.stageView(name, id);
    if (v !== undefined) r.view.setActivity(id, withReaders(r, id, v));
  };
  if (route) for (const nd of route.nodes ?? []) show(nd.id);
  // what a module keeps changed (a Mix's bank: a press landed, a slot was loaded; the loops of a Turing, Sequence or Sequencer): the page remembers it, and the history of the banks
  // follows the engine (the autosave follows the same count below, with the Faders)
  if (engine.keptRev(name) !== (r.keptRev ?? 0)) {
    r.keptRev = engine.keptRev(name);
    if (!session.restoring) steps.rebase(["mixes"]);
  }
  // a `volumes` list wrote the faders of a Mix, or a memory slot was loaded: the page writes its values into the chain (no undo step, no redraw of the Track)
  writeMixValues(r);
  // the Faders moved: the page remembers where they are (the autosave waits until they rest)
  {
    // (and the controllers that came in: a new value is saved too)
    // (the levels as shown, and the engine's count of what the modules keep changing without an edit)
    const key = JSON.stringify([engine.keptRev(r.data.id), ...r.view.chain().modules.filter((m) => m.type === "fader").map((m) => { const fs = engine.stageView(r.data.id, m.id) as FaderState | undefined; return fs ? [fs.level, fs.target] : null; })]);
    if (key !== r.faderKey) {
      if (r.faderKey !== undefined) autosave();
      r.faderKey = key;
    }
  }
  // the out light: a Track that sent and whose messages this screen was not told (the engine in the server, its Monitor closed) lights by the count
  {
    const count = engine.sentCount(name);
    if ((r.out ??= new OutLight()).look(count)) r.view.ping("out", "on", `sent: ${count} messages`);
  }
  // the windows that show what an input gets
  r.view.updateProbes(() => engine.liveContext(name));
  // the connected knobs show what they are given now (a controller, the value of a Random)
  {
    const chain = r.view.chain();
    let next = chain;
    const sampled: { moduleId: string; knobId: string }[] = [];
    // the values are only worked out when a knob is connected (they are big: the values of every Turing tape)
    let ctx: ReturnType<EngineApi["liveContext"]> | null = null;
    const context = (): ReturnType<EngineApi["liveContext"]> => (ctx ??= engine.liveContext(name));
    chain.modules.forEach((m, mi) => {
      // the buttons with a cable show the option it makes
      for (const ch of m.choices ?? []) if (ch.connectable && ch.conn && typeof ch.conn !== "string") r.view.setChoiceLive(m.id, ch.id, liveChoice(chain, mi, ch.id, context()));
      for (const k of m.knobs) {
        const norm = k.conn !== "none" ? knobSource(chain, mi, k.id, context()) : undefined;
        const held = k.holdOnChange && k.conn !== "none" ? context().heldKnobs?.[`${m.id}.${k.id}`] : undefined;
        if (k.conn !== "none") r.view.setKnobInput(m.id, k.id, norm ?? null, held?.sample);
        // (a toggle button with a cable shows the toggle: the output, flipped by the events)
        if (k.conn !== "none" && k.button?.mode === "toggle") {
          const on = (engine.stageView(name, m.id) as KnobsView | undefined)?.toggles?.[k.id];
          if (on !== undefined) r.view.setKnobOn(m.id, k.id, on);
        }
        if (held) {
          // A snapshot based on an older manual setting must not overwrite a new edit.
          if (held.base === k.value && held.value !== k.value) {
            next = setKnob(next, m.id, k.id, held.value);
            sampled.push({ moduleId: m.id, knobId: k.id });
          }
        }
        // (a connected knob or field shows what it comes to by itself: .) A seed of 0 shows the seed that was drawn, so it can be read, and typed in to keep it: without a cable, and
        // with a cable whose source gives 0 (it said `random` before)
        if (k.id === "seed") {
          const drawn = (engine.stageView(name, m.id) as { seed?: number } | undefined)?.seed;
          const zero = k.conn === "none" ? k.value === 0 : Math.round(liveKnob(chain, mi, k.id, context())) === 0;
          r.view.setKnobText(m.id, k.id, zero && drawn !== undefined ? String(drawn) : null, true);
        }
      }
      // a Harmony that follows its control: the knobs and the root show what the control says now (not the values of the knobs, which only select what the editors show)
      if (m.type === "harmony") {
        const st = engine.stageView(name, m.id) as { input: { scale: number; rootPc: number; child: number; chord: number }; controlled: boolean } | undefined;
        const follow = (m.choices?.find((x) => x.id === "follow")?.value ?? 1) === 1;
        const live = !!st && st.controlled && follow;
        r.view.setKnobText(m.id, "scale", live ? String(st!.input.scale + 1) : null, true);
        r.view.setKnobText(m.id, "child", live ? String(st!.input.child) : null, true);
        r.view.setKnobText(m.id, "chord", live ? String(st!.input.chord + 1) : null, true);
        r.view.setKnobText(m.id, "root", live ? PC_NAMES[st!.input.rootPc] : null, true);
      }
    });
    if (sampled.length) {
      // (what the engine sampled is no step of the history: with the engine elsewhere the host is told so)
      engineWrite(() => {
        if (!r.view.showKnobs(next, sampled)) r.view.setChainQuiet(next);
      });
      autosave();
    }
  }
}

/**
 * A Mix took values in the engine — a reference `volumes` list wrote the fader of a voice, or a loaded memory slot landed its faders and pans on a sync event (the input `load`, a change of
 * `mem`, the `Sync` button): they are written into the chain without a redraw and without a step of the undo history (the list writes the control, it does not take it away; the
 * hand may ride it until the list changes again). The knob retains its cable and modulation.
 */
function writeMixValues(r: Row): void {
  let next = r.view.chain();
  let touched = false;
  for (const m of next.modules) {
    if (m.type !== "mix") continue;
    const st = engine.stageView(r.data.id, m.id) as MixViewState | undefined;
    if (!st || st.took.length === 0) continue;
    for (const w of st.took) {
      for (const [which, value] of [["level", w.level], ["pan", w.pan]] as const) {
        if (value === undefined) continue;
        const knob = `${which} ${w.voice + 1}`;
        const k = m.knobs.find((x) => x.id === knob);
        if (!k || Math.round(k.value) === value) continue;
        next = setKnob(next, m.id, knob, value);
        touched = true;
      }
    }
  }
  if (touched) {
    engineWrite(() => r.view.setChainQuiet(next));
    autosave();
  }
}

/** Values the engine wrote (a Mix landing, a sampled knob) put into the chain: silently, no step of the history. */
function engineWrite(fn: () => void): void {
  const was = scenesSilent;
  setSilent(true);
  try {
    fn();
  } finally {
    setSilent(was);
  }
}

/** One step of the timer: every Track is evaluated and the displays follow. */
function tickAll(now: number): void {
  syncChains();
  // the pushes that the Crossfaders hold first: the step of the timer plays with them
  drivePushes(now);
  engine.tick(now);
  applyMorphs(now);
  driveScenesModules();
  // the frames are looked at now and then too: a hand that moved a knob, a Track that was drawn again
  if (now - lastFramesAt > 150) {
    lastFramesAt = now;
    refreshSceneFrames();
  }
}

/** A steady timer: in a worker, because the timers of a background tab are throttled to one a second and those of a worker are not. */
function every(fn: () => void, ms: number): void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: "text/javascript" }));
    const w = new Worker(url);
    w.onmessage = () => fn();
  } catch {
    setInterval(fn, ms);
  }
}

function stripChanged(row: Row): void {
  // a MIDI in or MIDI out that was just added (or loaded) learns the ports that exist; this changes the chain once, and then it is in step
  const now = row.view.chain();
  const synced = syncDevices(now, inputNames(), outputNames());
  if (synced !== now) row.view.setChain(synced);
  row.data.chain = row.view.chain();
  // a Publish row that was renamed: what reads the old name in the other Tracks stays connected (it reads the new one)
  const names = publishedRows(row.data.chain);
  if (row.pubRows) {
    for (const [key, name] of names) {
      const old = row.pubRows.get(key);
      if (old === undefined || old === name) continue;
      // (a late twin keeps the old name: only the cables of the renamed row's kind follow)
      const [rowId, rowSlot] = key.split("/");
      const renamed = row.data.chain.modules.find((x) => x.id === rowId)?.inputs.find((x) => x.name === rowSlot);
      const twin = renamed ? twinOf(row.data.chain, old, { id: rowId, slot: rowSlot }, !!renamed.publishLate) : undefined;
      for (const r of rows) {
        if (r === row) continue;
        const c = r.view.chain();
        // (what `auto` read: the Track as it was, still knowing the old name — published above it for a Track below, a late name for a Track above)
        const later = c.laterPublished;
        const below = rows.indexOf(r) > rows.indexOf(row);
        const before = below
          ? { ...c, published: c.published.includes(old) || !c.published.includes(name) ? c.published : [...c.published, old] }
          : { ...c, ...(later && !Object.hasOwn(later, old) && Object.hasOwn(later, name) ? { laterPublished: { ...later, [old]: later[name] } } : {}) };
        const next = renameBusRefs(c, old, name, before, twin);
        if (next !== c) r.view.setChain(next);
      }
    }
  }
  row.pubRows = names;
  // what the strip does with live MIDI is the tooltip of its name column (the row has room for the modules only)
  row.col.title = row.view.routeText();
  // a Track whose chain cannot be a live route says so once, and why (nothing in it moves until that is fixed)
  const why = liveRouteProblem(row.data.chain);
  if (why !== row.noRoute) {
    row.noRoute = why;
    if (why) say(`${row.data.name}: no live route, ${why}`);
  }
  // a CC row sends its value when its source changes: a knob that was turned, a chain that was edited, no message needed
  syncChains(row, true);
  if (!propagating) syncPublished();
  pruneScenes();
  markChanged();
  renderStatus();
}

/** Supply forward bus names and the metadata for explicit late cables from lower tracks. */
function syncPublished(): void {
  propagating = true;
  try {
    const hues = new Map<string, number>();
    // (from the bottom up: a name two Tracks publish has the colour of the upper one)
    for (const r of [...rows].reverse()) {
      for (const module of r.view.chain().modules) {
        if (module.type !== "publish") continue;
        for (const slot of module.inputs) hues.set(slot.publishAs ?? slot.name, module.hue);
      }
    }
    const ds = derivedOf(rows.map((r) => r.view.chain()));
    rows.forEach((r, i) => r.view.setPublished(ds[i].published, ds[i].publishedTypes, ds[i].laterPublished, hues, ds[i].publishedLate ?? []));
  } finally {
    propagating = false;
  }
}

/** The device lists and the published names after ports or strips changed. */
function syncAll(): void {
  for (const r of rows) {
    const c = r.view.chain();
    const next = syncDevices(c, inputNames(), outputNames());
    if (next !== c) r.view.setChain(next);
  }
  syncPublished();
}

// --- commands ---------------------------------------------------------------------------------------------

function say(text: string): void {
  message = text;
  messageSticky = false;
  renderStatus();
}

/** A message that stays on the status line until another one replaces it. */
function saySticky(text: string): void {
  message = text;
  messageSticky = true;
  renderStatus();
}

/** This page goes away: the notes of an engine that goes with it end (the note-offs of the pitches they began with; an engine in the server is left alone: EngineProxy.pageGoes). */
function pageGoes(): void {
  if (screenId) keepScreenId(sessionStore(), screenId);
  remoteMidi?.release();
  syncChains();
  if (engine instanceof EngineProxy) engine.pageGoes();
  else engine.releaseNotes();
}

/** The panic button: the notes end, and all notes off and all sound off go to every MIDI out. */
function panic(): void {
  // the keys held by hand first (a note a lost finger held would sound again: its key is still down)
  letGoAll();
  syncChains();
  engine.panic();
  say("panic: all notes released");
}

function knobModeToggle(): void {
  setSetting("knobMode", settings().knobMode === "rotary" ? "vertical" : "rotary");
  say(`knobs: ${settings().knobMode === "rotary" ? "rotary (drag around the dial)" : "vertical (drag up and down)"}`);
}

/**
 * Buttons on keys: a plain key (no Ctrl, Alt or Meta) presses every button that has it, in every Track, and its release lets them go; a held key's repeats do nothing. Not while an
 * entry field has the focus; a module under the mouse that uses the key itself (a Progress, a Turing lane) takes it first (its handler stops the event). The buttons a key pressed are let go
 * by the same physical key (a Shift let go in between does not change which), and all of them when the page loses the focus.
 */
function watchHotkeys(): void {
  const down = new Map<string, { row: Row; moduleId: string; knobId: string }[]>();
  const release = (code: string): void => {
    for (const b of down.get(code) ?? []) if (rows.includes(b.row)) b.row.view.pressButton(b.moduleId, b.knobId, false);
    down.delete(code);
  };
  document.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const target = ev.target as HTMLElement | null;
    if (target?.closest?.("input, textarea, select")) return;
    const key = hotkeyOf(ev.key);
    if (key === null) return;
    const hit = rows.flatMap((row) => hotkeyButtons(row.view.chain(), key).map((b) => ({ row, ...b })));
    if (hit.length === 0) return;
    ev.preventDefault();
    if (ev.repeat || down.has(ev.code)) return;
    down.set(ev.code, hit);
    for (const b of hit) b.row.view.pressButton(b.moduleId, b.knobId, true);
  });
  document.addEventListener("keyup", (ev) => release(ev.code));
  window.addEventListener("blur", () => { for (const code of [...down.keys()]) release(code); });
}

function registerCommands(): void {
  const cmd = (id: string, label: string, keys: string[], run: () => void) => commands.register({ id, label, keys, context: "global", run });
  cmd("transport.panic", "panic", ["Ctrl+."], panic);
  // the zoom of the strips area back to 1:1: `ZOOM_ROWS` (3) full Track rows fill the area (as the browser's own Ctrl+0 does for its zoom)
  cmd("view.zoomreset", `zoom 1:1 (${ZOOM_ROWS} Track rows)`, ["Ctrl+0"], () => {
    zoomOneToOne();
    say(`zoom 1:1: ${ZOOM_ROWS} Track rows`);
  });
  // one Track row fewer (zoom in) or more (zoom out) in view; the number-pad keys and the keys with Shift (+ is Shift and = on many keyboards) count too
  cmd("view.zoomin", "zoom in (one Track row fewer)", ["Ctrl++", "Ctrl+=", "Ctrl+Shift++", "Ctrl+Shift+="], () => zoomRows(-1));
  cmd("view.zoomout", "zoom out (one Track row more)", ["Ctrl+-", "Ctrl+Shift+_", "Ctrl+Shift+-"], () => zoomRows(1));
  cmd("view.trackup", "scroll up by one Track", ["PageUp"], () => scrollTrack(-1));
  cmd("view.trackdown", "scroll down by one Track", ["PageDown"], () => scrollTrack(1));
  cmd("view.trackstart", "the start of the Track under the mouse", ["Home"], () => scrollTrackEdge(false));
  cmd("view.trackend", "the end of the Track under the mouse", ["End"], () => scrollTrackEdge(true));
  cmd("project.new", "new project", ["Ctrl+Alt+n"], newProjectAsk);
  cmd("project.open", "open a project", ["Ctrl+o"], () => void openProject());
  // (Save works in an entry field too: otherwise the browser takes Ctrl+S and saves the page)
  commands.register({ id: "project.save", label: "save the project", keys: ["Ctrl+s"], context: "global", inFields: true, run: () => void saveProject(false) });
  commands.register({ id: "project.saveas", label: "save the project as…", keys: ["Ctrl+Shift+S"], context: "global", inFields: true, run: () => void saveProject(true) });
  cmd("edit.undo", "undo", ["Ctrl+z"], () => stepHistory("undo"));
  cmd("edit.redo", "redo", ["Ctrl+Shift+Z", "Ctrl+y"], () => stepHistory("redo"));
  // modules of a strip: select, copy, cut and paste (the clipboard is one for the whole page: a copy in one Track is pasted in another)
  const target = (): Row | null => (activeRow && rows.includes(activeRow) ? activeRow : rows[0] ?? null);
  commands.register({ id: "modules.copy", label: "copy the selected modules", keys: ["Ctrl+c"], context: "global", run: () => void target()?.view.copySelection() });
  commands.register({ id: "modules.cut", label: "cut the selected modules", keys: ["Ctrl+x"], context: "global", run: () => void target()?.view.cutSelection() });
  commands.register({ id: "modules.paste", label: "paste the modules", keys: ["Ctrl+v"], context: "global", run: () => void target()?.view.pasteClipboard() });
  commands.register({ id: "modules.selectall", label: "select all modules of the Track", keys: ["Ctrl+a"], context: "global", run: () => target()?.view.selectAll() });
  // Escape ends connect mode first; when no Track is in it, it unselects the modules
  commands.register({
    id: "modules.unselect",
    label: "end connect mode, or unselect the modules",
    keys: ["Escape"],
    context: "global",
    enabled: () => rows.some((r) => r.view.isConnecting() || r.view.hasSelection()),
    run: () => {
      if (rows.some((r) => r.view.isConnecting())) for (const r of rows) r.view.endConnect();
      else for (const r of rows) r.view.clearSelection();
    },
  });
  cmd("rack.add", "add a Track", ["Alt+t"], () => addStrip(newStrip(freeStripName(snapshot().strips), freeHue(snapshot().strips)), rows.length));
}

// --- menus ----------------------------------------------------------------------------------------------------

/**
 * An item of a menu of the page (the Track, the Project, the Application), drawn as the menus of the strips are: the label and what it stands at (`value`),
 * a field to type a name in (`input`), a field to pick an option from (`options`), a submenu that opens in place with a way back (`children`), a line (`sep`), a row of colours (`swatches`).
 */
interface MenuItem {
  label: string;
  /** the item's place in the order of every menu (src/ui/menuorder.ts): its label without the part that changes; a string literal */
  key: string;
  /** one of several items of the same key that keep their order (a run: the voices, a choice's options, lists made from data) */
  series?: boolean;
  run(): void;
  sep?: boolean;
  enabled?: boolean;
  /** a row of colour swatches instead of a button */
  swatches?: { current: number | undefined; pick(hue: number): void };
  value?: string;
  children?: MenuItem[];
  input?: { value: string; hint: string; max?: number; commit(text: string): string | null };
  options?: { labels: string[]; current: number; pick(k: number): void };
  /** the way up to the next wider menu: always with a line above it */
  chain?: boolean;
  /** the tooltip of the item */
  title?: string;
}

let openMenuEl: HTMLElement | null = null;
/** What was typed into a field of the open menu and not taken with Enter yet. */
let menuDrafts: { text: string; commit(text: string): string | null }[] = [];

/** Close the menu of the page. What was typed into its fields and not taken yet is taken now (an item was used, a press elsewhere, a submenu), unless `drop` (Escape). */
function closeMenu(drop = false): void {
  const pending = menuDrafts;
  menuDrafts = [];
  openMenuEl?.remove();
  openMenuEl = null;
  if (!drop) for (const d of pending) d.commit(d.text);
}

/** Open a menu of the page at a place (an element: under it), with a title; a submenu opens in place of it (the same place) and has a way back. */
function openMenu(at: HTMLElement | { x: number; y: number }, items: MenuItem[], title = "", back?: { items: MenuItem[]; title: string }): void {
  closeMenu();
  const point = "x" in at ? at : { x: at.getBoundingClientRect().left, y: at.getBoundingClientRect().bottom + 4 };
  const run = (it: MenuItem): void => {
    if (it.children) {
      openMenu(point, it.children, it.label, { items, title });
      return;
    }
    closeMenu();
    it.run();
  };
  // (the fields of one menu begin in one line)
  const labelW = fieldLabelWidth(items.filter((x) => x.input).map((x) => x.label));
  const row = (it: MenuItem): HTMLElement => {
    if (it.sep) return h("div", { class: "psep" });
    if (it.swatches) return h("div", { class: "swatches", title: "the colour" }, ...STRIP_HUES.map((hue) =>
      h("button", { class: `swatch${it.swatches!.current === hue ? " on" : ""}`, style: `--sh:${hue}`, title: `colour ${hue}`, on: { click: () => { closeMenu(); it.swatches!.pick(hue); } } })));
    if (it.input) {
      const inp = it.input;
      const field = h("input", { class: "pinput", attrs: { type: "text", value: inp.value, spellcheck: "false", autocomplete: "off", ...(inp.max ? { maxlength: String(inp.max) } : {}) }, title: inp.hint }) as HTMLInputElement;
      const why = h("div", { class: "pinput-why" });
      const draft = { text: inp.value, commit: inp.commit };
      field.addEventListener("input", () => {
        draft.text = field.value;
        menuDrafts = menuDrafts.filter((d) => d !== draft);
        if (field.value !== inp.value) menuDrafts.push(draft);
      });
      field.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") {
          menuDrafts = menuDrafts.filter((d) => d !== draft);
          const wrong = inp.commit(field.value);
          if (wrong) {
            why.textContent = wrong;
            field.classList.add("bad");
            field.select();
          } else closeMenu();
        } else if (ev.key === "Escape") closeMenu(true);
      });
      return h("div", { class: "pinput-row" }, h("label", { class: "pinput-label" }, h("span", { text: it.label, style: `min-width:${labelW}` }), field), why);
    }
    if (it.options) {
      const o = it.options;
      const sel = h("select", { class: "pselect", title: it.label }) as HTMLSelectElement;
      o.labels.forEach((name, k) => sel.append(h("option", { text: name, attrs: { value: String(k), ...(k === o.current ? { selected: "" } : {}) } })));
      sel.addEventListener("change", () => {
        closeMenu();
        o.pick(Number(sel.value));
      });
      sel.addEventListener("keydown", (ev) => ev.stopPropagation());
      return h("label", { class: "pitem prow pchoice" }, h("span", { class: "plabel", text: it.label }), sel);
    }
    return h("button", { class: "pitem prow", attrs: { ...(it.enabled === false ? { disabled: "" } : {}), ...(it.title ? { title: it.title } : {}) }, on: { click: () => run(it) } },
      h("span", { class: "plabel", text: it.label }), menuValueEl(it.children ? "▸" : it.value ?? ""));
  };
  const head = title || back ? h("div", { class: "ptitle closable" }, h("span", { text: title }), h("button", { class: "pclose", text: "✕", title: "close the menu", on: { click: () => closeMenu() } })) : null;
  const backRow = back ? h("button", { class: "pitem prow", on: { click: () => openMenu(point, back.items, back.title) } }, h("span", { class: "plabel", text: "◂ back" }), h("span", { class: "pvalue" })) : null;
  // (Help: a Track's menu opens Tracks, the others (the Project, the + under the Tracks) Undo, snapshot and files: user docs)
  const help: MenuItem = { label: "Help", key: "Help", run: () => { closeMenu(); window.open(helpUrl(title?.startsWith("Track:") ? { track: true } : { project: true }), "_blank", "noopener"); } };
  const menu = h("div", { class: "rackmenu", attrs: { role: "menu" } }, ...(head ? [head] : []), ...(backRow ? [backRow] : []), ...orderMenu(items.some((x) => x.key === "Help") ? items : [...items, help], { label: "", key: "---", run: () => {}, sep: true }).map(row));
  menu.style.left = `${Math.max(4, Math.min(point.x, window.innerWidth - 250))}px`;
  menu.style.top = `${Math.max(4, point.y)}px`;
  menu.style.maxHeight = `${window.innerHeight - 8}px`;
  menu.style.overflowY = "auto";
  menu.addEventListener("keydown", (ev) => {
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (ev.key === "Escape") closeMenu(true);
    else if (ev.key === "ArrowDown") buttons[(at + 1) % buttons.length]?.focus();
    else if (ev.key === "ArrowUp") buttons[(at - 1 + buttons.length) % buttons.length]?.focus();
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  });
  document.body.append(menu);
  // the whole menu is on the screen: to the left of the place when there is no room to its right; it moves up when it would run out at the bottom (and scrolls when it is taller than the window)
  if (point.x + menu.offsetWidth + 4 > window.innerWidth) menu.style.left = `${Math.max(4, point.x - menu.offsetWidth)}px`;
  menu.style.top = `${Math.max(4, Math.min(point.y, window.innerHeight - menu.offsetHeight - 4))}px`;
  openMenuEl = menu;
  menu.querySelector<HTMLElement>("input.pinput, button.pitem:not(:disabled)")?.focus();
}

document.addEventListener("pointerdown", (ev) => {
  if (openMenuEl && !(ev.target as Element | null)?.closest(".rackmenu")) closeMenu();
}, true);

/** Items of a strip's menu as items of a menu of the page. */
const fromStrip = (items: PopupItem[]): MenuItem[] => items.map((it) => ({
  label: it.label, key: it.key,
  ...(it.series ? { series: true } : {}),
  run: it.run,
  ...(it.sep ? { sep: true } : {}),
  ...(it.enabled === false ? { enabled: false } : {}),
  ...(it.value !== undefined ? { value: it.value } : {}),
  ...(it.children ? { children: fromStrip(it.children) } : {}),
}));

/**
 * The menu of a Track: one menu, from the name column and from the empty strip. Its name (typed in the menu), its colour, how it is shown and where it is; what the strip offers
 * (paste, add a module, the selection); its files; remove; and at the end the menu of the Project.
 */
function trackItems(row: Row): MenuItem[] {
  const i = rows.indexOf(row);
  return [
    { label: "name", key: "name", run: () => undefined, input: { value: row.data.name, hint: "the name of the Track (unique in the project); Enter takes it", commit: (text) => {
      const name = text.trim();
      if (name === row.data.name) return null;
      if (name === "") return "a Track needs a name";
      if (names().includes(name)) return `there is a Track named ${name} already`;
      renameStrip(row, name);
      return null;
    } } },
    { label: "colour", key: "colour", run: () => {}, swatches: { current: row.data.color, pick: (hue) => colourEdit(() => setColor(row, hue)) } },
    ...fromStrip(row.view.trackItems()),
    { label: "Export this Track…", key: "Export this Track…", run: () => void exportTrack(row) },
    { label: "Import into this Track…", key: "Import into this Track…", run: () => void importModulesAt(row, row.view.chain().modules.length) },
    { label: "Import replacing this Track…", key: "Import replacing this Track…", run: () => void importIntoTrack(row) },
    { label: "Import as a new Track…", key: "Import as a new Track…", run: () => void importAsNewTrack() },
    { label: "Example strip: keys into a scale", key: "Example strip: keys into a scale", run: () => row.view.setChain(exampleChain(row.data.name), "example strip: keys into a scale") },
    { label: row.data.collapsed ? "Expand this Track" : "Collapse this Track", key: "collapse this Track", run: () => setTrackCollapsed(row, !row.data.collapsed) },
    { label: rows.every((r) => r.data.collapsed) ? "Expand all Tracks" : "Collapse all Tracks", key: "collapse all Tracks", run: () => { const to = !rows.every((r) => r.data.collapsed); for (const r of rows) setTrackCollapsed(r, to); } },
    { label: "Move up", key: "Move up", enabled: i > 0, run: () => moveStrip(row, -1) },
    { label: "Move down", key: "Move down", enabled: i < rows.length - 1, run: () => moveStrip(row, 1) },
    { label: "Duplicate", key: "Duplicate", run: () => duplicateStrip(row) },
    { label: "Remove this Track", key: "Remove this Track", run: () => removeStrip(row) },
    // the next two scopes: the Project and the Application
    { label: `Project: ${project.name}`, key: "project", run: () => undefined, chain: true, children: projectItems() },
    { label: "Application", key: "application", run: () => undefined, chain: true, children: applicationItems() },
  ];
}

function openStripMenu(row: Row, x: number, y: number): void {
  openMenu({ x, y }, trackItems(row), `Track: ${row.data.name}`);
}

/** Whether this page was loaded by a reload (the demo notice is shown when the page is opened, not on a reload). */
function reloaded(): boolean {
  const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  return nav?.type === "reload";
}

/** The notice of the demo (the website's copy, src/web/edition.ts): what it is for, and that an install plays steadily. OK or a click beside it closes it. */
function showDemoNotice(): void {
  document.querySelector(".demonotice")?.remove();
  const close = (): void => veil.remove();
  const box = h("div", { class: "demobox", attrs: { role: "dialog", "aria-label": `${APP_NAME} demo` } },
    h("h2", { text: `This is the demo of ${APP_NAME}` }),
    h("p", { text: `You can try everything here without installing ${APP_NAME}. It is not meant for playing live: the engine runs in this browser page, so the MIDI it sends can stutter while you scroll, zoom or switch to another app.` }),
    h("p", {}, `For steady timing, install ${APP_NAME} and run it as a server: see `, h("a", { text: "Running " + APP_NAME, attrs: { href: "docs/start/running.html", target: "_blank", rel: "noopener" } }), " in the docs."),
    h("div", { class: "demook" }, h("button", { text: "OK", on: { click: close } })));
  const veil = h("div", { class: "demonotice", on: { click: (ev: Event) => { if (ev.target === veil) close(); } } }, box);
  document.body.append(veil);
}

/** The name of the Projects folder the file dialogs start in (null: none given yet); read once at the start. */
let projectsFolder: string | null = null;
void projectsFolderName().then((n) => {
  projectsFolder = n;
});
// the templates of this screen, read at the start when the folder may be used without asking
void templates.warm();

/** Ask for the Projects folder: the dialogs then start in it (projects), in Tracks (Tracks) and in Presets/<module> (presets). */
async function setProjectsFolder(): Promise<void> {
  if (!hasFolderPicker()) {
    say("this browser cannot choose a folder; Save opens the share sheet");
    return;
  }
  const n = await chooseProjectsFolder();
  if (n === null) return;
  projectsFolder = n;
  say(`the file dialogs start in the folder ${n} (Tracks, Presets/<module>)`);
}

/** The menu of the Project: new, open, save, save as (their keys as values), and at the end the menu of the Application. */
function projectItems(): MenuItem[] {
  return [
    { label: "New", key: "New", value: "Ctrl+Alt+N", run: newProjectAsk },
    { label: "Open…", key: "Open…", value: "Ctrl+O", run: () => void openProject() },
    { label: "Save", key: "Save", value: "Ctrl+S", run: () => void saveProject(false) },
    { label: "Save as…", key: "Save as…", value: "Ctrl+Shift+S", run: () => void saveProject(true) },
    ...(serverMode ? [{ label: "Remote devices", key: "Remote devices", value: `${remoteList().length}`, run: () => undefined, children: remoteItems() }] : []),
    { label: "Application", key: "application", run: () => undefined, chain: true, children: applicationItems() },
  ];
}

/**
 * The menu of the Application: what holds for every project, on this computer: how a knob is turned, the monitor, the MIDI ports, the folder the file dialogs start in. The top of the
 * chain of menus: it has no wider one.
 */
async function connectMidiPorts(): Promise<void> {
  const permission = await io.connect();
  const error = permission ?? await io.enableSysEx?.();
  if (error) say(error);
  renderHeader();
}

// --- remote devices: with the engine in the server, this screen's local MIDI in and out play the project's
// remote devices. What the screen connects is kept in its browser; the project keeps the names.

/** the engine is the server's (remote devices exist only there) */
let serverMode = false;
const localMidi = new WebLocalMidi();
let remoteMidi: RemoteMidi | null = null;
let remotePings: ReturnType<typeof setInterval> | null = null;

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** the remote devices of this screen, once the link to the server is made */
function startRemotes(proxy: EngineProxy): void {
  remoteMidi = new RemoteMidi({ send: (m) => proxy.remoteSend(m), now: () => performance.now(), screen: screenId, storage: localStore(), midi: localMidi });
  // (a screen that connected devices before asks the browser for MIDI at once; else only when the menu of the remote devices opens)
  if (Object.keys(remoteMidi.connections()).length > 0) void localMidi.start();
  remotePings ??= setInterval(() => remoteMidi?.ping(), 5000);
}

const remoteList = (): string[] => project.settings.remotes ?? [];
/** the ports of the server itself (what it lists, without the remote devices) */
const serverPorts = (): string[] => [...inputNames(), ...outputNames()].filter((n) => !remoteList().includes(n));

/** a change of the whole project made on this screen (the remote devices): shown, then sent as one edit (one step of the history) */
function editProjectCore(next: ProjectCore): void {
  const units = diffProject(projectCore(), next);
  if (units.length === 0) return;
  applyRemoteUnits(units);
  markChanged();
}

/** the device menu's item that makes a remote device and selects it for the module `moduleId` of `row` */
function remoteDeviceItem(row: Row, moduleId: string): PopupItem | null {
  if (!serverMode) return null;
  const problem = (text: string): string | null => remoteNameProblem(text, serverPorts(), remoteList());
  return {
    label: "New remote device", key: "New remote device", enabled: true, run: () => undefined,
    input: { value: "", hint: "a name", max: 40, validate: (t) => (t.trim() === "" ? null : problem(t)), commit: (text) => {
      const why = problem(text);
      if (why) return why;
      if (offline()) return "not connected";
      const name = text.trim();
      const core = addRemote(projectCore(), name);
      editProjectCore({ ...core, tracks: core.tracks.map((t) => (t.id !== row.data.id ? t : { ...t, chain: { ...t.chain, modules: t.chain.modules.map((m) => (m.id === moduleId ? { ...m, device: name } : m)) } })) });
      say(`remote device ${name}: connect a device to it on the screens that play it (Project ▸ Remote devices)`);
      return null;
    } },
  };
}

/** Project ▸ Remote devices: for each remote device of the project, what this screen connects to it */
function remoteItems(): MenuItem[] {
  if (!remoteMidi) return [];
  const r = remoteMidi;
  // (the browser is asked for MIDI on a click: Chrome asks the user once)
  if (!localMidi.started) return [{ label: "Use this screen's MIDI", key: "Use this screen's MIDI", run: () => void localMidi.start().then((why) => say(why ?? `MIDI of this screen: ${localMidi.inputs().length} in · ${localMidi.outputs().length} out (Project ▸ Remote devices)`)) }];
  const conns = r.connections();
  return remoteList().map((name): MenuItem => {
    const c = conns[name] ?? { latency: DEFAULT_LATENCY };
    const ins = localMidi.inputs();
    const outs = localMidi.outputs();
    return {
      label: name, key: "remote device", series: true, value: [c.input ? `in ${c.input}` : "", c.output ? `out ${c.output}` : ""].filter(Boolean).join(" · ") || "not connected here", run: () => undefined,
      children: [
        { label: "in", key: "in", run: () => undefined, options: { labels: ["none", ...ins], current: c.input ? ins.indexOf(c.input) + 1 : 0, pick: (k) => r.connect(name, { input: k === 0 ? null : ins[k - 1] }) } },
        { label: "out", key: "out", run: () => undefined, options: { labels: ["none", ...outs], current: c.output ? outs.indexOf(c.output) + 1 : 0, pick: (k) => r.connect(name, { output: k === 0 ? null : outs[k - 1] }) } },
        { label: "latency", key: "latency", value: `${c.latency} ms`, run: () => undefined, input: { value: String(c.latency), hint: "ms", max: 4, commit: (text) => {
          const ms = Number(text);
          if (!Number.isFinite(ms) || ms < 0 || ms > 1000) return "0 to 1000 ms";
          r.connect(name, { latency: ms });
          return null;
        } } },
        { label: "name", key: "name", run: () => undefined, input: { value: name, hint: "a name", max: 40, commit: (text) => {
          if (text.trim() === name) return null;
          const why = remoteNameProblem(text, serverPorts(), remoteList().filter((x) => x !== name));
          if (why) return why;
          if (offline()) return "not connected";
          editProjectCore(renameRemote(projectCore(), name, text));
          r.renamed(name, text.trim());
          return null;
        } } },
        { label: "Remove this remote device", key: "Remove this remote device", run: () => {
          if (offline()) return;
          editProjectCore(removeRemote(projectCore(), name));
          r.renamed(name, null);
        } },
      ],
    };
  });
}

function applicationItems(): MenuItem[] {
  return [
    { label: "knobs turn", key: "knobs turn", run: () => undefined, options: { labels: ["up and down", "around the dial"], current: settings().knobMode === "rotary" ? 1 : 0, pick: (k) => { if ((k === 1) !== (settings().knobMode === "rotary")) knobModeToggle(); renderHeader(); } } },
    { label: "MIDI monitor", key: "MIDI monitor", value: monitorView.isOpen() ? "on" : "off", run: () => { toggleMonitor(); renderHeader(); } },
    { label: "MIDI ports", key: "MIDI ports", value: io.connected ? `${inputNames().length} in · ${outputNames().length} out` : "not connected", run: () => void connectMidiPorts() },
    { label: "Projects folder…", key: "Projects folder…", value: projectsFolder ?? "not set", run: () => void setProjectsFolder() },
  ];
}

function openProjectMenu(at: HTMLElement | { x: number; y: number }): void {
  openMenu(at, projectItems(), `Project: ${project.name}`);
}

// --- scenes and the Crossfader modules -----------------------------------------------------------------------

const scenes = (): Scenes => project.scenes ?? newScenes();

/** The widget that a key names: its Track, module and knob, choice or gate button (a push), or null when it is gone. */
function widgetOf(ref: WidgetRef): { row: Row; module: Module; knob?: Knob; choice?: Choice; push?: InSlot } | null {
  const row = rows.find((r) => r.data.id === ref.track);
  const module = row?.view.chain().modules.find((m) => m.id === ref.moduleId);
  if (!row || !module) return null;
  if (ref.kind === "push") {
    const push = module.inputs.find((s) => s.name === ref.id && s.button && s.type === "gate");
    return push ? { row, module, push } : null;
  }
  if (ref.kind === "knob") {
    const knob = module.knobs.find((k) => k.id === ref.id);
    return knob ? { row, module, knob } : null;
  }
  const choice = module.choices?.find((c) => c.id === ref.id);
  return choice ? { row, module, choice } : null;
}

/** How the table of scenes names a widget: Track › module › knob. */
function sceneLabel(key: string): string | null {
  const ref = parseKey(key);
  const w = ref && widgetOf(ref);
  return ref && w ? `${w.row.data.name} › ${w.module.title} › ${w.knob?.label ?? w.choice?.label ?? (w.push ? `${ref.id} (push: 1 on, 0 off)` : ref.id)}` : null;
}

const showValue = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));

/** What the morph depends on besides the Crossfaders themselves: it counts up when the scenes change, so the morph is made again. */
let scenesRev = 0;
/** The user changed the scenes: a step of the undo history. */
function editScenes(next: Scenes): void {
  if (next === scenes()) return;
  project = { ...project, scenes: next };
  scenesRev++;
  markChanged();
  refreshScenes();
}

/** Take the values of widgets that are gone out of the scenes (a Track or a module that was removed). */
let buildingRows = false;
function pruneScenes(): void {
  const s = project.scenes;
  if (!s || s.scenes.length === 0 || buildingRows) return;
  const next = prune(s, (ref) => widgetOf(ref) !== null);
  if (next !== s) {
    project = { ...project, scenes: next };
    refreshScenes();
  }
}

/** What the menu of a knob or choice offers under `scenes`. */
function sceneItems(row: Row, moduleId: string, kind: WidgetKind, id: string, current: number): { label: string; value?: string; run(): void; key: string; series?: boolean }[] {
  const key = widgetKey(row.data.id, moduleId, kind, id);
  const s = scenes();
  // a push: on or off in a scene; it has no value of its own to store or to sync
  if (kind === "push") {
    const items: { label: string; enabled?: boolean; value?: string; run(): void; key: string; series?: boolean }[] = s.scenes.map((sc, i) => {
      const on = sc.values[key] !== undefined && sc.values[key] >= 0.5;
      return { label: `pushed in ${sc.name}`, key: "pushed in scene", series: true, value: on ? "on" : "off", run: () => editScenes(on ? removeValue(scenes(), i, key) : storeValue(scenes(), i, key, 1)) };
    });
    items.push({ label: "new scene with it pushed", key: "new scene with it pushed", run: () => {
      const made = addScene(scenes());
      if (made === scenes()) return;
      editScenes(storeValue(made, made.scenes.length - 1, key, 1));
    } });
    return items;
  }
  const cross = crossValueFor(key);
  const target = widgetOf({ track: row.data.id, moduleId, kind, id });
  const synced = cross && target ? (target.knob ? knobValueFor(target.knob, cross.value.value) : Math.round(cross.value.value)) : 0;
  const items: { label: string; enabled?: boolean; value?: string; run(): void; key: string; series?: boolean }[] = [];
  items.push({
    label: cross ? `sync to Cross (${showValue(synced)})` : "sync to Cross", key: "sync to Cross",
    enabled: !!cross,
    run: () => syncToCross(key),
  });
  items.push(...s.scenes.map((sc, i) => ({
    label: `store ${showValue(current)} in ${sc.name}${key in sc.values ? ` (now ${showValue(sc.values[key])})` : ""}`, key: "store in scene", series: true,
    run: () => editScenes(storeValue(scenes(), i, key, current)),
  })));
  for (const i of scenesOf(s, key)) items.push({ label: `remove from ${s.scenes[i].name}`, key: "remove from scene", series: true, run: () => editScenes(removeValue(scenes(), i, key)) });
  // a knob: how a Crossfader takes it on the half of each scene it is in (fade, or switch: hold the scene's value up to the middle)
  const def = kind === "knob" ? kindMorph(key) : null;
  if (def !== null) for (const i of scenesOf(s, key)) {
    const on = sceneMode(s, i, key, def) === "switch";
    items.push({ label: `in ${s.scenes[i].name}`, key: "in scene", series: true, value: on ? "switch" : "fade", run: () => setMorphIn(key, i, on ? "fade" : "switch") });
  }
  items.push({ label: "new scene with this value", key: "new scene with this value", run: () => {
    const made = addScene(scenes());
    if (made === scenes()) return;
    editScenes(storeValue(made, made.scenes.length - 1, key, current));
  } });
  return items;
}

/** The default of a knob's kind in a crossfade: a seed, a channel, a scale number switch; null: not a knob. */
function kindMorph(key: string): "fade" | "switch" | null {
  const ref = parseKey(key);
  const w = ref && ref.kind === "knob" ? widgetOf(ref) : null;
  return w?.knob ? morphOf(w.knob) : null;
}
const switchedKnob = (key: string): boolean => kindMorph(key) === "switch";

/** Set how a Crossfader takes a knob on the half of scene `i` (an edit of the scenes: a step of the undo history). */
function setMorphIn(key: string, i: number, mode: "fade" | "switch"): void {
  const def = kindMorph(key);
  if (def === null) return;
  editScenes(setSceneMode(scenes(), i, key, mode, def));
}

/** The value a knob can have: inside its range, a whole number unless its range is small. */
const knobValueFor = (k: Knob, v: number): number => Math.max(k.min, Math.min(k.max, k.max - k.min <= 2 ? Math.round(v * 1000) / 1000 : Math.round(v)));

/** Write values into the knobs and choices they belong to (one new chain for each Track that changes). `silent`: what a cable made, no step of the undo history. */
let scenesSilent = false;
/** Cables and morphs write silently (no step of the history); with the engine's host keeping the history it is told first, so what changed before is its own edit. */
function setSilent(on: boolean): void {
  scenesSilent = on;
  framed?.stepMode(!on);
}
function writeWidgets(list: { key: string; kind: WidgetKind; value: number }[], silent: boolean, inPlace = false): boolean {
  const byRow = new Map<Row, { c: Chain; knobs: { moduleId: string; knobId: string }[]; choices: boolean }>();
  for (const w of list) {
    const ref = parseKey(w.key);
    const at = ref && widgetOf(ref);
    if (!ref || !at) continue;
    const e = byRow.get(at.row) ?? { c: at.row.view.chain(), knobs: [], choices: false };
    // (a value that is what the widget has changes nothing: a morph writes every widget it reaches, most of them stand still)
    if (w.kind === "knob" && at.knob) {
      const v = knobValueFor(at.knob, w.value);
      if (v === at.knob.value) continue;
      e.c = setKnob(e.c, ref.moduleId, ref.id, v);
      e.knobs.push({ moduleId: ref.moduleId, knobId: ref.id });
    } else if (w.kind === "choice" && at.choice) {
      const v = Math.round(w.value);
      if (v === at.choice.value) continue;
      e.c = setChoice(e.c, ref.moduleId, ref.id, v);
      e.choices = true;
    } else continue;
    byRow.set(at.row, e);
  }
  let any = false;
  setSilent(silent);
  try {
    for (const [row, { c, knobs, choices }] of byRow) {
      if (c === row.view.chain()) continue;
      any = true;
      // a drag in the Scenes module of this Track is going on: the chain changes, the Track is not drawn (see `liveEditTrack`)
      if (liveEditTrack !== null && row.data.id === liveEditTrack) row.view.setChainQuiet(c);
      // a morph that only moves knobs: drawn in place, the Track is drawn once when the Crossfader rests (`settleMorphs`)
      else if (inPlace && !choices && row.view.showKnobs(c, knobs)) settleLater(row, silent);
      else row.view.setChain(c);
    }
  } finally {
    setSilent(false);
  }
  return any;
}

/**
 * The Tracks whose knobs a morph moved in place: when the Crossfaders rest for a moment they are drawn once and what was morphed becomes part of the project (saved; one step of the undo history for a
 * Crossfader moved by hand, none for one that a cable moves). Until then the chains are the views' own (the engine has them: `moved` syncs them).
 */
const MORPH_SETTLE_MS = 250;
const settling = new Map<Row, boolean>();
let settleTimer: ReturnType<typeof setTimeout> | null = null;
function settleLater(row: Row, silent: boolean): void {
  settling.set(row, (settling.get(row) ?? true) && silent);
  if (settleTimer !== null) clearTimeout(settleTimer);
  settleTimer = setTimeout(settleMorphs, MORPH_SETTLE_MS);
}
function settleMorphs(): void {
  settleTimer = null;
  const list = [...settling];
  settling.clear();
  let rebase = false;
  for (const [row, silent] of list) {
    if (!rows.includes(row)) continue;
    setSilent(silent);
    try {
      row.view.setChain(row.view.chain());
    } finally {
      setSilent(false);
    }
    if (silent) rebase = true;
  }
  if (rebase) steps.rebase(["project"]);
}

/** A click on a scene button: every widget in the scene gets its value (a step of the undo history). */
function applyScene(i: number): void {
  const sc = scenes().scenes[i];
  if (!sc) return;
  const list = Object.entries(sc.values).flatMap(([key, value]) => {
    const ref = parseKey(key);
    return ref ? [{ key, kind: ref.kind, value }] : [];
  });
  if (writeWidgets(list, false)) say(`scene ${sc.name}`);
}

/**
 * The Scenes modules that a source drives: a rise on `apply` writes the selected scene into its widgets (the scene that a cable on `scene` selects, else the one of its knob); with `on scene change: apply` a
 * change of the number on `scene` does too. What a source makes is no step of the user's undo history (it is written silently, the history is rebased), as the morph of a cable. The first thing a module says only
 * says where it is (nothing happens when a project is loaded).
 */
const scenesSeen = new Map<string, { applies: number; scene: number | null }>();
function driveScenesModules(): void {
  for (const r of rows) {
    for (const m of r.view.chain().modules) {
      if (m.type !== "scenes") continue;
      const st = engine.stageView(r.data.id, m.id) as { scene: number | null; applies: number } | undefined;
      if (!st) continue;
      const id = `${r.data.id}${m.id}`;
      const seen = scenesSeen.get(id);
      scenesSeen.set(id, { applies: st.applies, scene: st.scene });
      if (!seen) continue;
      const onChange = (m.choices?.find((x) => x.id === "onchange")?.value ?? 0) === 1;
      if (st.applies > seen.applies || (onChange && st.scene !== null && st.scene !== seen.scene)) {
        const i = (st.scene ?? Math.round(m.knobs.find((k) => k.id === "scene")?.value ?? 1)) - 1;
        const sc = scenes().scenes[i];
        if (!sc) continue;
        const list = Object.entries(sc.values).flatMap(([key, value]) => {
          const ref = parseKey(key);
          return ref ? [{ key, kind: ref.kind, value }] : [];
        });
        if (writeWidgets(list, true)) steps.rebase(["project"]);
      }
    }
  }
}

/** What a Crossfader module says now: where it is and the scenes at its ends (the choices jump in the middle); and whether a cable drives it. */
interface CrossfaderNow {
  id: string;
  signature: string;
  pos: number;
  a: number;
  b: number;
  cable: boolean;
}
function crossfaders(): CrossfaderNow[] {
  const out: CrossfaderNow[] = [];
  const n = scenes().scenes.length;
  for (const r of rows) {
    const c = r.view.chain();
    const ctx = engine.liveContext(r.data.id);
    c.modules.forEach((m, mi) => {
      if (m.type !== "crossfader" || n === 0) return;
      const pos = Math.max(0, Math.min(1, liveKnob(c, mi, "position", ctx) / 16383));
      const a = Math.max(0, Math.min(n - 1, Math.round(liveKnob(c, mi, "a", ctx)) - 1));
      const b = Math.max(0, Math.min(n - 1, Math.round(liveKnob(c, mi, "b", ctx)) - 1));
      out.push({ id: `${r.data.id}\u001f${m.id}`, signature: [Math.round(pos * 16383), a, b, scenesRev].join("|"), pos, a, b, cable: (m.knobs.find((k) => k.id === "position")?.conn ?? "none") !== "none" });
    });
  }
  return out;
}

/** What each Crossfader last morphed with: a morph is made again only when something it depends on changed (a knob that was turned by hand stays until then). */
const morphSeen = new Map<string, string>();
let lastMorphAt = 0;

/** After a load, an undo or a redo the knobs are what they were saved as: the morph starts from here, without writing. */
function resyncMorphs(): void {
  releasePushes();
  // what a morph moved in place before is part of what was loaded or undone now: nothing to settle
  settling.clear();
  if (settleTimer !== null) clearTimeout(settleTimer);
  settleTimer = null;
  morphSeen.clear();
  for (const x of crossfaders()) morphSeen.set(x.id, x.signature);
}

/**
 * What the last morph wrote into each widget (by key): the value, and the colour of the transient of the Crossfader (the colour between the colours of A and B at its position). The frame of a widget that is in a scene is
 * grey; it has this colour while the widget still has the value that the morph wrote, and is grey again as soon as the value is something else (a hand, a cable).
 */
const driven = new Map<string, { value: number; colour: string }>();
const NEUTRAL_SCENE = "#8a8a92";

/** The colour of the transient of a Crossfader now: B's colour by its position over A's (the colour of the line on its grip). */
function crossColour(x: CrossfaderNow): string {
  const list = scenes().scenes;
  const col = (i: number): string => (list[i]?.color !== undefined ? colourOf(list[i].color as number) : NEUTRAL_SCENE);
  return `color-mix(in srgb, ${col(x.b)} ${Math.round(x.pos * 100)}%, ${col(x.a)})`;
}

/** Remember what a morph wrote (see `driven`). */
function recordDriven(x: CrossfaderNow, list: { key: string; kind: WidgetKind; value: number }[]): void {
  const colour = crossColour(x);
  for (const w of list) {
    const ref = parseKey(w.key);
    const at = ref && widgetOf(ref);
    if (!ref || !at) continue;
    driven.set(w.key, { value: w.kind === "knob" && at.knob ? knobValueFor(at.knob, w.value) : Math.round(w.value), colour });
  }
}

/** The value that the Crossfader which reaches a widget (both of its scenes have it) would write now; of several the one lower in the rack counts (it writes last). Null: none reaches it. */
function crossValueFor(key: string): { x: CrossfaderNow; value: { key: string; kind: WidgetKind; value: number } } | null {
  let found: { x: CrossfaderNow; value: { key: string; kind: WidgetKind; value: number } } | null = null;
  for (const x of crossfaders()) {
    const w = morph(scenes(), x.a, x.b, x.pos, 0.5, switchedKnob).find((m) => m.key === key);
    if (w) found = { x, value: w };
  }
  return found;
}

/** The widget goes back to what its Crossfader writes (a step of the undo history). */
function syncToCross(key: string): void {
  const f = crossValueFor(key);
  if (!f) return;
  if (writeWidgets([f.value], false)) say("synced to the Crossfader");
  recordDriven(f.x, [f.value]);
  refreshSceneFrames();
}

/** Every widget that a Crossfader reaches goes back to what it writes (one step of the undo history). */
function writeMorphNow(track: string, moduleId: string): void {
  const x = crossfaders().find((c) => c.id === `${track}${moduleId}`);
  if (!x) return;
  const list = morph(scenes(), x.a, x.b, x.pos, 0.5, switchedKnob);
  if (writeWidgets(list, false)) say("the morph written");
  recordDriven(x, list);
  refreshSceneFrames();
}

/** The frames of the widgets that are in a scene (the cells that carry a key): grey, or the colour of the Crossfader that last set the value; drawn in place, no redraw of the Tracks. */
function refreshSceneFrames(): void {
  const els = document.querySelectorAll<HTMLElement>("[data-skey]");
  if (els.length === 0) return;
  const keys = new Set(allKeys(scenes()));
  for (const el of els) {
    const key = el.dataset.skey as string;
    const inScene = keys.has(key);
    el.classList.toggle("in-scene", inScene);
    let colour: string | null = null;
    if (inScene) {
      const d = driven.get(key);
      const ref = parseKey(key);
      const w = ref ? widgetOf(ref) : null;
      const cur = w ? (w.knob ? w.knob.value : w.choice?.value) : undefined;
      if (d && cur !== undefined && cur === d.value) colour = d.colour;
    }
    if (colour) el.style.setProperty("--sf", colour);
    else el.style.removeProperty("--sf");
  }
}
let lastFramesAt = 0;

/**
 * The pushes the Crossfaders hold: a Crossfader whose leading scene has the push of a gate button on holds that button, as a source of its own (the hand and other Crossfaders are others), and
 * lets go when it leads with a scene without it, or is gone. What is held, by Crossfader and key, with the Track (its row: a Track that is renamed is still found) and the source it was held with.
 */
const pushHeld = new Map<string, { row: Row; moduleId: string; source: string }>();
let lastPushAt = 0;
function drivePushes(now: number): void {
  // (a clock that went back, as in the self test, does not stop it)
  if (now >= lastPushAt && now - lastPushAt < 20) return;
  lastPushAt = now;
  const want = new Map<string, { row: Row; moduleId: string; source: string }>();
  for (const x of crossfaders()) {
    for (const key of pushesOn(scenes(), x.a, x.b, x.pos)) {
      const ref = parseKey(key);
      const w = ref && widgetOf(ref);
      if (w) want.set(`${x.id}\u001e${key}`, { row: w.row, moduleId: ref!.moduleId, source: `cross ${x.id}` });
    }
  }
  for (const [id, h] of pushHeld) {
    if (want.has(id)) continue;
    pushHeld.delete(id);
    if (rows.includes(h.row)) engine.hold(h.row.data.id, h.moduleId, false, h.source);
  }
  for (const [id, h] of want) {
    if (pushHeld.has(id)) continue;
    pushHeld.set(id, h);
    engine.hold(h.row.data.id, h.moduleId, true, h.source);
  }
}

/** After a load, an undo or a redo: everything the Crossfaders held is let go, and the next step holds what they hold now (a Track that was made again has forgotten its holds). */
function releasePushes(): void {
  for (const h of pushHeld.values()) if (rows.includes(h.row)) engine.hold(h.row.data.id, h.moduleId, false, h.source);
  pushHeld.clear();
}

/** One step of the timer: every Crossfader whose position, scenes or scene values changed morphs the knobs and choices that are in both of its scenes (the one lower in the rack writes last). */
function applyMorphs(now: number): void {
  if (now - lastMorphAt < 40) return;
  const found = crossfaders();
  const todo: CrossfaderNow[] = [];
  for (const x of found) {
    const seen = morphSeen.get(x.id);
    morphSeen.set(x.id, x.signature);
    // the first time a Crossfader is seen only says where it is (a project that was just loaded keeps its knobs as they were saved)
    if (seen !== undefined && seen !== x.signature) todo.push(x);
  }
  if (todo.length === 0) return;
  lastMorphAt = now;
  const lists = todo.map((x) => ({ x, list: morph(scenes(), x.a, x.b, x.pos, 0.5, switchedKnob) }));
  const list = lists.flatMap((l) => l.list);
  // a cable drives it: no step of the history; the history is rebased so that an undo does not bring the old knobs back
  const silent = todo.every((x) => x.cable);
  if (writeWidgets(list, silent, true) && silent) steps.rebase(["project"]);
  // what was written is what the frames of the widgets show (the Crossfader that is lower in the rack wrote last)
  for (const { x, list: l } of lists) recordDriven(x, l);
  refreshSceneFrames();
}

/**
 * Where a widget stands in the rack: its Track (the order of the Tracks), its module (the order in the chain) and its place in the module counted from the top left, row by row (a knob or choice that the layout of the module
 * places; the others follow after them, the knobs first). The order of the scenes: the widgets in the editor and the rows of the table.
 */
/** The item of the layout of a module that places a widget (a knob, a number field, a choice, a button, a toggle, a key), if any. */
function layoutItemOf(module: Module, kind: WidgetKind, id: string): LayoutItem | undefined {
  const layout = MODULE_VIEWS[module.type]?.layout?.(module) ?? module.layout ?? [];
  return layout.find((it) => (kind === "knob" ? it.knob === id || it.value === id : it.choice === id || it.button === id || it.toggle === id || it.key === id));
}

function widgetOrder(key: string): [number, number, number] | null {
  const ref = parseKey(key);
  const w = ref && widgetOf(ref);
  if (!ref || !w) return null;
  const track = rows.indexOf(w.row);
  const chain = w.row.view.chain();
  const mod = chain.modules.indexOf(w.module);
  const at = layoutItemOf(w.module, ref.kind, ref.id);
  const index = at ? at.at[1] * 1000 + at.at[0] : 1_000_000 + (ref.kind === "knob" ? w.module.knobs.findIndex((k) => k.id === ref.id) : w.module.knobs.length + (w.module.choices ?? []).findIndex((c) => c.id === ref.id));
  return [track, mod, index];
}

/** The Track whose Scenes module has a drag in progress (a value in a scene is edited live): a morph that the new value causes writes into that Track without drawing it, so the drag is not lost; it is drawn when the drag is over. */
let liveEditTrack: string | null = null;

const scenePanelHost: SceneEditorHost = {
  order: widgetOrder,
  live: (next, track) => {
    liveEditTrack = track;
    if (next === scenes()) return;
    project = { ...project, scenes: next };
    scenesRev++;
  },
  commit: (track) => {
    liveEditTrack = null;
    markChanged();
    refreshScenes();
    const row = rows.find((r) => r.data.id === track);
    row?.view.setChain(row.view.chain());
  },
  scenes,
  set: editScenes,
  label: sceneLabel,
  apply: applyScene,
  menu: (x, y, items) => openMenu({ x, y }, items),
  colour: (hue) => colourOf(hue),
  writeMorph: writeMorphNow,
  morphOf: kindMorph,
  setMorph: setMorphIn,
  widget: (key) => {
    const ref = parseKey(key);
    const w = ref && widgetOf(ref);
    if (!ref || !w) return null;
    // a push is shown as a choice off | on (it has no value of its own: `current` is off)
    const push = w.push ? { id: w.push.name, label: w.push.name, options: ["off", "on"], value: 0 } : null;
    // how its module draws it: the widget view of the Scenes module draws it the same
    const item = layoutItemOf(w.module, ref.kind, ref.id);
    const asButton = item?.button === ref.id || !!w.push;
    const look = w.knob?.button ? { look: "knobButton" as const } : asButton ? { look: "button" as const, ...((item?.span?.[0] ?? 2) > 2 ? { cols: (item!.span![0]) * theme.grid.unit.w } : {}) } : {};
    return { order: widgetOrder(key) ?? [0, 0, 0], track: w.row.data.name, moduleId: ref.moduleId, module: w.module.title, ...(w.knob ? { knob: w.knob, asField: layoutItemOf(w.module, "knob", ref.id)?.value === ref.id } : {}), ...(w.choice ? { choice: w.choice } : push ? { choice: push } : {}), ...look, ...(w.push ? { push: true } : {}), current: w.knob ? w.knob.value : w.choice?.value ?? 0 };
  },
};
/** The scenes (or the widgets they name) changed: the Scenes modules draw themselves again and the frames of the widgets are looked at. */
function refreshScenes(): void {
  scenesChanged();
  refreshSceneFrames();
}

// --- the header ------------------------------------------------------------------------------------------------

const headEls: { clock: HTMLElement; load?: HTMLElement } = { clock: h("span") };
/** The header shows only what fits on one line: kept per device, expanded by default. */
const HEAD_KEY = storageKey("head");
let headCollapsed = localStorage.getItem(HEAD_KEY) === "collapsed";
function toggleHead(): void {
  headCollapsed = !headCollapsed;
  if (headCollapsed) localStorage.setItem(HEAD_KEY, "collapsed");
  else localStorage.removeItem(HEAD_KEY);
  renderHeader();
}


function renderHeader(): void {
  const projectName = h("input", { class: "projname", attrs: { type: "text", value: project.name, spellcheck: "false" }, title: "the name of the project (and its file)" });
  projectName.addEventListener("change", () => {
    project = { ...project, name: projectName.value.trim() || project.name };
    markChanged();
    renderHeader();
  });
  const projectBtn = h("button", { text: "Project ▾", title: "new, open, save, save as", on: { click: () => openProjectMenu(projectBtn) } });
  headEls.clock = h("span", { class: "clockstat" });
  showClock();
  // the screens on the engine's server, when there is more than this one
  // (hx: shown only in the expanded header)
  const screensEl = screens > 1 ? h("span", { class: "screens hx", text: `${screens} screens`, title: "the screens that show this project; a change on one is shown on all" }) : null;
  const midi = h("button", {
    // (MIDI that is not connected shows in the collapsed header too)
    class: `midi${io.connected ? " ok hx" : ""}`,
    text: midiLabel({ state: noEngine ? "none" : io.connected ? "ok" : io.error ? "error" : "connecting", ins: inputNames().length, outs: outputNames().length }, headCollapsed),
    title: noEngine ? "the engine of this page did not come up: the reason is on the status line and in the browser console" : io.error || "the MIDI ports the browser sees; click to ask again",
    on: { click: () => { if (!noEngine) void connectMidiPorts(); } },
  });
  els.head.classList.toggle("collapsed", headCollapsed);
  els.head.replaceChildren(
    h("button", { class: "panic", text: "Panic", title: "all notes off on every MIDI out (Ctrl+.)", on: { click: panic } }),
    projectBtn, projectName,
    ...(edition.demo ? [h("button", { class: "demo", text: "Demo", title: `the demo of ${APP_NAME}: what it is for`, on: { click: showDemoNotice } })] : []),
    h("span", { class: "hgroup" }, histEls.undo = h("button", { text: "Undo", title: "undo the last change (Ctrl+Z); enough undos lead back to the state the project was loaded or saved in", on: { click: () => stepHistory("undo") } }) as HTMLButtonElement, histEls.redo = h("button", { text: "Redo", title: "redo what was undone (Ctrl+Shift+Z)", on: { click: () => stepHistory("redo") } }) as HTMLButtonElement, histEls.snap = h("button", { text: "Snapshot", title: "keep the state of the project now (one snapshot: it replaces the one before)", on: { click: takeSnapshot } }) as HTMLButtonElement, histEls.recall = h("button", { text: "Recall", title: "go back to the snapshot (an undo goes back to where you were)", on: { click: () => stepHistory("recall") } }) as HTMLButtonElement),
    headEls.clock,
    h("span", { class: "spacer" }),
    ...(screensEl ? [screensEl] : []),
    ...(framed ? [headEls.load = h("span", { class: "engineload", text: headCollapsed ? "cpu …" : "engine …", on: { click: () => { worstLoad = { load: 0, peak: 0, late: 0 }; showLoad(); }, pointerenter: () => showLoadTip(true), pointerleave: () => showLoadTip(false) } })] : []),
    ...(serverLink ? [h("button", { class: "restart hx", text: "Restart server", title: "end the server and start it again, then load the page anew (when it does not get a MIDI device back)", on: { click: restartServer } })] : []),
    monitorButton(),
    h("a", { class: "hlink hx", text: "Docs", title: `how ${APP_NAME} works and how to start (a new tab)`, attrs: { href: "docs/index.html", target: "_blank", rel: "noopener" } }),
    h("button", { class: "hx", text: `Knobs: ${settings().knobMode === "rotary" ? "rotary" : "up/down"}`, title: "how a finger or the mouse turns a knob", on: { click: knobModeToggle } }),
    midi,
    h("button", { class: "headtoggle", text: headCollapsed ? "▾" : "▴", title: headCollapsed ? "show all of the header" : "show the header in one line", attrs: { "aria-expanded": String(!headCollapsed) }, on: { click: toggleHead } }),
  );
  showLoad();
  updateHistoryButtons();
}

/** The button that opens and closes the MIDI monitor; its background is lit while the monitor is open (the header is built again now and then, so the state is read from the monitor). */
/** The Monitor opened or closed; the engine is told (with the engine in the server only an open Monitor is sent the MIDI that goes out and comes in: lighter screens). */
function toggleMonitor(): boolean {
  const open = monitorView.toggle();
  framed?.watch(open);
  return open;
}

function monitorButton(): HTMLElement {
  const b = h("button", { class: monitorView.isOpen() ? "toggled hx" : "hx", text: "Monitor", title: "a list of the MIDI that comes in and goes out, with times (for timing tests)", attrs: { "aria-pressed": String(monitorView.isOpen()) } });
  b.addEventListener("click", () => {
    const open = toggleMonitor();
    b.classList.toggle("toggled", open);
    b.setAttribute("aria-pressed", String(open));
  });
  return b;
}

/** The tempo of the first Clock module: ▶ green running, ■ red stopped, "no clock" dim; nothing without a Clock module. */
function showClock(): void {
  const v = clockStatus();
  const b = clockBadge(v ? { tempo: v.tempo ?? null, running: v.running } : null);
  const el = headEls.clock;
  el.hidden = b === null;
  if (!b || !v) return;
  if (el.textContent !== b.text) el.textContent = b.text;
  el.className = `clockstat ${b.state}`;
  el.title = `the first Clock module: ${v.text}`;
}


let messageTimer: number | undefined;
/** a message that stays until another one comes: a page without an engine must not look like one that is still connecting */
let messageSticky = false;
/** The status line is a toast: a message for a few seconds, otherwise nothing; a sticky message stays. */
function renderStatus(): void {
  els.status.replaceChildren(...(message ? [h("span", { class: "msg", text: message })] : []));
  els.status.hidden = message === "";
  window.clearTimeout(messageTimer);
  if (message && !messageSticky) messageTimer = window.setTimeout(() => {
    message = "";
    renderStatus();
  }, 5000);
}

// --- MIDI in, out ------------------------------------------------------------------------------------------------

function onMidi(bytes: Uint8Array, timeStamp: number, port: string): void {
  monitor.record("in", timeStamp, port, bytes);
  monitorView.changed();
  syncChains();
  engine.midi(Array.from(bytes), timeStamp, port);
}

// --- the page ------------------------------------------------------------------------------------------------------

/** What the self test reaches into (the page stays a closed module otherwise). */
export interface RackApi {
  /** the history takes the state now as an entry (the page does this a moment after a change; a test does not wait) */
  flushHistory(): void;
  rows(): { id: string; name: string; view: StripView; el: HTMLElement }[];
  /** what another screen sent: shown as `applyRemote` shows it */
  remote(p: Project): void;
  /** what another screen changed, as its units */
  remoteUnits(units: readonly Unit[]): void;
  /** a Track file imported as a new Track */
  importTrack(text: string): void;
  /** what the engine reports of its load, as it comes; the text of the load field's tip */
  load(l: EngineLoad): void;
  loadText(): string;
  project(): Project;
  /** the scenes of the project, and the user changing them (a step of the history) */
  scenes(): Scenes;
  setScenes(next: Scenes): void;
  addStrip(name: string): void;
  /** the size of one unit in the strips area, in pixels (the zoom) */
  zoom(): number;
  setZoom(u: number): void;
  commands: Commands;
  setStripAsk: typeof setStripAsk;
  say(text: string): void;
  header(): HTMLElement;
  /** feed a message as if it came from an input */
  midi(bytes: number[], port: string): void;
  sent(): { port: string; bytes: number[] }[];
  /** watch the playback commands the page sends to module runtimes (null: stop) */
  watchNodeCommands(fn: ((cmd: NodeCommand) => void) | null): void;
  /** the first Clock module of the rack: its clock and transport, or null */
  clockStatus(): ClockView | null;
  panic(): void;
  /** one step of the timer at this time (ms), as the real timer does it every 25 ms */
  tick(nowMs: number): void;
  /** pretend these MIDI ports exist */
  setPorts(inputs: string[], outputs: string[]): void;
}

function boot(): void {
  applyTheme();
  const app = document.getElementById("app")!;
  if (location.hash.includes("widgets")) {
    mountGallery(app);
    return;
  }
  app.append(els.head, els.rack, monitorView.el, els.status);
  els.status.hidden = true;
  if (edition.demo && !reloaded()) showDemoNotice();
  registerCommands();
  // a zoom (wheel, pinch) and a resize of the window are done at most once a frame: the steps in between are joined (every one lays out all the Tracks, on the thread the MIDI runs on)
  // two fingers pan: the strips area up and down, sideways the strip where they came down (found once: a pan up or down brings other strips under that point)
  let panAt: { x: number; y: number } | null = null;
  let panStrip: HTMLElement | null = null;
  let top0 = 0;
  let left0 = 0;
  /** the scroll as the last pan left it (read back: the browser rounds it) */
  let topSet = 0;
  let leftSet = 0;
  const pan = (dx: number, dy: number, at: { x: number; y: number }): void => {
    if (at !== panAt) {
      // a new pair of fingers: where the area and the strip stood
      panAt = at;
      panStrip = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>(".chain") ?? null;
      top0 = topSet = els.rack.scrollTop;
      left0 = leftSet = panStrip?.scrollLeft ?? 0;
    }
    // what moved the scroll meanwhile (the zoom keeps the point between the fingers in place) is kept: the pan goes on from there
    top0 += els.rack.scrollTop - topSet;
    if (panStrip) left0 += panStrip.scrollLeft - leftSet;
    els.rack.scrollTop = top0 - dy;
    topSet = els.rack.scrollTop;
    if (panStrip) {
      panStrip.scrollLeft = left0 - dx;
      leftSet = panStrip.scrollLeft;
    }
  };
  installGestures(els.rack, { get: () => zoomWanted ?? zoomU, set: requestZoom, pan });
  installLongPress(document);
  installTouchShift(window);
  installTouchLog(window);
  // the right mouse button on the bar at the top: the menu of the Project; a field keeps the menu of the browser (copy, paste)
  els.head.addEventListener("contextmenu", (ev) => {
    if ((ev.target as HTMLElement).closest("input, textarea")) return;
    ev.preventDefault();
    openProjectMenu({ x: ev.clientX, y: ev.clientY });
  });
  window.addEventListener("resize", () => requestZoom(zoomWanted ?? zoomU));
  onSettings(() => renderHeader());
  document.addEventListener("pointermove", (ev) => { pointerY = ev.clientY; }, true);
  // a command that works in entry fields (Ctrl+S): taken before the field, and before a menu's choice field that keeps its keys to itself
  window.addEventListener("keydown", (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target || !/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
    const c = commands.resolve([], keyString(ev), true);
    if (!c) return;
    ev.preventDefault();
    ev.stopPropagation();
    c.run();
  }, true);
  document.addEventListener("keydown", (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) {
      // Enter ends a one-line field; in a text area it is a new line (the Text module)
      if (ev.key === "Escape" || (ev.key === "Enter" && target.tagName !== "TEXTAREA")) target.blur();
      return;
    }
    const c = commands.resolve([], keyString(ev));
    if (!c) return;
    ev.preventDefault();
    c.run();
  });
  watchHotkeys();
  // the engine: in its frame (MIDI and time on a thread of their own), or in this page when asked
  startEngine(enginePlan());
  hookPorts();
  // a page that goes away ends the notes that sound and sends nothing else (a device that sleeps is not woken by a reload); an engine in the server plays on and is left alone
  window.addEventListener("beforeunload", pageGoes);
  // a page that comes back from the browser's cache takes its screen id out of the storage again (a tab duplicated after that is another screen)
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && screenId) tabScreenId(sessionStore());
  });
  // the project is written when the page goes away (the autosave waits 300 ms), with the Faders where they are
  window.addEventListener("pagehide", () => {
    // not before the Tracks are built: an empty page must not replace the project
    if (rows.length === 0) return;
    // the notes end here too (beforeunload does not come in every case)
    pageGoes();
    try {
      writeAutosave();
    } catch {
      // storage may be blocked
    }
  });
  // a deep link for screenshots and tests: #example puts the live example strip into the first Track
  if (location.hash.includes("example") && project.strips[0]) project.strips[0] = { id: project.strips[0].id, name: project.strips[0].name, chain: exampleChain(project.strips[0].name) };
  buildRows(true);
  renderHeader();
  syncAll();
  session.reset();
  updateHistoryButtons();
  if (rows[0]) {
    const pick = /strip-select-(\w+)/.exec(location.hash);
    if (location.hash.includes("strip-connect")) rows[0].view.previewConnect();
    if (location.hash.includes("strip-mix")) rows[0].view.previewMix();
    if (pick) rows[0].view.previewSelect(pick[1]);
  }
  setInterval(showClock, 500);
  // the lengths of the gates are in milliseconds: the timer looks at them often (10 ms). With the engine in its frame the frame has a timer of its own; this one then only gives it the
  // chains that changed and moves the morphs
  every(() => tickAll(performance.now()), 10);
  // look at the ports again every 1.5 s (a device may be plugged in later, or MIDI was not there at the start; the frame does this itself)
  if (!location.hash.includes("selftest") && !location.hash.includes("docpictures")) setInterval(() => io.recheck(), 1500);
  // an engine in this page connects to MIDI here: the browser asks for the permission once (a frame asks by itself)
  // (not for the docs' pictures: they never touch MIDI)
  if (engineInPage && !location.hash.includes("docpictures")) void io.connect();
  if (location.hash.includes("selftest")) {
    const sent: { port: string; bytes: number[] }[] = [];
    const api: RackApi = {
      flushHistory: () => steps.flush(),
      rows: () => rows.map((r) => ({ id: r.data.id, name: r.data.name, view: r.view, el: r.el })),
      remote: (p) => applyRemote(p),
      remoteUnits: (units) => applyRemoteUnits(units),
      load: (l) => loadHeard(l),
      loadText: () => loadText,
      importTrack: (text) => {
        const s = parseStrip(text);
        if (typeof s !== "string") importStrip(s);
      },
      project: snapshot,
      scenes,
      setScenes: editScenes,
      addStrip: (name) => addStrip(newStrip(name, freeHue(snapshot().strips)), rows.length),
      commands,
      setStripAsk,
      say,
      header: () => els.head,
      midi: (bytes, port) => onMidi(new Uint8Array(bytes), performance.now(), port),
      sent: () => sent,
      watchNodeCommands: (fn) => { nodeCommandWatch = fn; },
      clockStatus,
      zoom: () => {
        flushZoom();
        return zoomU;
      },
      setZoom: (u) => applyZoom(u),
      panic,
      tick: tickAll,
      setPorts: (inputs, outputs) => {
        fakePorts = { inputs, outputs };
        syncAll();
      },
    };
    // The test records what would go out instead of needing a port or permission.
    io.enableSysEx = async () => null;
    io.sendTo = (port, bytes) => {
      sent.push({ port, bytes });
      return true;
    };
    void import("./selftest.js").then((m) => m.run(api));
  }
  // the pictures of the docs (scripts/docspictures.mjs): every module kind, alone in a Track
  if (location.hash.includes("docpictures")) {
    io.sendTo = () => true;
    const api = { remote: (p: Project) => applyRemote(p), rows: () => rows.map((r) => ({ id: r.data.id, name: r.data.name, view: r.view, el: r.el })) } as unknown as RackApi;
    void import("./docpictures.js").then((m) => m.run(api));
  }
}

boot();
