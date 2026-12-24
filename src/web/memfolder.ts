// A folder in memory: the Node tests and the self test give it to the template store in place of the Projects folder.
import type { DirHandle } from "./folders.ts";

export type Tree = { [name: string]: Tree | string };

/** a folder in memory: directories are objects, files strings */
export function memoryFolder(tree: Tree, name = "Projects"): DirHandle {
  const dir: DirHandle = {
    name,
    async getDirectoryHandle(n: string, opts?: { create?: boolean }) {
      if (typeof tree[n] !== "object") {
        if (!opts?.create) throw new Error("NotFound");
        tree[n] = {};
      }
      return memoryFolder(tree[n] as Tree, n);
    },
    async getFileHandle(n: string, opts?: { create?: boolean }) {
      if (typeof tree[n] !== "string") {
        if (!opts?.create) throw new Error("NotFound");
        tree[n] = "";
      }
      return {
        name: n,
        async getFile() { return { text: async () => tree[n] as string }; },
        async createWritable() { let t = ""; return { async write(d: string) { t += d; }, async close() { tree[n] = t; } }; },
      };
    },
    async removeEntry(n: string) {
      if (!(n in tree)) throw new Error("NotFound");
      delete tree[n];
    },
    async *values() {
      for (const [n, v] of Object.entries(tree)) yield { kind: typeof v === "string" ? "file" : "directory", name: n };
    },
  };
  return dir;
}
