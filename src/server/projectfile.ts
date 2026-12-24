// Where the server keeps the project: MIDITAKT_PROJECT (or the old BERLIN_PROJECT), else ~/.miditakt. A project the server kept under the old name (~/.berlin) is
// copied over once; the old file is only read.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { APP_KEY, OLD_KEY } from "../brand.ts";

const FILE = "server-project.json";

export function serverProjectFile(env: Record<string, string | undefined>, home: string): string {
  return env.MIDITAKT_PROJECT ?? env.BERLIN_PROJECT ?? join(home, `.${APP_KEY}`, FILE);
}

/** Copy ~/.berlin's project to `file` when `file` does not exist yet; true when it did. */
export function takeOldProject(file: string, home: string): boolean {
  const old = join(home, `.${OLD_KEY}`, FILE);
  if (existsSync(file) || !existsSync(old)) return false;
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(old, file);
  return true;
}
