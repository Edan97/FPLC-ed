// The Run section: the file and the run in it (panel), and the Run part of the column (the
// details, the method variables and the run log).
import { runRows } from "../notebook.js";
import { changed } from "../store.js";
import { $, h, headRow, row, tableText, copyText } from "./dom.js";

export function mountRun(store, { chooseFile, openRun }) {
  $("choose").addEventListener("click", chooseFile);
  $("open-another").addEventListener("click", chooseFile);
  $("open-another-2").addEventListener("click", chooseFile);
  // Navigate rather than reload so browsers don't restore the previous form state.
  $("reset").addEventListener("click", () => location.replace(location.pathname));
  $("run-select").addEventListener("change", (e) => openRun(Number(e.target.value)));
  for (const b of document.querySelectorAll("[data-run-view]")) {
    b.addEventListener("click", () => store.set({ runView: b.dataset.runView }));
  }
  $("copy-run").addEventListener("click", (e) => copyText(e.currentTarget, tableText($("run-table"))));

  function table(s) {
    const run = s.run;
    if (s.runView === "variables") {
      if (!run.variables.length) return h("p", { className: "part-note" }, "No method variables in this export.");
      return h("table", { className: "data" },
        h("thead", {}, headRow(["Variable", "Value"])),
        h("tbody", {}, run.variables.map((v) => row([v.name, `${v.value} ${v.unit}`.trim()]))));
    }
    if (s.runView === "log") {
      return h("table", { className: "data" },
        h("thead", {}, headRow(["ml", "min", "Entry"], [0, 1])),
        h("tbody", {}, run.runLog.map((e) => row([e.volume.toFixed(2), e.time.toFixed(2), e.text], [0, 1]))));
    }
    return h("table", { className: "data kv" },
      h("tbody", {}, runRows(run).map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v)))));
  }

  return function renderRun(s, before) {
    if (changed(s, before, "status")) {
      $("status").textContent = s.status.text;
      $("status").classList.toggle("error", s.status.error);
    }
    if (changed(s, before, "run", "found", "runIndex")) {
      const loaded = !!s.run;
      $("run-empty").hidden = loaded;
      $("run-loaded").hidden = !loaded;
      $("pick").hidden = s.found.length < 2;
      if (s.found.length > 1) {
        $("run-select").replaceChildren(...s.found.map((f, i) => new Option(f.name, String(i))));
        $("run-select").value = String(s.runIndex);
      }
      $("file-chip").hidden = !loaded;
      $("open-another").hidden = !loaded;
      $("tagline").hidden = loaded;
      if (loaded) {
        $("file-name").textContent = s.run.info.Name || s.run.name;
        $("file-name").title = s.fileName;
        const n = s.summary.fractions.length;
        $("file-meta").textContent = `${s.curves.length} curves · ${n} fraction${n === 1 ? "" : "s"}${s.found.length > 1 ? ` · run ${s.runIndex + 1} of ${s.found.length}` : ""}`;
      }
    }
    if (s.run && changed(s, before, "run", "runView")) {
      for (const b of document.querySelectorAll("[data-run-view]")) {
        b.setAttribute("aria-pressed", String(b.dataset.runView === s.runView));
        const n = b.dataset.runView === "variables" ? s.run.variables.length : b.dataset.runView === "log" ? s.run.runLog.length : null;
        b.textContent = { details: "Details", variables: "Method variables", log: "Run log" }[b.dataset.runView] + (n == null ? "" : ` (${n})`);
      }
      $("run-table").replaceChildren(table(s));
    }
  };
}
