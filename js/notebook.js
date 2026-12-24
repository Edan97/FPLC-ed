// The notebook page for one run: the run, the method, the results and a handling paragraph, as
// one block of simple HTML (and a plain-text twin) that is copied and pasted once. Only what
// FPLC-ed knows from the run goes in, with the little that describes the run itself: the buffer
// on each inlet, which phases and fractions to include, and the handling paragraph. The header
// table at the top of a notebook entry (construct, lot, titre and the rest) is not FPLC-ed's.
//
// Nothing here touches the network. What the person typed and what was read from a file is only
// ever put into the page with textContent and setAttribute, never as markup.

import { inletUse, mixText } from "./summary.js";
import { whole, baselineText, runStructureWidth, DEFAULT_BASELINE } from "./areas.js";
import { SUMMARY_COLUMNS, summaryRows } from "./method.js";

// ------------------------------------------------------------------ the form

/** First number in a string ("100mL" -> 100, "0.2 L" -> 0.2), or NaN. */
export function numberIn(s) {
  const m = String(s ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

/** Up to four significant figures, no trailing zeros: 16.2, 8.025, 0.0125. */
export function tidy(n) {
  return Number.isFinite(n) ? String(parseFloat(n.toPrecision(4))) : "";
}

/** The column as she writes it: "HiTrap MabSelect SuRe, 1 ml (0.962 ml)" -> "1 mL HiTrap MabSelect SuRe". */
export function columnLabel(info) {
  const col = String(info ?? "").replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+/g, " ").trim();
  const m = col.match(/^(.*?),\s*(\d+(?:\.\d+)?)\s*ml$/i);
  return m ? `${m[2]} mL ${m[1]}` : col;
}

/** What the run was, from the column and method names. */
export function runKind(result) {
  const text = `${result.info?.ColumnInformation ?? ""} ${result.methodName ?? ""}`;
  if (/desalt/i.test(text)) return "desalting";
  if (/mabselect|protein ?a|hitrap.*sure/i.test(text)) return "protein A";
  if (/superdex|superose|hiload|gel ?filtration|size exclusion|\bsec\b/i.test(text)) return "size exclusion";
  return "";
}

/** The words the handling paragraph can take from the form, beside those it takes from the run. */
export const HANDLING_WORDS = [
  { key: "storageBuffer", placeholder: "storage_buffer", label: "Storage buffer" },
  { key: "desaltingColumn", placeholder: "desalting_column", label: "Desalting column" },
];

/**
 * A new form for a run: the buffer named for each inlet, the handling paragraph's wording and its
 * optional words, all remembered from the last use; a desalting run names its own column.
 * Returns { values: { storageBuffer, desaltingColumn }, buffers, handling }.
 */
export function newForm(result, remembered = {}) {
  const values = { storageBuffer: remembered.storageBuffer ?? "", desaltingColumn: remembered.desaltingColumn ?? "" };
  if (runKind(result) === "desalting") values.desaltingColumn = columnLabel(result.info?.ColumnInformation) || values.desaltingColumn;
  return {
    values,
    buffers: { ...(remembered.buffers ?? {}) },
    handling: remembered.handling ?? DEFAULT_HANDLING,
  };
}

/** The optional words the paragraph's wording uses, so the form asks for those only. */
export function handlingWords(template) {
  return HANDLING_WORDS.filter((w) => String(template).includes(`{${w.placeholder}}`));
}


// ------------------------------------------------------------------ remembered between runs

export const STORAGE_KEY = "fplc-ed.notebook.v1";
const REMEMBERED_KEYS = ["desaltingColumn", "storageBuffer"];

/** What was kept from the last use; {} when nothing was, or storage is unavailable. */
export function loadRemembered(storage) {
  try {
    const v = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/**
 * Keep what carries over from run to run: the paragraph's optional words, the buffer named
 * for each inlet (merged with earlier ones, so a run that does not use A3 does not forget it) and
 * the handling paragraph's wording. Returns false when the browser refuses.
 */
export function saveRemembered(storage, form) {
  try {
    const old = loadRemembered(storage);
    const next = { buffers: { ...(old.buffers ?? {}) }, handling: form.handling };
    for (const k of REMEMBERED_KEYS) next[k] = form.values[k] ?? "";
    for (const [inlet, name] of Object.entries(form.buffers)) if (name) next.buffers[inlet] = name;
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ the handling paragraph

export const DEFAULT_HANDLING =
  "Fractions {fractions} were combined ({elution_volume} mL), neutralised with 4.5% v/v Tris-HCl pH 8.8 and filtered (0.22 µm). " +
  "Other elution fractions were discarded. The pool was desalted into {storage_buffer} on a {desalting_column} column.";

export const HANDLING_PLACEHOLDERS = ["fractions", "elution_volume", "storage_buffer", "desalting_column"];

/** The paragraph with its placeholders filled from the kept fractions and the form; unknown ones are left as typed. */
export function fillHandling(template, kept, values) {
  const ml = kept.reduce((sum, f) => sum + f.volume, 0);
  const fill = {
    fractions: kept.map((f) => f.name).join(", "),
    elution_volume: kept.length ? tidy(Math.round(ml * 10) / 10) : "",
    storage_buffer: values.storageBuffer,
    desalting_column: values.desaltingColumn,
  };
  return String(template).replace(/\{(\w+)\}/g, (all, key) => (key in fill ? fill[key] || "…" : all));
}

// ------------------------------------------------------------------ the block

/** Column labels of the kept-fraction table; one more area column per wavelength after the first. */
export function keptTable(kept) {
  const nms = [...new Set(kept.flatMap((f) => f.waves.map((w) => w.nm)))];
  const head = ["Fraction", "Phase", "Volume (ml)", "Size (ml)", "Intake", "Max A280 (mAU)"];
  for (const nm of nms) head.push(`A${nm} area (mAU·ml)`);
  const area = (f, nm) => {
    const w = f.waves.find((x) => x.nm === nm);
    if (!w) return "";
    if (w.saturated) return `at least ${whole(w.area)} (saturated)`;
    return w.withinNoise ? "0 (within noise)" : whole(w.area);
  };
  const rows = kept.map((f) => [
    f.name, f.phase, `${f.start.toFixed(2)}–${f.end.toFixed(2)}`, f.volume.toFixed(2),
    f.intake ?? "", f.maxA280 === null ? "" : whole(f.maxA280), ...nms.map((nm) => area(f, nm)),
  ]);
  return { head, rows };
}

// ------------------------------------------------------------------ assembling the model

/** The run's own details, as on her pages. */
export function runRows(result) {
  const i = result.info ?? {};
  const started = i.MethodStartTime ? i.MethodStartTime.slice(0, 16).replace("T", " ") : "";
  return [
    ["Result", i.Name || result.name],
    ["Method", methodName(result)],
    ["Column", i.ColumnInformation],
    ["System", i.SystemName],
    ["Started", started],
    ["Folder", i.FolderPath],
    ["UNICORN version", i.UNICORNVersion],
  ].filter(([, v]) => v);
}

/** The method's name, from the first run-log line. */
export function methodName(result) {
  const first = result.runLog.find((e) => e.text.includes("Method:"));
  const m = first?.text.match(/Method:\s*(.*?)\s+Result:/);
  return m ? m[1] : "";
}

/**
 * The model the block is built from.
 *   result, summary   the run and phaseSummary(run)
 *   tables            methodTables(...), each phase with its tick
 *   form              the form (values, buffers, handling)
 *   fractions         fractionAreas(...) rows, each with .kept
 *   figures           { overview, focus } PNG data URLs
 *   baseline          the baseline mode the areas were taken against
 */
export function assembleModel({ result, summary, tables, form, fractions, figures, baseline = DEFAULT_BASELINE }) {
  const values = form.values;
  const kept = fractions.filter((f) => f.kept).map((f) => ({ ...f, intake: mixText(f.mix, form.buffers) }));
  return {
    run: runRows(result),
    inlets: {
      head: ["Inlet", "Buffer", "Used"],
      rows: summary.inlets.map((i) => [i.inlet, form.buffers[i.inlet] ?? "", inletUse(i)]),
    },
    summary: { head: SUMMARY_COLUMNS, rows: summaryRows(tables) },
    phases: tables.phases.filter((p) => p.tick).map((p) => ({ title: p.name, rows: [...p.programmed, ...p.ranRows] }))
      .filter((p) => p.rows.length),
    kept: keptTable(kept),
    keptNote: `Areas against ${baselineText(baseline, runStructureWidth(result))}.`,
    figures: { overview: figures.overview ?? null, focus: figures.focus ?? null },
    handlingTitle: values.desaltingColumn && form.handling.includes("{desalting_column}") ? "4. Desalting" : "4. Handling after purification",
    handling: fillHandling(form.handling, kept, values),
  };
}

const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/**
 * The block is built from one model object:
 *   { run:[[label,value]], inlets:{head,rows}, summary:{head,rows},
 *     phases:[{title, rows}], kept:{head,rows}, keptNote, figures:{overview, focus, omitted}, handlingTitle, handling }
 * Figures are PNG data URLs or null; `omitted` leaves a line saying where to paste them.
 */

function el(doc, tag, text) {
  const e = doc.createElement(tag);
  if (text != null) e.textContent = text;
  return e;
}

function table(doc, head, rows) {
  const t = el(doc, "table");
  t.setAttribute("border", "1");
  if (head) {
    const tr = el(doc, "tr");
    for (const h of head) tr.append(el(doc, "th", h));
    t.append(tr);
  }
  for (const r of rows) {
    const tr = el(doc, "tr");
    for (const c of r) tr.append(el(doc, "td", c));
    t.append(tr);
  }
  return t;
}

function figure(doc, url, alt, omitted) {
  const p = el(doc, "p");
  if (omitted) {
    p.textContent = `[${alt}: paste the image here]`;
  } else if (url && PNG_URL.test(url)) {
    const img = el(doc, "img");
    img.setAttribute("src", url);
    img.setAttribute("alt", alt);
    img.setAttribute("width", "800");
    p.append(img);
  } else {
    p.textContent = `[${alt}: not available]`;
  }
  return p;
}

/** The block as a <div> of simple elements: table, tr, td, th, h2, h3, p, img. */
export function buildBlock(doc, m) {
  const root = el(doc, "div");
  root.append(el(doc, "h2", "1. Purification Run"));
  for (const [k, v] of m.run) root.append(el(doc, "p", `${k}: ${v}`));
  root.append(el(doc, "h2", "2. Purification Method"));
  root.append(el(doc, "h3", "Inlets used"));
  root.append(table(doc, m.inlets.head, m.inlets.rows));
  if (m.summary.rows.length) {
    root.append(el(doc, "h3", "Summary of the phases"));
    root.append(table(doc, m.summary.head, m.summary.rows));
  }
  for (const ph of m.phases) {
    root.append(el(doc, "h3", ph.title));
    root.append(table(doc, ["Setting", "Value"], ph.rows));
  }
  root.append(el(doc, "h2", "3. Results"));
  root.append(el(doc, "h3", "A. Purification chromatogram"));
  root.append(figure(doc, m.figures.overview, "Chromatogram of the whole run", m.figures.omitted));
  if (m.kept.rows.length) {
    root.append(el(doc, "h3", "Fractions retained"));
    root.append(table(doc, m.kept.head, m.kept.rows));
    if (m.keptNote) root.append(el(doc, "p", m.keptNote));
  }
  root.append(el(doc, "h3", "B. Elution profile (zoomed in view)"));
  root.append(figure(doc, m.figures.focus, "Chromatogram zoomed on the elution", m.figures.omitted));
  root.append(el(doc, "h2", m.handlingTitle));
  root.append(el(doc, "p", m.handling));
  return root;
}

/** The block as HTML text: the serialised children of buildBlock's div. */
export function blockHtml(root) {
  return root.innerHTML;
}

/**
 * Plain-text twin of the block as it stands (hand edits included): headings and paragraphs on
 * their own lines, tables as tab-separated rows, a figure as a line naming it.
 */
export function blockText(root) {
  const parts = [];
  for (const node of Array.from(root.children)) {
    if (node.tagName.toLowerCase() === "table") {
      parts.push(Array.from(node.getElementsByTagName("tr"))
        .map((tr) => Array.from(tr.children).map((c) => c.textContent.trim()).join("\t")).join("\n"));
    } else if (node.getElementsByTagName("img").length) {
      const alt = node.getElementsByTagName("img")[0].getAttribute("alt");
      parts.push(`[${alt}: see the image]`);
    } else {
      parts.push(node.textContent.trim());
    }
  }
  return parts.filter(Boolean).join("\n\n") + "\n";
}

/** The same block without the two figures: for the "Copy text and tables" fallback. */
export function withoutFigures(m) {
  return { ...m, figures: { overview: null, focus: null, omitted: true } };
}
