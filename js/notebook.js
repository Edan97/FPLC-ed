// The notebook page for one run: the header table, the run, the method, the results and a handling
// paragraph, as one block of simple HTML (and a plain-text twin) that is copied and pasted once.
//
// Nothing here touches the network. What the person typed and what was read from a file is only
// ever put into the page with textContent and setAttribute, never as markup.

import { inletUse, mixText } from "./summary.js";
import { whole } from "./areas.js";
import { SUMMARY_COLUMNS, summaryRows } from "./method.js";

// ------------------------------------------------------------------ the form

/**
 * The header table, in her order and wording. `from` says where a value comes from:
 *   typed       hers to type each time (shown first, visibly empty until filled)
 *   remembered  pre-filled from the last use in this browser
 *   read        filled from the export (editable)
 *   derived     worked out from other fields while they are present (editable; clear it to go back)
 *   optional    usually comes later
 * `unit` is shown in the form beside the box, not in the block.
 */
export const HEADER_FIELDS = [
  { key: "construct", label: "Construct Name", from: "typed" },
  { key: "pairing", label: "VH/VL pairing", from: "typed" },
  { key: "lot", label: "Lot Number", from: "typed" },
  { key: "cellLine", label: "Expression cell line", from: "remembered" },
  { key: "harvestVolume", label: "Harvest Volume", from: "remembered" },
  { key: "titre", label: "Titre (mg/L) by SPR", from: "typed" },
  { key: "mgSupernatant", label: "mg in supernatant", from: "derived" },
  { key: "method", label: "Purification Method", from: "read" },
  { key: "column", label: "Column used", from: "read" },
  { key: "loading", label: "Loading method", from: "remembered" },
  { key: "desaltingColumn", label: "Desalting column", from: "remembered" },
  { key: "mw", label: "Molecular Weight (Da)", from: "typed" },
  { key: "ext", label: "Extinction Coefficient (M-1 cm-1)", from: "typed" },
  { key: "e1", label: "E1%", from: "derived" },
  { key: "concentration", label: "Final Concentration of the sample", unit: "mg/mL", from: "typed" },
  { key: "volume", label: "Volume (mL)", from: "typed" },
  { key: "quantity", label: "Total Quantity (mg)", from: "derived" },
  { key: "storageBuffer", label: "Storage Buffer", from: "remembered" },
  { key: "purity", label: "Purity by SE-HPLC", from: "optional" },
];

export const FIELD_KEYS = HEADER_FIELDS.map((f) => f.key);

/** First number in a string ("100mL" -> 100, "0.2 L" -> 0.2), or NaN. */
export function numberIn(s) {
  const m = String(s ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

/** A harvest volume in mL: "100mL" -> 100, "0.2 L" -> 200, "100" -> 100 (taken as mL). */
export function harvestMl(s) {
  const text = String(s ?? "");
  const n = numberIn(text);
  if (/m\s*l/i.test(text)) return n;
  return /\bl(?:it(?:re|er)s?)?\b/i.test(text) ? n * 1000 : n;
}

/** Up to four significant figures, no trailing zeros: 16.2, 8.025, 0.0125. */
export function tidy(n) {
  return Number.isFinite(n) ? String(parseFloat(n.toPrecision(4))) : "";
}

const PLAIN = /^\s*\d+(?:\.\d+)?\s*(?:mg\/mL|mL|ml|L)?\s*$/;

/** Values worked out from other fields while their inputs are numbers; "" otherwise. */
export function derivedValues(v) {
  const titre = numberIn(v.titre);
  const ml = harvestMl(v.harvestVolume);
  const mw = numberIn(v.mw);
  const ext = numberIn(v.ext);
  const text = (k) => String(v[k] ?? "");
  // A titre like "<12.5" is a limit: the amount in the supernatant is a limit too, so keep the sign.
  const sign = /^\s*[<>]/.test(text("titre")) ? text("titre").trim()[0] : "";
  return {
    mgSupernatant: titre >= 0 && ml > 0 ? `${sign}${tidy((titre * ml) / 1000)}` : "",
    e1: mw > 0 && ext > 0 ? ((ext * 10) / mw).toFixed(2) : "",
    quantity: PLAIN.test(text("concentration")) && PLAIN.test(text("volume"))
      ? tidy(numberIn(text("concentration")) * numberIn(text("volume"))) : "",
  };
}

/**
 * What the form shows and the block prints: typed values, with derived fields filled in unless the
 * person has typed one themselves (form.manual holds those).
 */
export function effectiveValues(form) {
  const base = { ...form.values };
  const auto = derivedValues(base);
  for (const f of HEADER_FIELDS) {
    if (f.from === "derived") base[f.key] = form.manual?.[f.key] ? form.values[f.key] : auto[f.key];
  }
  return base;
}

/**
 * "XP030-007" from a result name that carries a full construct code (two or more capital letters, three digits,
 * a separator of - _ or space, three digits), else "". A project code alone is not a construct. Never applied silently.
 */
export function suggestConstruct(resultName) {
  const m = String(resultName ?? "").match(/\b[A-Z]{2,}\d{3}[-_ ]\d{3}\b/);
  return m ? m[0].replace(/[_ ]/, "-") : "";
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

const METHOD_NAMES = { "protein A": "Protein A", desalting: "Desalting", "size exclusion": "Size exclusion" };

/** Values read from the export: the purification method and the column (or the desalting column). */
export function readFromRun(result) {
  const kind = runKind(result);
  const column = columnLabel(result.info?.ColumnInformation);
  if (kind === "desalting") return { desaltingColumn: column };
  return { ...(METHOD_NAMES[kind] ? { method: METHOD_NAMES[kind] } : {}), ...(column ? { column } : {}) };
}

/**
 * A new form for a run: empty typed fields, remembered values pre-filled, values read from the
 * export. Returns { values, manual, buffers, handling }.
 */
export function newForm(result, remembered = {}) {
  const values = Object.fromEntries(FIELD_KEYS.map((k) => [k, ""]));
  for (const k of ["cellLine", "harvestVolume", "loading", "desaltingColumn", "storageBuffer"]) values[k] = remembered[k] ?? "";
  Object.assign(values, readFromRun(result));
  return {
    values,
    manual: {},
    buffers: { ...(remembered.buffers ?? {}) },
    handling: remembered.handling ?? DEFAULT_HANDLING,
  };
}

/**
 * Fill header fields from one object, for the database to call when a batch is chosen. Any of
 *   { construct, pairing, lot, cellLine, titre, mw, ext }
 * (all strings or numbers). Fields not named are left alone, and derived fields (mg in supernatant,
 * E1%) follow on their own. No network access: the caller supplies the object. The page exposes
 * this as window.fplcNotebook.fillForm.
 */
export function fillFromRecord(form, record) {
  const map = { construct: "construct", pairing: "pairing", lot: "lot", cellLine: "cellLine", titre: "titre", mw: "mw", ext: "ext" };
  for (const [from, key] of Object.entries(map)) {
    if (record?.[from] != null && record[from] !== "") form.values[key] = String(record[from]);
  }
  return form;
}

// ------------------------------------------------------------------ remembered between runs

export const STORAGE_KEY = "fplc-ed.notebook.v1";
const REMEMBERED_KEYS = ["cellLine", "harvestVolume", "loading", "desaltingColumn", "storageBuffer"];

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
 * Keep the fields that carry over from run to run: the remembered header fields, the buffer named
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
    return w ? `${whole(w.area)}${w.saturated ? " (saturated)" : ""}` : "";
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
 */
export function assembleModel({ result, summary, tables, form, fractions, figures }) {
  const values = effectiveValues(form);
  const kept = fractions.filter((f) => f.kept).map((f) => ({ ...f, intake: mixText(f.mix, form.buffers) }));
  return {
    header: HEADER_FIELDS.map((f) => [f.label, values[f.key] ?? ""]),
    run: runRows(result),
    inlets: {
      head: ["Inlet", "Buffer", "Used"],
      rows: summary.inlets.map((i) => [i.inlet, form.buffers[i.inlet] ?? "", inletUse(i)]),
    },
    summary: { head: SUMMARY_COLUMNS, rows: summaryRows(tables) },
    phases: tables.phases.filter((p) => p.tick).map((p) => ({ title: p.name, rows: [...p.programmed, ...p.ranRows] }))
      .filter((p) => p.rows.length),
    kept: keptTable(kept),
    figures: { overview: figures.overview ?? null, focus: figures.focus ?? null },
    handlingTitle: values.desaltingColumn ? "4. Desalting" : "4. Handling after purification",
    handling: fillHandling(form.handling, kept, values),
  };
}

const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/**
 * The block is built from one model object:
 *   { header:[[label,value]], run:[[label,value]], inlets:{head,rows}, summary:{head,rows},
 *     phases:[{title, rows}], kept:{head,rows}, figures:{overview, focus, omitted}, handlingTitle, handling }
 * Figures are PNG data URLs or null; `omitted` leaves a line saying where to paste them.
 */

function el(doc, tag, text) {
  const e = doc.createElement(tag);
  if (text != null) e.textContent = text;
  return e;
}

function table(doc, head, rows, { labelColumn = false } = {}) {
  const t = el(doc, "table");
  t.setAttribute("border", "1");
  if (head) {
    const tr = el(doc, "tr");
    for (const h of head) tr.append(el(doc, "th", h));
    t.append(tr);
  }
  for (const r of rows) {
    const tr = el(doc, "tr");
    r.forEach((c, i) => tr.append(el(doc, labelColumn && i === 0 ? "th" : "td", c)));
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
  root.append(table(doc, null, m.header, { labelColumn: true }));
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
    root.append(el(doc, "h3", "Fractions kept"));
    root.append(table(doc, m.kept.head, m.kept.rows));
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
