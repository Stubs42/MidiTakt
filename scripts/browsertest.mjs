// Runs the in-browser self test (src/web/selftest.ts) in headless Edge or Chrome and prints the result.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const candidates = [
  process.env.BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].filter(Boolean);
const browser = candidates.find((c) => existsSync(c));
if (!browser) {
  console.error("no Chromium browser found; set BROWSER");
  process.exit(2);
}
const server = spawn(process.execPath, ["scripts/serve.mjs"], { env: { ...process.env, PORT: "8089" }, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 700));
// a fresh profile, so a browser that is already running cannot swallow the command
const profile = mkdtempSync(join(tmpdir(), "miditakt-test-"));
const r = spawnSync(browser, ["--headless=new", "--disable-gpu", `--user-data-dir=${profile}`, "--virtual-time-budget=150000", "--dump-dom", `http://127.0.0.1:8089/#selftest${process.env.MENUS ? "&menus" : ""}`], { encoding: "utf8" });
server.kill();
rmSync(profile, { recursive: true, force: true });
const m = /<pre id="selftest">([\s\S]*?)<\/pre>/.exec(r.stdout ?? "");
if (!m) {
  console.error("self test did not run\n", (r.stderr ?? "").slice(0, 500));
  process.exit(1);
}
// MENUS=<file>: the menus the test opened, as the keys of their items (to seed the menu order, src/ui/menuorder.ts)
if (process.env.MENUS) {
  const menus = /<pre id="menus">([\s\S]*?)<\/pre>/.exec(r.stdout ?? "");
  writeFileSync(process.env.MENUS, menus ? menus[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : "[]");
}
const text = m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&");
console.log(text);
// the page is dumped when the time budget is over: a busy machine can cut the test off before its end (no FAIL, but checks missing). The last check says it ran through
const LAST = "no error in a handler of the page during the test";
if (!text.includes(LAST)) {
  console.error(`self test cut off: ${(text.match(/^ok /gm) ?? []).length} checks, its last one ("${LAST}") missing`);
  process.exit(1);
}
process.exit(text.includes("FAIL") ? 1 : 0);
