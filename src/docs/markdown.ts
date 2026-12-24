// User docs: the small Markdown of the pages in docs/user/. Headings, paragraphs, lists (one nested level),
// tables, `code`, code blocks between ``` lines, *emphasis*, **strong**, links, images and the callouts `> **Note**` / `> **Tip**`. Nothing else: any HTML in a page is shown as text. Links and images go through
// `link`, which the site uses to turn `x.md` into `x.html` and to reach the root from a page in a folder.

export interface Heading {
  level: 2 | 3;
  text: string;
  id: string;
}

export interface Rendered {
  html: string;
  headings: Heading[];
  title: string;
}

const escape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** the id of a heading: lower case, anything but letters and digits a dash */
export const slug = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** the inline rules on one line of text (escaped first: nothing of the source is markup but these rules) */
export function inline(text: string, link: (href: string) => string): string {
  return text
    .split(/(`[^`]*`)/)
    .map((part) => {
      if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) return `<code>${escape(part.slice(1, -1))}</code>`;
      return escape(part)
        .replace(/!\[([^\]]*)\]\(([^)\s]*)\)/g, (_, alt: string, href: string) => `<img alt="${alt}" src="${link(href)}">`)
        .replace(/\[([^\]]+)\]\(([^)\s]*)\)/g, (_, t: string, href: string) => `<a href="${link(href)}">${t}</a>`)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");
    })
    .join("");
}

const LIST = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const cells = (line: string): string[] => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** a page's Markdown as HTML, its ## and ### headings, and its title (the first #, which the template prints) */
export function markdown(text: string, link: (href: string) => string): Rendered {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const headings: Heading[] = [];
  const ids = new Map<string, number>();
  let title = "";
  let para: string[] = [];
  const flush = (): void => {
    if (para.length > 0) out.push(`<p>${inline(para.join(" "), link)}</p>`);
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      flush();
      i++;
      continue;
    }
    if (/^```/.test(line.trim())) {
      // a code block: the lines up to the closing ``` as they are (commands to type)
      flush();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) code.push(lines[i++]);
      i++;
      out.push(`<pre><code>${escape(code.join("\n"))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const t = h[2].trim();
      if (h[1].length === 1) {
        if (!title) title = t;
      } else {
        const base = slug(t) || "section";
        const n = (ids.get(base) ?? 0) + 1;
        ids.set(base, n);
        const id = n === 1 ? base : `${base}-${n}`;
        const level = h[1].length as 2 | 3;
        headings.push({ level, text: t, id });
        out.push(`<h${level} id="${id}">${inline(t, link)}</h${level}>`);
      }
      i++;
      continue;
    }
    if (line.startsWith(">")) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      const body = quote.join(" ");
      const kind = /^\*\*(Note|Tip)\*\*/.exec(body)?.[1];
      out.push(`<aside class="${kind ? kind.toLowerCase() : "note"}">${inline(body, link)}</aside>`);
      continue;
    }
    if (line.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      flush();
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c, link)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, link)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (LIST.test(line) && LIST.exec(line)![1].length < 2) {
      flush();
      const ordered = /\d/.test(LIST.exec(line)![2]);
      // items with their nested items (any deeper indentation is one level)
      const items: { text: string; sub: string[]; subOrdered: boolean }[] = [];
      while (i < lines.length && lines[i].trim() !== "") {
        const m = LIST.exec(lines[i]);
        if (m && m[1].length < 2) items.push({ text: m[3], sub: [], subOrdered: false });
        else if (m && items.length > 0) {
          const last = items.at(-1)!;
          if (last.sub.length === 0) last.subOrdered = /\d/.test(m[2]);
          last.sub.push(m[3]);
        } else if (items.length > 0) {
          const last = items.at(-1)!;
          if (last.sub.length > 0) last.sub[last.sub.length - 1] += ` ${lines[i].trim()}`;
          else last.text += ` ${lines[i].trim()}`;
        } else break;
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => {
        const st = it.subOrdered ? "ol" : "ul";
        const sub = it.sub.length > 0 ? `<${st}>${it.sub.map((s) => `<li>${inline(s, link)}</li>`).join("")}</${st}>` : "";
        return `<li>${inline(it.text, link)}${sub}</li>`;
      }).join("")}</${tag}>`);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return { html: out.join("\n"), headings, title };
}
