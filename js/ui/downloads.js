// The Download menu in the top bar: Copy for ELN, the two figures as PNGs, the curves as CSVs, and the method and
// run log as text. Each item but the first saves one file. And the How to export note beside it.
import { methodOutline } from "../unicorn.js";
import { buildTable, toCsv } from "../table.js";
import { summaryText } from "../summary.js";
import { runRows } from "../notebook.js";
import { $, h, save } from "./dom.js";
import { baseName } from "./model.js";
import { downloadFigure } from "./figures.js";

const CSV_STEP = 0.01; // ml per CSV row

function methodText(s) {
  const run = s.run;
  let outline = "";
  try {
    outline = methodOutline(run.methodXml);
  } catch (err) {
    console.warn("Method outline failed", err);
  }
  return [
    ...runRows(run).map(([k, v]) => `${`${k}:`.padEnd(17)}${v}`),
    "",
    ...summaryText(s.summary, s.form.buffers),
    "METHOD VARIABLES",
    ...run.variables.map((v) => `  ${v.name}: ${v.value} ${v.unit}`.trimEnd()),
    "",
    "METHOD OUTLINE (breakpoints in the block's base unit)",
    outline || "  (not found in export)",
    "",
    "RUN LOG",
    "        ml       min  Entry",
    ...run.runLog.map((e) => `${e.volume.toFixed(3).padStart(10)}${e.time.toFixed(3).padStart(10)}  ${e.text}`),
    "",
  ].join("\r\n");
}

/** A small menu: the button opens it, Escape or a click elsewhere closes it, arrows move along it. */
export function popover(button, panel) {
  const close = (focus) => {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus();
  };
  button.addEventListener("click", () => {
    const open = panel.hidden;
    for (const p of document.querySelectorAll(".popover")) p.hidden = true;
    for (const b of document.querySelectorAll("[aria-expanded]")) b.setAttribute("aria-expanded", "false");
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) panel.querySelector("button:not(:disabled), input")?.focus();
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return close(true);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...panel.querySelectorAll(".menu-item:not(:disabled)")];
    const at = items.indexOf(document.activeElement);
    const next = items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) close(false);
  });
  return close;
}

export function mountDownloads(store, { onStatus, copyEntry }) {
  popover($("howto-button"), $("howto"));
  const menu = $("downloads");
  const close = popover($("download-button"), menu);
  const opts = { time: false, cv: false, elution: false, hires: true };

  const tableOptions = (s) => ({
    step: CSV_STEP,
    xmin: opts.elution ? s.focus.range[0] : null,
    xmax: opts.elution ? s.focus.range[1] : null,
    addTime: opts.time,
    addCV: opts.cv,
  });

  const run = (f) => async () => {
    close(true);
    try {
      await f(store.get());
    } catch (err) {
      console.error(err);
      onStatus(`Download failed: ${err.message || err}`, true);
    }
  };
  const item = (label, note, f) => h("button", { type: "button", className: "menu-item", attrs: { role: "menuitem" }, on: { click: run(f) } },
    label, h("span", { className: "menu-note" }, note));
  const tick = (key, label) => h("label", { className: "check" },
    h("input", { type: "checkbox", checked: opts[key], on: { change: (e) => { opts[key] = e.target.checked; } } }), label);

  // Copying, unlike the rest, saves no file. The menu closes on the click, so the outcome shows in
  // a note under the Download button for a few seconds (the Notebook panel's status may be off screen).
  const note = $("eln-notice");
  let noteTimer = 0;
  const copyForEln = async () => {
    close(true);
    const { ok, text } = await copyEntry(true);
    note.replaceChildren(h("p", { className: ok ? "" : "error" }, text));
    note.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note.hidden = true; }, ok ? 4000 : 8000);
  };

  menu.replaceChildren(
    h("button", { type: "button", className: "menu-item", attrs: { role: "menuitem" }, on: { click: copyForEln } },
      "Copy for ELN", h("span", { className: "menu-note" }, "Copies the notebook entry, to paste into the LabArchives ELN.")),
    h("div", { className: "menu-sep" }),
    item("Overview chromatogram (PNG)", "As copied, at the size chosen in Overview.", (s) => downloadFigure(s, "overview", opts.hires ? 2 : 1)),
    item("Elution chromatogram (PNG)", "The figure the Elution section sets.", (s) => downloadFigure(s, "focus", opts.hires ? 2 : 1)),
    h("div", { className: "menu-sep" }),
    item("Selected curves (CSV)", "The overview figure's curves, every 0.01 ml.", (s) => {
      const names = new Set(s.overview.curves);
      const t = buildTable(s.run, s.curves.filter((c) => names.has(c.name)), tableOptions(s));
      save(new Blob([toCsv(t)], { type: "text/csv" }), `${baseName(s.run)}_selected_curves.csv`);
    }),
    item("All curves (CSV)", "Every curve in the export, every 0.01 ml.", (s) => {
      const t = buildTable(s.run, s.curves, tableOptions(s));
      save(new Blob([toCsv(t)], { type: "text/csv" }), `${baseName(s.run)}_all_curves.csv`);
    }),
    item("Method and run log (TXT)", "Inlets, fractions, phases, variables, the method outline and the run log.", (s) => {
      save(new Blob([methodText(s)], { type: "text/plain" }), `${baseName(s.run)}_method.txt`);
    }),
    h("div", { className: "menu-sep" }),
    h("div", { className: "menu-options" },
      h("p", { className: "menu-head" }, "CSVs"),
      tick("time", "Time column (min)"),
      tick("cv", "Column volumes (CV)"),
      tick("elution", "Only the elution figure's range"),
      h("p", { className: "menu-head" }, "PNGs"),
      tick("hires", "Twice the size (3200 px wide)")),
  );

  return function renderDownloads(s, before) {
    if (!before || s.run !== before.run) $("download-menu").hidden = !s.run;
  };
}
