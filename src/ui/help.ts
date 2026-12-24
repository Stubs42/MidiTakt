// Help: where the documentation of something is. The app's menus and the docs build share it, so a
// Help item always lands on the row the docs made for it.

/** the name of a series as the docs write it: `cv 3` is `cv n` */
export const seriesName = (name: string): string => name.replace(/^(.*\S) \d+$/, "$1 n");

/** which table of a module's reference a name is in: its input slots, its outputs; none is its controls */
export type RefPart = "in" | "out";

const CMP: Record<string, string> = { "<=": "le", ">=": "ge", "==": "eq", "!=": "ne", "<": "lt", ">": "gt", "=": "eq" };

/** the anchor of a name's row in a module's reference: an input slot `ref-in-…`, an output `ref-out-…`, a control `ref-…` (a sharp kept as `-sharp`, a flat as `-flat`, a comparison by its letters: `a<=b` is `a-le-b`) */
export const refAnchor = (name: string, part?: RefPart): string =>
  `ref-${part ? `${part}-` : ""}${seriesName(name.trim()).toLowerCase().replace(/♯/g, "-sharp").replace(/♭/g, "-flat").replace(/<=|>=|==|!=|<|>|=/g, (c) => `-${CMP[c]}-`).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")}`;

/** what a menu is about */
export interface HelpAbout {
  /** a module's kind (`type`, never the label the user gave it) */
  module?: string;
  /** a control, slot or output of that module, by the name its definition gives */
  name?: string;
  /** the table the name is in (an input slot, an output); none: a control */
  part?: RefPart;
  lane?: true;
  step?: true;
  track?: true;
  project?: true;
}

/** the page (relative to the app's page) of what a menu is about, at its place; what has no page of its own yet opens the start of the docs */
export function helpUrl(about: HelpAbout): string {
  if (about.step) return "docs/lanes/editing.html";
  if (about.lane) return "docs/lanes/settings.html";
  if (about.module) return `docs/modules/${about.module}.html${about.name ? `#${refAnchor(about.name, about.part)}` : ""}`;
  if (about.track) return "docs/working/tracks.html";
  if (about.project) return "docs/working/keeping.html";
  return "docs/index.html";
}
