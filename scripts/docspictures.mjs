// The pictures of the user docs: opens the built app with `#docpictures` in headless Chrome (src/web/docpictures.ts: one Track per module kind, output slots shown)
// and saves a picture of each module, at twice its size, as web/docs/pictures/<type>.png. No MIDI: the page does not ask for it and the browser is told to refuse it.
// Run: npm run docs:pictures (it builds first, and again after, so the pages show the pictures).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8098;
const DEBUG = 9348;
const OUT = "web/docs/pictures";
const candidates = [process.env.BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
const browser = candidates.find((c) => existsSync(c));
if (!browser) {
  console.error("no Chromium browser found; set BROWSER");
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, PORT: String(PORT) };
delete env.ENGINE;
const server = spawn(process.execPath, ["scripts/serve.mjs"], { env, stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "miditakt-pictures-"));
const chrome = spawn(browser, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const quit = (code) => {
  chrome.kill();
  server.kill();
  setTimeout(() => {
    rmSync(profile, { recursive: true, force: true });
    process.exit(code);
  }, 500);
};

let up = false;
for (let i = 0; i < 80 && !up; i++) {
  await sleep(250);
  try {
    await fetch(`http://127.0.0.1:${DEBUG}/json/version`);
    await fetch(`http://127.0.0.1:${PORT}/`);
    up = true;
  } catch {}
}
if (!up) {
  console.error("the browser or the server did not come up");
  quit(1);
}
const target = await (await fetch(`http://127.0.0.1:${DEBUG}/json/new?about:blank`, { method: "PUT" })).json();
const cdp = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => cdp.addEventListener("open", r));
let id = 0;
const waits = new Map();
cdp.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waits.has(m.id)) {
    waits.get(m.id)(m);
    waits.delete(m.id);
  }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waits.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

const origin = `http://127.0.0.1:${PORT}`;
for (const name of ["midi", "midiSysex"]) await send("Browser.setPermission", { origin, permission: { name, sysex: name === "midiSysex" }, setting: "denied" });
await send("Emulation.setDeviceMetricsOverride", { width: 2600, height: 1600, deviceScaleFactor: 2, mobile: false });
await send("Page.enable");
await send("Page.navigate", { url: `${origin}/#docpictures` });
let list = null;
for (let i = 0; i < 120 && !list; i++) {
  await sleep(250);
  list = await js("window.docPictures ?? null");
}
if (!list) {
  console.error("the page did not make the modules");
  quit(1);
}
mkdirSync(OUT, { recursive: true });
let n = 0;
const seen = new Map(); // a module with pages is on several Tracks under one id: the n-th of them
for (const { type, id: mid, name } of list) {
  const nth = seen.get(mid) ?? 0;
  seen.set(mid, nth + 1);
  const box = await js(`(async () => {
    const el = document.querySelectorAll('.mod[data-id="${mid}"]')[${nth}];
    if (!el) return null;
    el.scrollIntoView({ block: "center", inline: "start" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  })()`);
  if (!box || box.w === 0) {
    console.error(`no module on the page: ${type}`);
    continue;
  }
  // (the module alone: a margin took in the Track's colour column at the left and the colour bar of the module of the next Track below)
  const pad = 0;
  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.w + 2 * pad, height: box.h + 2 * pad, scale: 1 } });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.result.data, "base64"));
  n++;
}
// the whole screen with the first patch of the docs (docs/user/start/first-patch.md): the header and the Track, as a user sees it
await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 365, deviceScaleFactor: 1.5, mobile: false });
await send("Page.navigate", { url: `${origin}/?scene=first-patch#docpictures-first-patch` });
let scene = false;
for (let i = 0; i < 120 && !scene; i++) {
  await sleep(250);
  scene = await js("window.docScene === true");
}
if (scene) {
  await sleep(1500);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, "screen-first-patch.png"), Buffer.from(shot.result.data, "base64"));
  n++;
} else console.error("the page did not make the first patch");
console.log(`pictures: ${n}`);
quit(n === list.length + 1 ? 0 : 1);
