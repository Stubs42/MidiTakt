// User docs: the Markdown subset of the pages (docs/user/*.md): no HTML passes through, links are rewritten by the caller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { markdown } from "../../src/docs/markdown.ts";

const L = (href: string): string => `LINK(${href})`;
const md = (text: string) => markdown(text, L);

test("the first # heading is the title and not in the html; ## and ### get ids and are listed", () => {
  const r = md("# The title\n\n## A b\n\ntext\n\n### C, d!\n");
  assert.equal(r.title, "The title");
  assert.ok(!r.html.includes("<h1"));
  assert.ok(r.html.includes(`<h2 id="a-b">A b</h2>`), r.html);
  assert.ok(r.html.includes(`<h3 id="c-d">C, d!</h3>`), r.html);
  assert.deepEqual(r.headings, [{ level: 2, text: "A b", id: "a-b" }, { level: 3, text: "C, d!", id: "c-d" }]);
});

test("a repeated heading gets -2", () => {
  assert.deepEqual(md("## X\n\n## X\n").headings.map((h) => h.id), ["x", "x-2"]);
});

test("paragraphs are split by blank lines; lines of one paragraph join", () => {
  assert.equal(md("one\ntwo\n\nthree").html, "<p>one two</p>\n<p>three</p>");
});

test("lists, numbered lists and one nested level", () => {
  assert.equal(md("- a\n- b").html, "<ul><li>a</li><li>b</li></ul>");
  assert.equal(md("1. a\n2. b").html, "<ol><li>a</li><li>b</li></ol>");
  assert.equal(md("- a\n  - x\n  - y\n- b").html, "<ul><li>a<ul><li>x</li><li>y</li></ul></li><li>b</li></ul>");
  assert.equal(md("- a\n      - deep").html, "<ul><li>a<ul><li>deep</li></ul></li></ul>");
});

test("a table with a head", () => {
  assert.equal(md("| a | b |\n|---|---|\n| 1 | 2 |").html, "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>");
});

test("inline: code, emphasis, strong, links and images through the rewrite", () => {
  assert.equal(md("`a*b` *em* **st** [t](x.md) ![alt](p.png)").html, `<p><code>a*b</code> <em>em</em> <strong>st</strong> <a href="LINK(x.md)">t</a> <img alt="alt" src="LINK(p.png)"></p>`);
});

test("a note and a tip", () => {
  assert.equal(md("> **Note** look here").html, `<aside class="note"><strong>Note</strong> look here</aside>`);
  assert.equal(md("> **Tip** try this").html, `<aside class="tip"><strong>Tip</strong> try this</aside>`);
});

test("HTML is shown as text, never passed through", () => {
  assert.equal(md("<script>alert(1)</script> & co").html, "<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</p>");
  assert.equal(md("[x](javascript:alert(1)\" onclick=\"y)").html.includes(`onclick="`), false);
});

test("a code block between ``` lines: kept as it is, escaped, no inline rules", () => {
  const r = markdown("Run:\n\n```\ncd MidiTakt\nENGINE=server npm run *app* <x>\n```\n\nThen open it.", (h) => h);
  assert.ok(r.html.includes("<pre><code>cd MidiTakt\nENGINE=server npm run *app* &lt;x&gt;</code></pre>"), r.html);
  assert.ok(r.html.includes("<p>Then open it.</p>"), r.html);
});
