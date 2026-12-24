// npm run dev: rebuilds on every save (tsc --watch) and serves web/ with live reload, so editing
// src/web/widgets/theme.ts or web/style.css shows up in the open page by itself.
import { spawn } from "node:child_process";

const run = (cmd, args, env = {}) => spawn(cmd, args, { stdio: "inherit", shell: true, env: { ...process.env, ...env } });
const tsc = run("npx", ["tsc", "-p", "tsconfig.web.json", "--watch", "--preserveWatchOutput"]);
const server = run("node", ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "scripts/serve.mjs"], { LIVE: "1" });
const stop = () => {
  tsc.kill();
  server.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
