// The method as programmed, read from the export's method definition (MethodData), set against
// what ran (phaseSummary). The definition holds the phases in method order with the editor's
// phase names ("Elution 1 pH 3.4") and kinds ("Elution"), each phase's instructions with their
// parameters, and the length of each nested block in the method's base unit. Variable values
// (what the person set when starting the run) override the stored defaults.
//
// If the export has no method definition, phases come from the run log alone and have no
// programmed settings.

const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => !tag || c.tagName === tag) : []);
const kid = (el, tag) => kids(el, tag)[0];
const tx = (el, tag) => kid(el, tag)?.textContent ?? null;

/** Every descendant element, depth first. (getElementsByTagName("*") is not available everywhere.) */
function descendants(el) {
  return kids(el).flatMap((c) => [c, ...descendants(c)]);
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ""), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Could not parse XML");
  return doc.documentElement;
}

// Parameters that are bookkeeping, not settings.
const HIDDEN_PARAM = /linear flow|^Restore$|^Block$|^Base$/i;

function readParam(p, vars) {
  const variable = tx(p, "VariableName") || null;
  let value = tx(p, "ParameterReadableValue") ?? tx(p, "ParameterValue") ?? "";
  const set = variable ? vars.get(variable) : undefined;
  if (set && set.value !== "") value = set.value;
  // A scouting variable (the sample inlet, say) takes its value from the scouting run, which the
  // export does not say; the stored default would be a guess, so leave it blank. The run log has it.
  else if (variable && vars.scouting?.has(variable)) value = "";
  return {
    name: tx(p, "ParameterName") || tx(p, "GenericCommandParameterName") || "",
    value: value === "undefined" ? "" : value,
    unit: (tx(p, "ParameterUnit") || "").replace("{base}", "base"),
    variable,
  };
}

function readInstruction(bi, vars) {
  const params = descendants(bi)
    .filter((p) => p.tagName === "StrategyParameter" || p.tagName === "GenericCommandParameter")
    .map((p) => readParam(p, vars));
  const bpVar = tx(bi, "BreakPointVariable");
  let breakpoint = parseFloat(tx(bi, "BreakPointValue") || "0");
  const set = bpVar ? vars.get(bpVar) : undefined;
  if (set && Number.isFinite(parseFloat(set.value))) breakpoint = parseFloat(set.value);
  return {
    name: tx(bi, "ReadableName") || "",
    breakpoint,
    params,
    calls: descendants(bi).find((e) => e.tagName === "CalledBlockName")?.textContent ?? null,
  };
}

/** Phase kinds UNICORN gives a method phase. Anything else is shown and ticked. */
export const PHASE_KINDS = ["Method Settings", "Equilibration", "Sample Application", "Column Wash", "Elution", "Column CIP"];

/**
 * Whether a phase goes into the notebook block by default: the product-bearing phases and the
 * washes she lists. Equilibration-kind phases are left out, except one named as a water wash
 * (MQ, MQW, Milli-Q, "wash"), because the method editor has no kind for it and her pages list it.
 */
export function defaultTick(name, kind) {
  if (kind === "Equilibration") return /\b(mq|mqw|milli-?q|water|wash)\b/i.test(name) && !/equilib/i.test(name);
  return true;
}

/** Kind from the run-log name alone, for exports without a method definition. */
export function kindFromName(name) {
  const n = name.toLowerCase();
  if (n === "method settings") return "Method Settings";
  if (/sample/.test(n)) return "Sample Application";
  if (/cip/.test(n)) return "Column CIP";
  if (/elut/.test(n)) return "Elution";
  if (/column wash/.test(n)) return "Column Wash";
  if (/equilib|mq|water|wash/.test(n)) return "Equilibration";
  return "";
}

/**
 * The method as programmed. Returns null when the export has no method definition.
 *   { name, system, technique, baseUnit, phases: [{ name, kind, block, steps }] }
 * where steps is the phase's instructions in order, nested blocks flattened in place as
 *   { name, params:[{name,value,unit,variable}], block }    an instruction (block = enclosing nested block)
 *   { block, length, lengthUnit }                          a nested block's own length (its End_Block)
 */
export function readMethod(methodXml, variables = []) {
  if (!methodXml) return null;
  const root = parseXml(methodXml);
  const vars = new Map(variables.map((v) => [v.name, v]));
  vars.scouting = new Set(
    kids(kid(root, "Variables"), "Variable").filter((v) => tx(v, "IsScoutingVariable") === "true").map((v) => tx(v, "VariableName")),
  );
  const blocks = new Map(kids(kid(root, "Blocks"), "Block").map((b) => [tx(b, "BlockName"), b]));
  const main = [...blocks.values()].find((b) => tx(b, "IsMainBlock") === "true");
  if (!main) return null;
  const mainBase = kids(kid(main, "BlockInstructions")).map((bi) => readInstruction(bi, vars)).find((i) => i.name === "Base");
  const baseValue = mainBase?.params.find((p) => p.name === "Base")?.value;
  const baseUnit = baseValue && baseValue !== "SameAsMain" ? baseValue : "CV";

  const walk = (blockName, into, depth) => {
    const block = blocks.get(blockName);
    for (const bi of kids(kid(block, "BlockInstructions"))) {
      const ins = readInstruction(bi, vars);
      if (ins.name === "Base" || ins.name === "End_Block") {
        if (ins.name === "End_Block" && depth > 0 && ins.breakpoint > 0) {
          const base = into.baseOf?.[blockName];
          into.steps.push({ block: blockName, length: ins.breakpoint, lengthUnit: base || baseUnit });
        } else if (ins.name === "Base" && depth > 0) {
          const v = ins.params.find((p) => p.name === "Base")?.value;
          (into.baseOf ??= {})[blockName] = v && v !== "SameAsMain" ? v : "";
        }
        continue;
      }
      if (ins.name === "Block" && blocks.has(ins.calls) && !kid(blocks.get(ins.calls), "MethodPhase")) {
        walk(ins.calls, into, depth + 1);
        continue;
      }
      if (ins.name === "Watch") continue;
      into.steps.push({ name: ins.name, params: ins.params, block: depth > 0 ? blockName : null });
    }
  };

  const phases = [];
  for (const bi of kids(kid(main, "BlockInstructions"))) {
    const called = descendants(bi).find((e) => e.tagName === "CalledBlockName")?.textContent;
    const b = called && blocks.get(called);
    const mp = b && kid(b, "MethodPhase");
    if (!mp) continue;
    const phase = { name: tx(mp, "Description") || called, kind: tx(mp, "PhaseName") || "", block: called, steps: [], baseOf: {} };
    walk(called, phase, 0);
    delete phase.baseOf;
    phases.push(phase);
  }
  return {
    name: tx(root, "Description") ?? "",
    system: tx(root, "SystemName") ?? "",
    technique: tx(root, "TechniqueName") ?? "",
    baseUnit,
    phases,
  };
}

// ------------------------------------------------------------------ rows for the tables

const param = (step, name) => step.params.find((p) => p.name === name);
const withUnit = (p) => (p ? `${p.value}${p.unit && p.unit !== "base" ? ` ${p.unit}` : ""}`.trim() : "");

/** "Setting, value" rows for one programmed instruction, or [] when it is not worth a row. */
function stepRows(s, baseUnit) {
  const n = s.name;
  const shown = s.params.filter((p) => !HIDDEN_PARAM.test(p.name) && p.value !== "");
  if (/^Stop\b/.test(n) || n === "Message" || /cold room/i.test(s.block || "")) return [];
  if (n === "Alarm pre column pressure") return [["Pressure limit, pre-column", withUnit(param(s, "High alarm"))]];
  if (n === "Alarm delta column pressure") return [["Pressure limit, delta-column", withUnit(param(s, "High alarm"))]];
  if (n === "Alarm inlet A air sensor") return [["Air sensor alarm, inlet A", param(s, "Mode")?.value ?? ""]];
  if (n === "Alarm sample inlet air sensor") return [["Air sensor alarm, sample inlet", param(s, "Mode")?.value ?? ""]];
  if (n === "Wavelength") {
    return s.params.map((p) => [p.name, p.value === "Off" ? "Off" : `${p.value} nm`]);
  }
  if (n === "Noise reduction UV") return [["UV averaging time", withUnit(shown[0])]];
  if (n === "Column position") return [["Column position", shown.map((p) => p.value).join(", ").replace(/, Down flow/i, ", down flow")]];
  if (n === "System flow" || n === "Sample flow") {
    const flow = param(s, "Flow rate");
    return flow && flow.value !== "" && parseFloat(flow.value) === 0 ? [] : [[n === "System flow" ? "Flow rate" : "Sample flow rate", withUnit(flow)]];
  }
  if (n === "Gradient") {
    const target = param(s, "Target");
    const len = param(s, "Length");
    const length = parseFloat(len?.value);
    return [["Gradient", `${withUnit(target)}${length > 0 ? `, over ${len.value} ${baseUnit}` : ", step"}`]];
  }
  if (n === "Inlet A" || n === "Inlet B" || n === "Sample inlet") return [[n, shown[0]?.value ?? ""]];
  if (n === "pH valve") return [["pH valve", shown.map((p) => p.value).join(", ")]];
  if (n === "System wash") return [["System wash", `${withUnit(param(s, "Wash volume"))} to ${param(s, "Wash flow path to")?.value ?? ""}`.trim()]];
  if (n === "Hold until") {
    const [source, test, value, limit] = s.params.map((p) => p.value);
    const unit = s.params[3]?.unit === "base" ? baseUnit : s.params[3]?.unit;
    return [["Hold until", [source, test, value, limit && `max ${limit} ${unit}`].filter(Boolean).join(" ")]];
  }
  if (n === "Last tube filled") return [["When the last tube is filled", shown[0]?.value ?? ""]];
  if (n === "Peak fractionation parameters") {
    const v = (k) => withUnit(param(s, k));
    const mode = v("Mode");
    const slopes = /slope/i.test(mode) ? `, start slope ${v("Start slope")}, end slope ${v("End slope")}` : "";
    return [["Peak detection", `${v("Signal source")}, ${mode} mode, start level ${v("Start level")}, end level ${v("End level")}${slopes}, minimum peak width ${v("Minimum peak width")}`]];
  }
  if (n === "Peak fractionation") return [["Peak fractionation", `${param(s, "Tube type")?.value}, up to ${withUnit(param(s, "Fraction size"))} per tube, ${param(s, "Start position")?.value ?? ""}`]];
  if (n === "Fractionation") return [["Fractionation", `${withUnit(param(s, "Fraction size"))} each, ${param(s, "Tube type")?.value ?? ""}, ${param(s, "Start position")?.value ?? ""}`]];
  if (n === "Fraction collector wash" || n === "Auto zero UV") return [];
  if (!shown.length) return [];
  const value = shown.length === 1 ? withUnit(shown[0]) : shown.map((p) => `${p.name} ${withUnit(p)}`).join(", ");
  return [[n, value]];
}

const baseLabel = (unit) => (unit === "Volume" ? "ml" : unit === "Time" ? "min" : unit);

/** Programmed settings of one phase as [setting, value] rows. */
export function programmedRows(phase, baseUnit = "CV") {
  const rows = [];
  for (const s of phase.steps) {
    if (s.length != null) {
      rows.push([`${s.block.replace(/_\(?\d+\)?$/, "")} length`, `${s.length} ${baseLabel(s.lengthUnit)}`]);
    } else {
      rows.push(...stepRows(s, baseUnit).filter(([, v]) => v !== ""));
    }
  }
  // The same setting is sometimes issued twice in a phase (column position, outlet valve): show it once.
  return rows.filter((r, i) => rows.findIndex((q) => q[0] === r[0] && q[1] === r[1]) === i);
}

/** Length the method asks of a phase in method base units, from its nested blocks (or null). */
export function programmedLength(phase, baseUnit = "CV") {
  const lengths = phase.steps.filter((s) => s.length != null && s.lengthUnit === baseUnit);
  return lengths.length ? lengths.reduce((a, s) => a + s.length, 0) : null;
}

const ml = (v) => `${v.toFixed(2)} ml`;
const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toString();

/**
 * Method tables for the page and the block. summary is phaseSummary(result); buffers maps an
 * inlet to the name typed for it. Returns
 *   { baseUnit, programmed: bool, phases: [{ name, kind, ran, start, end, tick, programmed, ranRows, summary }] }
 * start and end are the volumes where the phase ran (null when it did not).
 * phases in method order (run-log order when the export has no method definition). Programmed
 * and run phases are matched in order by name; a programmed phase with no match did not run.
 */
export function methodTables(result, summary, buffers = {}) {
  const method = readMethod(result.methodXml, result.variables ?? []);
  const baseUnit = method?.baseUnit ?? "CV";
  const cv = result.info?.ColumnVolume;
  const ranPhases = summary.phases;
  const pairs = [];
  if (method) {
    let r = 0;
    for (const p of method.phases) {
      const hit = ranPhases.findIndex((q, i) => i >= r && q.name === p.name);
      pairs.push({ prog: p, ran: hit === -1 ? null : ranPhases[hit] });
      if (hit !== -1) r = hit + 1;
    }
  } else {
    for (const q of ranPhases) pairs.push({ prog: null, ran: q });
  }

  const inletName = (i) => (buffers[i] ? `${i} (${buffers[i]})` : i);
  let position = "";
  const phases = pairs.map(({ prog, ran }) => {
    const name = prog?.name ?? ran.name;
    const kind = prog?.kind || kindFromName(name);
    const programmed = prog ? programmedRows(prog, baseUnit) : [];
    if (kind === "Method Settings") {
      const extra = [];
      const col = result.info?.ColumnInformation;
      if (col) extra.push(["Column", col]);
      if (cv) extra.push(["Column volume", `${cv} ml`]);
      extra.push(["Method base unit", baseUnit], ["Flow rate unit", "ml/min"]);
      programmed.unshift(...extra);
    }
    const posStep = prog?.steps.find((s) => s.name === "Column position");
    if (posStep) position = posStep.params.find((p) => p.name === "Position")?.value ?? position;
    else if (!position && ran) {
      const m = ran.notes.join(" ").match(/Column position (\S+)/);
      if (m) position = m[1];
    }

    const ranRows = [];
    if (ran && ran.volume >= 0.05) {
      ranRows.push(["Ran: volume", `${ran.start.toFixed(2)}–${ran.end.toFixed(2)} ml (${ml(ran.volume)}${ran.cv ? `, ${num(ran.cv)} CV` : ""})`]);
      ranRows.push(["Ran: time", `${ran.startTime.toFixed(1)}–${ran.endTime.toFixed(1)} min`]);
      for (const u of ran.uses) {
        const prime = u.prime >= 0.005 ? `, of which ${ml(u.prime)} primed to waste` : "";
        ranRows.push([`Ran: ${inletName(u.inlet)}`, `${ml(u.volume)}${cv ? ` (${num(u.volume / cv)} CV)` : ""}${prime}`]);
      }
      if (ran.fractions) {
        const f = ran.fractions;
        ranRows.push(["Ran: fractions", `${f.first}${f.count > 1 ? ` to ${f.last}` : ""} (${f.count})`]);
      }
      for (const note of ran.notes.filter((n) => /^(Inject all sample|Fractionation stopped|Peak fractionation stopped|Peak collected|No fractionation)/.test(n))) {
        ranRows.push(["Ran: note", note]);
      }
    }

    // Summary-table cells, in her column order.
    const step = (n) => prog?.steps.find((s) => s.name === n && s.params.some((p) => p.name === "Flow rate" && parseFloat(p.value) > 0));
    const flowStep = kind === "Sample Application" ? step("Sample flow") ?? step("System flow") : step("System flow");
    const flowText = flowStep ? flowStep.params.find((p) => p.name === "Flow rate").value : ran?.flows[0]?.split(" ")[0] ?? ran?.sampleFlows[0]?.split(" ")[0] ?? "";
    const flow = flowText === "" ? "" : String(parseFloat(flowText));
    const len = prog ? programmedLength(prog, baseUnit) : null;
    const hold = prog?.steps.find((s) => s.name === "Hold until" && /Air/i.test(s.params.map((p) => p.value).join(" ")));
    let volume = len != null ? num(len, 2) : ran?.cv && kind !== "Method Settings" && kind !== "Sample Application" ? num(ran.cv) : "";
    if (kind === "Sample Application") {
      // The programmed limit may be a scouting variable (left blank); the run log states what was used.
      const limit = hold?.params[3]?.value || ran?.notes.join(" ").match(/max ([\d.]+) ml/)?.[1];
      if (limit) volume = `max sample ${num(parseFloat(limit), 2)} ml`;
    }
    const inlets = ran ? ran.uses.filter((u) => u.volume >= 0.1).map((u) => u.inlet) : [];
    let programmedInlets = [];
    if (!inlets.length && prog) {
      const a = prog.steps.find((s) => s.name === "Inlet A")?.params[0]?.value;
      const b = prog.steps.find((s) => s.name === "Inlet B")?.params[0]?.value;
      const pct = parseFloat(prog.steps.find((s) => s.name === "Gradient")?.params.find((p) => p.name === "Target")?.value);
      programmedInlets = [pct < 100 && a, pct > 0 && b].filter(Boolean);
    }
    const inletCell = (inlets.length ? inlets : programmedInlets).map((i) => (buffers[i] ? `${i} (${buffers[i]})` : i)).join(" + ");
    const sawOutlet = ran?.fractions && /^Out/.test(ran.fractions.first);
    const collects = prog?.steps.some((s) => s.name === "Peak fractionation" || s.name === "Fractionation");
    const outletStep = prog?.steps.filter((s) => s.name === "Outlet valve").at(-1)?.params[0]?.value;
    let outlet = "";
    if (kind !== "Method Settings") {
      if (sawOutlet) outlet = "Outlet valve";
      else if (ran?.fractions || (ran?.fracSize && !/^No/.test(ran.fracSize)) || collects) outlet = "Fraction collector";
      else outlet = outletStep || "Waste";
    }
    return {
      name, kind,
      ran: !!ran,
      logged: ran ?? null, // the run-log phase this matched, for picking it out of the summary
      // where it ran on the volume axis, for marking it on the chromatogram
      start: ran ? ran.start : null,
      end: ran ? ran.end : null,
      tick: !!ran && defaultTick(name, kind),
      programmed,
      ranRows,
      summary: { name, position, volume, flow, inlet: inletCell, outlet },
    };
  });
  return { baseUnit, programmed: !!method, phases };
}

/** Column labels of the method summary table, in the order her pages have them. */
export const SUMMARY_COLUMNS = ["Method phase", "Column position", "Volume (CV)", "Flow rate (mL/min)", "Inlet/Buffer", "Outlet/Destination"];

/** Rows of the method summary table for the ticked phases (Method Settings has its own table). */
export function summaryRows(tables) {
  return tables.phases
    .filter((p) => p.tick && p.kind !== "Method Settings")
    .map((p, i) => [`${i + 1}. ${p.name}`, p.summary.position, p.summary.volume, p.summary.flow, p.summary.inlet, p.summary.outlet]);
}
