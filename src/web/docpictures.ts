// The pictures of the user docs: with `#docpictures` in the URL the page shows one Track per module kind, each
// module alone with its output slots shown, and says where they are (`window.docPictures`); scripts/docspictures.mjs takes a picture of each. The engine is the page's, no MIDI.
import type { RackApi } from "./app.ts";
import { MODULE_KINDS } from "../modules/registry.ts";
import { addModule, emptyChain } from "../ui/strip.ts";
import { setChoice, setConn, setKnob, setShowOuts } from "../ui/chain.ts";
import { parseLaneRange, setTuringTable } from "../modules/turing/ops.ts";
import { newStrip } from "../ui/project.ts";

declare global {
  interface Window {
    docPictures?: { type: string; id: string; name: string }[];
    docScene?: boolean;
  }
}

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** The first patch of the docs (docs/user/start/first-patch.md) as a user ends it: a Clock running, a Turing in sixteenths with a melody lane C3–C5 and a gated lane, both
 * randomized, a MIDI out; for the picture of the whole screen (`window.docScene`). */
async function firstPatch(api: RackApi): Promise<void> {
  let c = addModule(addModule(addModule({ ...emptyChain() }, "clock", 0), "turing", 1), "midi-out", 2);
  c = setChoice(c, "clock", "play", 1);
  c = setConn(c, "turing", { slot: "step" }, { module: "clock", out: "clock" });
  c = setKnob(c, "turing", "div", 6);
  const [low, high] = parseLaneRange(2, "C3 C5")!;
  c = setTuringTable(setTuringTable(setTuringTable(setTuringTable(c, "turing", "fmt", 0, 2), "turing", "snap", 0, 1), "turing", "low", 0, low), "turing", "high", 0, high);
  c = setTuringTable(c, "turing", "gated", 1, 1);
  c = setConn(setConn(c, "midi-out", { slot: "pitch" }, { module: "turing", out: "cv 1" }), "midi-out", { slot: "gate" }, { module: "turing", out: "cv 2" });
  const s = newStrip("Melody", 200, "doc-first");
  api.remote({ name: "First patch", settings: {}, strips: [{ ...s, chain: { ...c, track: s.chain.track } }] });
  for (let k = 0; k < 4; k++) await frame();
  const rnd = Array.from(document.querySelectorAll<HTMLButtonElement>("button.tu-act")).find((b) => b.textContent === "randomize");
  rnd?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 91 }));
  rnd?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 91 }));
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 91 }));
  for (let k = 0; k < 30; k++) await frame();
  window.docScene = true;
}

export async function run(api: RackApi): Promise<void> {
  if (location.hash.includes("first-patch")) return firstPatch(api);
  // one Track per module kind, and per page of a module with pages (a choice `page`, Drums): the pictures <type>.png, <type>-2.png, … (src/docs/site.ts shows them all)
  const names: string[] = [];
  const strips = MODULE_KINDS.flatMap((k, i) => {
    const first = addModule({ ...emptyChain() }, k.type, 0).modules[0];
    const pages = Math.max(1, first?.choices?.find((c) => c.id === "page")?.options.length ?? 1);
    return Array.from({ length: pages }, (_x, p) => {
      const s = newStrip(k.title, (i * 37) % 360, `doc${i}-${p}`);
      let chain = addModule({ ...s.chain }, k.type, 0);
      const m = chain.modules[0];
      if (m) chain = setShowOuts(chain, m.id, true);
      if (m && p > 0) chain = setChoice(chain, m.id, "page", p);
      names.push(p === 0 ? k.type : `${k.type}-${p + 1}`);
      return { ...s, chain };
    });
  });
  api.remote({ name: "Pictures", settings: {}, strips });
  // a picture shows the module alone: its colour bar is drawn in the line's grey (the modules here all have the one default hue, a blue line on every picture)
  document.documentElement.classList.add("docpictures");
  for (let k = 0; k < 4; k++) await frame();
  window.docPictures = api.rows().map((r, i) => ({ type: r.view.chain().modules[0]?.type ?? "", id: r.view.chain().modules[0]?.id ?? "", name: names[i] ?? "" })).filter((x) => x.type && x.name);
}
