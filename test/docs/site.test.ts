// User docs: the site — pages from docs/user/*.md through one template, the navigation from index.md, a page for every module, and what is wrong in the sources.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_NAME, buildSite, siteProblems } from "../../src/docs/site.ts";

const TEMPLATE = "<title>{{title}}</title><link href=\"{{root}}docs.css\"><nav>{{nav}}</nav><div class=toc>{{toc}}</div><main>{{content}}</main><footer>{{prev}}|{{next}}</footer>";
const src = (o: Record<string, string>): Map<string, string> => new Map(Object.entries(o));
const BASE = { "index.md": "# MidiTakt\n\n## Basics\n- [Lanes](lanes.md)\n\n## The modules\n", "lanes.md": "# Lanes\n\n## Locks\n\nsee [the start](index.md#basics)" };

test("a page: its title, the nav, its own headings, links to .html, previous and next", () => {
  const site = buildSite(src(BASE), TEMPLATE, new Map());
  const lanes = site.get("lanes.html")!;
  assert.ok(lanes.includes("<title>Lanes</title>"));
  assert.ok(lanes.includes(`href="index.html#basics"`), lanes);
  assert.match(lanes, /<nav>.*Basics.*<a[^>]*href="lanes.html"[^>]*>Lanes<\/a>/s);
  assert.match(lanes, /<div class=toc>.*href="#locks".*Locks/s);
  assert.match(lanes, /<footer>.*href="index.html".*\|/s);
  assert.ok(site.get("index.html")!.includes("<title>MidiTakt</title>"));
});

test("a page in a folder reaches the root: the stylesheet, its picture, the nav", () => {
  const site = buildSite(src({ ...BASE, "modules/turing.md": "# Turing\n\nA looping sequencer.\n\n{{reference}}\n" }), TEMPLATE, new Map([["turing", 1000]]));
  const t = site.get("modules/turing.html")!;
  assert.ok(t.includes(`href="../docs.css"`));
  assert.ok(t.includes(`src="../pictures/turing.png"`), t.slice(0, 400));
  assert.ok(t.includes(`href="../lanes.html"`), "the nav from a folder");
  assert.ok(t.includes(`id="ref-out-cv-n"`), "the reference in place");
});

test("every module has a page; one without a source says it is being written, with its reference", () => {
  const site = buildSite(src(BASE), TEMPLATE, new Map());
  const g = site.get("modules/gate.html")!;
  assert.ok(g.includes("This page is still being written."));
  assert.ok(g.includes("<table"));
  assert.match(site.get("index.html")!, /<nav>.*Sources.*Clock/s, "the modules by group in the nav");
});

test("the reference notes are in the table, not a list of their own", () => {
  const site = buildSite(src({ ...BASE, "modules/gate.md": "# Gate\n\n{{reference}}\n\n## Reference notes\n- **threshold**: where it opens\n" }), TEMPLATE, new Map());
  const g = site.get("modules/gate.html")!;
  assert.match(g, /<td>where it opens<\/td>/);
  assert.ok(!g.includes("<li><strong>threshold"));
});

test("a link with a scheme other than http, https or mailto is not passed", () => {
  const site = buildSite(src({ ...BASE, "lanes.md": "# Lanes\n\n[a](javascript:alert) [b](https://x.org)" }), TEMPLATE, new Map());
  const lanes = site.get("lanes.html")!;
  assert.ok(!lanes.includes("javascript:"));
  assert.ok(lanes.includes(`href="https://x.org"`));
});

test("the problems: a broken link or anchor, a missing note, a note for nothing, no picture", () => {
  const p = siteProblems(src({ ...BASE, "lanes.md": "# Lanes\n\n[x](gone.md) [y](index.md#nowhere)", "modules/turing.md": "# Turing\n\n## Reference notes\n- **wobble**: no\n" }), new Map([["gate", 1000]]));
  assert.ok(p.includes("lanes.md: no page gone.md"), p.join("\n"));
  assert.ok(p.includes("lanes.md: no place #nowhere in index.md"), p.join("\n"));
  assert.ok(p.includes("modules/turing.md: no note for out cv n"));
  assert.ok(p.includes("modules/turing.md: a note for wobble, which the module does not have"));
  assert.ok(p.includes("turing: no picture"));
  assert.ok(!p.includes("gate: no picture"));
});

test("notes by table: in/out keys count, a key for a table the name is not in is a problem", () => {
  const all = (extra: string) => new Map([["index.md", "# B\n\n## The modules\n"], ["modules/range.md", `# Range\n\n## Reference notes\n${extra}`]]);
  const probs = (extra: string) => siteProblems(all(extra), new Map([["range", 1000]])).filter((x) => x.startsWith("modules/range.md"));
  assert.ok(!probs("- **in pitch**: a\n").some((x) => x.includes("for in pitch")));
  assert.ok(probs("- **in pitch**: a\n").some((x) => x.includes("no note for out pitch")), probs("- **in pitch**: a\n").join("\n"));
  assert.ok(probs("- **out nothing**: a\n").some((x) => x.includes("a note for out nothing")));
});

test("the app's name is one setting: {{name}} in a page and in the template (the name may change)", () => {
  const site = buildSite(src({ ...BASE, "lanes.md": "# Lanes of {{name}}\n\n{{name}} plays them." }), "<title>{{name}}: {{title}}</title><main>{{content}}</main>", new Map());
  const t = site.get("lanes.html")!;
  assert.ok(t.includes(`<title>${APP_NAME}: Lanes of ${APP_NAME}</title>`), t);
  assert.ok(t.includes(`<p>${APP_NAME} plays them.</p>`), t);
  assert.ok(!t.includes("{{name}}"));
});

test("module pictures are at one scale: each as wide as it is against the widest module's (slim modules were much too big)", () => {
  const pics = new Map([["turing", 2000], ["gate", 200], ["screen-first-patch", 4000]]);
  const site = buildSite(src(BASE), TEMPLATE, pics);
  assert.match(site.get("modules/turing.html")!, /<figure[^>]*style="--w: 1"[^>]*>.*src="..\/pictures\/turing.png"/);
  assert.match(site.get("modules/gate.html")!, /<figure[^>]*style="--w: 0.1"[^>]*>.*src="..\/pictures\/gate.png"/, "a picture that is no module does not count");
});

test("a page names its part (and a module page its group) for the template's {{part}}", () => {
  const site = buildSite(src(BASE), "<p class=part>{{part}}</p><main>{{content}}</main>", new Map());
  assert.ok(site.get("lanes.html")!.includes("<p class=part>Basics</p>"));
  assert.ok(site.get("modules/gate.html")!.includes("<p class=part>The modules · Modulators</p>"), site.get("modules/gate.html")!.slice(0, 200));
});

test("a module with pages shows a picture of every page, each named under it (Drums)", () => {
  const site = buildSite(src(BASE), TEMPLATE, new Map([["drums", 1000], ["drums-2", 1000], ["drums-3", 1000], ["drums-4", 1000]]));
  const d = site.get("modules/drums.html")!;
  for (const p of ["drums.png", "drums-2.png", "drums-3.png", "drums-4.png"]) assert.ok(d.includes(`src="../pictures/${p}"`), p);
  assert.match(d, /<figcaption>map<\/figcaption>.*<figcaption>gate<\/figcaption>.*<figcaption>curve<\/figcaption>.*<figcaption>heat<\/figcaption>/s);
  assert.ok(!site.get("modules/turing.html")!.includes("figcaption"), "one page, no caption");
});

test("the start page lists the modules under their part, by group, as the nav does", () => {
  const main = /<main>([\s\S]*)<\/main>/.exec(buildSite(src(BASE), TEMPLATE, new Map()).get("index.html")!)![1];
  assert.match(main, /<h3[^>]*>Sources<\/h3>\s*<ul>.*href="modules\/clock.html"/s, main);
  assert.match(main, /Processors.*Modulators.*Outputs/s);
});
