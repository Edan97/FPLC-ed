// The page's state and what is derived from it: the run as loaded, the method tables with the
// ticks set, the fractions with the kept ticks, and the options each figure is drawn with.
import { initialWorkbench } from "../workbench.js";
import { orderCurves } from "../table.js";
import { phaseSummary } from "../summary.js";
import { methodTables } from "../method.js";
import { fractionAreas, isElutionFraction, keepElutionByDefault, pathLength, DEFAULT_BASELINE } from "../areas.js";
import { focusRange } from "../focus.js";
import { newForm, loadRemembered, methodName, numberIn, saveRemembered } from "../notebook.js";
import { storage } from "./dom.js";
import { roleOf } from "../bdb/reading.js";

export const DEFAULT_CURVES = ["UV 1_280", "Cond", "Conc B"];

export function initialState() {
  return {
    ...initialWorkbench(),
    mode: "run", // "run" is everything else on the page; "compare" is the overlay of runs held in BDB
    status: { text: "", error: false },
    found: [], runIndex: 0, fileName: "",
    run: null, curves: [], summary: null, end: 0,
    form: null, ticks: {}, kept: {}, roles: {}, baseline: DEFAULT_BASELINE, pathCm: 0.2, auto: null,
    molecule: { mw: "", ext: "" }, // for the on-screen mass estimate only; never stored
    overview: { curves: [], preset: "whole", range: [0, 1] },
    focus: { curves: [], preset: "auto", range: [0, 1] },
    style: { layout: "overlay", showPhases: true, showFractions: true, title: "", subtitle: true, size: "1600x900" },
    pickedPhase: null, pickedFraction: null, pickedFrom: null, // where the pick was made: figure, method or fractions
    runView: "details",
    figures: { key: "", overview: null, focus: null },
    blockDirty: false,
    target: null, // the protein the run was of, as the person picked or confirmed it: { id, name, how }
    exportFile: null, // the export as dropped (for a zip of results, the inner one), for BDB
    step: null, // the run on BDB this page belongs to: { page, draft }
    example: false, // the run is the guided tour's made-up one: never saved, never shared
  };
}

/** Everything that follows from a newly opened run, merged into the state. */
export function stateForRun(s, run) {
  run.methodName = methodName(run);
  const curves = orderCurves(run.curves);
  const names = new Set(curves.map((c) => c.name));
  let shown = DEFAULT_CURVES.filter((n) => names.has(n));
  if (!shown.length && curves.length) shown = [curves[0].name];
  const summary = phaseSummary(run);
  const end = Math.max(...run.curves.map((c) => c.volume[c.volume.length - 1]));
  const auto = focusRange(run, summary);
  const focus = auto ? [auto.from, auto.to] : [0, end];
  return {
    ...s,
    run, curves, summary, end, auto,
    form: newForm(run, loadRemembered(storage())),
    ticks: {}, kept: {}, roles: {}, target: null, pathCm: pathLength(run).cm,
    overview: { curves: shown, preset: "whole", range: [0, end] },
    focus: { curves: shown, preset: auto ? "auto" : "whole", range: focus },
    style: { ...s.style, title: run.info.Name || run.name },
    pickedPhase: null, pickedFraction: null, pickedFrom: null, // where the pick was made: figure, method or fractions
    figures: { key: "", overview: null, focus: null },
    blockDirty: false,
  };
}

// ------------------------------------------------------------------ derived, remembered by input

function memo(f) {
  let args = null;
  let value;
  return (...now) => {
    if (args && now.length === args.length && now.every((a, i) => a === args[i])) return value;
    args = now;
    value = f(...now);
    return value;
  };
}

const rawTables = memo((run, summary, buffers) => methodTables(run, summary, buffers));

const ticked = memo((tables, ticks) => ({
  ...tables,
  phases: tables.phases.map((p, i) => (i in ticks && p.ran ? { ...p, tick: ticks[i] } : p)),
}));

/** The method tables for the buffers typed, with the ticks the person has set. */
export function tablesOf(s) {
  if (!s.run) return null;
  return ticked(rawTables(s.run, s.summary, s.form.buffers), s.ticks);
}

const areaRows = memo((run, summary, baseline, pathCm, mw, ext) =>
  fractionAreas(run, summary, { baseline, pathCm, molecule: { mw: numberIn(mw), ext: numberIn(ext) } }));

const withKept = memo((rows, kept, roles) => {
  const byDefault = keepElutionByDefault(rows);
  const list = rows.map((f, i) => {
    const row = { ...f, index: i, kept: i in kept ? kept[i] : byDefault && isElutionFraction(f) };
    row.role = roleOf(row, roles[i]);
    return row;
  });
  list.keptByDefault = byDefault;
  return list;
});

/**
 * The fraction rows with areas, each with its kept tick and, when kept, its role. The list
 * carries keptByDefault.
 */
export function fractionsOf(s) {
  if (!s.run) return [];
  return withKept(areaRows(s.run, s.summary, s.baseline, s.pathCm, s.molecule.mw, s.molecule.ext), s.kept, s.roles ?? {});
}

/** The phases a range can be set to: [{label, from, to}] (Method Settings and empty ones left out). */
export function phaseRanges(s) {
  if (!s.summary) return [];
  return s.summary.phases
    .filter((p) => !/method settings/i.test(p.name) && p.end - p.start > 0.01)
    .map((p) => ({ label: p.name, from: p.start, to: p.end }));
}

/** The range a preset stands for: "whole", "auto", "phase:3"; null for "custom". */
export function presetRange(s, preset) {
  if (preset === "whole") return [0, s.end];
  if (preset === "auto") return s.auto ? [s.auto.from, s.auto.to] : [0, s.end];
  const m = /^phase:(\d+)$/.exec(preset);
  if (m) {
    const p = phaseRanges(s)[Number(m[1])];
    return p ? [p.from, p.to] : null;
  }
  return null;
}

// ------------------------------------------------------------------ the figures

function runDate(run) {
  const t = run.info.MethodStartTime;
  return t ? t.slice(0, 16).replace("T", " ") : "";
}

export function subtitle(run) {
  return [run.info.ColumnInformation, run.info.SystemName, runDate(run)].filter(Boolean).join("  ·  ");
}

/** The size a figure is copied and downloaded at, in logical units. */
export function figureSize(s) {
  const [width, height] = s.style.size.split("x").map(Number);
  return { width, height };
}

/**
 * Options for drawing one of the two figures: which "overview" (the whole run) or "focus" (the
 * elution). Without a size, at the size it is copied at.
 */
export function figureOptions(s, which, size = figureSize(s)) {
  const view = s[which];
  const names = new Set(view.curves);
  return {
    curves: s.curves.filter((c) => names.has(c.name)),
    layout: s.style.layout,
    xmin: view.range[0],
    xmax: view.range[1],
    showPhases: s.style.showPhases,
    showFractions: s.style.showFractions,
    title: s.style.title.trim(),
    subtitle: s.style.subtitle ? subtitle(s.run) : "",
    width: size.width,
    height: size.height,
  };
}

/** What a run's base name is in file names. */
export function baseName(run) {
  return (run.info.Name || run.name).replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
}

/** Remember the buffers and the handling paragraph's wording for the next run. */
export function remember(form) {
  saveRemembered(storage(), form);
}
