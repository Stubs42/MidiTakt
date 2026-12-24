// User docs: the site. Every page of docs/user/ through one template; the navigation from index.md (its ##
// headings are the parts, its linked list items the pages); under "The modules" a page for every module kind, written or not; and what is wrong in the sources. The look is the
// template's and the stylesheet's alone: nothing here says how a page looks.
import { APP_NAME } from "../brand.ts";
import { posix } from "node:path";
import { MODULE_KINDS } from "../modules/registry.ts";
import type { Role } from "../modules/types.ts";
import { markdown } from "./markdown.ts";
import { noteKeys, referenceHtml, referenceRows, referenceNotes, sample } from "./reference.ts";

const GROUPS: [Role, string][] = [["source", "Sources"], ["processor", "Processors"], ["modulator", "Modulators"], ["output", "Outputs"], ["comment", "Comments"]];
const MODULES_PART = "The modules";
const STILL = "This page is still being written.";

interface Entry {
  part: string;
  group?: string;
  title: string;
  /** the source's path, relative to docs/user/ (`lanes.md`, `modules/turing.md`) */
  path: string;
}

const html = (p: string): string => p.replace(/\.md$/, ".html");
const moduleType = (p: string): string | null => /^modules\/([^/]+)\.md$/.exec(p)?.[1] ?? null;
const kinds = (): typeof MODULE_KINDS => MODULE_KINDS;

/** the pictures: name → width in pixels (module pictures are named by their kind; all are as high) */
export type Pictures = ReadonlyMap<string, number>;

/** a module picture's width as a share of the widest module's, so every module shows at one scale (slim modules were much too big) */
function pictureWidth(pictures: Pictures, type: string): string {
  const widest = Math.max(...kinds().map((k) => pictures.get(k.type) ?? 0));
  const w = pictures.get(type) ?? 0;
  return widest > 0 ? String(Math.round((w / widest) * 1000) / 1000) : "1";
}

/** the pages in order: index.md, then the navigation's */
function entries(sources: Map<string, string>): Entry[] {
  const list: Entry[] = [];
  let part = "";
  for (const line of (sources.get("index.md") ?? "").split("\n")) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      part = h[1].trim();
      if (part === MODULES_PART) {
        for (const [role, group] of GROUPS) {
          for (const k of kinds().filter((x) => x.role === role).sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }))) list.push({ part, group, title: k.title, path: `modules/${k.type}.md` });
        }
      }
      continue;
    }
    const l = /^\s*[-*]\s+\[([^\]]+)\]\(([^)#\s]+\.md)\)/.exec(line);
    if (l && part !== MODULES_PART) list.push({ part, title: l[1], path: l[2] });
  }
  return list;
}

/** index.md with the modules' part filled in: a `### group` and its modules' links each */
function withModules(text: string, nav: Entry[]): string {
  const groups = new Map<string, Entry[]>();
  for (const e of nav) if (e.part === MODULES_PART && e.group) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  const list = [...groups].map(([g, es]) => `### ${g}\n${es.map((e) => `- [${e.title}](${e.path})`).join("\n")}\n`).join("\n");
  return text.replace(new RegExp(`^##\\s+${MODULES_PART}\\s*$`, "m"), (h) => `${h}\n\n${list}`);
}

/** a page's source: written, or made for a module that has none yet */
function source(sources: Map<string, string>, p: string): string | undefined {
  const s = sources.get(p);
  if (s !== undefined) return s;
  const type = moduleType(p);
  const k = type ? kinds().find((x) => x.type === type) : undefined;
  return k ? `# ${k.title}\n\n${k.note.charAt(0).toUpperCase()}${k.note.slice(1)}.\n\n> **Note** ${STILL}\n\n{{reference}}\n` : undefined;
}

/** every page: the written ones and one per module kind */
function pages(sources: Map<string, string>): string[] {
  return [...new Set([...sources.keys(), ...kinds().map((k) => `modules/${k.type}.md`)])].filter((p) => p.endsWith(".md")).sort();
}

/** the source without its `## Reference notes` (they go into the reference's table) */
const withoutNotes = (text: string): string => text.replace(/^##\s+Reference notes\s*\n[\s\S]*?(?=^##\s|(?![\s\S]))/m, "");

/** a link of a page as the site has it: .md → .html; a scheme other than http, https or mailto is not passed */
function linkOf(href: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return /^(https?|mailto):/i.test(href) ? href : "#";
  return href.replace(/\.md(#|$)/, ".html$1");
}

const escapeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** the content of a page and its ## headings */
function render(sources: Map<string, string>, p: string, pictures: Pictures): ReturnType<typeof markdown> {
  const text = source(sources, p) ?? "";
  const r = markdown(withoutNotes(text), linkOf);
  const type = moduleType(p);
  if (!type || !kinds().some((k) => k.type === type)) return r;
  const root = "../";
  const reference = referenceHtml(type, referenceNotes(text), linkOf);
  let body = r.html.includes("<p>{{reference}}</p>") ? r.html.replace("<p>{{reference}}</p>", () => reference) : `${r.html}\n${reference}`;
  if (pictures.has(type)) body = `${modulePictures(pictures, type, r.title, root)}\n${body}`;
  return { ...r, html: body };
}

/** a module's pictures: one, or one for every page of a module with pages (a choice `page`; the pictures `<type>.png`, `<type>-2.png`, …), each with the page's name */
function modulePictures(pictures: Pictures, type: string, title: string, root: string): string {
  const pages = sample(type).choices?.find((c) => c.id === "page")?.options ?? [];
  const one = (name: string, caption: string): string =>
    `<figure class="module-picture" style="--w: ${pictureWidth(pictures, name)}"><a href="${root}pictures/${name}.png"><img alt="${escapeText(caption ? `${title}: ${caption}` : title)}" src="${root}pictures/${name}.png"></a>${caption ? `<figcaption>${escapeText(caption)}</figcaption>` : ""}</figure>`;
  if (pages.length < 2) return one(type, "");
  return pages.map((caption, i) => (i === 0 ? type : `${type}-${i + 1}`)).filter((name) => pictures.has(name)).map((name, i) => one(name, pages[i])).join("\n");
}

function navHtml(list: Entry[], here: string, root: string): string {
  const out: string[] = [];
  let part: string | null = null;
  let group: string | undefined;
  const close = (): void => {
    if (group !== undefined) out.push("</ul></li>");
    group = undefined;
  };
  for (const e of list) {
    if (e.part !== part) {
      close();
      if (part !== null) out.push("</ul></div>");
      part = e.part;
      out.push(`<div class="part"><p class="part-title">${escapeText(e.part)}</p><ul>`);
    }
    if (e.group !== group) {
      close();
      if (e.group !== undefined) out.push(`<li class="group"><span>${escapeText(e.group)}</span><ul>`);
      group = e.group;
    }
    out.push(`<li><a href="${root}${html(e.path)}"${e.path === here ? ' class="here" aria-current="page"' : ""}>${escapeText(e.title)}</a></li>`);
  }
  close();
  if (part !== null) out.push("</ul></div>");
  return out.join("");
}

/** the site: `web/docs/` paths → HTML */
/** the name of the app in the page template (`{{name}}`); the pages themselves write MidiTakt, so they read right on GitHub too */
export { APP_NAME };
const named = (text: string): string => text.replaceAll("{{name}}", APP_NAME);

export function buildSite(given: Map<string, string>, givenTemplate: string, pictures: Pictures): Map<string, string> {
  const sources = new Map([...given].map(([p, text]) => [p, named(text)]));
  const template = named(givenTemplate);
  const nav = entries(sources);
  // the start page lists the modules under their part as the nav does: by group, from the module definitions
  const start = sources.get("index.md");
  if (start !== undefined) sources.set("index.md", withModules(start, nav));
  const order = ["index.md", ...nav.map((e) => e.path).filter((p) => p !== "index.md")];
  const titleOf = (p: string): string => nav.find((e) => e.path === p)?.title ?? markdown(source(sources, p) ?? "", linkOf).title;
  const out = new Map<string, string>();
  for (const p of pages(sources)) {
    const depth = p.split("/").length - 1;
    const root = "../".repeat(depth);
    const r = render(sources, p, pictures);
    // (a page's links are written from where it is: as they are; the template's are from the root)
    const at = order.indexOf(p);
    const step = (q: string | undefined, rel: string): string => (q === undefined ? "" : `<a class="${rel}" rel="${rel}" href="${root}${html(q)}">${escapeText(titleOf(q))}</a>`);
    const toc = r.headings.filter((h) => h.level === 2).map((h) => `<li><a href="#${h.id}">${escapeText(h.text)}</a></li>`).join("");
    const entry = nav.find((e) => e.path === p);
    const fill: Record<string, string> = {
      part: escapeText(entry ? [entry.part, entry.group].filter(Boolean).join(" · ") : ""),
      title: escapeText(r.title || titleOf(p)),
      root,
      nav: navHtml(nav, p, root),
      toc: toc ? `<ul>${toc}</ul>` : "",
      prev: at > 0 ? step(order[at - 1], "prev") : "",
      next: at >= 0 && at < order.length - 1 ? step(order[at + 1], "next") : "",
      content: r.html,
    };
    out.set(html(p), template.replace(/\{\{(part|title|root|nav|toc|prev|next|content)\}\}/g, (_, k: string) => fill[k]));
  }
  return out;
}

/** what is wrong in the sources: broken links and places, reference notes missing or for names a module does not have, modules without a picture */
export function siteProblems(sources: Map<string, string>, pictures: Pictures): string[] {
  const problems: string[] = [];
  const all = new Set(pages(sources));
  const places = new Map<string, Set<string>>();
  const placesOf = (p: string): Set<string> => {
    let s = places.get(p);
    if (!s) {
      s = new Set(markdown(withoutNotes(source(sources, p) ?? ""), linkOf).headings.map((h) => h.id));
      const type = moduleType(p);
      if (type && kinds().some((k) => k.type === type)) {
        const r = referenceRows(type);
        for (const row of [...r.inputs, ...r.controls, ...r.outputs]) s.add(row.anchor);
      }
      places.set(p, s);
    }
    return s;
  };
  for (const [p, text] of [...sources].sort()) {
    if (!p.endsWith(".md")) continue;
    const dir = posix.dirname(p);
    for (const m of text.matchAll(/(!?)\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const href = m[2];
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      const [target, anchor] = href.split("#") as [string, string | undefined];
      const to = target === "" ? p : posix.normalize(posix.join(dir, target));
      if (m[1] === "!") {
        const pic = /^pictures\/(.+)\.png$/.exec(to)?.[1];
        if (pic !== undefined && !pictures.has(pic)) problems.push(`${p}: no picture ${target}`);
        continue;
      }
      if (!to.endsWith(".md")) continue;
      if (!all.has(to)) {
        problems.push(`${p}: no page ${target}`);
        continue;
      }
      if (anchor && !placesOf(to).has(anchor)) problems.push(`${p}: no place #${anchor} in ${to}`);
    }
    const type = moduleType(p);
    if (type && kinds().some((k) => k.type === type)) {
      const notes = referenceNotes(text);
      const r = referenceRows(type);
      const rows = [...r.inputs, ...r.controls, ...r.outputs];
      for (const row of rows) if (!noteKeys(row).some((k) => notes.has(k))) problems.push(`${p}: no note for ${noteKeys(row)[0]}`);
      const keys = new Set(rows.flatMap(noteKeys));
      for (const key of notes.keys()) if (!keys.has(key)) problems.push(`${p}: a note for ${key}, which the module does not have`);
    }
  }
  for (const k of kinds()) if (!pictures.has(k.type)) problems.push(`${k.type}: no picture`);
  return problems;
}

/** the module kinds whose page is not written yet */
export const unwrittenModules = (sources: Map<string, string>): string[] => kinds().filter((k) => !sources.has(`modules/${k.type}.md`)).map((k) => k.type);
