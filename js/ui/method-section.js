// The Method section: the inlets and their buffers and which phases go into the notebook (panel),
// and the method as UNICORN's method editor lays it out, as tables (the Method part): the phases'
// summary, then each phase's settings, programmed rows then what ran. A phase picked in either
// place or on a figure is marked in all of them.
import { SUMMARY_COLUMNS } from "../method.js";
import { inletUse, summaryText } from "../summary.js";
import { changed } from "../store.js";
import { $, h, copyText } from "./dom.js";
import { tablesOf, remember } from "./model.js";

export const NONE = "No phases are ticked; tick one under Phases in the notebook to show it here.";

/**
 * The phases the Method part shows, with their index in the full list (figures and picks use that
 * index): the ticked ones, and any that did not run, which cannot be ticked and stay visible.
 */
export const shown = (tables) => tables.phases.map((p, i) => [p, i]).filter(([p]) => p.tick || !p.ran);

export function mountMethod(store) {
  const inputs = new Map();
  const pickPhase = (i) => store.set((s) => (s.pickedPhase === i
    ? { ...s, pickedPhase: null, pickedFrom: null }
    : { ...s, pickedPhase: i, pickedFrom: "method" }));

  $("copy-method").addEventListener("click", (e) => {
    const s = store.get();
    const logged = tablesOf(s).phases.filter((p) => p.tick && p.logged).map((p) => p.logged);
    copyText(e.currentTarget, summaryText(s.summary, s.form.buffers, logged).join("\n").trimEnd());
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
        // An unticked phase leaves the Method part, so a pick on it goes with it.
        on: { change: (e) => store.set((x) => ({
          ...x,
          ticks: { ...x.ticks, [i]: e.target.checked },
          ...(!e.target.checked && x.pickedPhase === i ? { pickedPhase: null, pickedFrom: null } : {}),
        })) },
      });
      return h("li", { className: p.tick ? "" : "off", attrs: { "aria-current": String(s.pickedPhase === i) } },
        box,
        h("button", { type: "button", className: "pick", title: "Mark on the figures and in the tables", on: { click: () => pickPhase(i) } }, p.name),
        h("span", { className: "kind" }, !p.ran ? "not run" : p.kind === p.name ? "" : p.kind));
    });
  }

  function summaryTable(s, tables) {
    const head = h("tr", {}, SUMMARY_COLUMNS.map((c, j) => h("th", { className: j === 2 || j === 3 ? "num" : "" }, c)));
    const rows = shown(tables).map(([p, i]) => {
      const c = p.summary;
      return h("tr", {
        className: p.tick ? "" : "off",
        dataset: { pick: String(i) },
        attrs: { "aria-selected": String(s.pickedPhase === i) },
        on: { click: () => pickPhase(i) },
      }, [c.name, c.position, c.volume, c.flow, c.inlet, c.outlet].map((v, j) => h("td", { className: j === 2 || j === 3 ? "num" : "" }, v)));
    });
    $("summary-table").parentElement.hidden = !rows.length;
    $("summary-table").tHead.replaceChildren(head);
    $("summary-table").tBodies[0].replaceChildren(...rows);
  }

  function phaseTables(s, tables) {
    const list = shown(tables);
    if (!list.length) {
      $("phase-tables").replaceChildren(h("p", { className: "part-note" }, NONE));
      return;
    }
    $("phase-tables").replaceChildren(...list.map(([p, i]) => {
      const rows = [...p.programmed.map((r) => [...r, false]), ...p.ranRows.map((r) => [...r, true])];
      return h("section", { className: "phase-table", id: `phase-${i}`, attrs: { "aria-current": String(s.pickedPhase === i) } },
        h("h4", {}, p.name, h("span", { className: "kind" }, !p.ran ? `${p.kind || "phase"}, not run` : p.kind === p.name ? "" : p.kind)),
        rows.length
          ? h("table", { className: "data" }, h("tbody", {}, rows.map(([k, v, ran]) => h("tr", { className: ran ? "ran" : "" }, h("td", {}, k), h("td", {}, v)))))
          : h("p", { className: "part-note" }, "No settings recorded."));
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
    }
  };
}
