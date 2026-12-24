// Undo of one's own: what an undo or a redo left (changed since on another screen) is named for the asker's status line: the value, its module and its Track.
import type { ProjectCore, Seg } from "./units.ts";

type Named = { id?: string; name?: string; label?: string; title?: string };
const keyOf = (s: Seg | undefined): string | undefined => (typeof s === "object" ? s.k : undefined);
const find = (list: unknown, k: string | undefined): Named | undefined => (Array.isArray(list) && k !== undefined ? (list as Named[]).find((x) => x?.id === k || x?.name === k) : undefined);
const segText = (s: Seg): string => (typeof s === "object" ? s.k : String(s));

/** "<what> of <module> in <Track>", "<module> in <Track>", "<Track>", else the path. */
export function leftText(core: ProjectCore, at: readonly Seg[]): string {
  if (at[0] !== "tracks") return at.map(segText).join(" › ");
  const tk = keyOf(at[1]);
  const track = core.tracks.find((t) => t.id === tk);
  const trackName = track?.name ?? tk ?? "?";
  if (at.length <= 2) return trackName;
  if (at[2] !== "chain" || at[3] !== "modules" || at.length < 5) return `${at.slice(2).map(segText).join(" › ")} in ${trackName}`;
  const mk = keyOf(at[4]);
  const mod = find(track?.chain.modules, mk) as (Named & Record<string, unknown>) | undefined;
  const modName = mod?.title ?? mk ?? "?";
  if (at.length === 5) return `${modName} in ${trackName}`;
  const part = at[5];
  const item = typeof part === "string" ? find(mod?.[part], keyOf(at[6])) : undefined;
  const what = item ? (item.name ?? item.label ?? item.id ?? "?") : keyOf(at[6]) ?? String(part);
  return `${what} of ${modName} in ${trackName}`;
}
