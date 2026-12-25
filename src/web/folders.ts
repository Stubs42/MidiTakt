// The folders the file dialogs start in (Web code): the user picks the Projects folder once (the handle is kept in the browser), and every dialog starts in the folder of its kind below it:
// projects in Projects, Tracks in Projects/Tracks, the presets of a module in Projects/Presets/<name of the module>, the lanes and sequences of a Turing module in Projects/Lanes and
// Projects/Sequences (a folder is made when a file is saved and it is not there).
// A browser lets a page ask for a folder only by a handle the user gave it, never by a path, so this is the way to a fixed start folder.

import { APP_KEY, OLD_KEY } from "../brand.ts";

/** What of a folder handle the page uses. */
export interface DirHandle {
  name: string;
  queryPermission?(opts: { mode: "read" | "readwrite" }): Promise<"granted" | "denied" | "prompt">;
  requestPermission?(opts: { mode: "read" | "readwrite" }): Promise<"granted" | "denied" | "prompt">;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandle>;
  values?(): AsyncIterable<{ kind: string; name: string }>;
  /** a file in it */
  getFileHandle?(name: string, opts?: { create?: boolean }): Promise<{ name: string; getFile(): Promise<{ text(): Promise<string> }>; createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }> }>;
  removeEntry?(name: string): Promise<void>;
}

/** The kinds of files the dialogs are for. */
export type FileKind = { kind: "project" } | { kind: "track" } | { kind: "preset"; module: string } | { kind: "lane" } | { kind: "sequence" };

const DB = `${APP_KEY}-fs`;
/** The database of the old name: the Projects folder chosen there is taken over once. */
const OLD_DB = `${OLD_KEY}-fs`;
const STORE = "handles";
const ROOT_KEY = "projects";

function db(name = DB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(handle: DirHandle): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, ROOT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function read(name: string): Promise<DirHandle | null> {
  const d = await db(name);
  return await new Promise<DirHandle | null>((resolve, reject) => {
    const req = d.transaction(STORE, "readonly").objectStore(STORE).get(ROOT_KEY);
    req.onsuccess = () => resolve((req.result as DirHandle | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function load(): Promise<DirHandle | null> {
  try {
    const kept = await read(DB);
    if (kept) return kept;
    // (the folder chosen under the old name, taken over once; only a database that is there is opened)
    const there = (await indexedDB.databases?.())?.some((x) => x.name === OLD_DB) ?? false;
    const old = there ? await read(OLD_DB) : null;
    if (old) await store(old);
    return old;
  } catch {
    return null;
  }
}

/** Whether the browser can let the user pick a folder (the iPad cannot). */
export const hasFolderPicker = (): boolean => typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";

/** Ask the user for the Projects folder and keep it. Returns its name, or null when cancelled (or the browser has no folder picker). */
export async function chooseProjectsFolder(): Promise<string | null> {
  const w = window as unknown as { showDirectoryPicker?(opts: unknown): Promise<DirHandle> };
  if (!w.showDirectoryPicker) return null;
  try {
    const handle = await w.showDirectoryPicker({ id: "projects-root", mode: "readwrite" });
    await store(handle);
    return handle.name;
  } catch {
    return null;
  }
}

/** The name of the folder that is kept (null: none yet). */
export async function projectsFolderName(): Promise<string | null> {
  return (await load())?.name ?? null;
}

/** Whether the handle may be used now: the browser asks the user once per session (this is called from a click, which allows it). */
async function allowed(handle: DirHandle, mode: "read" | "readwrite"): Promise<boolean> {
  try {
    if (!handle.queryPermission) return true;
    if ((await handle.queryPermission({ mode })) === "granted") return true;
    return handle.requestPermission ? (await handle.requestPermission({ mode })) === "granted" : false;
  } catch {
    return false;
  }
}

/** The Projects folder when it may be used now; `ask`: from a click, so the browser may ask for the permission, and with none kept the user picks one now
 * (it is kept). Null: none, or not allowed. */
export async function projectsRoot(mode: "read" | "readwrite", ask: boolean): Promise<DirHandle | null> {
  let root = await load();
  if (!root && ask && (await chooseProjectsFolder()) !== null) root = await load();
  if (!root) return null;
  if (!ask) {
    try {
      return !root.queryPermission || (await root.queryPermission({ mode })) === "granted" ? root : null;
    } catch {
      return null;
    }
  }
  return (await allowed(root, mode)) ? root : null;
}

/** A folder below `parent` by name, without regard to upper or lower case; made when `create` is on and it is not there. */
async function below(parent: DirHandle, name: string, create: boolean): Promise<DirHandle | null> {
  try {
    if (parent.values) {
      for await (const e of parent.values()) if (e.kind === "directory" && e.name.toLowerCase() === name.toLowerCase()) return await parent.getDirectoryHandle(e.name);
    }
    return await parent.getDirectoryHandle(name, { create });
  } catch {
    return null;
  }
}

/** The id of a dialog: the browser remembers the last folder of each id (it is where a dialog starts when there is no Projects folder). */
export const dialogId = (k: FileKind): string => (k.kind === "preset" ? `${APP_KEY}-preset` : `${APP_KEY}-${k.kind}`);

/** The folder a dialog of this kind should start in, or undefined (no Projects folder, no permission): the dialog then starts where its id was last used. `save`: a missing folder is made. */
export async function startFolder(k: FileKind, save: boolean): Promise<DirHandle | undefined> {
  const root = await load();
  if (!root || !(await allowed(root, save ? "readwrite" : "read"))) return undefined;
  return folderFor(root, k, save);
}

/** The folder of a kind below the Projects folder `root` (the parts that are not there are left out, down to `root`; `save` makes them). */
export async function folderFor(root: DirHandle, k: FileKind, save: boolean): Promise<DirHandle> {
  if (k.kind === "project") return root;
  // the files of a lane of a Turing module: Projects/Lanes and Projects/Sequences
  if (k.kind === "lane" || k.kind === "sequence") return (await below(root, k.kind === "lane" ? "Lanes" : "Sequences", save)) ?? root;
  const tracks = k.kind === "track" ? await below(root, "Tracks", save) : null;
  if (k.kind === "track") return tracks ?? root;
  const presets = await below(root, "Presets", save);
  if (!presets) return root;
  return (await below(presets, k.module, save)) ?? presets;
}
