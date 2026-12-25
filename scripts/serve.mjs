// A static file server for web/, and with ENGINE=server the engine with MIDI in this server (the page talks to it on /engine). HOST says where it listens:
// 127.0.0.1 (only this machine) by default, 0.0.0.0 for every machine of the network (a tablet). HTTPS=1: over HTTPS, with the certificates `npm run cert` makes (scripts/cert.mjs):
// a page over plain http may not use what a browser keeps for secure pages (the iPad's share sheet for saving).
import { createServer as createHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import { existsSync, readFileSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

// with the engine in the server this process only watches over the one that does the work, and starts it again when it ends to be restarted (the button in the page)
if (process.env.ENGINE === "server" && !process.env.MIDITAKT_CHILD) {
  let child;
  const run = () => {
    child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { stdio: "inherit", env: { ...process.env, MIDITAKT_CHILD: "1" } });
    child.on("exit", (code) => (code === 75 ? run() : process.exit(code ?? 0)));
  };
  run();
  // (Ctrl+C reaches both: this one waits for the other to end)
  process.on("SIGINT", () => {});
  for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => { child.kill(); process.exit(0); });
  process.on("exit", () => child.kill());
  await new Promise(() => {});
}

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "web");
const port = Number(process.env.PORT ?? 8070);
const host = process.env.HOST ?? "127.0.0.1";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".map": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

// LIVE=1 (npm run dev): the page reloads itself when something in web/ changes
const live = process.env.LIVE === "1";
const clients = new Set();
if (live) {
  let timer;
  watch(root, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => clients.forEach((c) => c.write("data: reload\n\n")), 150);
  });
}
const liveScript = '<script>new EventSource("/__reload").onmessage = () => location.reload();</script>';

const https = process.env.HTTPS === "1";
const certs = process.env.CERTS_DIR ?? join(fileURLToPath(new URL(".", import.meta.url)), "..", "certs");
const tls = (() => {
  if (!https) return null;
  const key = join(certs, "server.key");
  const cert = join(certs, "server.crt");
  if (!existsSync(key) || !existsSync(cert)) {
    console.error(`HTTPS=1 needs the certificates: run npm run cert (they go to ${certs})`);
    process.exit(1);
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
})();
/** the certificate authority of this install, for a tablet to trust (only the public certificate) */
const caFile = join(certs, "ca.crt");
const createServer = (handler) => (tls ? createHttps(tls, handler) : createHttp(handler));

const server = createServer(async (req, res) => {
  if (live && req.url === "/__reload") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    res.write("\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (https && path === "/miditakt-ca.crt") {
    res.writeHead(200, { "content-type": "application/x-x509-ca-cert", "content-disposition": 'attachment; filename="miditakt-ca.crt"' }).end(readFileSync(caFile));
    return;
  }
  const file = resolve(join(root, path.endsWith("/") ? path + "index.html" : path));
  if (!file.startsWith(resolve(root))) {
    res.writeHead(403).end();
    return;
  }
  try {
    let body = await readFile(file);
    if (live && extname(file) === ".html") body = Buffer.from(body.toString("utf8").replace("</body>", `${liveScript}</body>`));
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
// the engine in the server (it needs Node with TypeScript: `npm run serve` and `npm run app` start it so)
if (process.env.ENGINE === "server") {
  const { attachEngine } = await import("../src/server/engine.ts");
  attachEngine(server);
}
server.listen(port, host, () => {
  console.log(`${https ? "https" : "http"}://${host === "0.0.0.0" ? "<this machine>" : host}:${port}/`);
  if (https) console.log(`a tablet trusts this server once: https://<this machine>:${port}/miditakt-ca.crt`);
  // the engine frame comes from a second origin; only localhost and 127.0.0.1 are such a pair by themselves
  if (host !== "127.0.0.1" && host !== "localhost" && process.env.ENGINE !== "server") {
    console.log("note: a page opened by an address (not localhost) has no second name for the engine frame — give it one (…/?engine=<another name of this machine>:<port>) or run the engine in the server (ENGINE=server)");
  }
});
