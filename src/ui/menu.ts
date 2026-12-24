// The menu builder: every right-click menu is ordered, and its lines placed, by one list (src/ui/menuorder.ts).
// A menu only hands over its items, each with a key (its label without the part that changes); the builder sorts them along the list, puts a line where the list has one between
// two items the menu has, and drops the lines a menu placed itself. Items of one run (`series`: the voices, the options of a choice, the lists made from data) keep their order and
// their own lines. No DOM here.

/** What the builder needs of a menu item. */
export interface MenuEntry {
  key: string;
  sep?: boolean;
  /** the way up to a wider menu (the path to Project) */
  chain?: boolean;
  /** one of several items of the same key that keep their order (a run); a `sep` with it is a line inside the run */
  series?: boolean;
}

/** The list, read: the place of each key and the places of the lines (on the same scale), and the keys that stand twice. */
export interface MenuOrder {
  index: ReadonlyMap<string, number>;
  lines: readonly number[];
  repeated: string[];
}

/** Read the list: one key per line (trimmed); empty lines and `#` lines are skipped; `---` is a line. */
export function parseMenuOrder(text: string): MenuOrder {
  const index = new Map<string, number>();
  const lines: number[] = [];
  const repeated: string[] = [];
  let at = 0;
  for (const raw of text.split("\n")) {
    const key = raw.trim();
    if (key === "" || key.startsWith("#")) continue;
    if (key === "---") lines.push(at);
    else if (index.has(key)) repeated.push(key);
    else index.set(key, at);
    at++;
  }
  return { index, lines, repeated };
}

let recorder: ((keys: readonly string[]) => void) | null = null;

/** While set, every menu that is built gives its keys, as they came, to `sink` (`---` for a line the menu placed itself): to seed the list from the menus as they are. */
export function recordMenus(sink: ((keys: readonly string[]) => void) | null): void {
  recorder = sink;
}

/**
 * The items of one menu in the order of the list, with its lines: `line` is the item that stands for a line. A line the menu placed itself is dropped (unless it is inside a run);
 * a second item of a key is dropped (warned "repeated"); a key the list does not name stands just above the list's line before the path (or at the end; warned "unlisted"). No line
 * stands first, last or next to another.
 */
export function buildMenu<T extends MenuEntry>(items: readonly T[], line: T, order: MenuOrder, warn?: (key: string, why: "unlisted" | "repeated") => void): T[] {
  recorder?.(items.map((x) => (x.sep && !x.series ? "---" : x.key)));
  const firstPath = items.find((x) => x.chain && !x.sep);
  const pathAt = firstPath ? order.index.get(firstPath.key) : undefined;
  const unlistedAt = pathAt === undefined ? Infinity : Math.max(-Infinity, ...order.lines.filter((l) => l < pathAt)) - 0.5;
  const placed: { item: T; at: number; n: number }[] = [];
  const seen = new Set<string>();
  items.forEach((item, n) => {
    if (item.sep && !item.series) return;
    if (!item.series) {
      if (seen.has(item.key)) {
        warn?.(item.key, "repeated");
        return;
      }
      seen.add(item.key);
    }
    let at = order.index.get(item.key);
    if (at === undefined) {
      if (!item.sep) warn?.(item.key, "unlisted");
      at = Number.isFinite(unlistedAt) ? unlistedAt : pathAt === undefined ? Infinity : pathAt - 0.5;
    }
    placed.push({ item, at, n });
  });
  placed.sort((a, b) => a.at - b.at || a.n - b.n);
  const out: T[] = [];
  let last: number | null = null;
  for (const p of placed) {
    if (p.item.sep) {
      if (out.length > 0 && !out[out.length - 1].sep) out.push(p.item);
      continue;
    }
    if (last !== null && last !== p.at && out.length > 0 && !out[out.length - 1].sep && order.lines.some((l) => l > last! && l < p.at)) out.push(line);
    out.push(p.item);
    last = p.at;
  }
  while (out.length > 0 && out[out.length - 1].sep) out.pop();
  return out;
}

const warned = new Set<string>();
/** Every warning the builder gave (once per key and reason): the selftest reads it. */
export const menuWarnings: string[] = [];

/** The builder's warning, once per key and reason, on the console. */
export function warnOnce(key: string, why: "unlisted" | "repeated"): void {
  const id = `${why}: ${key}`;
  if (warned.has(id)) return;
  warned.add(id);
  menuWarnings.push(id);
  console.warn(`menu: ${why} key "${key}" (src/ui/menuorder.ts)`);
}
