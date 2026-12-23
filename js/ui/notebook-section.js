// The Notebook section: the copy buttons and the handling paragraph (panel); in the Notebook part,
// the two figures as they go into the block, side by side, then the block itself, editable. The
// block's HTML rules are notebook.js's.
import { assembleModel, buildBlock, blockText, handlingWords } from "../notebook.js";
import { changed } from "../store.js";
import { $, h, flash } from "./dom.js";
import { tablesOf, fractionsOf, remember } from "./model.js";
import { figuresKey, figureUrls } from "./figures.js";

/** The block with each figure replaced by a line saying where to paste it. */
function withoutImages(root) {
  for (const img of Array.from(root.getElementsByTagName("img"))) {
    const p = document.createElement("p");
    p.textContent = `[${img.getAttribute("alt") || "Figure"}: paste the image here]`;
    (img.parentElement?.tagName === "P" ? img.parentElement : img).replaceWith(p);
  }
  return root;
}

export function mountNotebook(store) {
  const block = $("block");
  const setForm = (change) => {
    const form = store.get().form;
    const next = { ...form, ...change(form) };
    remember(next);
    store.set({ form: next });
  };

  // ---- the paragraph, and the optional words its wording uses
  $("handling").addEventListener("input", (e) => setForm(() => ({ handling: e.target.value })));
  const words = new Map();
  function renderWords(s) {
    const wanted = handlingWords(s.form.handling);
    const keys = wanted.map((w) => w.key).join(" ");
    if (keys !== renderWords.keys) {
      renderWords.keys = keys;
      words.clear();
      $("handling-words").replaceChildren(...wanted.map((w) => {
        const input = h("input", {
          type: "text",
          on: { input: (e) => setForm((f) => ({ values: { ...f.values, [w.key]: e.target.value } })) },
        });
        words.set(w.key, input);
        return h("label", { className: "field" },
          h("span", { className: "lab" }, w.label, h("small", { className: "src" }, "remembered")), input);
      }));
    }
    for (const [key, input] of words) if (document.activeElement !== input) input.value = s.form.values[key] ?? "";
    if (document.activeElement !== $("handling")) $("handling").value = s.form.handling;
  }

  // ---- the block: rebuilt from the run and the choices unless edited by hand
  block.addEventListener("input", () => store.set({ blockDirty: true }));
  $("rebuild-block").addEventListener("click", () => {
    store.set({ blockDirty: false });
    rebuild();
  });

  function rebuild() {
    const s = store.get();
    if (!s.run || s.blockDirty) return;
    const f = s.figures;
    const root = buildBlock(document, assembleModel({
      result: s.run, summary: s.summary, tables: tablesOf(s), form: s.form, fractions: fractionsOf(s),
      figures: { overview: f.overview, focus: f.focus }, baseline: s.baseline,
    }));
    block.replaceChildren(...root.childNodes);
  }

  let blockTimer = 0;
  const scheduleBlock = () => {
    clearTimeout(blockTimer);
    blockTimer = setTimeout(rebuild, 150);
  };
  let figureTimer = 0;
  const scheduleFigures = () => {
    clearTimeout(figureTimer);
    figureTimer = setTimeout(() => {
      const s = store.get();
      if (s.run && figuresKey(s) !== s.figures.key) store.set({ figures: figureUrls(s) });
    }, 400);
  };

  // ---- copying
  /** Puts the block on the clipboard; resolves { ok, text } with the sentence that says how it went. */
  async function copyEntry(withImages) {
    try {
      const s = store.get();
      // the block shows the current figures and choices before it is read
      if (s.run && figuresKey(s) !== s.figures.key) store.set({ figures: figureUrls(s) });
      if (!store.get().blockDirty) rebuild();
      const root = block.cloneNode(true);
      for (const a of ["id", "class", "contenteditable", "spellcheck", "aria-label"]) root.removeAttribute(a);
      if (!withImages) withoutImages(root);
      const html = root.innerHTML;
      const text = blockText(root);
      remember(store.get().form);
      if (window.ClipboardItem && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        })]);
      } else {
        // Older browsers: copy the selection, which carries the rich content too.
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(block);
        sel.removeAllRanges();
        sel.addRange(range);
        if (!document.execCommand("copy")) throw new Error("copy refused");
        sel.removeAllRanges();
      }
      return {
        ok: true,
        text: withImages
          ? "Copied the block with both figures. Paste it into the notebook page."
          : "Copied the block without the figures. Paste it, then copy each figure from its part.",
      };
    } catch (err) {
      console.error(err);
      return { ok: false, text: "This browser blocked copying. Select the block in the Notebook part and copy it by hand." };
    }
  }
  async function copyBlock(btn, withImages) {
    const { ok, text } = await copyEntry(withImages);
    flash(btn, ok);
    $("copy-status").textContent = text;
  }
  $("copy-block").addEventListener("click", (e) => copyBlock(e.currentTarget, true));
  $("copy-block-text").addEventListener("click", (e) => copyBlock(e.currentTarget, false));

  let lastTables = null;
  let lastFractions = null;
  const renderNotebook = function renderNotebook(s, before) {
    if (!s.run) return;
    if (changed(s, before, "run", "form")) renderWords(s);
    if (changed(s, before, "blockDirty")) $("block-dirty").hidden = !s.blockDirty;
    const tables = tablesOf(s);
    const fractions = fractionsOf(s);
    if (tables !== lastTables || fractions !== lastFractions || changed(s, before, "run", "form", "figures", "blockDirty")) {
      if (changed(s, before, "run")) rebuild();
      else scheduleBlock();
    }
    lastTables = tables;
    lastFractions = fractions;
    if (changed(s, before, "run", "overview", "focus", "style")) scheduleFigures();
  };
  renderNotebook.copyEntry = copyEntry; // the Download menu's Copy for ELN uses the same copy
  return renderNotebook;
}
