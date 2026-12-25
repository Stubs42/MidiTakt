// The certificates for HTTPS (`npm run cert`; the server uses them with HTTPS=1, scripts/serve.mjs). A page from the server over plain http may not use what a browser keeps for
// secure pages (the iPad's share sheet for saving); over HTTPS it may. A certificate authority of this install is made once (certs/ca.crt, certs/ca.key): a tablet trusts it once,
// and every certificate of the server it signs is trusted from then on. The certificate of the server (certs/server.crt, certs/server.key) names this machine: localhost,
// 127.0.0.1, its name, and every address it has now; run this again when it has a new address (the tablet's trust stays).
// It needs OpenSSL: on Linux and macOS it is there; on Windows the one of Git for Windows is used when there is no other.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.env.CERTS_DIR ?? join(fileURLToPath(new URL(".", import.meta.url)), "..", "certs");
// addresses the server has not got now but is reached at (the laptop's own hotspot), comma-separated in EXTRA
const extra = (process.env.EXTRA ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** OpenSSL: the one in the PATH, else the one of Git for Windows. */
function openssl() {
  const candidates = ["openssl", "C:\\Program Files\\Git\\usr\\bin\\openssl.exe", "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe"];
  for (const c of candidates) {
    try {
      execFileSync(c, ["version"], { stdio: "ignore" });
      return c;
    } catch {
      // not this one
    }
  }
  console.error("OpenSSL is missing: install it (on Windows it comes with Git for Windows)");
  process.exit(1);
}
const ssl = openssl();
/** run OpenSSL; what it says (dots while it makes a key) is shown only when it fails */
const run = (args) => {
  try {
    execFileSync(ssl, args, { stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    process.stderr.write(String(e.stderr ?? e));
    process.exit(1);
  }
};

mkdirSync(dir, { recursive: true });
const ca = { key: join(dir, "ca.key"), crt: join(dir, "ca.crt") };
const server = { key: join(dir, "server.key"), crt: join(dir, "server.crt"), csr: join(dir, "server.csr"), ext: join(dir, "server.ext") };
const name = hostname();

if (!existsSync(ca.key) || !existsSync(ca.crt)) {
  // (ten years: a tablet trusts it once; only the certificate of the server is kept short, as browsers want)
  run(["req", "-x509", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "3650", "-keyout", ca.key, "-out", ca.crt,
    "-subj", `/CN=MidiTakt on ${name}`, "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
  console.log(`made the certificate authority: ${ca.crt} (a tablet trusts it once)`);
}

const ips = new Set(["127.0.0.1", ...extra.filter((x) => /^[\d.]+$/.test(x))]);
for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (a.family === "IPv4" || a.family === 4) ips.add(a.address);
const dns = new Set(["localhost", name, `${name}.local`, ...extra.filter((x) => !/^[\d.]+$/.test(x))]);
const alt = [...[...dns].map((d) => `DNS:${d}`), ...[...ips].map((i) => `IP:${i}`)].join(",");

// (825 days: the longest a certificate of a server may last on an iPad)
writeFileSync(server.ext, `basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=${alt}\n`);
run(["req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-keyout", server.key, "-out", server.csr, "-subj", `/CN=${name}`]);
run(["x509", "-req", "-in", server.csr, "-CA", ca.crt, "-CAkey", ca.key, "-CAcreateserial", "-sha256", "-days", "825", "-extfile", server.ext, "-out", server.crt]);
rmSync(server.csr);
rmSync(server.ext);
console.log(`made the certificate of the server for ${[...dns, ...ips].join(", ")}`);
console.log("start the server with HTTPS=1; a tablet gets the authority at https://<address>:8070/miditakt-ca.crt");
