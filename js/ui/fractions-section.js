// The Fractions section: the baseline and path length for the areas and the molecule for the mass
// estimate (panel), and the fraction table with its kept ticks (the Fractions part). A fraction
// clicked on a figure is picked in the table (and, while Fractions is chosen, kept or let go); a
// row clicked is picked on the figures. A kept fraction has a role, for BDB.
import { BASELINES, MAX_DEFAULT_KEPT, isElutionFraction, pathLength, whole, fixed, baselineText, runStructureWidth } from "../areas.js";
import { mixText } from "../summary.js";
import { changed } from "../store.js";
import { $, h, headRow, tableText, copyText } from "./dom.js";
import { fractionsOf } from "./model.js";
import { ROLES, ROLE_NAMES } from "../bdb/reading.js";

export function mountFractions(store) {
  $("baseline").replaceChildren(...Object.entries(BASELINES).map(([v, label]) => new Option(label, v)));
  $("baseline").addEventListener("change", (e) => store.set({ baseline: e.target.value }));
  $("path-cm").addEventListener("input", (e) => {
    const v = parseFloat(e.target.value);
    if (v > 0) store.set({ pathCm: v });
  });
  const setMolecule = (key) => (e) => store.set((s) => ({ ...s, molecule: { ...s.molecule, [key]: e.target.value } }));
  $("fr-mw").addEventListener("input", setMolecule("mw"));
  $("fr-ext").addEventListener("input", setMolecule("ext"));
  $("keep-elution").addEventListener("click", () => {
    const fr = fractionsOf(store.get());
    store.set({ kept: Object.fromEntries(fr.map((f, i) => [i, isElutionFraction(f)])) });
  });
  $("keep-none").addEventListener("click", () => {
    const fr = fractionsOf(store.get());
    store.set({ kept: Object.fromEntries(fr.map((f, i) => [i, false])) });
  });
  $("copy-fractions").addEventListener("click", (e) => copyText(e.currentTarget, tableText($("fraction-table"))));

  function columns(s, fractions) {
    const wl = [...new Set(fractions.flatMap((f) => f.waves.map((w) => w.nm)))];
    const haveMass = fractions.some((f) => f.mg !== null);
    return [
      { label: "Fraction", value: (f) => f.name },
      { label: "Phase", value: (f) => f.phase },
      { label: "Volume (ml)", value: (f) => `${f.start.toFixed(2)}–${f.end.toFixed(2)}`, num: true },
      { label: "Size (ml)", value: (f) => f.volume.toFixed(2), num: true },
      { label: "Intake", value: (f) => mixText(f.mix, s.form.buffers) },
      { label: "Max A280 (mAU)", value: (f) => (f.maxA280 === null ? "" : whole(f.maxA280)), num: true },
      ...wl.map((nm) => ({
        label: `A${nm} area (mAU·ml)`, num: true,
        value: (f) => { const w = f.waves.find((x) => x.nm === nm); return w ? areaText(w) : ""; },
      })),
      { label: s.baseline === "morphological" ? "A280 baseline, mean (mAU)" : "A280 baseline (mAU)", value: (f) => f.waves.find((w) => w.nm === 280)?.baseline.toFixed(1) ?? "", num: true },
      ...(haveMass ? [{ label: "mg, estimate", value: (f) => (f.mg === null ? "" : fixed(f.mg, 3)), num: true }] : []),
      { label: "", value: (f) => (f.saturated ? "Saturated: area and estimate are low" : ""), flag: true },
    ];
  }

  // An area as the table shows it: a lower bound when the trace was clipped, and within noise when
  // it cannot be told from zero.
  function areaText(w) {
    if (w.saturated) return `at least ${whole(w.area)}`;
    if (w.withinNoise) return "within noise";
    return whole(w.area);
  }

  // A kept fraction's role for BDB: product, flow-through or other. It starts at what the
  // fraction's phase suggests (product for elution, flow-through for a wash or the load).
  function roleSelect(f, i) {
    const sel = h("select", {
      className: "role-select",
      attrs: { "aria-label": `Role of fraction ${f.name}` },
      on: {
        click: (e) => e.stopPropagation(),
        change: (e) => store.set((x) => ({ ...x, roles: { ...x.roles, [i]: e.target.value } })),
      },
    }, ROLES.map((r) => new Option(ROLE_NAMES[r], r)));
    sel.value = f.role;
    return sel;
  }

  function fillTable(s, fractions) {
    const table = $("fraction-table");
    if (!fractions.length) {
      table.tHead.replaceChildren();
      table.tBodies[0].replaceChildren();
      return;
    }
    const cols = columns(s, fractions);
    table.tHead.replaceChildren(headRow(["Retained", "Role", ...cols.map((c) => c.label)], cols.map((c, j) => (c.num ? j + 2 : -1))));
    table.tBodies[0].replaceChildren(...fractions.map((f, i) => {
      const box = h("input", {
        type: "checkbox", checked: f.kept,
        attrs: { "aria-label": `Retain fraction ${f.name}` },
        on: {
          click: (e) => e.stopPropagation(),
          change: (e) => store.set((x) => ({ ...x, kept: { ...x.kept, [i]: e.target.checked }, pickedFraction: i, pickedFrom: "fractions" })),
        },
      });
      return h("tr", {
        className: f.saturated ? "sat" : "",
        dataset: { pick: String(i) },
        attrs: { "aria-selected": String(s.pickedFraction === i) },
        on: {
          click: () => store.set((x) => (x.pickedFraction === i
            ? { ...x, pickedFraction: null, pickedFrom: null }
            : { ...x, pickedFraction: i, pickedFrom: "fractions" })),
        },
      }, h("td", {}, box), h("td", { className: "role" }, f.kept ? roleSelect(f, i) : ""), cols.map((c) => h("td", { className: c.num ? "num" : c.flag ? "flag" : "" }, c.value(f))));
    }));
  }

  function notes(s, fractions) {
    if (!fractions.length) return "No fractions were collected in this run.";
    const parts = [`Areas are trapezoid sums over each fraction, against ${baselineText(s.baseline, runStructureWidth(s.run))}.`];
    if (s.baseline === "morphological") {
      parts.push("The baseline is the dashed line under each trace. A flow-through plateau a fifth of the run wide or wider is baseline, so it has about no area; a narrower one is counted.");
    }
    if (!fractions.some((f) => f.mg !== null)) parts.push("Type MW and ε280 in the panel for a mass estimate.");
    else parts.push("The mg estimate is on screen only, not in the block.");
    if (fractions.some((f) => f.saturated)) parts.push("Saturated fractions read low: their area is a lower bound.");
    return parts.join(" ");
  }

  let lastFractions = null;
  return function renderFractions(s, before) {
    if (!s.run) return;
    const fractions = fractionsOf(s);
    if (changed(s, before, "run")) {
      $("baseline").value = s.baseline;
    }
    if (changed(s, before, "run", "pathCm")) {
      const p = pathLength(s.run);
      if (document.activeElement !== $("path-cm")) $("path-cm").value = String(s.pathCm);
      const was = Math.abs(s.pathCm - p.cm) < 1e-9 ? "" : ` Changed from ${p.cm} cm.`;
      $("path-note").textContent = (p.from === "export" ? "Read from the export." : "Not in this export: 0.2 cm is the ÄKTA pure UV cell.")
        + was + " The A280 trace is taken as measured in this cell.";
    }
    if (fractions !== lastFractions || changed(s, before, "pickedFraction", "form")) {
      fillTable(s, fractions);
      $("fraction-note").textContent = notes(s, fractions);
      const kept = fractions.filter((f) => f.kept).length;
      $("kept-note").textContent = fractions.keptByDefault
        ? `${kept} of ${fractions.length} retained. The elution fractions start retained.`
        : `${kept} of ${fractions.length} retained. With more than ${MAX_DEFAULT_KEPT} elution fractions none starts retained.`;
    }
    lastFractions = fractions;
  };
}
