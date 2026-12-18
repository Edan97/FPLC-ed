/* global JSZip */
import { findResults, UnicornResult, methodOutline } from "./unicorn.js";
import { orderCurves, shortName, buildTable, toCsv } from "./table.js";
import { drawChromatogram, curveColor, nearestIndex } from "./plot.js";
import { phaseSummary, phaseHeader, phaseLines, summaryText, inletLine, inletUse, mixText } from "./summary.js";
import { methodTables, summaryRows, SUMMARY_COLUMNS } from "./method.js";
import { fractionAreas, isElutionFraction, keepElutionByDefault, MAX_DEFAULT_KEPT, pathLength, whole, fixed, BASELINES } from "./areas.js";
import { focusRange } from "./focus.js";
import {
  HEADER_FIELDS, newForm, effectiveValues, derivedValues, suggestConstruct, fillFromRecord, numberIn,
  loadRemembered, saveRemembered, assembleModel, buildBlock, blockText, runRows, methodName,
} from "./notebook.js";

const DEFAULT_CURVES = ["UV 1_280", "Cond", "Conc B"];
const CSV_STEP = 0.01; // ml per CSV row
const NOTEBOOK_WIDTH = 1600; // the images in the block are PNGs this many pixels wide
const $ = (id) => document.getElementById(id);

let found = []; // [{name, zip}] runs inside the dropped file
let run = null; // current UnicornResult
let curves = []; // run curves in display order
let selected = new Set();
let summary = null; // inlets and per-phase usage
let tables = null; // the method: programmed and ran, with a tick per phase
let ticks = new Map(); // phase index -> ticked (kept across rebuilds of the tables)
let fractions = []; // fraction rows with areas and a kept flag
let keptByDefault = true; // false when the elution had too many fractions to start with any kept
let kept = new Map(); // fraction index -> kept
let form = null; // the notebook form
let auto = null; // the automatic range for the elution figure
let pathCm = 0.2;
let blockDirty = false;
let lastBuffers = "";
let figureCache = { key: "", overview: null, focus: null };

function store() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// ------------------------------------------------------------------ the two figures

const FIGS = [
  {
    id: "overview", canvas: $("chart"), wrap: $("canvas-wrap"), line: $("crosshair"), tip: $("tooltip"), geom: null,
    range: () => [0, maxVolume()],
  },
  {
    id: "focus", canvas: $("chart2"), wrap: $("canvas-wrap2"), line: $("crosshair2"), tip: $("tooltip2"), geom: null,
    range: () => focusRangeNow(),
  },
];

// ------------------------------------------------------------------ loading

function setStatus(msg, isError = false) {
  $("status").textContent = msg;
  $("status").classList.toggle("error", isError);
}

async function handleFile(file) {
  if (!file) return;
  setStatus(`Reading ${file.name}…`);
  $("pick").hidden = true;
  try {
    found = await findResults(await file.arrayBuffer(), file.name);
    if (!found.length) {
      throw new Error("No UNICORN result found. Export it from UNICORN with File › Export › Result.");
    }
    if (found.length > 1) {
      const sel = $("run-select");
      sel.replaceChildren(...found.map((f, i) => new Option(f.name, i)));
      $("pick").hidden = false;
    }
    await openRun(0);
  } catch (err) {
    console.error(err);
    setStatus(err.message || String(err), true);
  }
}

async function openRun(i) {
  setStatus(`Decoding ${found[i].name}…`);
  run = await UnicornResult.open(found[i].zip, found[i].name);
  run.methodName = methodName(run);
  curves = orderCurves(run.curves);
  const names = new Set(curves.map((c) => c.name));
  selected = new Set(DEFAULT_CURVES.filter((n) => names.has(n)));
  if (!selected.size && curves.length) selected.add(curves[0].name);

  summary = phaseSummary(run);
  auto = focusRange(run, summary);
  ticks = new Map();
  kept = new Map();
  pathCm = pathLength(run).cm;
  form = newForm(run, loadRemembered(store()));
  figureCache = { key: "", overview: null, focus: null };
  blockDirty = false;
  lastBuffers = JSON.stringify(form.buffers);

  buildCurveList();
  buildRangePresets();
  $("title").value = run.info.Name || run.name;
  $("baseline").replaceChildren(...Object.entries(BASELINES).map(([v, label]) => new Option(label, v)));
  $("path-cm").value = String(pathCm);
  updatePathNote();
  fillRunInfo();
  fillMethod();
  buildForm();
  $("drop").classList.add("compact");
  $("workspace").hidden = false;
  setStatus(`Loaded ${run.info.Name || run.name}: ${curves.length} curves, ${run.fractions.length} fraction events.`);
  recomputeFractions();
  rebuildBlock();
  render();
}

// ------------------------------------------------------------------ figure options

function buildCurveList() {
  const list = $("curve-list");
  list.replaceChildren(
    ...curves.map((c) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = c.name;
      box.checked = selected.has(c.name);
      box.addEventListener("change", () => {
        box.checked ? selected.add(c.name) : selected.delete(c.name);
        render();
      });
      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = curveColor(c);
      const name = document.createElement("span");
      name.textContent = shortName(c, run.curves);
      name.title = c.name;
      const unit = document.createElement("span");
      unit.className = "unit";
      unit.textContent = c.unit;
      label.append(box, sw, name, unit);
      return label;
    }),
  );
}

function setCurves(names) {
  selected = new Set(names);
  for (const box of $("curve-list").querySelectorAll("input")) box.checked = selected.has(box.value);
  render();
}

function maxVolume() {
  return Math.max(...run.curves.map((c) => c.volume[c.volume.length - 1]));
}

const fmtMl = (v) => String(Math.round(v));

function buildRangePresets() {
  const end = maxVolume();
  const opts = [];
  if (auto) opts.push(new Option(`Elution, automatic (${auto.phase}, ${auto.from.toFixed(1)}–${auto.to.toFixed(1)} ml)`, "auto"));
  opts.push(new Option(`Whole run (0–${fmtMl(end)} ml)`, `0:${end}`));
  const phases = run.phases.filter((p) => p.name.toLowerCase() !== "method settings");
  phases.forEach((p, i) => {
    const to = phases[i + 1]?.volume ?? end;
    if (to - p.volume > 0.01) opts.push(new Option(`${p.name} (${fmtMl(p.volume)}–${fmtMl(to)} ml)`, `${p.volume}:${to}`));
  });
  opts.push(new Option("Custom", "custom"));
  $("range-preset").replaceChildren(...opts);
  applyPreset();
}

function presetRange() {
  const v = $("range-preset").value;
  if (v === "auto") return auto ? [auto.from, auto.to] : [0, maxVolume()];
  return v.split(":").map(Number);
}

function applyPreset() {
  if ($("range-preset").value === "custom") return;
  const [a, b] = presetRange();
  $("xmin").value = a.toFixed(1);
  $("xmax").value = b.toFixed(1);
  $("range-note").textContent = $("range-preset").value === "auto"
    ? "Starts at the phase start and stops a little after the signal ends. Change the range to look elsewhere."
    : "";
}

/** The range of the elution figure (and of the CSVs when limited). */
function focusRangeNow() {
  const end = maxVolume();
  // Presets keep their exact volumes; the fields only show them rounded.
  if ($("range-preset").value !== "custom") return presetRange();
  let a = parseFloat($("xmin").value);
  let b = parseFloat($("xmax").value);
  if (!Number.isFinite(a)) a = 0;
  if (!Number.isFinite(b)) b = end;
  if (b <= a) return [0, end];
  return [a, b];
}

function runDate() {
  const s = run.info.MethodStartTime;
  return s ? s.slice(0, 16).replace("T", " ") : "";
}

function subtitle() {
  return [run.info.ColumnInformation, run.info.SystemName, runDate()].filter(Boolean).join("  ·  ");
}

/** Options for one figure at the chosen aspect; `pixels` sets the logical width. */
function chartOptions(fig, pixels) {
  const [w, h] = $("size").value.split("x").map(Number);
  const [xmin, xmax] = fig.range();
  return {
    curves: curves.filter((c) => selected.has(c.name)),
    layout: $("layout").value,
    xmin,
    xmax,
    showPhases: $("show-phases").checked,
    showFractions: $("show-fractions").checked,
    title: $("title").value.trim(),
    subtitle: $("show-subtitle").checked ? subtitle() : "",
    width: pixels ?? w,
    height: pixels ? Math.round((pixels * h) / w) : h,
  };
}

// ------------------------------------------------------------------ preview

let pending = false;
function render() {
  if (!run || pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    for (const fig of FIGS) {
      const opts = chartOptions(fig);
      const cssW = fig.wrap.clientWidth;
      if (!cssW) continue;
      const dpr = window.devicePixelRatio || 1;
      fig.canvas.width = Math.round(cssW * dpr);
      fig.canvas.height = Math.round((cssW * dpr * opts.height) / opts.width);
      fig.geom = drawChromatogram(fig.canvas, run, opts);
      fig.geom && (fig.geom.width = opts.width);
    }
    updateDownloadNote();
    scheduleFigures();
  });
}

function hover(fig, ev) {
  const { tip, line, geom } = fig;
  if (!geom) return;
  const rect = fig.canvas.getBoundingClientRect();
  const k = geom.width / rect.width; // logical units per CSS pixel
  const lx = (ev.clientX - rect.left) * k;
  const ly = (ev.clientY - rect.top) * k;
  if (lx < geom.left || lx > geom.right || ly < geom.top - 30 || ly > geom.bottom) {
    tip.hidden = line.hidden = true;
    return;
  }
  const x = geom.xmin + ((lx - geom.left) / (geom.right - geom.left)) * (geom.xmax - geom.xmin);
  line.style.left = `${lx / k}px`;
  line.style.top = `${geom.top / k}px`;
  line.style.height = `${(geom.bottom - geom.top) / k}px`;

  const phase = [...run.phases].reverse().find((p) => p.volume <= x);
  const head = document.createElement("div");
  head.className = "t-head";
  head.textContent = `${x.toFixed(2)} ml${phase ? ` · ${phase.name}` : ""}`;
  const rows = geom.panels.map((p) => {
    const c = p.curve;
    const v = c.amplitude[nearestIndex(c.volume, x)];
    const row = document.createElement("div");
    row.className = "t-row";
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = p.color;
    const name = document.createElement("span");
    name.textContent = shortName(c, run.curves);
    const val = document.createElement("span");
    val.className = "t-val";
    val.textContent = `${v.toFixed(Math.min(c.precision, 3))} ${c.unit}`.trim();
    row.append(sw, name, val);
    return row;
  });
  tip.replaceChildren(head, ...rows);
  tip.hidden = line.hidden = false;
  const wrapW = rect.width;
  const tx = ev.clientX - rect.left;
  tip.style.top = `${Math.max(0, ev.clientY - rect.top - tip.offsetHeight - 12)}px`;
  tip.style.left = `${tx + 14 + tip.offsetWidth > wrapW ? tx - tip.offsetWidth - 14 : tx + 14}px`;
}

// ------------------------------------------------------------------ run info & method

function fillRunInfo() {
  $("run-info").replaceChildren(
    ...runRows(run).flatMap(([k, v]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      return [dt, dd];
    }),
  );
}

function cells(tr, values, numeric = []) {
  for (const [j, v] of values.entries()) {
    const td = document.createElement("td");
    td.textContent = v;
    if (numeric.includes(j)) td.className = "num";
    tr.append(td);
  }
  return tr;
}

function headRow(labels, numeric = []) {
  const tr = document.createElement("tr");
  labels.forEach((l, j) => {
    const th = document.createElement("th");
    th.textContent = l;
    if (numeric.includes(j)) th.className = "num";
    tr.append(th);
  });
  return tr;
}

/** (Re)build the method tables for the current buffers, keeping the ticks the person has set. */
function rebuildTables() {
  tables = methodTables(run, summary, form.buffers);
  tables.phases.forEach((p, i) => {
    if (ticks.has(i)) p.tick = ticks.get(i);
  });
}

function fillInlets() {
  $("inlet-table").tBodies[0].replaceChildren(
    ...summary.inlets.map((i) => {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = i.inlet;
      const bufCell = document.createElement("td");
      const input = document.createElement("input");
      input.type = "text";
      input.placeholder = "e.g. 20 mM Tris pH 7.4, 150 mM NaCl";
      input.value = form.buffers[i.inlet] || "";
      input.setAttribute("aria-label", `Buffer on ${i.inlet}`);
      input.addEventListener("input", () => {
        form.buffers[i.inlet] = input.value.trim();
        formChanged();
      });
      bufCell.append(input);
      const use = document.createElement("td");
      use.textContent = inletUse(i);
      tr.append(name, bufCell, use);
      return tr;
    }),
  );
}

function fillInletList() {
  $("inlet-list").replaceChildren(
    ...summary.inlets.map((i) => {
      const li = document.createElement("li");
      const line = inletLine(i, form.buffers);
      const cut = line.indexOf("): ") + 2;
      if (form.buffers[i.inlet] && cut > 1) {
        const buf = document.createElement("span");
        buf.className = "buf";
        buf.textContent = line.slice(cut + 1);
        li.append(line.slice(0, cut + 1), buf);
      } else {
        li.textContent = line;
      }
      return li;
    }),
  );
}

function fillPhases() {
  $("phase-list").replaceChildren(
    ...summary.phases.map((ph) => {
      const li = document.createElement("li");
      const hd = document.createElement("div");
      hd.className = "ph-head";
      const [title, ...meta] = phaseHeader(ph).split("  ·  ");
      hd.textContent = title;
      if (meta.length) {
        const m = document.createElement("span");
        m.className = "ph-meta";
        m.textContent = meta.join(" · ");
        hd.append(m);
      }
      const ul = document.createElement("ul");
      phaseLines(ph, form.buffers).forEach((line, k) => {
        const item = document.createElement("li");
        item.textContent = line;
        if (k < ph.uses.length) item.className = "use";
        ul.append(item);
      });
      li.append(hd, ul);
      return li;
    }),
  );
}

function fillSummaryTable() {
  $("summary-table").tBodies[0].replaceChildren(...summaryRows(tables).map((r) => cells(document.createElement("tr"), r)));
}

/** The summary table and the tick-boxed phase tables of the Method section. */
function fillMethodTables() {
  $("method-note").textContent = tables.programmed
    ? ""
    : "This export has no method definition, so only what ran is shown, read from the run log.";
  $("summary-table").tHead.replaceChildren(headRow(SUMMARY_COLUMNS));
  fillSummaryTable();
  $("phase-tables").replaceChildren(
    ...tables.phases.map((p, i) => {
      const sec = document.createElement("section");
      sec.className = "phase";
      const hd = document.createElement("div");
      hd.className = "phase-head";
      const tick = document.createElement("label");
      tick.className = "check";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = p.tick;
      box.disabled = !p.ran;
      box.setAttribute("aria-label", `${p.name} goes into the notebook block`);
      box.addEventListener("change", () => {
        p.tick = box.checked;
        ticks.set(i, box.checked);
        fillSummaryTable();
        rebuildBlock();
      });
      tick.append(box);
      const h = document.createElement("h4");
      h.textContent = p.name;
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.textContent = p.ran ? p.kind : `${p.kind || "phase"}, not run`;
      hd.append(tick, h, kind);
      sec.append(hd);
      const all = [...p.programmed.map((r) => [...r, false]), ...p.ranRows.map((r) => [...r, true])];
      if (all.length) {
        const t = document.createElement("table");
        t.className = "data phase-table";
        const body = document.createElement("tbody");
        body.replaceChildren(
          ...all.map(([k, v, ran]) => {
            const tr = cells(document.createElement("tr"), [k, v]);
            if (ran) tr.className = "ran";
            return tr;
          }),
        );
        t.append(body);
        sec.append(t);
      }
      return sec;
    }),
  );
}

function fillMethod() {
  rebuildTables();
  fillInlets();
  fillInletList();
  fillMethodTables();
  fillPhases();
  $("var-count").textContent = run.variables.length;
  $("var-table").tBodies[0].replaceChildren(
    ...run.variables.map((v) => cells(document.createElement("tr"), [v.name, `${v.value} ${v.unit}`.trim()])),
  );
  $("log-count").textContent = run.runLog.length;
  $("log-table").tBodies[0].replaceChildren(
    ...run.runLog.map((e) => cells(document.createElement("tr"), [e.volume.toFixed(2), e.time.toFixed(2), e.text], [0, 1])),
  );
  let outline = "";
  try {
    outline = methodOutline(run.methodXml);
  } catch (err) {
    console.warn("Method outline failed", err);
  }
  run.outline = outline;
  $("method-outline").textContent = outline || "No method definition found in this export.";
}

function methodText() {
  const lines = [
    ...runRows(run).map(([k, v]) => `${`${k}:`.padEnd(17)}${v}`),
    "",
    ...summaryText(summary, form.buffers),
    "METHOD VARIABLES",
    ...run.variables.map((v) => `  ${v.name}: ${v.value} ${v.unit}`.trimEnd()),
    "",
    "METHOD OUTLINE (breakpoints in the block's base unit)",
    run.outline || "  (not found in export)",
    "",
    "RUN LOG",
    "        ml       min  Entry",
    ...run.runLog.map((e) => `${e.volume.toFixed(3).padStart(10)}${e.time.toFixed(3).padStart(10)}  ${e.text}`),
    "",
  ];
  return lines.join("\r\n");
}

// ------------------------------------------------------------------ fractions

function recomputeFractions() {
  const v = form.values;
  const molecule = { mw: numberIn(v.mw), ext: numberIn(v.ext) };
  const rows = fractionAreas(run, summary, { baseline: $("baseline").value, molecule, pathCm });
  keptByDefault = keepElutionByDefault(rows);
  fractions = rows.map((f, i) => ({ ...f, kept: kept.has(i) ? kept.get(i) : keptByDefault && isElutionFraction(f), index: i }));
  fillFractionTable();
}

function fillFractionTable() {
  const table = $("fraction-table");
  if (!fractions.length) {
    table.tHead.replaceChildren();
    table.tBodies[0].replaceChildren();
    $("fraction-note").textContent = "No fractions were collected in this run.";
    return;
  }
  const wl = [...new Set(fractions.flatMap((f) => f.waves.map((w) => w.nm)))];
  const haveMass = fractions.some((f) => f.mg !== null);
  const note = ["Areas are trapezoid sums over each fraction's volume range, minus the baseline chosen above, in mAU·ml."];
  note.push(haveMass
    ? "The mg estimate uses the molecular weight and extinction coefficient from the form, is shown here only and is not in the block."
    : "Type the molecular weight and extinction coefficient in the form below to see an estimate of the mg in each fraction.");
  if (fractions.some((f) => f.saturated)) note.push("A fraction marked saturated reached the detector's ceiling, so its area and estimate are low.");
  if (!keptByDefault) note.unshift(`This elution has more than ${MAX_DEFAULT_KEPT} fractions, so none is marked kept to start with. Tick the ones to keep.`);
  $("fraction-note").textContent = note.join(" ");

  const cols = [
    { label: "Fraction", value: (f) => f.name },
    { label: "Phase", value: (f) => f.phase },
    { label: "Volume (ml)", value: (f) => `${f.start.toFixed(2)}–${f.end.toFixed(2)}`, num: true },
    { label: "Size (ml)", value: (f) => f.volume.toFixed(2), num: true },
    { label: "Intake", value: (f) => mixText(f.mix, form.buffers) },
    { label: "Max A280 (mAU)", value: (f) => (f.maxA280 === null ? "" : whole(f.maxA280)), num: true },
    ...wl.map((nm) => ({
      label: `A${nm} area (mAU·ml)`, num: true,
      value: (f) => { const w = f.waves.find((x) => x.nm === nm); return w ? whole(w.area) : ""; },
    })),
    { label: "A280 baseline (mAU)", value: (f) => f.waves.find((w) => w.nm === 280)?.baseline.toFixed(1) ?? "", num: true },
    ...(haveMass ? [{ label: "mg, estimate", value: (f) => (f.mg === null ? "" : fixed(f.mg, 3)), num: true }] : []),
    { label: "", value: (f) => (f.saturated ? "Saturated: area and estimate are low" : "") },
  ];
  table.tHead.replaceChildren(headRow(["Kept", ...cols.map((c) => c.label)], cols.map((c, j) => (c.num ? j + 1 : -1)).filter((j) => j > 0)));
  table.tBodies[0].replaceChildren(
    ...fractions.map((f) => {
      const tr = document.createElement("tr");
      if (f.saturated) tr.className = "sat";
      const keptCell = document.createElement("td");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = f.kept;
      box.setAttribute("aria-label", `Keep fraction ${f.name}`);
      box.addEventListener("change", () => {
        f.kept = box.checked;
        kept.set(f.index, box.checked);
        rebuildBlock();
      });
      keptCell.append(box);
      tr.append(keptCell);
      cells(tr, cols.map((c) => c.value(f)), cols.map((c, j) => (c.num ? j : -1)).filter((j) => j >= 0));
      return tr;
    }),
  );
}

// ------------------------------------------------------------------ the notebook form

const FIELD = Object.fromEntries(HEADER_FIELDS.map((f) => [f.key, f]));
const SOURCE_LABEL = {
  remembered: "remembered", read: "from the export", derived: "derived", optional: "optional, usually comes later",
};
const inputs = {};

function buildForm() {
  const make = (f) => {
    const label = document.createElement("label");
    label.className = "field";
    const text = document.createElement("span");
    text.className = "lab";
    text.textContent = f.label + (f.unit ? ` (${f.unit})` : "");
    if (SOURCE_LABEL[f.from]) {
      const src = document.createElement("small");
      src.className = "src";
      src.textContent = SOURCE_LABEL[f.from];
      text.append(" ", src);
    }
    const input = document.createElement("input");
    input.type = "text";
    input.dataset.key = f.key;
    if (f.from === "typed") input.placeholder = "to fill in";
    input.addEventListener("input", () => setField(f.key, input.value));
    inputs[f.key] = input;
    label.append(text, input);
    return label;
  };
  $("form-typed").replaceChildren(...HEADER_FIELDS.filter((f) => f.from === "typed").map(make));
  $("form-auto").replaceChildren(...HEADER_FIELDS.filter((f) => f.from !== "typed").map(make));
  $("handling").value = form.handling;
  refreshForm();
}

/** A derived field only counts as typed when it differs from what it works out to; cleared, it goes back to derived. */
function setField(key, v) {
  if (FIELD[key].from === "derived") {
    form.manual[key] = v !== "" && v !== derivedValues(form.values)[key];
    form.values[key] = form.manual[key] ? v : "";
  } else {
    form.values[key] = v;
  }
  formChanged(key);
}

/** Put the form's values in its boxes (not the one being typed in) and update the construct suggestion. */
function refreshForm() {
  const shown = effectiveValues(form);
  for (const f of HEADER_FIELDS) {
    const input = inputs[f.key];
    if (!input || document.activeElement === input) continue;
    input.value = shown[f.key] ?? "";
  }
  const suggestion = suggestConstruct(run.info.Name || run.name);
  const box = $("construct-suggestion");
  box.hidden = !suggestion || form.values.construct === suggestion;
  if (!box.hidden) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "link";
    btn.textContent = `Use ${suggestion} as the construct`;
    btn.addEventListener("click", () => {
      form.values.construct = suggestion;
      formChanged("construct");
    });
    box.replaceChildren(`The result name carries the code ${suggestion}. `, btn);
  }
}

let formTimer = 0;
function formChanged(key) {
  saveRemembered(store(), form);
  refreshForm();
  clearTimeout(formTimer);
  formTimer = setTimeout(() => {
    const buffers = JSON.stringify(form.buffers);
    if (buffers !== lastBuffers) {
      lastBuffers = buffers;
      rebuildTables();
      fillMethodTables();
      fillInletList();
      fillPhases();
    }
    if (key === "mw" || key === "ext" || key === undefined) recomputeFractions();
    else fillFractionTable();
    rebuildBlock();
  }, 150);
}

/**
 * Fill header fields from one object (the database calls this when a batch is chosen):
 * { construct, pairing, lot, cellLine, titre, mw, ext }. No network access.
 */
function fillForm(record) {
  if (!form) return false;
  fillFromRecord(form, record);
  formChanged();
  return true;
}
window.fplcNotebook = { fillForm };

// ------------------------------------------------------------------ the block

/** The two figures as PNG data URLs for the block; redrawn only when something that affects them has changed. */
function figureUrls() {
  const opts = FIGS.map((fig) => chartOptions(fig, NOTEBOOK_WIDTH));
  const key = JSON.stringify(opts.map((o) => ({ ...o, curves: o.curves.map((c) => c.name) })));
  if (key === figureCache.key) return figureCache;
  const urls = opts.map((o) => {
    const canvas = document.createElement("canvas");
    canvas.width = o.width;
    canvas.height = o.height;
    drawChromatogram(canvas, run, o);
    return canvas.toDataURL("image/png");
  });
  figureCache = { key, overview: urls[0], focus: urls[1] };
  return figureCache;
}

let figureTimer = 0;
function scheduleFigures() {
  clearTimeout(figureTimer);
  figureTimer = setTimeout(() => {
    if (!run) return;
    figureUrls();
    rebuildBlock();
  }, 400);
}

function rebuildBlock(force = false) {
  if (!run || !form) return;
  if (blockDirty && !force) {
    $("block-dirty").hidden = false;
    return;
  }
  const f = figureCache;
  const root = buildBlock(document, assembleModel({
    result: run, summary, tables, form, fractions, figures: { overview: f.overview, focus: f.focus },
  }));
  $("block").replaceChildren(...root.childNodes);
  blockDirty = false;
  $("block-dirty").hidden = true;
}

$("block").addEventListener("input", () => {
  blockDirty = true;
  $("block-dirty").hidden = false;
});
$("rebuild-block").addEventListener("click", () => {
  figureUrls();
  rebuildBlock(true);
});

// ------------------------------------------------------------------ downloads

function baseName() {
  return (run.info.Name || run.name).replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
}

function tableOptions() {
  const [xmin, xmax] = focusRangeNow();
  const limit = $("csv-range").checked;
  return {
    step: CSV_STEP,
    xmin: limit ? xmin : null,
    xmax: limit ? xmax : null,
    addTime: $("add-time").checked,
    addCV: $("add-cv").checked,
  };
}

function wantedOutputs() {
  return [...document.querySelectorAll('input[name="out"]:checked')].map((b) => b.value);
}

function updateDownloadNote() {
  if (!run) return;
  const outs = wantedOutputs();
  const o = tableOptions();
  const [a, b] = o.xmin != null ? [o.xmin, o.xmax] : [0, maxVolume()];
  const rows = Math.floor((b - a) / o.step) + 1;
  const parts = [];
  if (outs.includes("selected") || outs.includes("all")) parts.push(`CSVs: about ${rows.toLocaleString()} rows at ${o.step} ml.`);
  if (outs.includes("selected") && !selected.size) parts.push("No curves selected for the selected-curves CSV.");
  if (outs.length > 1) parts.push("Files come as one zip.");
  $("download-note").textContent = parts.join(" ");
  $("download").disabled = !outs.length;
}

function pngCanvas(fig) {
  const opts = chartOptions(fig);
  const res = parseFloat($("res").value);
  const canvas = document.createElement("canvas");
  canvas.width = opts.width * res;
  canvas.height = opts.height * res;
  drawChromatogram(canvas, run, opts);
  return canvas;
}

async function makeFiles() {
  const outs = wantedOutputs();
  const base = baseName();
  const files = [];
  for (const [value, fig, suffix] of [["png", FIGS[0], "chromatogram"], ["png2", FIGS[1], "elution"]]) {
    if (!outs.includes(value)) continue;
    const blob = await new Promise((r) => pngCanvas(fig).toBlob(r, "image/png"));
    files.push({ name: `${base}_${suffix}.png`, blob });
  }
  const tOpts = tableOptions();
  if (outs.includes("selected") && selected.size) {
    const t = buildTable(run, curves.filter((c) => selected.has(c.name)), tOpts);
    files.push({ name: `${base}_selected_curves.csv`, blob: new Blob([toCsv(t)], { type: "text/csv" }) });
  }
  if (outs.includes("all")) {
    const t = buildTable(run, curves, tOpts);
    files.push({ name: `${base}_all_curves.csv`, blob: new Blob([toCsv(t)], { type: "text/csv" }) });
  }
  if (outs.includes("method")) {
    files.push({ name: `${base}_method.txt`, blob: new Blob([methodText()], { type: "text/plain" }) });
  }
  return files;
}

function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function download() {
  const btn = $("download");
  btn.disabled = true;
  btn.textContent = "Preparing…";
  try {
    const files = await makeFiles();
    if (files.length === 1) {
      save(files[0].blob, files[0].name);
    } else if (files.length > 1) {
      const zip = new JSZip();
      for (const f of files) zip.file(f.name, f.blob);
      save(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), `${baseName()}_summary.zip`);
    }
  } catch (err) {
    console.error(err);
    setStatus(`Download failed: ${err.message || err}`, true);
  } finally {
    btn.textContent = "Download";
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------ clipboard

function flash(btn, ok) {
  const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
  btn.textContent = ok ? "Copied" : "Copy failed";
  btn.classList.toggle("done", ok);
  clearTimeout(btn._timer);
  btn._timer = setTimeout(() => {
    btn.textContent = label;
    btn.classList.remove("done");
  }, 1600);
}

async function copyText(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
    flash(btn, true);
  } catch (err) {
    console.error(err);
    flash(btn, false);
  }
}

async function copyChart(btn, fig) {
  try {
    const canvas = pngCanvas(fig);
    // Pass a promise so the write starts inside the click (Safari requires that).
    const png = new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    flash(btn, true);
  } catch (err) {
    console.error(err);
    flash(btn, false);
    setStatus("This browser blocked copying the image. Use Download for the PNG instead.", true);
  }
}

/** The block with each figure replaced by a line saying where to paste it. */
function withoutImages(root) {
  for (const img of Array.from(root.getElementsByTagName("img"))) {
    const p = document.createElement("p");
    p.textContent = `[${img.getAttribute("alt") || "Figure"}: paste the image here]`;
    (img.parentElement?.tagName === "P" ? img.parentElement : img).replaceWith(p);
  }
  return root;
}

/** Copy the block as rich HTML plus plain text, with or without the figures. */
async function copyBlock(btn, withImages) {
  const status = $("copy-status");
  try {
    // Make sure the block shows the current figures and form before it is read.
    if (!blockDirty) {
      figureUrls();
      rebuildBlock();
    }
    const root = $("block").cloneNode(true);
    root.removeAttribute("id");
    root.removeAttribute("contenteditable");
    root.removeAttribute("spellcheck");
    root.removeAttribute("aria-label");
    if (!withImages) withoutImages(root);
    const html = root.innerHTML;
    const text = blockText(root);
    saveRemembered(store(), form);
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
    } else {
      // Older browsers: copy the selection, which carries the rich content too.
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents($("block"));
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand("copy")) throw new Error("copy refused");
      sel.removeAllRanges();
    }
    flash(btn, true);
    status.textContent = withImages
      ? "Copied the block with both figures. Paste it into the notebook page."
      : "Copied the block without the figures. Paste it, then paste each figure from its Copy image button.";
  } catch (err) {
    console.error(err);
    flash(btn, false);
    status.textContent = "This browser blocked copying. Select the block below and copy it by hand.";
  }
}

// ------------------------------------------------------------------ wiring

function updatePathNote() {
  const p = pathLength(run);
  const changed = Math.abs(pathCm - p.cm) < 1e-9 ? "" : `, changed from ${p.cm} cm`;
  $("path-note").textContent = p.from === "export"
    ? `Read from the export${changed}. The A280 trace is taken as measured in this cell, not scaled to 1 cm.`
    : `Not in this export: 0.2 cm is the ÄKTA pure UV cell. Change it if yours differs. The A280 trace is taken as measured in this cell${changed}.`;
}

const drop = $("drop");
drop.addEventListener("click", (e) => {
  if (e.target.id !== "browse") $("file").click();
});
$("browse").addEventListener("click", () => $("file").click());
// Navigate rather than reload so browsers don't restore the previous form state.
$("reset").addEventListener("click", () => location.replace(location.pathname));
drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    $("file").click();
  }
});
$("file").addEventListener("change", (e) => {
  handleFile(e.target.files[0]);
  e.target.value = "";
});
for (const t of ["dragenter", "dragover"]) {
  drop.addEventListener(t, (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
}
for (const t of ["dragleave", "drop"]) drop.addEventListener(t, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  handleFile(e.dataTransfer.files[0]);
});
// Don't let a near-miss drop navigate away from the page.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

$("run-select").addEventListener("change", (e) => openRun(Number(e.target.value)).catch((err) => setStatus(err.message, true)));
$("curves-default").addEventListener("click", () => setCurves(DEFAULT_CURVES));
$("curves-none").addEventListener("click", () => setCurves([]));
$("range-preset").addEventListener("change", () => {
  applyPreset();
  render();
});
for (const id of ["xmin", "xmax"]) {
  $(id).addEventListener("input", () => {
    $("range-preset").value = "custom";
    $("range-note").textContent = "";
    render();
  });
}
for (const id of ["layout", "show-phases", "show-fractions", "title", "show-subtitle", "size"]) {
  $(id).addEventListener("input", render);
}
$("baseline").addEventListener("change", () => {
  recomputeFractions();
  rebuildBlock();
});
$("path-cm").addEventListener("input", () => {
  const v = parseFloat($("path-cm").value);
  if (v > 0) {
    pathCm = v;
    recomputeFractions();
    rebuildBlock();
  }
  updatePathNote();
});
$("handling").addEventListener("input", () => {
  form.handling = $("handling").value;
  formChanged();
});
for (const id of ["add-time", "add-cv", "csv-range"]) $(id).addEventListener("input", updateDownloadNote);
for (const box of document.querySelectorAll('input[name="out"]')) box.addEventListener("change", updateDownloadNote);
$("download").addEventListener("click", download);
$("copy-chart").addEventListener("click", (e) => copyChart(e.currentTarget, FIGS[0]));
$("copy-chart2").addEventListener("click", (e) => copyChart(e.currentTarget, FIGS[1]));
$("copy-block").addEventListener("click", (e) => copyBlock(e.currentTarget, true));
$("copy-block-text").addEventListener("click", (e) => copyBlock(e.currentTarget, false));
$("copy-run").addEventListener("click", (e) =>
  copyText(e.currentTarget, runRows(run).map(([k, v]) => `${k}: ${v}`).join("\n")));
$("copy-method").addEventListener("click", (e) =>
  copyText(e.currentTarget, summaryText(summary, form.buffers).join("\n").trimEnd()));

for (const fig of FIGS) {
  fig.wrap.addEventListener("mousemove", (e) => hover(fig, e));
  fig.wrap.addEventListener("mouseleave", () => {
    fig.tip.hidden = fig.line.hidden = true;
  });
  new ResizeObserver(render).observe(fig.wrap);
}
