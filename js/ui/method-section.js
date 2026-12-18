// The Method section: the inlets and their buffers and which phases go into the notebook (panel),
// and the method as UNICORN's method editor lays it out, as tables (sheet): the phases' summary
// beside each phase's settings, programmed rows then what ran. A phase picked in either place or
// on the plot is marked in all three.
import { SUMMARY_COLUMNS } from "../method.js";
import { inletUse, summaryText } from "../summary.js";
import { changed } from "../store.js";
import { $, h, copyText } from "./dom.js";
import { tablesOf, remember } from "./model.js";

export function mountMethod(store) {
  const inputs = new Map();
  const pickPhase = (i) => store.set((s) => ({ ...s, pickedPhase: s.pickedPhase === i ? null : i }));

  $("copy-method").addEventListener("click", (e) => {
    const s = store.get();
    copyText(e.currentTarget, summaryText(s.summary, s.form.buffers).join("\n").trimEnd());
  });

  function inlets(s) {
    inputs.clear();
    return s.summary.inlets.map((i) => {
      const input = h("input", {
        type: "text", value: s.form.buffers[i.inlet] || "", placeholder: "Buffer",
        attrs: { "aria-label": `Buffer on ${i.inlet}` },
        on: {
          input: (e) => {
            const form = store.get().form;
            const next = { ...form, buffers: { ...form.buffers, [i.inlet]: e.target.value.trim() } };
            remember(next);
            store.set({ form: next });
          },
        },
      });
      inputs.set(i.inlet, input);
      return h("div", { className: "inlet-row" }, h("b", {}, i.inlet), input, h("span", { className: "use" }, inletUse(i)));
    });
  }

  function ticks(s, tables) {
    return tables.phases.map((p, i) => {
      const box = h("input", {
        type: "checkbox", checked: p.tick, disabled: !p.ran,
        attrs: { "aria-label": `${p.name} goes into the notebook` },
        on: { change: (e) => store.set((x) => ({ ...x, ticks: { ...x.ticks, [i]: e.target.checked } })) },
      });
      return h("li", { className: p.tick ? "" : "off", attrs: { "aria-current": String(s.pickedPhase === i) } },
        box,
        h("button", { type: "button", className: "pick", title: "Mark on the plot and in the table", on: { click: () => pickPhase(i) } }, p.name),
        h("span", { className: "kind" }, !p.ran ? "not run" : p.kind === p.name ? "" : p.kind));
    });
  }

  function summaryTable(s, tables) {
    const head = h("tr", {}, SUMMARY_COLUMNS.map((c, j) => h("th", { className: j === 2 || j === 3 ? "num" : "" }, c)));
    const rows = tables.phases.map((p, i) => {
      const c = p.summary;
      return h("tr", {
        className: p.tick ? "" : "off",
        dataset: { pick: String(i) },
        attrs: { "aria-selected": String(s.pickedPhase === i) },
        on: { click: () => pickPhase(i) },
      }, [c.name, c.position, c.volume, c.flow, c.inlet, c.outlet].map((v, j) => h("td", { className: j === 2 || j === 3 ? "num" : "" }, v)));
    });
    $("summary-table").tHead.replaceChildren(head);
    $("summary-table").tBodies[0].replaceChildren(...rows);
  }

  function phaseTables(s, tables) {
    $("phase-tables").replaceChildren(...tables.phases.map((p, i) => {
      const rows = [...p.programmed.map((r) => [...r, false]), ...p.ranRows.map((r) => [...r, true])];
      return h("section", { className: "phase-table", id: `phase-${i}`, attrs: { "aria-current": String(s.pickedPhase === i) } },
        h("h4", {}, p.name, h("span", { className: "kind" }, !p.ran ? `${p.kind || "phase"}, not run` : p.kind === p.name ? "" : p.kind)),
        rows.length
          ? h("table", { className: "data" }, h("tbody", {}, rows.map(([k, v, ran]) => h("tr", { className: ran ? "ran" : "" }, h("td", {}, k), h("td", {}, v)))))
          : h("p", { className: "sheet-note" }, "No settings recorded."));
    }));
  }

  let lastTables = null;
  return function renderMethod(s, before) {
    if (!s.run) return;
    const tables = tablesOf(s);
    if (changed(s, before, "run")) {
      $("inlets").replaceChildren(...inlets(s));
      const note = tables.programmed ? "" : "No method definition in this export: only what ran, from the run log.";
      $("method-note").textContent = note;
      $("method-sheet-note").textContent = note || "Rows starting Ran: are what the run did; the rest is what the method asked for.";
    } else if (changed(s, before, "form")) {
      for (const [inlet, input] of inputs) {
        if (document.activeElement !== input) input.value = s.form.buffers[inlet] || "";
      }
    }
    const tablesChanged = tables !== lastTables;
    lastTables = tables;
    if (tablesChanged || changed(s, before, "pickedPhase")) {
      $("phase-ticks").replaceChildren(...ticks(s, tables));
      summaryTable(s, tables);
      phaseTables(s, tables);
      if (s.pickedPhase != null && changed(s, before, "pickedPhase")) {
        $(`phase-${s.pickedPhase}`)?.scrollIntoView({ block: "nearest" });
        $("summary-table").tBodies[0].rows[s.pickedPhase]?.scrollIntoView({ block: "nearest" });
      }
    }
  };
}
