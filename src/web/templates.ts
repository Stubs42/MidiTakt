// Module templates: the templates of this screen, one preset per module kind in Templates/<type>.json below
// its Projects folder. They are read once a session (the first add or menu asks the browser for the folder) and kept here; save and remove change the file and what is kept.
import type { DirHandle } from "./folders.ts";
import { projectsFolderName, projectsRoot } from "./folders.ts";
import { parsePreset } from "../ui/preset.ts";
import type { Preset } from "../ui/preset.ts";

export type TemplateRoot = (mode: "read" | "readwrite", ask: boolean) => Promise<DirHandle | null>;

export interface TemplateStore {
  /** read the templates (once; later calls return at once); may ask the browser for the folder (call it from a click) */
  read(): Promise<void>;
  /** read them without asking (at the start): when the folder may be used already, or there is none */
  warm(): Promise<void>;
  /** whether they are read: an add can then take its template at once */
  ready(): boolean;
  of(type: string): Preset | undefined;
  has(type: string): boolean;
  /** write the template of a kind: null when written, else why not */
  save(type: string, text: string): Promise<string | null>;
  /** remove the template of a kind: whether there was one */
  remove(type: string): Promise<boolean>;
}

const FOLDER = "Templates";
const fileOf = (type: string): string => `${type}.json`;

/** `kept`: whether this screen keeps a Projects folder (none: there is nothing to read until a template is saved) */
export function templateStore(root: TemplateRoot, kept: () => Promise<boolean> = async () => true): TemplateStore {
  const cache = new Map<string, Preset>();
  let reading: Promise<void> | null = null;
  let done = false;
  const folder = async (mode: "read" | "readwrite", create: boolean): Promise<DirHandle | null> => {
    const r = await root(mode, true);
    if (!r) return null;
    try {
      return await r.getDirectoryHandle(FOLDER, { create });
    } catch {
      return null;
    }
  };
  const readFrom = async (at: Promise<DirHandle | null>): Promise<void> => {
    try {
      const dir = await at;
      if (!dir?.values || !dir.getFileHandle) return;
      for await (const e of dir.values()) {
        if (e.kind !== "file" || !e.name.toLowerCase().endsWith(".json")) continue;
        try {
          const p = parsePreset(await (await (await dir.getFileHandle(e.name)).getFile()).text());
          // (a preset of another kind than its file's name is no template of either)
          if (typeof p !== "string" && fileOf(p.type) === e.name) cache.set(p.type, p);
        } catch {
          // (a file that cannot be read is left out)
        }
      }
    } finally {
      done = true;
    }
  };
  return {
    read() {
      reading ??= readFrom(folder("read", false));
      return reading;
    },
    async warm() {
      if (reading) return reading;
      const r = await root("read", false);
      if (reading) return reading;
      if (r) reading = readFrom(r.getDirectoryHandle(FOLDER).catch(() => null));
      else if (!(await kept())) reading = readFrom(Promise.resolve(null));
      return reading ?? undefined;
    },
    ready: () => done,
    of: (type) => cache.get(type),
    has: (type) => cache.has(type),

    async save(type, text) {
      const p = parsePreset(text);
      if (typeof p === "string") return p;
      const dir = await folder("readwrite", true);
      if (!dir?.getFileHandle) return "no Projects folder to keep templates in";
      try {
        const w = await (await dir.getFileHandle(fileOf(type), { create: true })).createWritable();
        await w.write(text);
        await w.close();
      } catch {
        return "the template could not be written";
      }
      cache.set(type, p);
      return null;
    },
    async remove(type) {
      const had = cache.delete(type);
      const dir = await folder("readwrite", false);
      try {
        await dir?.removeEntry?.(fileOf(type));
        return true;
      } catch {
        return had;
      }
    },
  };
}

let store = templateStore(projectsRoot, async () => (await projectsFolderName()) !== null);
/** the templates of this screen */
export const templates: TemplateStore = {
  read: () => store.read(),
  warm: () => store.warm(),
  ready: () => store.ready(),
  of: (t) => store.of(t),
  has: (t) => store.has(t),
  save: (t, x) => store.save(t, x),
  remove: (t) => store.remove(t),
};
/** the self test's folder in place of the Projects folder (templates read anew) */
export function useTemplateRoot(root: TemplateRoot, kept?: () => Promise<boolean>): void {
  store = templateStore(root, kept);
}
