// The reading FPLC-ed sends BDB: its analysis of one UNICORN export, as plain JSON. A pure
// function of what the page has derived, so the page, the tests and a headless reader
// (bin/read-export.mjs) make the same document. BDB's contract is docs/purification.md in BDB;
// it stores the document as sent and reads `run`, `fractions` (names, phases, volumes, kept,
// role, waves) and `notebook` from it.
import { READER } from "../version.js";
import { uvChannels, pathLength, isElutionFraction, fractionAreas, keepElutionByDefault, runStructureWidth, DEFAULT_BASELINE } from "../areas.js";
import { runKind, newForm, methodName, assembleModel, buildBlock, blockText } from "../notebook.js";
import { phaseSummary } from "../summary.js";
import { methodTables } from "../method.js";
import { buildCurves } from "./curves.js";

/** The roles a kept fraction can have, as BDB names them. */
export const ROLES = ["product", "flow_through", "other"];
export const ROLE_NAMES = { product: "Product", flow_through: "Flow-through", other: "Other" };

/**
 * The role a fraction takes when it is kept and nobody said otherwise: product for an elution
 * fraction, flow-through for one collected in a wash or while the sample was applied, other
 * for the rest.
 */
export function defaultRole(fraction) {
  if (isElutionFraction(fraction)) return "product";
  if (/wash|sample|flow.?through|load|application/i.test(fraction.phase ?? "")) return "flow_through";
  return "other";
}

/** A fraction's role: its own when kept (the one chosen, else the default), null when not kept. */
export function roleOf(fraction, chosen) {
  if (!fraction.kept) return null;
  return ROLES.includes(chosen) ? chosen : defaultRole(fraction);
}

// Why runKind said what it did, for BDB's kind_from.
function kindFrom(result, kind) {
  if (!kind) return null;
  const col = result.info?.ColumnInformation ? "the column name" : null;
  const method = result.methodName ? "the method name" : null;
  return [col, method].filter(Boolean).join(" and ") || null;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rows = (list) => (list ?? []).map(([k, v]) => [String(k), String(v)]);

/**
 * The reading. Takes what the page holds:
 *   result     the UnicornResult (info, curves, methodName)
 *   summary    phaseSummary(result)
 *   tables     methodTables(...) with the ticks applied (phases carry tick, start, end)
 *   fractions  fractionAreas(...) rows, each with kept and role (see roleOf)
 *   form       the notebook form: buffers per inlet
 *   baseline   the baseline mode for the areas; with "morphological", the structure width it
 *              was taken with goes beside it as baseline_width_ml
 *   pathCm     the UV path length the areas were read at
 *   notebook   the notebook block as text (blockText)
 *   curves     the `curves` member (buildCurves(result).curves), or null to send none; left out of
 *              the reading when null
 */
export function buildReading({ result, summary, tables, fractions, form, baseline, pathCm, notebook, curves = null }) {
  const info = result.info ?? {};
  const kind = runKind(result);
  const path = pathLength(result);
  return {
    reader: { ...READER },
    run: {
      result_name: info.Name || result.name || "",
      batch_id: info.BatchId ?? null,
      start: info.MethodStartTime ?? null,
      method_name: result.methodName || null,
      column: info.ColumnInformation || null,
      column_volume_ml: num(info.ColumnVolume),
      system: info.SystemName || null,
      unicorn_version: info.UNICORNVersion || null,
      kind,
      kind_from: kindFrom(result, kind),
    },
    phases: tables.phases.map((p) => ({
      name: p.name,
      kind: p.kind || null,
      ran: !!p.ran,
      start_ml: num(p.start),
      end_ml: num(p.end),
      in_notebook: !!p.tick,
      programmed: rows(p.programmed),
      ran_rows: rows(p.ranRows),
    })),
    inlets: summary.inlets.map((i) => ({
      inlet: i.inlet,
      buffer: form.buffers?.[i.inlet] || null,
      volume_ml: num(i.total),
      system_wash: !!i.washed,
    })),
    uv_channels: uvChannels(result).map((c) => ({ channel: c.channel, nm: c.nm })),
    path_cm: num(pathCm),
    path_from: Math.abs(pathCm - path.cm) < 1e-9 ? path.from : "typed",
    baseline_mode: baseline,
    ...(baseline === "morphological" ? { baseline_width_ml: num(runStructureWidth(result)) } : {}),
    fractions: fractions.map((f) => ({
      name: f.name,
      phase: f.phase || null,
      start_ml: num(f.start),
      end_ml: num(f.end),
      volume_ml: num(f.volume),
      kept: !!f.kept,
      role: f.kept ? (f.role ?? defaultRole(f)) : null,
      saturated: !!f.saturated,
      waves: f.waves.map((w) => ({
        nm: w.nm, baseline: num(w.baseline), area: num(w.area), max: num(w.max), max_raw: num(w.maxRaw),
        within_noise: !!w.withinNoise, saturated: !!w.saturated,
      })),
    })),
    notebook: notebook ?? "",
    ...(curves ? { curves } : {}),
  };
}

/** The `kept` field BDB takes beside the reading: each kept fraction's name and role. */
export function keptField(fractions) {
  return Object.fromEntries(fractions.filter((f) => f.kept).map((f) => [f.name, f.role ?? defaultRole(f)]));
}

/**
 * The reading with the page's default choices, for a reader with no person at it: the phases
 * ticked as the page ticks them, the areas against the morphological baseline, the
 * path length from the export, the elution fractions kept as product (none when there are more
 * than the page keeps by default), no buffers named, and the notebook block without figures.
 * `doc` makes the block (a DOM document; linkedom's in Node).
 */
export function defaultReading(result, doc) {
  result.methodName = result.methodName ?? methodName(result);
  const summary = phaseSummary(result);
  const form = newForm(result, {});
  const tables = methodTables(result, summary, form.buffers);
  const baseline = DEFAULT_BASELINE;
  const pathCm = pathLength(result).cm;
  const rows = fractionAreas(result, summary, { baseline, pathCm });
  const byDefault = keepElutionByDefault(rows);
  const fractions = rows.map((f) => {
    const kept = byDefault && isElutionFraction(f);
    return { ...f, kept, role: kept ? defaultRole(f) : null };
  });
  const model = assembleModel({ result, summary, tables, form, fractions, figures: {}, baseline });
  const notebook = blockText(buildBlock(doc, model));
  return buildReading({ result, summary, tables, fractions, form, baseline, pathCm, notebook, curves: buildCurves(result).curves });
}
